//! Explicit, reversible user constraints in normalized ORIGINAL image space.
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Stroke {
    pub keep: bool,
    pub radius: f32,
    pub points: Vec<[f32; 2]>,
}
pub fn validate(strokes: &[Stroke]) -> Result<(), String> {
    if strokes.len() > 2048 || strokes.iter().map(|s| s.points.len()).sum::<usize>() > 200000 {
        return Err("修正笔数据过多，请撤销部分笔画".into());
    }
    for s in strokes {
        if !s.radius.is_finite()
            || s.radius <= 0.
            || s.radius > 1.
            || s.points.is_empty()
            || s.points
                .iter()
                .flatten()
                .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
        {
            return Err("修正笔坐标或半径无效".into());
        }
    }
    Ok(())
}
pub fn apply(data: &mut [u8], w: usize, h: usize, strokes: &[Stroke]) {
    for s in strokes {
        let r = f64::from(s.radius) * w.min(h) as f64;
        for i in 0..s.points.len() {
            let a = s.points[i.saturating_sub(1)];
            let b = s.points[i];
            let (ax, ay, bx, by) = (
                f64::from(a[0]) * w as f64,
                f64::from(a[1]) * h as f64,
                f64::from(b[0]) * w as f64,
                f64::from(b[1]) * h as f64,
            );
            let x0 = (ax.min(bx) - r).floor().max(0.) as usize;
            let x1 = ((ax.max(bx) + r).ceil() as usize).min(w);
            let y0 = (ay.min(by) - r).floor().max(0.) as usize;
            let y1 = ((ay.max(by) + r).ceil() as usize).min(h);
            let (dx, dy) = (bx - ax, by - ay);
            let norm = dx * dx + dy * dy;
            for y in y0..y1 {
                for x in x0..x1 {
                    let (px, py) = (x as f64 + 0.5, y as f64 + 0.5);
                    let t = if norm > 0. {
                        ((px - ax) * dx + (py - ay) * dy) / norm
                    } else {
                        0.
                    }
                    .clamp(0., 1.);
                    if (px - ax - t * dx).powi(2) + (py - ay - t * dy).powi(2) <= r * r {
                        data[y * w + x] = u8::from(s.keep)
                    }
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn last_stroke_wins_and_normalized_constraints_scale() {
        for n in [20, 80] {
            let mut mask = vec![0; n * n];
            let strokes = [
                Stroke {
                    keep: true,
                    radius: 0.1,
                    points: vec![[0.2, 0.5], [0.8, 0.5]],
                },
                Stroke {
                    keep: false,
                    radius: 0.05,
                    points: vec![[0.5, 0.5]],
                },
            ];
            validate(&strokes).unwrap();
            apply(&mut mask, n, n, &strokes);
            assert_eq!(mask[n / 2 * n + n / 3], 1);
            assert_eq!(mask[n / 2 * n + n / 2], 0);
        }
    }
}
