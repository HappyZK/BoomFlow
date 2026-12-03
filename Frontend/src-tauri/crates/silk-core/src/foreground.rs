//! Interactive iterative GMM/graph-cut foreground. No weights or semantic claims.
//! Coarse labels guide an ORIGINAL-pixel colour refinement; user strokes are
//! hard constraints, never a request to paint the whole foreground solid.
use crate::{
    correction::{self, Stroke},
    raster::ImageData,
};
use std::collections::VecDeque;
#[derive(Clone)]
pub(crate) struct Edge {
    to: usize,
    rev: usize,
    cap: f32,
}
pub(crate) fn add(g: &mut [Vec<Edge>], a: usize, b: usize, c: f32) {
    let (ar, br) = (g[a].len(), g[b].len());
    g[a].push(Edge {
        to: b,
        rev: br,
        cap: c,
    });
    g[b].push(Edge {
        to: a,
        rev: ar,
        cap: 0.,
    });
}
pub(crate) fn cut(g: &mut [Vec<Edge>], s: usize, t: usize) -> Vec<bool> {
    loop {
        let mut level = vec![-1; g.len()];
        level[s] = 0;
        let mut q = VecDeque::from([s]);
        while let Some(u) = q.pop_front() {
            for e in &g[u] {
                if e.cap > 1e-5 && level[e.to] < 0 {
                    level[e.to] = level[u] + 1;
                    q.push_back(e.to)
                }
            }
        }
        if level[t] < 0 {
            return level.iter().map(|&v| v >= 0).collect();
        }
        let mut cursor = vec![0; g.len()];
        let mut path: Vec<(usize, usize)> = Vec::new();
        let mut u = s;
        loop {
            if u == t {
                let flow = path
                    .iter()
                    .map(|&(p, e)| g[p][e].cap)
                    .fold(f32::INFINITY, f32::min);
                for &(p, e) in &path {
                    let (v, r) = (g[p][e].to, g[p][e].rev);
                    g[p][e].cap -= flow;
                    g[v][r].cap += flow;
                }
                path.clear();
                u = s;
                continue;
            }
            while cursor[u] < g[u].len() {
                let e = &g[u][cursor[u]];
                if e.cap > 1e-5 && level[e.to] == level[u] + 1 {
                    break;
                }
                cursor[u] += 1;
            }
            if cursor[u] == g[u].len() {
                level[u] = -1;
                if let Some((p, _)) = path.pop() {
                    u = p;
                    cursor[u] += 1;
                } else {
                    break;
                }
            } else {
                let e = cursor[u];
                path.push((u, e));
                u = g[u][e].to;
            }
        }
    }
}
fn lab(rgb: [u8; 3]) -> [f32; 3] {
    let linear = |c: u8| {
        let v = f32::from(c) / 255.;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    let [r, g, b] = rgb.map(linear);
    let f = |v: f32| {
        if v > 0.008856 {
            v.cbrt()
        } else {
            7.787 * v + 16. / 116.
        }
    };
    let (x, y, z) = (
        f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047),
        f(0.2126729 * r + 0.7151522 * g + 0.072175 * b),
        f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883),
    );
    [116. * y - 16., 500. * (x - y), 200. * (y - z)]
}
fn dist(a: [f32; 3], b: [f32; 3]) -> f32 {
    (0..3).map(|i| (a[i] - b[i]).powi(2)).sum()
}
fn palette(colors: impl Iterator<Item = [u8; 3]>) -> Vec<[f32; 3]> {
    let mut bins = vec![(0u32, [0u64; 3]); 4096];
    for c in colors {
        let i = ((c[0] as usize >> 4) << 8) | ((c[1] as usize >> 4) << 4) | (c[2] as usize >> 4);
        bins[i].0 += 1;
        for k in 0..3 {
            bins[i].1[k] += u64::from(c[k]);
        }
    }
    bins.sort_unstable_by_key(|b| std::cmp::Reverse(b.0));
    bins.iter()
        .filter(|b| b.0 > 0)
        .take(32)
        .map(|(n, c)| lab(c.map(|v| (v / u64::from(*n)) as u8)))
        .collect()
}
fn nearest(c: [f32; 3], p: &[[f32; 3]]) -> f32 {
    p.iter().map(|&b| dist(c, b)).fold(10000., f32::min)
}
pub fn seeded(image: &ImageData, seeds: &[Stroke]) -> Result<Vec<u8>, String> {
    correction::validate(seeds)?;
    if !seeds.iter().any(|s| s.keep) {
        return Err("复杂背景：请先用主体笔标记要保留的对象，可用背景笔排除背景".into());
    }
    let n = image.w * image.h;
    let mut marks = vec![2u8; n];
    correction::apply(&mut marks, image.w, image.h, seeds);
    from_marks(image, &marks)
}

/// Original-resolution labels: 0 background, 1 foreground, 2 undecided.
pub fn from_marks(image: &ImageData, marks: &[u8]) -> Result<Vec<u8>, String> {
    let n = image.w * image.h;
    if marks.len() != n || marks.iter().any(|&v| v > 2) {
        return Err("主体标记尺寸无效".into());
    }
    let color = |p: usize| {
        let c = &image.rgba[p * 4..p * 4 + 3];
        [c[0], c[1], c[2]]
    };
    let fg = palette((0..n).filter(|&i| marks[i] == 1).map(color));
    let bg = palette(
        (0..n)
            .filter(|&i| {
                marks[i] == 0
                    || (marks[i] == 2
                        && (i % image.w == 0
                            || i % image.w + 1 == image.w
                            || i < image.w
                            || i >= n - image.w))
            })
            .map(color),
    );
    if fg.is_empty() || bg.is_empty() {
        return Err("请补充主体与背景标记".into());
    }
    let scale = (128. / image.w.max(image.h) as f64).min(1.);
    let w = (image.w as f64 * scale).round().max(1.) as usize;
    let h = (image.h as f64 * scale).round().max(1.) as usize;
    let colors: Vec<_> = (0..w * h)
        .map(|i| {
            let x = ((i % w) as f64 / scale) as usize;
            let y = ((i / w) as f64 / scale) as usize;
            lab(color(y.min(image.h - 1) * image.w + x.min(image.w - 1)))
        })
        .collect();
    let mut coarse_marks = vec![2u8; w * h];
    // Preserve even narrow source-pixel strokes when reducing the graph.
    for (i, &mark) in marks.iter().enumerate() {
        if mark == 2 {
            continue;
        }
        let x = ((i % image.w) as f64 * scale) as usize;
        let y = ((i / image.w) as f64 * scale) as usize;
        let slot = &mut coarse_marks[y.min(h - 1) * w + x.min(w - 1)];
        if *slot == 2 || mark == 1 {
            *slot = mark;
        }
    }
    let (s, t) = (w * h, w * h + 1);
    let mut graph = vec![Vec::new(); w * h + 2];
    for i in 0..w * h {
        let (df, db) = (nearest(colors[i], &fg), nearest(colors[i], &bg));
        let sum = (df + db + 1.).max(1.);
        let (mut cf, mut cb) = (df / sum * 6., db / sum * 6.);
        if coarse_marks[i] == 1 {
            cf = 0.;
            cb = 100000.
        } else if coarse_marks[i] == 0 {
            cf = 100000.;
            cb = 0.;
        }
        add(&mut graph, s, i, cb);
        add(&mut graph, i, t, cf);
        for j in [
            (i % w + 1 < w).then(|| i + 1),
            (i / w + 1 < h).then(|| i + w),
        ]
        .into_iter()
        .flatten()
        {
            let weight = 0.1 + 2. * (-dist(colors[i], colors[j]) / 150.).exp();
            add(&mut graph, i, j, weight);
            add(&mut graph, j, i, weight);
        }
    }
    let labels = cut(&mut graph, s, t)[..w * h].to_vec();
    drop(graph);
    let refined = crate::grabcut::refine(&colors, w, h, &coarse_marks, labels.clone());
    let labels = refined.as_ref().map(|(l, _, _)| l).unwrap_or(&labels);
    drop(coarse_marks);
    // Cache colour evidence in a bounded 32^3 table instead of doing Lab,
    // covariance inversion and 32 palette comparisons at every source pixel.
    let mut evidence = vec![None; 32768];
    // Original-resolution colour evidence is evaluated everywhere, not just
    // upscaled nearest labels. This recovers thin colour-supported parts.
    let mut mask = vec![0; n];
    for i in 0..n {
        if image.rgba[i * 4 + 3] == 0 {
            continue;
        }
        if marks[i] != 2 {
            mask[i] = marks[i];
            continue;
        }
        let rgb = color(i);
        let key =
            ((rgb[0] as usize >> 3) << 10) | ((rgb[1] as usize >> 3) << 5) | (rgb[2] as usize >> 3);
        let (df, db, odds) = *evidence[key].get_or_insert_with(|| {
            let c = lab(rgb);
            (
                nearest(c, &fg),
                nearest(c, &bg),
                refined
                    .as_ref()
                    .map(|(_, f, b)| b.cost(c) - f.cost(c))
                    .unwrap_or(0.),
            )
        });
        let x = ((i % image.w) as f64 * scale) as usize;
        let y = ((i / image.w) as f64 * scale) as usize;
        let coarse = labels[y.min(h - 1) * w + x.min(w - 1)];
        mask[i] = u8::from(if df.min(db) < 36. && (df - db).abs() > 36. {
            df < db
        } else if odds.abs() > 3. {
            odds > 0.
        } else {
            coarse
        });
    }
    Ok(mask)
}

/// Uniform-border/alpha inputs stay on the lightweight path. This is a
/// confidence test for background colour, not a semantic person detector.
pub fn is_complex(image: &ImageData) -> bool {
    if image.has_alpha() {
        return false;
    }
    let (w, h) = (image.w, image.h);
    let mut bins = [0u32; 4096];
    let mut n = 0;
    for p in crate::raster::border_pixels(w, h) {
        let c = &image.rgba[p * 4..];
        bins[((c[0] as usize >> 4) << 8) | ((c[1] as usize >> 4) << 4) | (c[2] as usize >> 4)] += 1;
        n += 1;
    }
    let id = bins.iter().enumerate().max_by_key(|(_, n)| *n).unwrap().0;
    let center = [
        ((id >> 8) * 16 + 8) as i32,
        (((id >> 4) & 15) * 16 + 8) as i32,
        ((id & 15) * 16 + 8) as i32,
    ];
    let similar: usize = bins
        .iter()
        .enumerate()
        .filter(|(i, _)| {
            let c = [
                ((i >> 8) * 16 + 8) as i32,
                (((i >> 4) & 15) * 16 + 8) as i32,
                ((i & 15) * 16 + 8) as i32,
            ];
            (0..3).all(|k| (center[k] - c[k]).abs() <= 32)
        })
        .map(|(_, n)| *n as usize)
        .sum();
    similar * 100 < n * 75
}

/// Colour surprise proposes sparse foreground seeds on a spatial grid. The
/// user can replace this candidate with explicit marks; no weights are loaded.
pub fn automatic(image: &ImageData, seeds: &[Stroke]) -> Result<Vec<u8>, String> {
    if seeds.iter().any(|s| s.keep) {
        return seeded(image, seeds);
    }
    let (w, h) = (image.w, image.h);
    let border = palette(
        (0..w)
            .chain((0..w).map(|x| (h - 1) * w + x))
            .chain((0..h).flat_map(|y| [y * w, y * w + w - 1]))
            .map(|p| {
                let c = &image.rgba[p * 4..];
                [c[0], c[1], c[2]]
            }),
    );
    let mut proposed = Vec::new();
    for gy in 0..4 {
        for gx in 0..3 {
            let x0 = w * (15 + gx * 23) / 100;
            let x1 = (w * (15 + (gx + 1) * 23) / 100).min(w);
            let y0 = h * (5 + gy * 23) / 100;
            let y1 = (h * (5 + (gy + 1) * 23) / 100).min(h);
            let mut best = None;
            let mut score = 100.;
            for y in (y0..y1).step_by((h / 160).max(1)) {
                for x in (x0..x1).step_by((w / 160).max(1)) {
                    let p = (y * w + x) * 4;
                    let c = &image.rgba[p..p + 3];
                    let d = nearest(lab([c[0], c[1], c[2]]), &border);
                    if d > score {
                        score = d;
                        best = Some([(x as f32 + 0.5) / w as f32, (y as f32 + 0.5) / h as f32])
                    }
                }
            }
            if let Some(p) = best {
                proposed.push(Stroke {
                    keep: true,
                    radius: 0.51 / w.min(h) as f32,
                    points: vec![p],
                })
            }
        }
    }
    if proposed.is_empty() {
        return Err("背景与主体颜色接近，请用主体笔标记需要的部分".into());
    }
    proposed.extend_from_slice(seeds);
    seeded(image, &proposed)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn seeded_multicolour_background_preserves_two_subjects_and_thin_branch() {
        let (w, h) = (100, 80);
        let mut rgba = vec![255; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let c = if (x / 9 + y / 9) % 2 == 0 {
                    [70, 145, 205]
                } else {
                    [100, 175, 220]
                };
                rgba[(y * w + x) * 4..(y * w + x) * 4 + 3].copy_from_slice(&c)
            }
        }
        for (x0, y0, x1, y1) in [(20, 20, 40, 60), (65, 25, 80, 55), (40, 40, 60, 41)] {
            for y in y0..y1 {
                for x in x0..x1 {
                    rgba[(y * w + x) * 4..(y * w + x) * 4 + 3].copy_from_slice(&[210, 70, 50])
                }
            }
        }
        let image = ImageData::new(rgba, w, h, "generated texture");
        let seeds = [
            Stroke {
                keep: true,
                radius: 0.03,
                points: vec![[0.3, 0.4], [0.72, 0.4]],
            },
            Stroke {
                keep: false,
                radius: 0.04,
                points: vec![[0.05, 0.05]],
            },
        ];
        let mask = seeded(&image, &seeds).unwrap();
        assert_eq!(mask[35 * w + 30], 1);
        assert_eq!(mask[40 * w + 50], 1);
        assert_eq!(mask[35 * w + 70], 1);
        assert_eq!(mask[5 * w + 5], 0);
        assert!(seeded(&image, &[]).is_err());
    }
}
