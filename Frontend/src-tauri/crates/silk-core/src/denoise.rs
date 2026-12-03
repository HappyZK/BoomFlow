//! Conservative colour-noise reduction BEFORE thresholding. It never erodes a
//! mask or filters components by area. Alpha and high-contrast details remain.
use crate::raster::ImageData;
use std::borrow::Cow;

/// 平涂标识的类别边界必须有原图颜色支持。细节增强可能把近背景色
/// 接到字边，也可能把同色填充中的微小色差挖成孔；只修正这些弱证据。
/// 调用方限定自动平涂分支；透明图、硬二色图和人物细节不走此清理。
pub fn flat_colour_consistency(image: &ImageData, data: &mut [u8]) {
    if image.has_alpha() || crate::raster::is_hard_bilevel(image) {
        return;
    }
    let Some(background) = crate::coverage::background(image) else {
        return;
    };
    let (w, h) = (image.w, image.h);
    let before = data.to_vec();
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let i = y * w + x;
            let colour = &image.rgba[i * 4..][..3];
            if before[i] != 0 {
                if !(0..3).all(|k| colour[k].abs_diff(background[k]) <= 32) {
                    continue;
                }
                let support = (y.saturating_sub(2)..=(y + 2).min(h - 1))
                    .flat_map(|yy| {
                        (x.saturating_sub(2)..=(x + 2).min(w - 1)).map(move |xx| yy * w + xx)
                    })
                    .filter(|&j| {
                        before[j] == 0
                            && (0..3).all(|k| image.rgba[j * 4 + k].abs_diff(background[k]) <= 32)
                    })
                    .count();
                if support >= 3 {
                    data[i] = 0;
                }
            } else {
                if (0..3).all(|k| colour[k].abs_diff(background[k]) <= 32) {
                    continue;
                }
                let mut support = 0;
                for yy in y - 1..=y + 1 {
                    for xx in x - 1..=x + 1 {
                        let j = yy * w + xx;
                        if j != i
                            && before[j] != 0
                            && (0..3).all(|k| colour[k].abs_diff(image.rgba[j * 4 + k]) <= 48)
                        {
                            support += 1;
                        }
                    }
                }
                if support >= 7 {
                    data[i] = 1;
                }
            }
        }
    }
}

/// 调色板抖色的各通道只有少量离散值。仅此类多色量化源使用小邻域
/// 保边平均恢复连续明暗；透明边界与大色差不参与，普通照片/二维码不走此分支。
fn quantized_palette(image: &ImageData) -> bool {
    let mut levels = [[false; 256]; 3];
    let mut colours = std::collections::HashSet::<[u8; 3]>::new();
    for p in image.rgba.chunks_exact(4).filter(|p| p[3] != 0) {
        for c in 0..3 {
            levels[c][p[c] as usize] = true;
        }
        colours.insert([p[0], p[1], p[2]]);
        if colours.len() > 512 {
            return false;
        }
    }
    colours.len() >= 32
        && levels
            .iter()
            .all(|v| (4..=12).contains(&v.iter().filter(|&&v| v).count()))
}

pub fn palette_noise(image: &ImageData) -> Cow<'_, ImageData> {
    if !quantized_palette(image) {
        return Cow::Borrowed(image);
    }
    let mut result = image.clone();
    for y in 0..image.h {
        for x in 0..image.w {
            let i = (y * image.w + x) * 4;
            let p = &image.rgba[i..][..4];
            if p[3] == 0 {
                continue;
            }
            let mut sum = [0u32; 3];
            let mut weight = 0u32;
            for yy in y.saturating_sub(1)..=(y + 1).min(image.h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(image.w - 1) {
                    let q = &image.rgba[(yy * image.w + xx) * 4..][..4];
                    if p[3].abs_diff(q[3]) > 8 || (0..3).any(|c| p[c].abs_diff(q[c]) > 80) {
                        continue;
                    }
                    let spatial = if x == xx && y == yy {
                        4
                    } else if x == xx || y == yy {
                        2
                    } else {
                        1
                    };
                    for c in 0..3 {
                        sum[c] += u32::from(q[c]) * spatial;
                    }
                    weight += spatial;
                }
            }
            for c in 0..3 {
                result.rgba[i + c] = ((sum[c] + weight / 2) / weight) as u8;
            }
        }
    }
    Cow::Owned(result)
}

/// 两侧都有同向颜色变化，说明像素更可能属于细线而非孤立噪点。
fn line_support(image: &ImageData, i: usize, median: [u8; 3]) -> bool {
    let (x, y) = (i % image.w, i / image.w);
    if x == 0 || y == 0 || x + 1 == image.w || y + 1 == image.h {
        return false;
    }
    let channel = (0..3)
        .max_by_key(|&k| image.rgba[i * 4 + k].abs_diff(median[k]))
        .unwrap();
    let delta = i32::from(image.rgba[i * 4 + channel]) - i32::from(median[channel]);
    if delta.abs() < 2 {
        return false;
    }
    let sign = delta.signum();
    let minimum = (delta.abs() / 8).max(2);
    [1, image.w, image.w - 1, image.w + 1]
        .into_iter()
        .any(|offset| {
            [i - offset, i + offset].into_iter().all(|j| {
                image.rgba[j * 4 + 3].abs_diff(image.rgba[i * 4 + 3]) <= 8
                    && (i32::from(image.rgba[j * 4 + channel]) - i32::from(median[channel])) * sign
                        >= minimum
            })
        })
}
pub fn colour_noise(image: &ImageData) -> Cow<'_, ImageData> {
    let mut result = Cow::Borrowed(image);
    let (w, h) = (image.w, image.h);
    if w < 3 || h < 3 {
        return result;
    }
    for y in 1..h - 1 {
        for x in 1..w - 1 {
            let p = (y * w + x) * 4;
            if image.rgba[p + 3] == 0 {
                continue;
            }
            let mut values = [[0u8; 8]; 3];
            let mut n = 0;
            for dy in y - 1..=y + 1 {
                for dx in x - 1..=x + 1 {
                    if dx == x && dy == y {
                        continue;
                    }
                    let q = (dy * w + dx) * 4;
                    if image.rgba[q + 3].abs_diff(image.rgba[p + 3]) > 8 {
                        continue;
                    }
                    for k in 0..3 {
                        values[k][n] = image.rgba[q + k]
                    }
                    n += 1;
                }
            }
            if n < 6 {
                continue;
            }
            for v in &mut values {
                v[..n].sort_unstable()
            }
            let median = values.map(|v| v[n / 2]);
            let delta = (0..3)
                .map(|k| image.rgba[p + k].abs_diff(median[k]))
                .max()
                .unwrap();
            if !(2..=40).contains(&delta) {
                continue;
            }
            let mut support = 0;
            for dy in y - 1..=y + 1 {
                for dx in x - 1..=x + 1 {
                    if dx == x && dy == y {
                        continue;
                    }
                    let q = (dy * w + dx) * 4;
                    if image.rgba[q + 3].abs_diff(image.rgba[p + 3]) <= 8
                        && (0..3).all(|k| image.rgba[q + k].abs_diff(median[k]) <= 12)
                    {
                        support += 1
                    }
                }
            }
            if support >= 6 && !line_support(image, y * w + x, median) {
                result.to_mut().rgba[p..p + 3].copy_from_slice(&median)
            }
        }
    }
    result
}
/// Resolve weak classification impulses in either polarity using the original
/// colours. A genuine dot/counter has contrasting source evidence and survives.
/// No majority filter is applied to strong edges, alpha boundaries or bilevel art.
pub fn mask_impulses(image: &ImageData, data: &mut [u8]) {
    if crate::raster::is_hard_bilevel(image) || image.w < 3 || image.h < 3 {
        return;
    }
    let (w, h) = (image.w, image.h);
    let mut changes = Vec::new();
    for _ in 0..2 {
        changes.clear();
        for y in 1..h - 1 {
            for x in 1..w - 1 {
                let i = y * w + x;
                let opposite = 1 - data[i];
                let p = &image.rgba[i * 4..][..4];
                let mut values = [[0u8; 8]; 3];
                let mut n = 0;
                for yy in y - 1..=y + 1 {
                    for xx in x - 1..=x + 1 {
                        let j = yy * w + xx;
                        if j == i || data[j] != opposite || p[3].abs_diff(image.rgba[j * 4 + 3]) > 8
                        {
                            continue;
                        }
                        for k in 0..3 {
                            values[k][n] = image.rgba[j * 4 + k];
                        }
                        n += 1;
                    }
                }
                if n < 5 {
                    continue;
                }
                for v in &mut values {
                    v[..n].sort_unstable();
                }
                let median = values.map(|v| v[n / 2]);
                if (0..3).any(|k| p[k].abs_diff(median[k]) > 64) {
                    continue;
                }
                let mut support = 0;
                for yy in y - 1..=y + 1 {
                    for xx in x - 1..=x + 1 {
                        let j = yy * w + xx;
                        if j != i
                            && data[j] == opposite
                            && (0..3).all(|k| image.rgba[j * 4 + k].abs_diff(median[k]) <= 24)
                        {
                            support += 1;
                        }
                    }
                }
                // 五个邻点一致时只清理非常浅的压缩尾巴；高对比细线和小点仍保留。
                let weak = (0..3).all(|k| p[k].abs_diff(median[k]) <= 32);
                if (support >= 6 || (support >= 5 && weak)) && !line_support(image, i, median) {
                    changes.push(i);
                }
            }
        }
        if changes.is_empty() {
            break;
        }
        for &i in &changes {
            // 逐点复核，避免一批各自安全的删除共同截断斜线或细小留白。
            if !splits_local_line(data, w, i) {
                data[i] = 1 - data[i];
            }
        }
    }
}

/// 原像素连接了两段互不相连的同色邻点时，不允许将它当成脉冲删掉。
/// 沿八邻域检查斜线；孤立噪点没有待保护的两段，仍可由颜色证据清理。
fn splits_local_line(data: &[u8], w: usize, i: usize) -> bool {
    let positions = [
        (-1isize, -1isize),
        (0, -1),
        (1, -1),
        (-1, 0),
        (1, 0),
        (-1, 1),
        (0, 1),
        (1, 1),
    ];
    let mut remaining = 0u8;
    for (k, &(dx, dy)) in positions.iter().enumerate() {
        if data[(i as isize + dy * w as isize + dx) as usize] == data[i] {
            remaining |= 1 << k;
        }
    }
    if remaining == 0 {
        return false;
    }
    let mut frontier = 1u8 << remaining.trailing_zeros();
    remaining &= !frontier;
    while frontier != 0 {
        let k = frontier.trailing_zeros() as usize;
        frontier &= !(1 << k);
        let (x, y) = positions[k];
        for (n, &(xx, yy)) in positions.iter().enumerate() {
            let bit = 1 << n;
            if remaining & bit != 0 && (x - xx).abs() <= 1 && (y - yy).abs() <= 1 {
                remaining &= !bit;
                frontier |= bit;
            }
        }
    }
    remaining != 0
}
/// Optional fringe cleanup for colour/compressed sources. Keep binary pixel
/// art、相连细线及有真实对比的小元素。极弱背景碎片还需原图颜色与局部背景双重证据。
pub fn fringe(image: &ImageData, data: &mut [u8], max_area: usize) {
    fringe_pass(image, data, max_area);
    data.iter_mut().for_each(|v| *v = 1 - *v);
    fringe_pass(image, data, max_area);
    data.iter_mut().for_each(|v| *v = 1 - *v);
}
fn fringe_pass(image: &ImageData, data: &mut [u8], max_area: usize) {
    let mut colours = Vec::new();
    for c in image.rgba.chunks_exact(4).filter(|c| c[3] > 0) {
        if !colours.contains(&[c[0], c[1], c[2]]) {
            colours.push([c[0], c[1], c[2]]);
            if colours.len() > 2 {
                break;
            }
        }
    }
    if colours.len() <= 2 {
        return;
    }
    // 压缩振铃可能离边界十余像素，不能只清理贴边碎点。透明边界不使用颜色推断。
    let background = if image.has_alpha() {
        None
    } else {
        crate::coverage::background(image)
    };
    let (w, h) = (image.w, image.h);
    let mut q = Vec::<u32>::new();
    for p in 0..data.len() {
        if data[p] != 1 {
            continue;
        }
        q.clear();
        q.push(p as u32);
        data[p] = 5;
        let mut i = 0;
        while i < q.len() {
            let p = q[i] as usize;
            i += 1;
            for n in [
                (p % w > 0).then(|| p - 1),
                (p % w + 1 < w).then(|| p + 1),
                (p >= w).then(|| p - w),
                (p + w < data.len()).then(|| p + w),
            ]
            .into_iter()
            .flatten()
            {
                if data[n] == 1 {
                    data[n] = 5;
                    q.push(n as u32)
                }
            }
        }
        let label = if q.len() >= 64 {
            3
        } else if q.len() <= max_area.saturating_mul(6).min(64) {
            2
        } else {
            4
        };
        for &p in &q {
            data[p as usize] = label
        }
    }
    for p in 0..data.len() {
        if data[p] != 2 {
            continue;
        }
        q.clear();
        q.push(p as u32);
        data[p] = 5;
        let (mut i, mut near) = (0, false);
        while i < q.len() {
            let p = q[i] as usize;
            i += 1;
            let (x, y) = (p % w, p / w);
            for yy in y.saturating_sub(3)..=(y + 3).min(h - 1) {
                for xx in x.saturating_sub(3)..=(x + 3).min(w - 1) {
                    near |= data[yy * w + xx] == 3
                }
            }
            for n in [
                (x > 0).then(|| p - 1),
                (x + 1 < w).then(|| p + 1),
                (y > 0).then(|| p - w),
                (y + 1 < h).then(|| p + w),
            ]
            .into_iter()
            .flatten()
            {
                if data[n] == 2 {
                    data[n] = 5;
                    q.push(n as u32)
                }
            }
        }
        let weak_background = background.is_some_and(|bg| {
            q.iter().all(|&p| {
                let c = &image.rgba[p as usize * 4..][..3];
                (0..3).all(|k| c[k].abs_diff(bg[k]) <= 32)
            })
        });
        let weak_component = (near || weak_background)
            && q.iter().all(|&p| {
                let p = p as usize;
                let (x, y) = (p % w, p / w);
                let c = &image.rgba[p * 4..][..3];
                let mut support = 0;
                for yy in y.saturating_sub(3)..=(y + 3).min(h - 1) {
                    for xx in x.saturating_sub(3)..=(x + 3).min(w - 1) {
                        let j = yy * w + xx;
                        if data[j] == 0
                            && (0..3).all(|k| c[k].abs_diff(image.rgba[j * 4 + k]) <= 48)
                        {
                            support += 1;
                        }
                    }
                }
                support >= 3
            });
        for &p in &q {
            let p = p as usize;
            // Geometry proximity alone cannot distinguish JPEG fringe from a
            // trademark dot. Remove only weak local colour excursions with
            // strong surrounding background evidence; preserve real ink.
            let c = &image.rgba[p * 4..p * 4 + 3];
            let (x, y) = (p % w, p / w);
            let mut weak = 0;
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if data[j] == 0 && (0..3).all(|k| c[k].abs_diff(image.rgba[j * 4 + k]) <= 48) {
                        weak += 1;
                    }
                }
            }
            data[p] = if weak_component || (near && weak >= 5) {
                0
            } else {
                4
            }
        }
    }
    data.iter_mut().for_each(|p| *p = u8::from(*p != 0));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn removes_weak_isolated_noise_without_cutting_a_bent_line_in_either_polarity() {
        let (w, h) = (20, 20);
        for inverted in [false, true] {
            let mut image = ImageData::new(
                [220, 220, 220, 255].repeat(w * h),
                w,
                h,
                "bent strand and noise",
            );
            let mut mask = vec![0; w * h];
            let strand = [(10, 5), (10, 6), (10, 7), (9, 8), (8, 9), (7, 10)];
            for &(x, y) in &strand {
                mask[y * w + x] = 1;
                let value = if y == 5 || y == 10 { 40 } else { 200 };
                image.rgba[(y * w + x) * 4..(y * w + x) * 4 + 3].fill(value);
            }
            mask[15 * w + 15] = 1;
            image.rgba[(15 * w + 15) * 4..(15 * w + 15) * 4 + 3].fill(200);
            if inverted {
                for p in image.rgba.chunks_exact_mut(4) {
                    p[..3].iter_mut().for_each(|v| *v = 255 - *v);
                }
                mask.iter_mut().for_each(|v| *v = 1 - *v);
            }
            mask_impulses(&image, &mut mask);
            let foreground = u8::from(!inverted);
            assert_eq!(
                mask[15 * w + 15],
                1 - foreground,
                "weak isolated noise remains"
            );
            assert!(
                strand.iter().all(|&(x, y)| mask[y * w + x] == foreground),
                "denoising cut the bent strand or its narrow reverse-polarity counter"
            );
        }
    }

    #[test]
    fn suppresses_weak_impulses_without_erasing_strong_dots_alpha_or_thin_lines() {
        let mut image = ImageData::new(
            [245, 245, 245, 255].repeat(20 * 20),
            20,
            20,
            "generated noise",
        );
        for (x, y, c) in [(5, 5, 225), (15, 5, 0)] {
            image.rgba[(y * 20 + x) * 4..(y * 20 + x) * 4 + 3].fill(c)
        }
        for x in 2..18 {
            image.rgba[(12 * 20 + x) * 4..(12 * 20 + x) * 4 + 3].fill(20)
        }
        let filtered = colour_noise(&image);
        assert_eq!(filtered.rgba[(5 * 20 + 5) * 4], 245);
        assert_eq!(filtered.rgba[(5 * 20 + 15) * 4], 0);
        for x in 2..18 {
            assert_eq!(filtered.rgba[(12 * 20 + x) * 4], 20)
        }
        assert!(filtered
            .rgba
            .chunks_exact(4)
            .zip(image.rgba.chunks_exact(4))
            .all(|(a, b)| a[3] == b[3]));
    }
}
