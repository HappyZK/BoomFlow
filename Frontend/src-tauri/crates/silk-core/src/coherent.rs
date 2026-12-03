//! 多尺度细节响应与切线方向滤波。背景覆盖、明暗填充和线条证据各自独立。
use crate::raster::{otsu, ImageData};

fn blur(input: &[f32], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    let radius = (sigma * 3.).ceil() as isize;
    let mut kernel: Vec<_> = (-radius..=radius)
        .map(|x| (-0.5 * (x as f32 / sigma).powi(2)).exp())
        .collect();
    let sum: f32 = kernel.iter().sum();
    kernel.iter_mut().for_each(|v| *v /= sum);
    let mut temp = vec![0.; input.len()];
    let mut out = temp.clone();
    for y in 0..h {
        for x in 0..w {
            temp[y * w + x] = kernel
                .iter()
                .enumerate()
                .map(|(k, &v)| {
                    input[y * w
                        + (x as isize + k as isize - radius).clamp(0, w as isize - 1) as usize]
                        * v
                })
                .sum();
        }
    }
    for y in 0..h {
        for x in 0..w {
            out[y * w + x] = kernel
                .iter()
                .enumerate()
                .map(|(k, &v)| {
                    temp[(y as isize + k as isize - radius).clamp(0, h as isize - 1) as usize * w
                        + x]
                        * v
                })
                .sum();
        }
    }
    out
}
fn sample(data: &[f32], w: usize, h: usize, x: f32, y: f32) -> f32 {
    let x = x.clamp(0., w as f32 - 1.);
    let y = y.clamp(0., h as f32 - 1.);
    let a = x as usize;
    let b = y as usize;
    let dx = x - a as f32;
    let dy = y - b as f32;
    let c = (a + 1).min(w - 1);
    let d = (b + 1).min(h - 1);
    (data[b * w + a] * (1. - dx) + data[b * w + c] * dx) * (1. - dy)
        + (data[d * w + a] * (1. - dx) + data[d * w + c] * dx) * dy
}

pub fn render(
    image: &ImageData,
    coverage: &[u8],
    tone_ratio: f32,
    weak: f32,
    strong: f32,
) -> Vec<u8> {
    render_tiled(image, coverage, tone_ratio, weak, strong, 512)
}

/// 只在带重叠边缘的小块上分配浮点滤波缓存，保留原始像素尺寸。
/// 阈值统计与滞后连接仍在全图执行，因此跨块发丝不会断开。
fn render_tiled(
    image: &ImageData,
    coverage: &[u8],
    tone_ratio: f32,
    weak: f32,
    strong: f32,
    tile: usize,
) -> Vec<u8> {
    let (w, h) = (image.w, image.h);
    let mut histogram = [0u64; 256];
    for (p, &inside) in image.rgba.chunks_exact(4).zip(coverage) {
        if inside != 0 {
            let rgb = [0, 1, 2].map(|c| composite(p, c));
            histogram[((299 * u32::from(rgb[0])
                + 587 * u32::from(rgb[1])
                + 114 * u32::from(rgb[2]))
                / 1000) as usize] += 1;
        }
    }
    let split = otsu(&histogram);
    let dark_population = histogram[..=usize::from(split)].iter().sum::<u64>();
    let mut accumulated = 0;
    let darkest = histogram
        .iter()
        .position(|&count| {
            accumulated += count;
            accumulated >= (dark_population / 100).max(1)
        })
        .unwrap_or(0)
        .min(usize::from(split)) as f32;
    // Otsu 在两种均匀颜色之间可能恰好返回深色值；降低填充量时
    // 必须锚定深色簇，不能把整块真实深色连同瞳孔一起删掉。
    let threshold = if tone_ratio <= 0. {
        -1.
    } else {
        darkest + (f32::from(split) - darkest) * tone_ratio
    };
    let mut output = vec![0; w * h];
    let mut state = vec![0; w * h];
    let mut highlights = vec![0u8; w * h];
    const HALO: usize = 14;
    for top in (0..h).step_by(tile) {
        for left in (0..w).step_by(tile) {
            let (x0, y0) = (left.saturating_sub(HALO), top.saturating_sub(HALO));
            let (x1, y1) = ((left + tile + HALO).min(w), (top + tile + HALO).min(h));
            let (tw, th) = (x1 - x0, y1 - y0);
            let mut rgba = Vec::with_capacity(tw * th * 4);
            let mut allowed = Vec::with_capacity(tw * th);
            for y in y0..y1 {
                rgba.extend_from_slice(&image.rgba[(y * w + x0) * 4..(y * w + x1) * 4]);
                allowed.extend_from_slice(&coverage[y * w + x0..y * w + x1]);
            }
            // 低透明度边缘的未关联 RGB 不能当作不透明深色细节。
            // 只改变识别用的小块缓存，原图和独立主体范围均保持原值。
            for p in rgba.chunks_exact_mut(4) {
                let rgb = [0, 1, 2].map(|c| composite(p, c));
                p[..3].copy_from_slice(&rgb);
            }
            let part = ImageData::new(rgba, tw, th, "detail tile");
            let (ink, edges) = render_tile(&part, &allowed, threshold, weak, strong);
            for y in top..(top + tile).min(h) {
                for x in left..(left + tile).min(w) {
                    let i = y * w + x;
                    let j = (y - y0) * tw + x - x0;
                    output[i] = ink[j];
                    state[i] = edges[j] & 15;
                    highlights[i] = u8::from(edges[j] & 16 != 0);
                }
            }
        }
    }
    let mut queue = std::collections::VecDeque::<u32>::new();
    for start in 0..state.len() {
        if state[start] != 2 {
            continue;
        }
        state[start] = 3;
        queue.push_back(start as u32);
        while let Some(i) = queue.pop_front() {
            let i = i as usize;
            output[i] = 1;
            let (x, y) = (i % w, i / w);
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if matches!(state[j], 1 | 2 | 4) {
                        state[j] = 3;
                        queue.push_back(j as u32);
                    }
                }
            }
        }
    }
    // 没有深色端点的浅发丝不能靠强响应播种。只接纳本身连续、
    // 狭长且方向一致的弱线组件；孤立点和宽缓阴影继续丢弃。
    let mut component = Vec::<usize>::new();
    for start in 0..state.len() {
        if !matches!(state[start], 1 | 4) {
            continue;
        }
        component.clear();
        component.push(start);
        let mut supported = usize::from(state[start] == 4);
        state[start] = 5;
        let mut bounds = [w, h, 0, 0];
        let mut cursor = 0;
        while cursor < component.len() {
            let i = component[cursor];
            cursor += 1;
            let (x, y) = (i % w, i / w);
            bounds[0] = bounds[0].min(x);
            bounds[1] = bounds[1].min(y);
            bounds[2] = bounds[2].max(x);
            bounds[3] = bounds[3].max(y);
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if matches!(state[j], 1 | 4) {
                        supported += usize::from(state[j] == 4);
                        state[j] = 5;
                        component.push(j);
                    }
                }
            }
        }
        let span = (bounds[2] - bounds[0] + 1).max(bounds[3] - bounds[1] + 1);
        if span >= 14 && component.len() <= span * 4 && supported * 2 >= span {
            for &i in &component {
                output[i] = 1;
            }
        }
    }
    // 暗发中的长亮线与暗线对称处理。只恢复狭长的双侧亮脊，
    // 不把阴影分界或孤立亮噪点直接变成孔洞。
    for start in 0..highlights.len() {
        if highlights[start] != 1 {
            continue;
        }
        component.clear();
        component.push(start);
        highlights[start] = 2;
        let (mut cursor, mut bounds) = (0, [w, h, 0, 0]);
        while cursor < component.len() {
            let i = component[cursor];
            cursor += 1;
            let (x, y) = (i % w, i / w);
            bounds[0] = bounds[0].min(x);
            bounds[1] = bounds[1].min(y);
            bounds[2] = bounds[2].max(x);
            bounds[3] = bounds[3].max(y);
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if highlights[j] == 1 {
                        highlights[j] = 2;
                        component.push(j);
                    }
                }
            }
        }
        let span = (bounds[2] - bounds[0] + 1).max(bounds[3] - bounds[1] + 1);
        if span >= 14 && component.len() <= span * 4 {
            for &i in &component {
                output[i] = 0;
            }
        }
    }
    output
}

fn composite(pixel: &[u8], channel: usize) -> u8 {
    let alpha = u32::from(pixel[3]);
    ((u32::from(pixel[channel]) * alpha + 255 * (255 - alpha) + 127) / 255) as u8
}

/// 暗部滤波产生的几个像素的小孔必须有足够原图反差。真实亮点、
/// 大孔、透明空隙以及超过25色阶的强对比小细节保持不变。
pub(crate) fn clean_weak_pinholes(image: &ImageData, coverage: &[u8], output: &mut [u8]) {
    // 仅清理真正被油墨包围的低反差暗孔，不依赖明暗填充阈值。
    let (w, h) = (image.w, image.h);
    let lum = |i: usize| {
        let p = &image.rgba[i * 4..];
        (299 * u32::from(p[0]) + 587 * u32::from(p[1]) + 114 * u32::from(p[2])) as f32 / 1000.
    };
    let mut seen = vec![false; output.len()];
    for start in 0..output.len() {
        if seen[start] || coverage[start] == 0 || output[start] != 0 {
            continue;
        }
        let mut points = vec![start];
        let mut index = 0;
        let mut bounds = [w, h, 0, 0];
        let (mut valid, mut inner, mut border, mut count) = (true, 0f32, 0f32, 0usize);
        while index < points.len() {
            let i = points[index];
            index += 1;
            let (x, y) = (i % w, i / w);
            bounds[0] = bounds[0].min(x);
            bounds[1] = bounds[1].min(y);
            bounds[2] = bounds[2].max(x);
            bounds[3] = bounds[3].max(y);
            if x == 0 || y == 0 || x + 1 == w || y + 1 == h {
                valid = false;
                break;
            }
            if image.rgba[i * 4..i * 4 + 3].iter().any(|&v| v >= 140) {
                valid = false;
                break;
            }
            inner = inner.max(lum(i));
            for j in [i - 1, i + 1, i - w, i + w] {
                if coverage[j] == 0 {
                    valid = false;
                    break;
                }
                if output[j] != 0 {
                    border += lum(j);
                    count += 1;
                } else if !points.contains(&j) {
                    if points.len() == 16 {
                        valid = false;
                        break;
                    }
                    points.push(j);
                }
            }
            if !valid {
                break;
            }
        }
        let compact = bounds[2] - bounds[0] < 5 && bounds[3] - bounds[1] < 5;
        // 较大的孔仅在紧凑、低反差时清理，长亮线不能按面积当成噪点。
        let contrast_limit = if points.len() <= 5 { 25. } else { 18. };
        if valid
            && count > 0
            && (points.len() <= 5 || compact)
            && inner - border / (count as f32) < contrast_limit
        {
            for i in points {
                output[i] = 1;
                seen[i] = true;
            }
        } else {
            seen[start] = true;
        }
    }
}

fn render_tile(
    image: &ImageData,
    coverage: &[u8],
    threshold: f32,
    weak: f32,
    strong: f32,
) -> (Vec<u8>, Vec<u8>) {
    let (w, h) = (image.w, image.h);
    let gray: Vec<_> = image
        .rgba
        .chunks_exact(4)
        .zip(coverage)
        .map(|(p, &a)| {
            let v = (299 * u32::from(p[0]) + 587 * u32::from(p[1]) + 114 * u32::from(p[2])) / 1000;
            if a != 0 {
                v as f32
            } else {
                255.
            }
        })
        .collect();
    let fine = blur(&gray, w, h, 0.65);
    let broad = blur(&gray, w, h, 1.6);
    let context = blur(&gray, w, h, 3.2);
    let response: Vec<_> = broad.iter().zip(&fine).map(|(a, b)| a - b).collect();
    let mut tensor = vec![[0f32; 3]; gray.len()];
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let i = y * w + x;
            let dx = broad[i + 1] - broad[i - 1];
            let dy = broad[i + w] - broad[i - w];
            tensor[i] = [dx * dx, dx * dy, dy * dy];
        }
    }
    let mut flow = vec![0.; gray.len()];
    let mut coherence = vec![0.; gray.len()];
    let mut narrow_ridge = vec![false; gray.len()];
    let mut bright_narrow = vec![false; gray.len()];
    let mut outline_shadow = vec![false; gray.len()];
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if coverage[i] == 0 {
                continue;
            }
            let mut t = [0.; 3];
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    for k in 0..3 {
                        t[k] += tensor[yy * w + xx][k];
                    }
                }
            }
            let angle = 0.5 * (2. * t[1]).atan2(t[0] - t[2]);
            coherence[i] =
                ((t[0] - t[2]).powi(2) + 4. * t[1] * t[1]).sqrt() / (t[0] + t[2]).max(1e-6);
            let (nx, ny) = (angle.cos(), angle.sin());
            // 彩色填充紧邻真实黑描边时，低反差的平行暗脊常来自颜料/压缩晕边。
            // 只约束弱彩色响应；强线、无彩色发丝及远离黑描边的色界保持。
            let colour = &image.rgba[i * 4..i * 4 + 3];
            if colour.iter().max().unwrap() - colour.iter().min().unwrap() > 60 {
                outline_shadow[i] = [-6., -5., -4., 4., 5., 6.].into_iter().any(|r| {
                    let xx = (x as f32 + nx * r).round().clamp(0., w as f32 - 1.) as usize;
                    let yy = (y as f32 + ny * r).round().clamp(0., h as f32 - 1.) as usize;
                    let j = yy * w + xx;
                    coverage[j] != 0
                        && gray[j] + 32. < gray[i]
                        && image.rgba[j * 4..j * 4 + 3].iter().all(|&v| v < 72)
                });
            }
            // 窄线在法线两侧都更亮；单调阴影只有一侧变亮，不能凭
            // 连通长度把它升级为原图不存在的发丝。
            narrow_ridge[i] = fine[i] + weak
                < sample(&fine, w, h, x as f32 + nx * 2.5, y as f32 + ny * 2.5)
                && fine[i] + weak < sample(&fine, w, h, x as f32 - nx * 2.5, y as f32 - ny * 2.5);
            let highlight_weak = weak * (0.5 + gray[i] / 120.).clamp(0.5, 1.);
            bright_narrow[i] = fine[i] - highlight_weak * 0.8
                > sample(&fine, w, h, x as f32 + nx * 2.5, y as f32 + ny * 2.5)
                && fine[i] - highlight_weak * 0.8
                    > sample(&fine, w, h, x as f32 - nx * 2.5, y as f32 - ny * 2.5);
            let (dx, dy) = (-ny, nx);
            let mut sum = response[i] * 4.;
            let mut count = 4.;
            for step in [-2., -1., 1., 2.] {
                let xx = x as f32 + dx * step;
                let yy = y as f32 + dy * step;
                let j = (yy.round() as isize).clamp(0, h as isize - 1) as usize * w
                    + (xx.round() as isize).clamp(0, w as isize - 1) as usize;
                if coverage[j] != 0 {
                    let weight = if step.abs() == 1. { 2. } else { 1. };
                    sum += sample(&response, w, h, xx, yy) * weight;
                    count += weight;
                }
            }
            flow[i] = sum / count;
        }
    }
    let mut output = vec![0; gray.len()];
    let mut state = vec![0; gray.len()];
    for i in 0..gray.len() {
        if coverage[i] == 0 {
            continue;
        }
        // 保持连续暗部，但允许有原图证据的明亮脊线成为孔洞，防止虹膜填实。
        let p = &image.rgba[i * 4..i * 4 + 3];
        let neutral = p.iter().max().unwrap() - p.iter().min().unwrap() <= 20;
        let bright_ridge = (context[i] - gray[i] < -strong
            && (flow[i] < -strong
                || ((flow[i] < -weak || context[i] - broad[i] < -weak)
                    && coherence[i] > 0.65
                    && neutral)))
            || (gray[i] <= threshold
                && neutral
                && coherence[i] > 0.8
                && context[i] - gray[i] < -weak
                && flow[i] < -weak);
        output[i] = u8::from(gray[i] <= threshold && !bright_ridge);
        let coherent_weak =
            coherence[i] > 0.8 && context[i] - gray[i] > weak * 1.2 && flow[i] >= weak * 0.6;
        if flow[i] >= weak || coherent_weak {
            if outline_shadow[i] && flow[i] < strong * 2. {
                continue;
            }
            state[i] =
                if narrow_ridge[i] && coherence[i] > 0.85 && context[i] - gray[i] > weak * 1.5 {
                    4
                } else {
                    1
                };
            if flow[i] >= strong || output[i] != 0 {
                state[i] = 2;
            }
        }
    }
    // 亮度相近的不同颜色也能形成真实结构，使用对手色梯度补充单色响应。
    colour_edges(image, coverage, &broad, &mut state, weak / 2.6);
    for i in 0..gray.len() {
        let weak = weak * (0.5 + gray[i] / 120.).clamp(0.5, 1.);
        if coverage[i] != 0
            && gray[i] <= threshold
            && coherence[i] > 0.8
            && bright_narrow[i]
            && flow[i] < -weak * 0.6
            && context[i] - gray[i] < -weak * 1.2
        {
            state[i] |= 16;
        }
    }
    (output, state)
}

/// 颜色向量的结构张量给出最大变化方向；沿法线抑制非极大值，
/// 只补充亮度响应不足的色彩边界，避免把整块彩色阴影涂成油墨。
fn colour_edges(image: &ImageData, coverage: &[u8], gray: &[f32], state: &mut [u8], scale: f32) {
    let (w, h) = (image.w, image.h);
    let channel = |k: usize| {
        image
            .rgba
            .chunks_exact(4)
            .zip(coverage)
            .map(|(p, &a)| {
                if a == 0 {
                    0.
                } else if k == 0 {
                    p[0] as f32 - p[1] as f32
                } else {
                    (p[0] as f32 + p[1] as f32) * 0.5 - p[2] as f32
                }
            })
            .collect::<Vec<_>>()
    };
    let a = blur(&channel(0), w, h, 1.);
    let b = blur(&channel(1), w, h, 1.);
    let mut magnitude = vec![0.; w * h];
    let mut normal = vec![[0.; 2]; w * h];
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let i = y * w + x;
            if [i, i - 1, i + 1, i - w, i + w]
                .iter()
                .any(|&j| coverage[j] == 0)
            {
                continue;
            }
            let (ax, ay, bx, by) = (
                (a[i + 1] - a[i - 1]) * 0.5,
                (a[i + w] - a[i - w]) * 0.5,
                (b[i + 1] - b[i - 1]) * 0.5,
                (b[i + w] - b[i - w]) * 0.5,
            );
            let (xx, xy, yy) = (ax * ax + bx * bx, ax * ay + bx * by, ay * ay + by * by);
            let angle = 0.5 * (2. * xy).atan2(xx - yy);
            let m = ((xx + yy + ((xx - yy).powi(2) + 4. * xy * xy).sqrt()) * 0.5).sqrt();
            let luminance = (gray[i + 1] - gray[i - 1]).hypot(gray[i + w] - gray[i - w]) * 0.5;
            if luminance * 3. < m {
                magnitude[i] = m;
                normal[i] = [angle.cos(), angle.sin()];
            }
        }
    }
    for y in 1..h.saturating_sub(1) {
        for x in 1..w.saturating_sub(1) {
            let i = y * w + x;
            let m = magnitude[i];
            if m < 10. * scale {
                continue;
            }
            let [dx, dy] = normal[i];
            if m >= sample(&magnitude, w, h, x as f32 - dx, y as f32 - dy)
                && m > sample(&magnitude, w, h, x as f32 + dx, y as f32 + dy)
            {
                state[i] = state[i].max(if m >= 20. * scale { 2 } else { 1 });
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn low_contrast_dark_pores_are_removed_while_highlights_and_long_hair_gaps_remain() {
        let (w, h) = (60, 40);
        let mut image = ImageData::new([25, 25, 25, 255].repeat(w * h), w, h, "dark pores");
        let mut ink = vec![1; w * h];
        for y in 8..11 {
            for x in 8..11 {
                ink[y * w + x] = 0;
                image.rgba[(y * w + x) * 4..(y * w + x) * 4 + 3].fill(38);
            }
        }
        for y in 8..11 {
            for x in 28..31 {
                ink[y * w + x] = 0;
                image.rgba[(y * w + x) * 4..(y * w + x) * 4 + 3].fill(220);
            }
        }
        for x in 8..24 {
            ink[28 * w + x] = 0;
            image.rgba[(28 * w + x) * 4..(28 * w + x) * 4 + 3].fill(38);
        }
        clean_weak_pinholes(&image, &vec![1; w * h], &mut ink);
        assert!(
            (8..11).all(|y| (8..11).all(|x| ink[y * w + x] == 1)),
            "low contrast pore remains"
        );
        assert_eq!(ink[9 * w + 29], 0, "real bright highlight was filled");
        assert!(
            (8..24).all(|x| ink[28 * w + x] == 0),
            "long hair highlight was filled"
        );
    }
    #[test]
    fn overlapping_tiles_match_whole_image_without_seams() {
        let (w, h) = (170, 151);
        let mut rgba = Vec::new();
        for y in 0..h {
            for x in 0..w {
                let v = ((x * 7 + y * 3) % 256) as u8;
                rgba.extend_from_slice(&[v, 255 - v, v / 2, 255]);
            }
        }
        let image = ImageData::new(rgba, w, h, "tile seam");
        let coverage = vec![1; w * h];
        let whole = render_tiled(&image, &coverage, 1., 2.6, 5.8, 512);
        let tiled = render_tiled(&image, &coverage, 1., 2.6, 5.8, 47);
        assert!(whole == tiled, "tile boundaries changed recognition");
    }
}
