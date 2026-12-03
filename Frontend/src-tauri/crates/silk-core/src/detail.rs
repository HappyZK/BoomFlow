//! Interior structure is independent of coverage. Stable flat marks retain
//! solid regions; shaded components use foreground-only local illumination.
use crate::raster::{otsu, ImageData, MaskOptions};

/// A pale part still needs a visible contour in monochrome artwork. Tonal
/// ridges cannot recover this edge: their outside samples intentionally ignore
/// backdrop colours. Keep the independent coverage boundary inside the subject.
/// A source-image cut is not an observed object contour. Only neighbours
/// inside the image can establish a boundary; never outline the canvas itself.
pub(crate) fn keep_subject_boundary(image: &ImageData, coverage: &[u8], ink: &mut [u8]) {
    let (w, h) = (image.w, image.h);
    let background = boundary_backdrop(image, coverage);
    // Match the existing 1024-pixel detail scale. An inward band avoids growing
    // the subject or consuming a transparent gap/hole between fine strands.
    let radius = w.max(h).div_ceil(1024).clamp(1, 4);
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if coverage[i] == 0 || ink[i] != 0 {
                continue;
            }
            // A semantic mask can include a plain backdrop wedge next to a
            // cropped figure. Never invent an outline where the source still
            // matches a reliably observed border background. Existing tonal
            // ink is left alone; pale skin/products distinct from it survive.
            if background.is_some_and(|bg| {
                (0..3).all(|c| image.rgba[i * 4 + c].abs_diff(bg[c]) <= 6)
            }) {
                continue;
            }
            let edge = (1..=radius).any(|d| {
                (x >= d && coverage[i - d] == 0)
                    || (x + d < w && coverage[i + d] == 0)
                    || (y >= d && coverage[i - d * w] == 0)
                    || (y + d < h && coverage[i + d * w] == 0)
            });
            if edge {
                ink[i] = 1;
            }
        }
    }
}

/// Refine the border colour with independently uncovered pixels. Averaging
/// every similar border pixel would mix a clipped, nearly-white object into
/// its backdrop and incorrectly suppress a genuine low-contrast outline.
fn boundary_backdrop(image: &ImageData, coverage: &[u8]) -> Option<[u8; 3]> {
    let estimate = crate::coverage::background(image)?;
    let mut channels: [Vec<u8>; 3] = std::array::from_fn(|_| Vec::new());
    let mut border_count = 0;
    for i in crate::raster::border_pixels(image.w, image.h) {
        border_count += 1;
        let p = &image.rgba[i * 4..];
        if coverage[i] == 0 && (0..3).all(|c| p[c].abs_diff(estimate[c]) <= 16) {
            for c in 0..3 { channels[c].push(p[c]); }
        }
    }
    let samples = channels[0].len();
    if samples * 5 < border_count || samples == 0 { return None; }
    let colour = std::array::from_fn(|c| {
        channels[c].sort_unstable();
        channels[c][samples / 2]
    });
    let supported = crate::raster::border_pixels(image.w, image.h).filter(|&i| {
        coverage[i] == 0 && (0..3).all(|c| image.rgba[i * 4 + c].abs_diff(colour[c]) <= 6)
    }).count();
    (supported * 4 >= samples * 3).then_some(colour)
}

#[cfg(test)]
mod boundary_tests {
    use super::*;

    #[test]
    fn supplementary_contours_reject_leaked_backdrops_independently_of_colour() {
        for background in [[252, 252, 252], [8, 8, 8], [36, 110, 190], [180, 55, 85], [52, 165, 75]] {
            let (w, h) = (96, 80);
            let mut image = ImageData::new([background[0], background[1], background[2], 255].repeat(w * h), w, h, "synthetic object");
            let mut coverage = vec![0; w * h];
            for y in 10..h {
                for x in 30..66 {
                    let i = y * w + x;
                    coverage[i] = 1;
                    for c in 0..3 { image.rgba[i * 4 + c] = background[c] ^ 128; }
                }
            }
            // The same segmentation error on light, dark and coloured backdrops.
            for y in 60..h { coverage[y * w..y * w + 20].fill(1); }
            let mut ink = vec![0; w * h];
            ink[70 * w] = 1; // Existing image-derived ink is never rewritten.
            keep_subject_boundary(&image, &coverage, &mut ink);
            assert_eq!(ink[65 * w], 0, "leaked canvas edge on {background:?}");
            assert_eq!(ink[(h - 1) * w + 10], 0, "leaked clipped edge on {background:?}");
            assert_eq!(ink[70 * w], 1, "existing ink changed");
            assert_eq!(ink[65 * w + 65], 1, "true object contour removed");
            assert_eq!(ink[(h - 1) * w + 45], 0, "canvas cut must not become an invented line");
        }
    }
}

/// 默认连续调图片的细节表达；主体范围和内部明暗分别处理。
pub fn coherent(
    image: &ImageData,
    coverage: &[u8],
    tone_ratio: f32,
    weak: f32,
    strong: f32,
) -> Vec<u8> {
    // Work at a consistent line-detail scale for high-resolution continuous
    // images. This suppresses cloth grain and sensor texture before tracing,
    // while original RGBA remains available for subpixel contour refinement.
    // Flat marks and exact binary art never reach this path.
    let longest = image.w.max(image.h);
    if longest <= 1024 {
        return crate::coherent::render(image, coverage, tone_ratio, weak, strong);
    }
    let scale = 1024. / longest as f64;
    let w = (image.w as f64 * scale).round().max(1.) as u32;
    let h = (image.h as f64 * scale).round().max(1.) as u32;
    let rgba = image::RgbaImage::from_raw(image.w as u32, image.h as u32, image.rgba.clone()).unwrap();
    let rgba = image::imageops::resize(&rgba, w, h, image::imageops::FilterType::Lanczos3);
    let alpha = image::GrayImage::from_raw(image.w as u32, image.h as u32, coverage.iter().map(|&v| v * 255).collect()).unwrap();
    let alpha = image::imageops::resize(&alpha, w, h, image::imageops::FilterType::Triangle);
    let allowed: Vec<_> = alpha.as_raw().iter().map(|&v| u8::from(v >= 128)).collect();
    let small = ImageData::new(rgba.into_raw(), w as usize, h as usize, "continuous detail scale");
    let ink = crate::coherent::render(&small, &allowed, tone_ratio, weak, strong);
    let ink = image::GrayImage::from_raw(w, h, ink.into_iter().map(|v| v * 255).collect()).unwrap();
    image::imageops::resize(&ink, image.w as u32, image.h as u32, image::imageops::FilterType::Triangle)
        .into_raw().into_iter().zip(coverage).map(|(v, &inside)| u8::from(v >= 128 && inside != 0)).collect()
}

/// 少量平涂颜色才走图标色块分离；渐变与无彩色阴影交给灰度表达。
/// 判断只使用可见像素，不读取文件名或图像类别。
pub fn flat_artwork(image: &ImageData, coverage: &[u8]) -> bool {
    if crate::raster::is_hard_bilevel(image) {
        return true;
    }
    let mut bins = [0usize; 4096];
    let (mut count, mut chromatic) = (0, 0);
    for (p, &inside) in image.rgba.chunks_exact(4).zip(coverage) {
        if inside == 0 {
            continue;
        }
        let hi = *p[..3].iter().max().unwrap();
        let lo = *p[..3].iter().min().unwrap();
        chromatic += usize::from(hi - lo > 32);
        bins[((p[0] as usize >> 4) << 8) | ((p[1] as usize >> 4) << 4) | (p[2] as usize >> 4)] += 1;
        count += 1;
    }
    if chromatic * 100 < count.max(1) * 15 {
        return false;
    }
    let mut palette = Vec::<[i32; 3]>::new();
    let mut order: Vec<_> = (0..4096).filter(|&i| bins[i] > 0).collect();
    order.sort_unstable_by_key(|&i| std::cmp::Reverse(bins[i]));
    let mut supported = 0;
    for i in order {
        let rgb = [
            ((i >> 8) * 16 + 8) as i32,
            (((i >> 4) & 15) * 16 + 8) as i32,
            ((i & 15) * 16 + 8) as i32,
        ];
        if palette
            .iter()
            .any(|p| (0..3).all(|k| (p[k] - rgb[k]).abs() <= 24))
        {
            supported += bins[i];
        } else if palette.len() < 8 {
            palette.push(rgb);
            supported += bins[i];
        }
    }
    supported * 100 >= count.max(1) * 92
}

/// 独立的单色小标识、透明白色元素不应由人物的灰度阈值决定。
pub fn keep_uniform_parts(image: &ImageData, coverage: &[u8], reference: &[u8], ink: &mut [u8], opt: &MaskOptions) {
    let mut seen = vec![false; coverage.len()];
    let mut queue = Vec::<usize>::new();
    for start in 0..coverage.len() {
        if coverage[start] == 0 || seen[start] {
            continue;
        }
        queue.clear();
        queue.push(start);
        seen[start] = true;
        let mut low = [255u8; 3];
        let mut high = [0u8; 3];
        let mut alpha_max = 0u8;
        let mut alpha_min = 255u8;
        let mut index = 0;
        while index < queue.len() {
            let p = queue[index];
            index += 1;
            alpha_max = alpha_max.max(image.rgba[p * 4 + 3]);
            alpha_min = alpha_min.min(image.rgba[p * 4 + 3]);
            for k in 0..3 {
                low[k] = low[k].min(image.rgba[p * 4 + k]);
                high[k] = high[k].max(image.rgba[p * 4 + k]);
            }
            let x = p % image.w;
            for j in [
                (x > 0).then(|| p - 1),
                (x + 1 < image.w).then(|| p + 1),
                (p >= image.w).then(|| p - image.w),
                (p + image.w < coverage.len()).then(|| p + image.w),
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
        // 去噪只抑制透明度渐变的微弱边缘碎片；均匀半透明元素仍是有效内容。
        if (!opt.denoise || alpha_max >= 128 || (alpha_min == alpha_max && queue.len() >= opt.min_area_px.max(1)))
            && (0..3).all(|k| high[k] - low[k] <= 24)
            && queue.iter().all(|&p| reference[p] != 0)
        {
            for &p in &queue {
                ink[p] = reference[p];
            }
        }
    }
}

/// 覆盖范围内的 Otsu + Sauvola 转换。滚动累计的额外内存为 O(width)，
/// 不执行全图开闭运算，以免吞掉睫毛、小点及真实孔洞。
pub fn render(image: &ImageData, coverage: &[u8], opt: &MaskOptions) -> Vec<u8> {
    let (w, h) = (image.w, image.h);
    let mut hist = [0u64; 256];
    for (p, &visible) in image.rgba.chunks_exact(4).zip(coverage) {
        if visible != 0 {
            hist[lum(p) as usize] += 1;
        }
    }
    let global = if opt.threshold == 0 {
        otsu(&hist)
    } else {
        opt.threshold
    } as f64;
    let lines = opt.structure_mode == crate::recognition::StructureMode::Lines;
    let r = (w.min(h) / 40).clamp(3, 24);
    let k = 0.35 - f64::from(opt.detail_strength.min(100)) * 0.0025;
    let mut sums = vec![[0u64; 3]; w];
    let update = |y: usize, add: bool, sums: &mut [[u64; 3]]| {
        for (x, column) in sums.iter_mut().enumerate() {
            let i = y * w + x;
            if coverage[i] == 0 {
                continue;
            }
            let v = u64::from(lum(&image.rgba[i * 4..i * 4 + 4]));
            for (c, delta) in column.iter_mut().zip([v, v * v, 1]) {
                if add {
                    *c += delta;
                } else {
                    *c -= delta;
                }
            }
        }
    };
    let mut result = vec![0; w * h];
    let (mut top, mut bottom) = (0, 0);
    for y in 0..h {
        while bottom < (y + r + 1).min(h) {
            update(bottom, true, &mut sums);
            bottom += 1;
        }
        while top < y.saturating_sub(r) {
            update(top, false, &mut sums);
            top += 1;
        }
        let mut window = [0u64; 3];
        let (mut left, mut right) = (0, 0);
        for x in 0..w {
            while right < (x + r + 1).min(w) {
                for (v, delta) in window.iter_mut().zip(sums[right]) {
                    *v += delta;
                }
                right += 1;
            }
            while left < x.saturating_sub(r) {
                for (v, delta) in window.iter_mut().zip(sums[left]) {
                    *v -= delta;
                }
                left += 1;
            }
            let i = y * w + x;
            if coverage[i] == 0 {
                continue;
            }
            let count = window[2].max(1) as f64;
            let mean = window[0] as f64 / count;
            let deviation = (window[1] as f64 / count - mean * mean).max(0.).sqrt();
            let local = mean * (1. + k * (deviation / 128. - 1.));
            let v = lum(&image.rgba[i * 4..i * 4 + 4]) as f64;
            let boundary = [
                (x > 0).then(|| i - 1),
                (x + 1 < w).then(|| i + 1),
                (y > 0).then(|| i - w),
                (y + 1 < h).then(|| i + w),
            ]
            .into_iter()
            .flatten()
            .any(|j| coverage[j] == 0);
            // 明暗保住完整阴影；线稿只留局部特征。画布四边不自动加框。
            result[i] = u8::from(
                boundary
                    || if opt.threshold != 0 {
                        v <= global
                    } else if lines {
                        v < local
                    } else {
                        v <= global || v < local
                    },
            );
        }
    }
    if opt.threshold == 0
        && !crate::raster::is_hard_bilevel(image)
        && crate::coverage::estimated_tolerance(image, 0) == 0
    {
        connect_weak_lines(image, coverage, &mut result, opt.detail_strength);
    }
    result
}

/// 暗线必须有原图两侧的亮色支持；仅连接强响应相邻的弱响应，绝不跨空白补线。
fn connect_weak_lines(image: &ImageData, coverage: &[u8], ink: &mut [u8], strength: u8) {
    let (w, h) = (image.w, image.h);
    let mut response = vec![0u8; ink.len()];
    let mut queue = std::collections::VecDeque::<usize>::new();
    let weak = 4 + (100 - strength.min(100)) / 25;
    let strong = weak + 17;
    for y in 3..h.saturating_sub(3) {
        for x in 3..w.saturating_sub(3) {
            let i = y * w + x;
            if coverage[i] == 0 {
                continue;
            }
            let mut ridge = 0;
            for (dx, dy) in [(1isize, 0isize), (0, 1), (1, 1), (1, -1)] {
                for radius in 1..=2 {
                    let offset = dy * radius * w as isize + dx * radius;
                    let tangent = dx * w as isize - dy;
                    let mut supported = i32::MAX;
                    // 连续三点都有横向暗线证据，避免把孤立斑点当成新发丝。
                    for step in -1..=1 {
                        let center = (i as isize + tangent * step) as usize;
                        let a = (center as isize - offset) as usize;
                        let b = (center as isize + offset) as usize;
                        if coverage[center] == 0 || coverage[a] == 0 || coverage[b] == 0 {
                            supported = 0;
                            break;
                        }
                        let v = lum(&image.rgba[center * 4..][..4]) as i32;
                        let side = (lum(&image.rgba[a * 4..][..4]) as i32)
                            .min(lum(&image.rgba[b * 4..][..4]) as i32);
                        supported = supported.min(side - v);
                    }
                    ridge = ridge.max(supported);
                }
            }
            if ridge >= weak as i32 {
                response[i] = 1;
                if ridge >= strong as i32 || ink[i] != 0 {
                    response[i] = 2;
                    queue.push_back(i);
                }
            }
        }
    }
    while let Some(i) = queue.pop_front() {
        ink[i] = 1;
        let x = i % w;
        let y = i / w;
        for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
            for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                let j = yy * w + xx;
                if response[j] == 1 {
                    response[j] = 2;
                    queue.push_back(j);
                }
            }
        }
    }
}

fn lum(p: &[u8]) -> u32 {
    (299 * u32::from(p[0]) + 587 * u32::from(p[1]) + 114 * u32::from(p[2])) / 1000
}
pub fn structure(image: &ImageData, data: &mut [u8], strength: u8) {
    let (w, h) = (image.w, image.h);
    let neighbors = |p: usize| {
        let (x, y) = (p % w, p / w);
        [
            (x > 0).then(|| p - 1),
            (x + 1 < w).then(|| p + 1),
            (y > 0).then(|| p - w),
            (y + 1 < h).then(|| p + w),
        ]
    };
    let mut queue = Vec::<u32>::new();
    let mut thresholds = [0u8; 256];
    let mut has_details = false;
    for start in 0..data.len() {
        if data[start] != 1 {
            continue;
        }
        queue.clear();
        queue.push(start as u32);
        data[start] = 255;
        let mut cursor = 0;
        let mut bins = [0u32; 4096];
        let mut hist = [0u64; 256];
        while cursor < queue.len() {
            let p = queue[cursor] as usize;
            cursor += 1;
            let c = &image.rgba[p * 4..p * 4 + 4];
            bins[((c[0] as usize >> 4) << 8)
                | ((c[1] as usize >> 4) << 4)
                | (c[2] as usize >> 4)] += 1;
            hist[lum(c) as usize] += 1;
            for q in neighbors(p).into_iter().flatten() {
                if data[q] == 1 {
                    data[q] = 255;
                    queue.push(q as u32);
                }
            }
        }
        let dominant = bins.iter().enumerate().max_by_key(|(_, n)| *n).unwrap().0;
        let colour = [
            ((dominant >> 8) * 16 + 8) as i32,
            (((dominant >> 4) & 15) * 16 + 8) as i32,
            ((dominant & 15) * 16 + 8) as i32,
        ];
        let stable = queue
            .iter()
            .filter(|&&p| {
                (0..3).all(|k| (i32::from(image.rgba[p as usize * 4 + k]) - colour[k]).abs() < 32)
            })
            .count()
            * 100
            >= queue.len() * 55;
        let lo = hist.iter().position(|&v| v != 0).unwrap_or(0);
        let hi = hist.iter().rposition(|&v| v != 0).unwrap_or(0);
        let shaded = queue.len() >= 64 && !stable && hi.saturating_sub(lo) >= 32;
        let label = if shaded {
            has_details = true;
            let threshold = otsu(&hist).clamp(2, 253);
            thresholds[threshold as usize] = threshold;
            threshold
        } else {
            254
        };
        for &p in &queue {
            data[p as usize] = label;
        }
    }
    if !has_details {
        data.iter_mut().for_each(|p| *p = u8::from(*p != 0));
        return;
    }
    // A dark feature on a light subject against a dark background may have
    // been a threshold counter. Only recover enclosed non-background colour
    // inside a shaded component; exact background/transparent holes stay clear.
    let background = &image.rgba[..3];
    let mut seen = vec![false; data.len()];
    for start in 0..data.len() {
        if data[start] != 0 || seen[start] {
            continue;
        }
        queue.clear();
        queue.push(start as u32);
        seen[start] = true;
        let (mut cursor, mut exterior, mut label) = (0, false, 0);
        while cursor < queue.len() {
            let p = queue[cursor] as usize;
            cursor += 1;
            let (x, y) = (p % w, p / w);
            exterior |= x == 0 || y == 0 || x + 1 == w || y + 1 == h;
            for q in neighbors(p).into_iter().flatten() {
                if data[q] == 0 && !seen[q] {
                    seen[q] = true;
                    queue.push(q as u32);
                } else if (2..254).contains(&data[q]) {
                    label = data[q];
                }
            }
        }
        if !exterior && label != 0 {
            for &p in &queue {
                let p = p as usize;
                let c = &image.rgba[p * 4..p * 4 + 4];
                if c[3] > 0
                    && lum(c) <= u32::from(thresholds[label as usize]).min(96)
                    && (0..3).any(|k| c[k].abs_diff(background[k]) > 2)
                {
                    data[p] = label;
                }
            }
        }
    }
    drop(queue);
    drop(seen);
    let coverage = data.to_vec();
    let radius = (w.min(h) / 50).clamp(3, 24);
    let mut columns = vec![0u32; w];
    let mut counts = vec![0u32; w];
    let update = |row: usize, add: bool, columns: &mut [u32], counts: &mut [u32]| {
        for x in 0..w {
            let p = row * w + x;
            if coverage[p] == 0 {
                continue;
            }
            let v = lum(&image.rgba[p * 4..p * 4 + 4]);
            if add {
                columns[x] += v;
                counts[x] += 1;
            } else {
                columns[x] -= v;
                counts[x] -= 1;
            }
        }
    };
    for row in 0..radius.min(h) {
        update(row, true, &mut columns, &mut counts);
    }
    for y in 0..h {
        if y + radius < h {
            update(y + radius, true, &mut columns, &mut counts);
        }
        if y > radius {
            update(y - radius - 1, false, &mut columns, &mut counts);
        }
        let (mut sum, mut count) = (0u32, 0u32);
        for x in 0..radius.min(w) {
            sum += columns[x];
            count += counts[x];
        }
        for x in 0..w {
            if x + radius < w {
                sum += columns[x + radius];
                count += counts[x + radius];
            }
            if x > radius {
                sum -= columns[x - radius - 1];
                count -= counts[x - radius - 1];
            }
            let p = y * w + x;
            let label = coverage[p];
            if label == 0 || label == 254 {
                data[p] = u8::from(label != 0);
                continue;
            }
            let v = lum(&image.rgba[p * 4..p * 4 + 4]);
            let mean = sum / count.max(1);
            let global = u32::from(thresholds[label as usize]);
            let contrast = 2 + (100 - u32::from(strength.min(100))) / 10;
            let boundary = neighbors(p).into_iter().flatten().any(|q| coverage[q] == 0)
                || (x >= 2 && coverage[p - 2] == 0)
                || (x + 2 < w && coverage[p + 2] == 0)
                || (y >= 2 && coverage[p - 2 * w] == 0)
                || (y + 2 < h && coverage[p + 2 * w] == 0)
                || x == 0
                || y == 0
                || x + 1 == w
                || y + 1 == h;
            let color_edge = neighbors(p).into_iter().flatten().any(|q| {
                if coverage[q] == 0 {
                    return false;
                }
                let a = &image.rgba[p * 4..p * 4 + 3];
                let b = &image.rgba[q * 4..q * 4 + 3];
                let delta = (0..3).map(|c| a[c].abs_diff(b[c])).max().unwrap();
                delta > 30 + (100 - strength.min(100)) / 2 && v <= lum(b)
            });
            data[p] = u8::from(
                boundary || v < global.min(72) || v <= global || v + contrast < mean || color_edge,
            );
        }
    }
}
