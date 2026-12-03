//! 内存内贝塞尔拟合：不写中间 SVG，不滤除小元素；候选必须通过原图覆盖与拓扑校验。
use crate::{geom::Pt, raster::Mask};
use visioncortex::{ColorImage, CompoundPathElement};

fn cubic(p: [Pt; 4], out: &mut Vec<Pt>, depth: u8) {
    // 控制点到弦的距离约束整条曲线；回折曲线也不会因端点相近而被误认为直线。
    if depth >= 18
        || (crate::curve::distance(p[1], p[0], p[3]) <= 0.1
            && crate::curve::distance(p[2], p[0], p[3]) <= 0.1)
    {
        out.push(p[3]);
        return;
    }
    let mid = |a: Pt, b: Pt| Pt::new((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
    let (a, b, c) = (mid(p[0], p[1]), mid(p[1], p[2]), mid(p[2], p[3]));
    let (d, e) = (mid(a, b), mid(b, c));
    let f = mid(d, e);
    cubic([p[0], a, d, f], out, depth + 1);
    cubic([f, e, c, p[3]], out, depth + 1);
}

pub fn candidate(mask: &Mask) -> Result<Vec<Vec<Pt>>, String> {
    let pixels = mask
        .data
        .iter()
        .flat_map(|&p| {
            let c = if p == 1 { 0 } else { 255 };
            [c, c, c, 255]
        })
        .collect();
    let config = vtracer::Config {
        color_mode: vtracer::ColorMode::Binary,
        filter_speckle: 0,
        corner_threshold: 80,
        length_threshold: 4.,
        splice_threshold: 50,
        ..Default::default()
    };
    let svg = vtracer::convert(
        ColorImage {
            pixels,
            width: mask.w,
            height: mask.h,
        },
        config,
    )?;
    let mut rings = Vec::new();
    let mut total = 0;
    for path in svg.paths {
        for element in path.path.paths {
            let mut ring = Vec::new();
            match element {
                CompoundPathElement::Spline(spline) => {
                    if let Some(p) = spline.points.first() {
                        ring.push(Pt::new(p.x, p.y));
                    }
                    for curve in spline.points.windows(4).step_by(3) {
                        cubic(
                            [0, 1, 2, 3].map(|i| Pt::new(curve[i].x, curve[i].y)),
                            &mut ring,
                            0,
                        );
                    }
                }
                CompoundPathElement::PathI32(p) => {
                    ring.extend(p.path.iter().map(|p| Pt::new(p.x as f64, p.y as f64)))
                }
                CompoundPathElement::PathF64(p) => {
                    ring.extend(p.path.iter().map(|p| Pt::new(p.x, p.y)))
                }
            }
            ring = crate::geom::compact_ring(&ring);
            total += ring.len();
            if total > 250_000 {
                return Err("曲线候选超过资源预算".into());
            }
            if ring.len() >= 3 {
                rings.push(ring);
            }
        }
    }
    Ok(rings)
}

/// 二值图标走精确路径；简单直边不重复拟合，
/// 超大图也跳过额外拟合，避免为没有实测改善的样本重复分配内存。
pub fn refine(image: &crate::raster::ImageData, original: &[Vec<Pt>], mask: &Mask) -> Vec<Vec<Pt>> {
    let vertices = original.iter().map(Vec::len).sum::<usize>();
    if crate::raster::is_hard_bilevel(image)
        || mask.w * mask.h > 2_000_000
        || original.len() > 2_048
        || !(1_000..=100_000).contains(&vertices)
    {
        return original.to_vec();
    }
    let local: Vec<_> = original.iter().map(|r| smooth_local(r)).collect();
    let smooth = crate::preservation::refine_curves(original, local, mask);
    if smooth != original || vertices < 20_000 {
        return smooth;
    }
    match candidate(mask) {
        Ok(candidate) => crate::preservation::refine_curves(original, candidate, mask),
        Err(_) => original.to_vec(),
    }
}

/// 按弧长而非顶点序号取样，避免像素台阶采样疏密改变权重。
/// 长边支持的尖角、细线端点锁定；其余点最多移动 0.6 原图像素。
fn smooth_local(ring: &[Pt]) -> Vec<Pt> {
    if ring.len() < 12 || crate::geom::ring_area(ring).abs() <= 16. {
        return ring.to_vec();
    }
    let n = ring.len();
    let mut lengths = vec![0.];
    for i in 0..n {
        lengths.push(lengths[i] + ring[i].dist(ring[(i + 1) % n]));
    }
    let perimeter = lengths[n];
    if perimeter < 12. {
        return ring.to_vec();
    }
    let sample = |length: f64| {
        let t = length.rem_euclid(perimeter);
        let i = lengths
            .partition_point(|&v| v <= t)
            .saturating_sub(1)
            .min(n - 1);
        let ratio = (t - lengths[i]) / (lengths[i + 1] - lengths[i]).max(1e-15);
        ring[i] + (ring[(i + 1) % n] - ring[i]) * ratio
    };
    let corners: Vec<_> = (0..n)
        .map(|i| {
            let a = ring[i] - sample(lengths[i] - 3.5);
            let b = sample(lengths[i] + 3.5) - ring[i];
            a.dot(b) / (a.len() * b.len()).max(1e-15) < 0.5
        })
        .collect();
    (0..n)
        .map(|i| {
            // 尖角附近也不圆钝，保留二维码以外图标的实际拐点和发丝尖端。
            if corners[i] || corners[(i + n - 1) % n] || corners[(i + 1) % n] {
                return ring[i];
            }
            let t = lengths[i];
            let p = (sample(t - 2.)
                + sample(t - 1.) * 2.
                + ring[i] * 4.
                + sample(t + 1.) * 2.
                + sample(t + 2.))
                / 10.;
            let delta = p - ring[i];
            ring[i] + delta * (0.6 / delta.len().max(0.6))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_pixel_modules_and_small_holes() {
        let (w, h) = (24, 24);
        let mut data = vec![0; w * h];
        for y in 2..22 {
            for x in 2..22 {
                data[y * w + x] = 1;
            }
        }
        data[12 * w + 12] = 0;
        data[0] = 1;
        let mask = Mask {
            data,
            w,
            h,
            threshold_used: 128,
            inverted: false,
        };
        let image = crate::raster::ImageData::new(
            mask.data
                .iter()
                .flat_map(|&v| {
                    let c = if v == 1 { 0 } else { 255 };
                    [c, c, c, 255]
                })
                .collect(),
            w,
            h,
            "modules",
        );
        let exact = crate::raster::trace_rings(&mask).unwrap();
        assert_eq!(refine(&image, &exact, &mask), exact);
        let fitted = crate::preservation::refine_loops(&exact, candidate(&mask).unwrap(), &mask);
        assert_eq!(fitted.len(), exact.len());
        assert!(crate::preservation::matches_mask(&fitted, &mask));
    }
}
