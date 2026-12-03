//! Bounded, colour-sensitive geodesic competition between explicit object seeds.
//! Only used when the user marks an unwanted object touching the chosen one.
use crate::raster::ImageData;
use std::{cmp::Ordering, collections::BinaryHeap};

#[derive(Clone, Copy)]
struct Step {
    cost: f32,
    index: usize,
}
impl PartialEq for Step {
    fn eq(&self, rhs: &Self) -> bool {
        self.cost == rhs.cost && self.index == rhs.index
    }
}
impl Eq for Step {}
impl PartialOrd for Step {
    fn partial_cmp(&self, rhs: &Self) -> Option<Ordering> {
        Some(self.cmp(rhs))
    }
}
impl Ord for Step {
    fn cmp(&self, rhs: &Self) -> Ordering {
        rhs.cost
            .total_cmp(&self.cost)
            .then_with(|| rhs.index.cmp(&self.index))
    }
}

fn distances(
    w: usize,
    h: usize,
    allowed: &[bool],
    colours: &[[f32; 3]],
    seeds: &[bool],
) -> Vec<f32> {
    let mut result = vec![f32::INFINITY; w * h];
    let mut queue = BinaryHeap::new();
    for i in 0..result.len() {
        if allowed[i] && seeds[i] {
            result[i] = 0.;
            queue.push(Step { cost: 0., index: i });
        }
    }
    while let Some(Step { cost, index: i }) = queue.pop() {
        if cost > result[i] {
            continue;
        }
        let (x, y) = (i % w, i / w);
        for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
            for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                let j = yy * w + xx;
                if j == i || !allowed[j] {
                    continue;
                }
                let contrast = (0..3)
                    .map(|c| (colours[i][c] - colours[j][c]).powi(2))
                    .sum::<f32>()
                    .sqrt();
                let next = cost
                    + (if xx != x && yy != y {
                        std::f32::consts::SQRT_2
                    } else {
                        1.
                    }) * (1. + contrast / 8.);
                if next < result[j] {
                    result[j] = next;
                    queue.push(Step {
                        cost: next,
                        index: j,
                    });
                }
            }
        }
    }
    result
}

pub(crate) fn partition(
    image: &ImageData,
    allowed: &[u8],
    keep: &[u8],
    exclude: &[u8],
) -> Result<Vec<u8>, String> {
    let (ow, oh) = (image.w, image.h);
    if keep.iter().zip(exclude).any(|(&a, &b)| a != 0 && b != 0) {
        return Err("主体标记与排除标记重叠，请擦除重叠处后重试".into());
    }
    let scale = (384. / ow.max(oh) as f64).min(1.);
    let (w, h) = (
        (ow as f64 * scale).ceil() as usize,
        (oh as f64 * scale).ceil() as usize,
    );
    let mut inside = vec![false; w * h];
    let mut fg = vec![false; w * h];
    let mut bg = vec![false; w * h];
    let mut sums = vec![[0u64; 4]; w * h];
    for i in 0..allowed.len() {
        if allowed[i] == 0 {
            continue;
        }
        let j = ((i / ow) as f64 * scale) as usize * w + ((i % ow) as f64 * scale) as usize;
        inside[j] = true;
        fg[j] |= keep[i] != 0;
        bg[j] |= exclude[i] != 0;
        for c in 0..3 {
            sums[j][c] += u64::from(image.rgba[i * 4 + c]);
        }
        sums[j][3] += 1;
    }
    let colours: Vec<_> = sums
        .iter()
        .map(|s| [0, 1, 2].map(|c| s[c] as f32 / s[3].max(1) as f32))
        .collect();
    drop(sums);
    let foreground = distances(w, h, &inside, &colours, &fg);
    let background = distances(w, h, &inside, &colours, &bg);
    let foreground_colours: Vec<_> = colours
        .iter()
        .zip(&fg)
        .filter_map(|(&c, &seed)| seed.then_some(c))
        .take(64)
        .collect();
    let background_colours: Vec<_> = colours
        .iter()
        .zip(&bg)
        .filter_map(|(&c, &seed)| seed.then_some(c))
        .take(64)
        .collect();
    let mut evidence = vec![None; 32768];
    let mut result = vec![0; allowed.len()];
    // Interpolate distance differences, rather than nearest labels, so an
    // artificial separation does not acquire coarse-grid stair steps.
    let delta: Vec<_> = foreground
        .iter()
        .zip(&background)
        .map(|(&a, &b)| {
            if !a.is_finite() {
                -1e6
            } else if !b.is_finite() {
                1e6
            } else {
                b - a
            }
        })
        .collect();
    for i in 0..result.len() {
        if allowed[i] == 0 {
            continue;
        }
        let x = (((i % ow) as f64 + 0.5) * scale - 0.5).clamp(0., (w - 1) as f64);
        let y = (((i / ow) as f64 + 0.5) * scale - 0.5).clamp(0., (h - 1) as f64);
        let (x0, y0) = (x.floor() as usize, y.floor() as usize);
        let (x1, y1) = ((x0 + 1).min(w - 1), (y0 + 1).min(h - 1));
        let (fx, fy) = ((x - x0 as f64) as f32, (y - y0 as f64) as f32);
        let value = (delta[y0 * w + x0] * (1. - fx) + delta[y0 * w + x1] * fx) * (1. - fy)
            + (delta[y1 * w + x0] * (1. - fx) + delta[y1 * w + x1] * fx) * fy;
        let rgb = &image.rgba[i * 4..i * 4 + 3];
        let key =
            ((rgb[0] as usize >> 3) << 10) | ((rgb[1] as usize >> 3) << 5) | (rgb[2] as usize >> 3);
        let appearance = *evidence[key].get_or_insert_with(|| {
            let nearest = |palette: &[[f32; 3]]| {
                palette
                    .iter()
                    .map(|c| {
                        (0..3)
                            .map(|k| (f32::from(rgb[k]) - c[k]).powi(2))
                            .sum::<f32>()
                    })
                    .fold(f32::INFINITY, f32::min)
            };
            let (df, db) = (nearest(&foreground_colours), nearest(&background_colours));
            if df < 256. && db > 4096. {
                1
            } else if db < 256. && df > 4096. {
                -1
            } else {
                0
            }
        });
        // Strong exact seed-colour evidence fixes long-distance bias on clean
        // adjacent colour panels. Ambiguous/similar colours keep geodesic shape.
        let belongs = if appearance == 0 {
            value >= 0.
        } else {
            appearance > 0
        };
        result[i] = u8::from(keep[i] != 0 || exclude[i] == 0 && belongs);
    }
    Ok(result)
}
