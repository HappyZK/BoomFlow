//! Optional subpixel contours. Pixel-exact tracing remains the default for QR
//! codes. Marching squares uses original colours to interpolate edge positions;
//! four-connected foreground resolves saddle cells without joining objects.
use crate::{
    geom::Pt,
    raster::{ImageData, Mask},
};

pub fn trace(img: &ImageData, mask: &Mask) -> Result<Vec<Vec<Pt>>, String> {
    let (w, h) = (mask.w as i32, mask.h as i32);
    let at = |x: i32, y: i32| {
        x >= 0 && y >= 0 && x < w && y < h && mask.data[y as usize * mask.w + x as usize] == 1
    };
    let colour = |x: i32, y: i32| {
        let p = &img.rgba[(y as usize * img.w + x as usize) * 4..][..4];
        [0, 1, 2].map(|c| {
            (f64::from(p[c]) * f64::from(p[3]) + 255.0 * (255.0 - f64::from(p[3]))) / 255.0
        })
    };
    let distance = |a: [f64; 3], b: [f64; 3]| (0..3).map(|c| (a[c] - b[c]).powi(2)).sum::<f64>();
    let crossing = |a: (i32, i32), b: (i32, i32)| {
        let mut t = 0.5;
        if a.0 >= 0 && a.1 >= 0 && a.0 < w && a.1 < h && b.0 >= 0 && b.1 >= 0 && b.0 < w && b.1 < h
        {
            let ca = colour(a.0, a.1);
            let cb = colour(b.0, b.1);
            // Local endpoints estimate full foreground/background colours,
            // including coloured and inverted logos, instead of gray-only Otsu.
            let full = |p: (i32, i32), opposite: [f64; 3]| {
                let mut best = colour(p.0, p.1);
                let mut score = distance(best, opposite);
                for y in (p.1 - 2).max(0)..=(p.1 + 2).min(h - 1) {
                    for x in (p.0 - 2).max(0)..=(p.0 + 2).min(w - 1) {
                        if at(x, y) == at(p.0, p.1) {
                            let c = colour(x, y);
                            let d = distance(c, opposite);
                            if d > score {
                                best = c;
                                score = d
                            }
                        }
                    }
                }
                best
            };
            let fa = full(a, cb);
            let fb = full(b, ca);
            let denom = distance(fa, fb);
            if denom > 64.0 {
                let project = |c: [f64; 3]| {
                    (0..3)
                        .map(|k| (c[k] - fb[k]) * (fa[k] - fb[k]))
                        .sum::<f64>()
                        / denom
                };
                let va = project(ca).clamp(0.50001, 1.0);
                let vb = project(cb).clamp(0.0, 0.49999);
                t = ((va - 0.5) / (va - vb)).clamp(0.01, 0.99);
            }
        }
        Pt::new(
            f64::from(a.0) + 0.5 + f64::from(b.0 - a.0) * t,
            f64::from(a.1) + 0.5 + f64::from(b.1 - a.1) * t,
        )
    };
    // Crossings shared by adjacent cells need only two scanline caches, not a
    // hash entry and heap-allocated neighbor vector for every boundary point.
    let missing = u32::MAX;
    let mut top = vec![missing; (w + 2) as usize];
    let mut bottom = top.clone();
    let mut points = Vec::new();
    let mut neighbours: Vec<[u32; 2]> = Vec::new();
    for y in -1..h {
        bottom.fill(missing);
        let mut left = missing;
        for x in -1..w {
            let bits = u8::from(at(x, y))
                | u8::from(at(x + 1, y)) << 1
                | u8::from(at(x + 1, y + 1)) << 2
                | u8::from(at(x, y + 1)) << 3;
            if bits == 0 || bits == 15 {
                left = missing;
                continue;
            }
            let column = (x + 1) as usize;
            let mut ids = [top[column], missing, bottom[column], left];
            let pairs = [
                ((x, y), (x + 1, y)),
                ((x + 1, y), (x + 1, y + 1)),
                ((x, y + 1), (x + 1, y + 1)),
                ((x, y), (x, y + 1)),
            ];
            let crossed: Vec<_> = (0..4)
                .filter(|&i| at(pairs[i].0 .0, pairs[i].0 .1) != at(pairs[i].1 .0, pairs[i].1 .1))
                .collect();
            let segments = if crossed.len() == 2 {
                vec![(crossed[0], crossed[1])]
            } else if bits == 5 {
                vec![(0, 3), (1, 2)]
            } else {
                vec![(0, 1), (2, 3)]
            };
            for (e, f) in segments {
                let mut index = [0; 2];
                for (slot, edge) in [e, f].into_iter().enumerate() {
                    if ids[edge] == missing {
                        let i = points.len() as u32;
                        points.push(crossing(pairs[edge].0, pairs[edge].1));
                        neighbours.push([missing; 2]);
                        ids[edge] = i;
                    }
                    index[slot] = ids[edge] as usize;
                }
                for (a, b) in [(index[0], index[1]), (index[1], index[0])] {
                    let slot = if neighbours[a][0] == missing { 0 } else { 1 };
                    if neighbours[a][slot] != missing {
                        return Err("亚像素边界分叉".into());
                    }
                    neighbours[a][slot] = b as u32;
                }
                if points.len() > 1_000_000 {
                    return Err("亚像素轮廓超过100万顶点，请减少图片复杂度".into());
                }
            }
            top[column] = ids[0];
            bottom[column] = ids[2];
            left = ids[1];
        }
        std::mem::swap(&mut top, &mut bottom);
    }
    let mut visited = vec![false; points.len()];
    let mut rings = Vec::new();
    for start in 0..points.len() {
        if visited[start] {
            continue;
        }
        let mut ring = Vec::new();
        let mut previous = usize::MAX;
        let mut current = start;
        loop {
            if neighbours[current].contains(&missing) || visited[current] {
                return Err("亚像素轮廓未闭合".into());
            }
            visited[current] = true;
            ring.push(points[current]);
            let next = if neighbours[current][0] as usize != previous {
                neighbours[current][0]
            } else {
                neighbours[current][1]
            };
            previous = current;
            current = next as usize;
            if current == start {
                break;
            }
        }
        if ring.len() >= 3 {
            rings.push(ring)
        }
    }
    Ok(rings)
}
