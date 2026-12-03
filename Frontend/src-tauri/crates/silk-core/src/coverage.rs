//! 原图坐标的主体覆盖层。透明度优先；否则只排除与图框连通的背景，
//! 不按全图同色删除主体内部浅色。此算法不具备语义识别能力。
use crate::raster::{ImageData, MaskOptions};

/// Transparent artwork and simple, limited-palette marks need no semantic
/// model. A photographic foreground can share colours with a plain wall, so
/// a uniform border alone is insufficient to bypass object segmentation.
pub fn needs_object_segmentation(image: &ImageData) -> bool {
    if image.has_alpha() || crate::raster::is_hard_bilevel(image) {
        return false;
    }
    if background(image).is_none() {
        return true;
    }
    let mut bins = [0usize; 4096];
    let step = (image.w * image.h / 65_536).max(1);
    let mut count = 0;
    for p in image.rgba.chunks_exact(4).step_by(step) {
        bins[((p[0] as usize >> 4) << 8) | ((p[1] as usize >> 4) << 4) | (p[2] as usize >> 4)] += 1;
        count += 1;
    }
    bins.sort_unstable_by(|a, b| b.cmp(a));
    bins[..8].iter().sum::<usize>() * 100 < count * 92
}

/// 图框颜色并不全是背景：主体经常贴边。角落小块取中位数，至少两个
/// 角落相符且有足够图框支持才建立背景模型；四角不可信时要求 75% 图框一致。
/// 同票优先上方角落是明确的构图先验，不是语义分割保证。
pub fn background(image: &ImageData) -> Option<[u8; 3]> {
    let (w, h) = (image.w, image.h);
    let radius = (w.min(h) / 100).clamp(1, 6);
    let mut corners = [[0u8; 3]; 4];
    for (slot, (left, top)) in [
        (0, 0),
        (w - radius, 0),
        (0, h - radius),
        (w - radius, h - radius),
    ]
    .into_iter()
    .enumerate()
    {
        for c in 0..3 {
            let mut values = Vec::with_capacity(radius * radius);
            for y in top..top + radius {
                for x in left..left + radius {
                    let p = &image.rgba[(y * w + x) * 4..];
                    values.push(
                        ((u32::from(p[c]) * u32::from(p[3]) + 255 * (255 - u32::from(p[3]))) / 255)
                            as u8,
                    );
                }
            }
            values.sort_unstable();
            corners[slot][c] = values[values.len() / 2];
        }
    }
    let similar = |a: [u8; 3], b: [u8; 3]| (0..3).all(|c| a[c].abs_diff(b[c]) <= 16);
    let mut best = None;
    let mut score = (0, 0, 0);
    for &candidate in &corners {
        let votes = corners.iter().filter(|&&c| similar(c, candidate)).count();
        let upper = corners[..2]
            .iter()
            .filter(|&&c| similar(c, candidate))
            .count();
        let (mut support, mut count) = (0, 0);
        let mut sum = [0u64; 3];
        for i in crate::raster::border_pixels(w, h) {
            let p = &image.rgba[i * 4..];
            let rgb = [0, 1, 2].map(|c| {
                ((u32::from(p[c]) * u32::from(p[3]) + 255 * (255 - u32::from(p[3]))) / 255) as u8
            });
            count += 1;
            if similar(rgb, candidate) {
                support += 1;
                for c in 0..3 {
                    sum[c] += u64::from(rgb[c]);
                }
            }
        }
        if votes >= 2 && support * 100 >= count * 20 && (votes, upper, support) > score {
            score = (votes, upper, support);
            best = Some(sum.map(|v| (v / support as u64) as u8));
        }
    }
    if best.is_some() {
        return best;
    }
    let mut bins = [(0u32, [0u64; 3]); 4096];
    let mut count = 0;
    for i in crate::raster::border_pixels(w, h) {
        let p = &image.rgba[i * 4..];
        let rgb = [0, 1, 2].map(|c| {
            ((u32::from(p[c]) * u32::from(p[3]) + 255 * (255 - u32::from(p[3]))) / 255) as u8
        });
        let key =
            ((rgb[0] as usize >> 4) << 8) | ((rgb[1] as usize >> 4) << 4) | (rgb[2] as usize >> 4);
        bins[key].0 += 1;
        for c in 0..3 {
            bins[key].1[c] += u64::from(rgb[c]);
        }
        count += 1;
    }
    let &(n, sum) = bins.iter().max_by_key(|v| v.0)?;
    (n as usize * 100 >= count * 75).then(|| sum.map(|v| (v / u64::from(n.max(1))) as u8))
}

/// 用整条图框估计纸纹/压缩噪声；不截断到原来的 16 色阶再估计。
/// 至少 85% 图框落在同一背景簇才启用，防止贴边主体抬高容差。
pub fn estimated_tolerance(img: &ImageData, minimum: u8) -> u8 {
    let Some(bg) = background(img) else {
        return minimum;
    };
    let mut hist = [0usize; 65];
    let (mut count, mut near) = (0, 0);
    for i in crate::raster::border_pixels(img.w, img.h) {
        let p = &img.rgba[i * 4..];
        let delta = (0..3)
            .map(|c| {
                let value = ((u32::from(p[c]) * u32::from(p[3]) + 255 * (255 - u32::from(p[3])))
                    / 255) as u8;
                value.abs_diff(bg[c])
            })
            .max()
            .unwrap() as usize;
        count += 1;
        if delta <= 64 {
            hist[delta] += 1;
            near += 1;
        }
    }
    if near * 100 < count * 85 {
        return minimum;
    }
    let mut sum = 0;
    let noise = hist
        .iter()
        .position(|&n| {
            sum += n;
            sum * 100 >= near.max(1) * 98
        })
        .unwrap_or(0);
    if noise <= 12 {
        minimum
    } else {
        minimum.max((noise + 8).min(64) as u8)
    }
}

pub fn extract(img: &ImageData, structure: &[u8], opt: &MaskOptions) -> Vec<u8> {
    let n = img.w * img.h;
    if img.has_alpha() && opt.trust_original_alpha {
        return img
            .rgba
            .chunks_exact(4)
            .map(|p| u8::from(p[3] >= opt.alpha_threshold.max(1)))
            .collect();
    }
    let mut bins = [0u32; 4096];
    let bucket =
        |p: &[u8]| ((p[0] as usize >> 4) << 8) | ((p[1] as usize >> 4) << 4) | (p[2] as usize >> 4);
    let mut count = 0u32;
    for i in crate::raster::border_pixels(img.w, img.h) {
        bins[bucket(&img.rgba[i * 4..])] += 1;
        count += 1;
    }
    let (bin, &largest) = bins.iter().enumerate().max_by_key(|(_, n)| *n).unwrap();
    let model = background(img);
    let uniform = model.is_some() || u64::from(largest) * 100 >= u64::from(count) * 75;
    let mut sums = [0u64; 3];
    for i in crate::raster::border_pixels(img.w, img.h) {
        let p = &img.rgba[i * 4..];
        if bucket(p) == bin {
            for k in 0..3 {
                sums[k] += u64::from(p[k]);
            }
        }
    }
    let background = model.unwrap_or_else(|| sums.map(|s| (s / u64::from(largest.max(1))) as u8));
    // 干净近白背景上的极浅发丝也有真实色差，默认16色阶会吞掉外卷。
    // 只收紧自动模式；纸纹、压缩噪声及用户明确的非默认容差保持原语义。
    let tolerance = if opt.threshold == 0 && opt.background_tolerance == 16
        && background.iter().all(|&v| v >= 248)
        && estimated_tolerance(img, 0) == 0 {
        8
    } else {opt.background_tolerance.max(2)};
    let mut coverage = vec![1; n];
    // 只存活动前沿，不把已访问的背景坐标永久留在队列。
    let mut queue = std::collections::VecDeque::<u32>::new();
    let is_background = |i: usize| {
        let p = &img.rgba[i * 4..];
        p[3] < opt.alpha_threshold.max(1)
            || if uniform {
                (0..3).all(|k| p[k].abs_diff(background[k]) <= tolerance)
            } else {
                structure[i] == 0
            }
    };
    for i in crate::raster::border_pixels(img.w, img.h) {
        if coverage[i] == 1 && is_background(i) {
            coverage[i] = 0;
            queue.push_back(i as u32);
        }
    }
    while let Some(i) = queue.pop_front() {
        let i = i as usize;
        let (x, y) = (i % img.w, i / img.w);
        for j in [
            (x > 0).then(|| i - 1),
            (x + 1 < img.w).then(|| i + 1),
            (y > 0).then(|| i - img.w),
            (y + 1 < img.h).then(|| i + img.w),
        ]
        .into_iter()
        .flatten()
        {
            if coverage[j] == 1 && is_background(j) {
                coverage[j] = 0;
                queue.push_back(j as u32);
            }
        }
    }
    // 深色纯底的封闭空隙不会触达图框。仅去掉与图框噪声分布高度一致的
    // 平坦暗区；有色暗衣及有明暗变化的黑发不能仅因亮度低而被删除。
    if uniform && background.iter().all(|&v| v <= 24) {
        clear_dark_backing_holes(img, &mut coverage, background, tolerance);
    }
    for (v, p) in coverage.iter_mut().zip(img.rgba.chunks_exact(4)) {
        if p[3] < opt.alpha_threshold.max(1) {
            *v = 0;
        }
    }
    if opt.denoise && opt.threshold == 0 && !img.has_alpha() {
        remove_weak_background_speckles(
            img,
            &mut coverage,
            opt.min_area_px.saturating_mul(2).min(16),
        );
        // 已测得纸纹且存在压倒性主图时，才排除远处的小注记。
        if estimated_tolerance(img, 0) > 12 {
            isolate_paper_drawing(img, &mut coverage);
        }
    }
    coverage
}

/// 自动去噪时，浅色纯底上的小独立区域还必须有足够反差才算主体。
/// 深色点、细线所在的大组件及高反差独立标点不按面积删除。
fn remove_weak_background_speckles(img: &ImageData, coverage: &mut [u8], max_area: usize) {
    if max_area == 0 {
        return;
    }
    let Some(bg) = background(img) else {
        return;
    };
    if bg.iter().any(|&v| v < 180) {
        return;
    }
    // 只清理纸面底色；近纯白的插画中，独立浅色发梢也可能只有几个像素。
    if bg.iter().all(|&v|v>=248) {return;}
    let tolerance = estimated_tolerance(img, 0)
        .max(16)
        .saturating_add(16)
        .min(48);
    let mut seen = vec![false; coverage.len()];
    let mut queue = std::collections::VecDeque::new();
    let mut small = Vec::with_capacity(max_area);
    for start in 0..coverage.len() {
        if seen[start] || coverage[start] == 0 {
            continue;
        }
        seen[start] = true;
        queue.push_back(start);
        small.clear();
        let mut count = 0;
        let mut weak = true;
        while let Some(i) = queue.pop_front() {
            count += 1;
            if count <= max_area {
                small.push(i);
            }
            let p = &img.rgba[i * 4..i * 4 + 3];
            weak &= (0..3).all(|c| p[c].abs_diff(bg[c]) <= tolerance);
            let (x, y) = (i % img.w, i / img.w);
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < img.w).then(|| i + 1),
                (y > 0).then(|| i - img.w),
                (y + 1 < img.h).then(|| i + img.w),
            ]
            .into_iter()
            .flatten()
            {
                if !seen[j] && coverage[j] != 0 {
                    seen[j] = true;
                    queue.push_back(j);
                }
            }
        }
        if count <= max_area && weak {
            for &i in &small {
                coverage[i] = 0;
            }
        }
    }
}

fn isolate_paper_drawing(img: &ImageData, coverage: &mut [u8]) {
    struct Part {
        start: usize,
        area: usize,
        bounds: [usize; 4],
    }
    let mut seen = vec![false; coverage.len()];
    let mut parts = Vec::new();
    let mut queue = Vec::new();
    for start in 0..coverage.len() {
        if coverage[start] == 0 || seen[start] {
            continue;
        }
        queue.clear();
        queue.push(start);
        seen[start] = true;
        let mut b = [start % img.w, start / img.w, start % img.w, start / img.w];
        let mut cursor = 0;
        while cursor < queue.len() {
            let i = queue[cursor];
            cursor += 1;
            let (x, y) = (i % img.w, i / img.w);
            b[0] = b[0].min(x);
            b[1] = b[1].min(y);
            b[2] = b[2].max(x);
            b[3] = b[3].max(y);
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < img.w).then(|| i + 1),
                (y > 0).then(|| i - img.w),
                (y + 1 < img.h).then(|| i + img.w),
            ]
            .into_iter()
            .flatten()
            {
                if coverage[j] != 0 && !seen[j] {
                    seen[j] = true;
                    queue.push(j);
                }
            }
        }
        parts.push(Part {
            start,
            area: queue.len(),
            bounds: b,
        });
    }
    let Some(main) = parts.iter().max_by_key(|p| p.area) else {
        return;
    };
    let total: usize = parts.iter().map(|p| p.area).sum();
    if main.area * 100 < total * 95 || main.area < coverage.len() / 50 {
        return;
    }
    let b = main.bounds;
    let dominant = main.area;
    seen.fill(false);
    for part in parts {
        let q = part.bounds;
        let dx = q[0].saturating_sub(b[2]).max(b[0].saturating_sub(q[2]));
        let dy = q[1].saturating_sub(b[3]).max(b[1].saturating_sub(q[3]));
        if part.area * 100 >= dominant
            || (dx as f64).hypot(dy as f64) < img.w.min(img.h) as f64 * 0.1
        {
            continue;
        }
        queue.clear();
        queue.push(part.start);
        coverage[part.start] = 0;
        let mut cursor = 0;
        while cursor < queue.len() {
            let i = queue[cursor];
            cursor += 1;
            let (x, y) = (i % img.w, i / img.w);
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < img.w).then(|| i + 1),
                (y > 0).then(|| i - img.w),
                (y + 1 < img.h).then(|| i + img.w),
            ]
            .into_iter()
            .flatten()
            {
                if coverage[j] != 0 {
                    coverage[j] = 0;
                    queue.push(j);
                }
            }
        }
    }
}

fn clear_dark_backing_holes(
    img: &ImageData,
    coverage: &mut [u8],
    background: [u8; 3],
    tolerance: u8,
) {
    let tolerance = tolerance.clamp(3, 20);
    let delta = |i: usize| {
        (0..3)
            .map(|c| img.rgba[i * 4 + c].abs_diff(background[c]))
            .max()
            .unwrap()
    };
    let mut seen = vec![false; coverage.len()];
    let mut component = Vec::<u32>::new();
    for start in 0..coverage.len() {
        if coverage[start] == 0 || seen[start] || delta(start) > tolerance {
            continue;
        }
        seen[start] = true;
        component.clear();
        component.push(start as u32);
        let (mut cursor, mut exact) = (0, 0);
        while cursor < component.len() {
            let i = component[cursor] as usize;
            cursor += 1;
            exact += usize::from(delta(i) <= 2);
            let x = i % img.w;
            for j in [
                (x > 0).then(|| i - 1),
                (x + 1 < img.w).then(|| i + 1),
                (i >= img.w).then(|| i - img.w),
                (i + img.w < coverage.len()).then(|| i + img.w),
            ]
            .into_iter()
            .flatten()
            {
                if coverage[j] != 0 && !seen[j] && delta(j) <= tolerance {
                    seen[j] = true;
                    component.push(j as u32);
                }
            }
        }
        if component.len() >= 32 && exact * 100 >= component.len() * 85 {
            for &i in &component {
                coverage[i as usize] = 0;
            }
        }
    }
}
