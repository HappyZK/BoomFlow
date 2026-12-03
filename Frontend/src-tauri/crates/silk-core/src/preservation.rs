//! Candidate-only processing: exact pixel coverage and topology checks before
//! accepting smoothing/simplification. The unmodified mask is the fallback.
use crate::{
    geom::{self, Pt},
    raster::Mask,
};

/// Compare scanline parity at every original pixel centre. An active-edge table
/// avoids scanning every polygon edge for every image row.
pub fn matches_mask(rings: &[Vec<Pt>], mask: &Mask) -> bool {
    #[derive(Clone, Copy)]
    struct Edge {
        first: usize,
        end: usize,
        x: f64,
        slope: f64,
    }
    let mut edges = Vec::new();
    for ring in rings {
        if ring.len() < 3 {
            return false;
        }
        for i in 0..ring.len() {
            let (mut a, mut b) = (ring[i], ring[(i + 1) % ring.len()]);
            if ![a.x, a.y, b.x, b.y].iter().all(|v| v.is_finite()) {
                return false;
            }
            if a.y == b.y {
                continue;
            }
            if a.y > b.y {
                std::mem::swap(&mut a, &mut b)
            }
            let first = (a.y - 0.5).ceil().max(0.) as usize;
            let end = ((b.y - 0.5).ceil().max(0.) as usize).min(mask.h);
            if first >= end {
                continue;
            }
            let slope = (b.x - a.x) / (b.y - a.y);
            edges.push(Edge {
                first,
                end,
                x: a.x + (first as f64 + 0.5 - a.y) * slope,
                slope,
            });
        }
    }
    edges.sort_by_key(|e| e.first);
    let mut active: Vec<Edge> = Vec::new();
    let mut cursor = 0;
    for y in 0..mask.h {
        active.retain(|e| e.end > y);
        while cursor < edges.len() && edges[cursor].first == y {
            active.push(edges[cursor]);
            cursor += 1
        }
        active.sort_by(|a, b| a.x.total_cmp(&b.x));
        if active.len() % 2 != 0 {
            return false;
        }
        let mut x = 0;
        for pair in active.chunks_exact(2) {
            let start = ((pair[0].x - 0.5).ceil().max(0.) as usize).min(mask.w);
            let end = ((pair[1].x - 0.5).ceil().max(0.) as usize).min(mask.w);
            if start < x {
                return false;
            }
            if mask.data[y * mask.w + x..y * mask.w + start]
                .iter()
                .any(|&v| v != 0)
            {
                return false;
            }
            if mask.data[y * mask.w + start..y * mask.w + end]
                .iter()
                .any(|&v| v != 1)
            {
                return false;
            }
            x = end;
        }
        if mask.data[y * mask.w + x..(y + 1) * mask.w]
            .iter()
            .any(|&v| v != 0)
        {
            return false;
        }
        for e in &mut active {
            e.x += e.slope
        }
    }
    true
}

pub fn safe_candidate(original: &[Vec<Pt>], candidate: &[Vec<Pt>], mask: &Mask) -> bool {
    if original.len() != candidate.len()
        || !matches_mask(candidate, mask)
        || has_crossings(candidate)
    {
        return false;
    }
    if original
        .iter()
        .zip(candidate)
        .any(|(a, b)| geom::ring_area(a) * geom::ring_area(b) <= 0.)
    {
        return false;
    }
    let a = geom::build_from_rings(original.to_vec());
    let b = geom::build_from_rings(candidate.to_vec());
    if a.len() != b.len() {
        return false;
    }
    // Compare per-ring area signatures as well as raster coverage: a single
    // pixel can retain its centre while losing half its continuous area.
    let signature = |s: &Vec<crate::Polygon>| {
        let mut parts: Vec<_> = s
            .iter()
            .map(|p| {
                let mut holes: Vec<_> = p.holes.iter().map(|h| geom::ring_area(h).abs()).collect();
                holes.sort_by(f64::total_cmp);
                (geom::ring_area(&p.outer).abs(), holes)
            })
            .collect();
        parts.sort_by(|a, b| a.0.total_cmp(&b.0));
        parts
    };
    let (a, b) = (signature(&a), signature(&b));
    a.iter().zip(&b).all(|((aa, ah), (ba, bh))| {
        let valid = |x: f64, y: f64| {
            if x <= 16. {
                (x - y).abs() < 1e-8
            } else {
                (x - y).abs() <= x * 0.005
            }
        };
        ah.len() == bh.len() && valid(*aa, *ba) && ah.iter().zip(bh).all(|(&x, &y)| valid(x, y))
    })
}

/// 每个闭环独立尝试误差递减的 DP 候选；小孔或细线拒绝简化时，
/// 不再迫使所有无关轮廓整体回退。最终仍检查全图覆盖、自交及层级。
pub fn simplify_loops(original: &[Vec<Pt>], mask: &Mask, epsilon: f64) -> Vec<Vec<Pt>> {
    let mut result = original.to_vec();
    for (before, after) in original.iter().zip(&mut result) {
        if before.len() <= 4 {
            continue;
        }
        let area = geom::ring_area(before);
        for factor in [1., 0.5, 0.25, 0.125] {
            let proposed = geom::simplify(before, epsilon * factor);
            let mut q = Vec::with_capacity(before.len());
            let mut start = 0;
            for &point in proposed.iter().skip(1) {
                let Some(relative) = before[start + 1..].iter().position(|&p| p == point) else {
                    continue;
                };
                let end = start + 1 + relative;
                // 被替换的原链与弦围成的薄片内不能有像素中心。只还原失败的
                // 这一小段，不让局部贴近像素中心的位置否决整条圆弧。
                if end > start + 1
                    && !same_loop_coverage(&before[start..=end], &[before[start], before[end]])
                {
                    q.extend_from_slice(&before[start..end]);
                } else {
                    q.push(before[start]);
                }
                start = end;
            }
            q.push(before[before.len() - 1]);
            let other = geom::ring_area(&q);
            let allowed = if area.abs() <= 16. {
                1e-8
            } else {
                area.abs() * 0.005
            };
            if q.len() >= 3
                && q.len() < before.len()
                && area * other > 0.
                && (area - other).abs() <= allowed
                && same_loop_coverage(before, &q)
            {
                *after = q;
                break;
            }
        }
    }
    let crossing = crossing_flags(&result);
    for (i, crosses) in crossing.into_iter().enumerate() {
        if crosses {
            result[i] = original[i].clone();
        }
    }
    if safe_candidate(original, &result, mask) {
        result
    } else {
        original.to_vec()
    }
}

/// 原图确实有灰阶过渡的小曲线可以采用亚像素边界；
/// 单像素、硬边小孔和二维码仍沿用完整像素单元。
pub fn refine_image_loops(
    original: &[Vec<Pt>],
    candidate: Vec<Vec<Pt>>,
    mask: &Mask,
    image: &crate::raster::ImageData,
) -> Vec<Vec<Pt>> {
    refine_impl(original, candidate, mask, None, Some(image))
}

/// 只检查小环边界附近的真实过渡，不能因为全图存在灰阶就圆钝局部硬边。
fn tiny_has_antialias(image: &crate::raster::ImageData, mask: &Mask, bounds: geom::Rect) -> bool {
    if bounds.width() < 2.
        || bounds.height() < 2.
        || bounds.width() > 8.
        || bounds.height() > 8.
        || bounds.width().max(bounds.height()) > bounds.width().min(bounds.height()) * 3.
    {
        return false;
    }
    let x0 = (bounds.min.x.floor() as usize).saturating_sub(1);
    let y0 = (bounds.min.y.floor() as usize).saturating_sub(1);
    let x1 = (bounds.max.x.ceil() as usize + 1).min(image.w);
    let y1 = (bounds.max.y.ceil() as usize + 1).min(image.h);
    let luminance = |x: usize, y: usize| {
        let p = &image.rgba[(y * image.w + x) * 4..][..4];
        let gray =
            (299. * f64::from(p[0]) + 587. * f64::from(p[1]) + 114. * f64::from(p[2])) / 1000.;
        (gray * f64::from(p[3]) + 255. * (255. - f64::from(p[3]))) / 255.
    };
    let (mut low, mut high) = (255f64, 0f64);
    for y in y0..y1 {
        for x in x0..x1 {
            let v = luminance(x, y);
            low = low.min(v);
            high = high.max(v);
        }
    }
    if high - low < 24. {
        return false;
    }
    let mut transitions = 0;
    for y in y0..y1 {
        for x in x0..x1 {
            let t = (luminance(x, y) - low) / (high - low);
            if !(0.1..0.9).contains(&t) {
                continue;
            }
            let value = mask.data[y * mask.w + x];
            if [
                (x.saturating_sub(1), y),
                ((x + 1).min(image.w - 1), y),
                (x, y.saturating_sub(1)),
                (x, (y + 1).min(image.h - 1)),
            ]
            .iter()
            .any(|&(xx, yy)| mask.data[yy * mask.w + xx] != value)
            {
                transitions += 1;
            }
        }
    }
    transitions >= 3
}

/// Match independently traced loops by position, restore their winding, and
/// keep tiny rings locally. A one-pixel dot must not revert a whole smooth
/// drawing; traversal order/winding is not identity across tracing methods.
pub fn refine_loops(original: &[Vec<Pt>], candidate: Vec<Vec<Pt>>, mask: &Mask) -> Vec<Vec<Pt>> {
    refine_impl(original, candidate, mask, None, None)
}

/// 自然图像的曲线允许在不足一个原始像素内移动；保留每个小闭环，
/// 双向检查轮廓距离及孔洞层级，不再因抗锯齿边界少量像素翻转整体回退。
pub fn refine_curves(original: &[Vec<Pt>], candidate: Vec<Vec<Pt>>, mask: &Mask) -> Vec<Vec<Pt>> {
    refine_impl(original, candidate, mask, Some(0.85), None)
}

fn nearby_boundary(a: &[Pt], b: &[Pt], tolerance: f64) -> bool {
    use std::collections::HashMap;
    let mut grid: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    let mut work = 0usize;
    for (i, &p) in b.iter().enumerate() {
        let q = b[(i + 1) % b.len()];
        for y in (p.y.min(q.y) / 8.).floor() as i64..=(p.y.max(q.y) / 8.).floor() as i64 {
            for x in (p.x.min(q.x) / 8.).floor() as i64..=(p.x.max(q.x) / 8.).floor() as i64 {
                work += 1;
                if work > 1_000_000 {
                    return false;
                }
                grid.entry((x, y)).or_default().push(i);
            }
        }
    }
    for &p in a {
        let cell = ((p.x / 8.).floor() as i64, (p.y / 8.).floor() as i64);
        let mut close = false;
        'search: for y in cell.1 - 1..=cell.1 + 1 {
            for x in cell.0 - 1..=cell.0 + 1 {
                if let Some(ids) = grid.get(&(x, y)) {
                    for &i in ids {
                        work += 1;
                        if work > 1_000_000 {
                            return false;
                        }
                        if crate::curve::distance(p, b[i], b[(i + 1) % b.len()]) <= tolerance {
                            close = true;
                            break 'search;
                        }
                    }
                }
            }
        }
        if !close {
            return false;
        }
    }
    true
}

/// 分别保持外环与孔洞的连续面积。只检查大环面积相对误差会掩盖细线
/// 两侧同时外移的问题；此处用受限法线位移校正，再执行原有覆盖及交叉校验。
fn balance_area(ring: &[Pt], target: f64) -> Vec<Pt> {
    let n = ring.len();
    if n < 12 {
        return ring.to_vec();
    }
    let normals: Vec<_> = (0..n)
        .map(|i| {
            let a = ring[i] - ring[(i + n - 1) % n];
            let b = ring[(i + 1) % n] - ring[i];
            let normal = |v: Pt| Pt::new(v.y, -v.x) * (1. / v.len().max(1e-12));
            let v = normal(a) + normal(b);
            if a.dot(b) / (a.len() * b.len()).max(1e-12) < 0.5 {
                Pt::ZERO
            } else {
                v * (1. / v.len().max(1e-12))
            }
        })
        .collect();
    let shifted = |amount: f64| {
        ring.iter()
            .zip(&normals)
            .map(|(&p, &normal)| p + normal * amount)
            .collect::<Vec<_>>()
    };
    let a = geom::ring_area(ring);
    if (a - target).abs() < 1e-8 {
        return ring.to_vec();
    }
    let plus = geom::ring_area(&shifted(1.));
    let minus = geom::ring_area(&shifted(-1.));
    let b = (plus - minus) / 2.;
    let c = (plus + minus) / 2. - a;
    let mut amount = 0.;
    for _ in 0..5 {
        let derivative = b + 2. * c * amount;
        if derivative.abs() < 1e-10 {
            return ring.to_vec();
        }
        amount -= (a + b * amount + c * amount * amount - target) / derivative;
    }
    if amount.is_finite() && amount.abs() <= 0.75 {
        shifted(amount)
    } else {
        ring.to_vec()
    }
}

fn refine_impl(
    original: &[Vec<Pt>],
    candidate: Vec<Vec<Pt>>,
    mask: &Mask,
    tolerance: Option<f64>,
    image: Option<&crate::raster::ImageData>,
) -> Vec<Vec<Pt>> {
    use std::collections::HashMap;
    let perimeter: f64 = original
        .iter()
        .map(|r| {
            (0..r.len())
                .map(|i| r[i].dist(r[(i + 1) % r.len()]))
                .sum::<f64>()
        })
        .sum();
    let narrow = mask.data.iter().filter(|&&v| v != 0).count() as f64 / perimeter.max(1.) < 3.;
    let bounds = |r: &[Pt]| {
        let mut b = geom::Rect::empty();
        for &p in r {
            b.add(p);
        }
        b
    };
    let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    let boxes: Vec<_> = candidate.iter().map(|r| bounds(r)).collect();
    for (i, b) in boxes.iter().enumerate() {
        let c = b.center();
        cells
            .entry(((c.x / 8.).floor() as i64, (c.y / 8.).floor() as i64))
            .or_default()
            .push(i);
    }
    let mut used = vec![false; candidate.len()];
    let mut result = Vec::with_capacity(original.len());
    for r in original {
        let b = bounds(r);
        let c = b.center();
        let cell = ((c.x / 8.).floor() as i64, (c.y / 8.).floor() as i64);
        let mut best = None;
        let mut score = f64::INFINITY;
        for y in cell.1 - 1..=cell.1 + 1 {
            for x in cell.0 - 1..=cell.0 + 1 {
                if let Some(ids) = cells.get(&(x, y)) {
                    for &i in ids {
                        if used[i] {
                            continue;
                        }
                        let q = boxes[i];
                        let d = (b.min.x - q.min.x)
                            .abs()
                            .max((b.min.y - q.min.y).abs())
                            .max((b.max.x - q.max.x).abs())
                            .max((b.max.y - q.max.y).abs());
                        if d <= 1.01 && d < score {
                            score = d;
                            best = Some(i);
                        }
                    }
                }
            }
        }
        let Some(i) = best else {
            result.push(r.clone());
            continue;
        };
        used[i] = true;
        let area = geom::ring_area(r);
        let other = geom::ring_area(&candidate[i]);
        // A pixel-corner contour encloses the complete square cells. Moving
        // its boundary to the colour crossing naturally cuts the corners of
        // those cells. A relative area test rejected almost every narrow
        // stroke/counter, although its topology and pixel coverage agreed.
        // Bound area movement by the boundary length instead of filled area.
        let perimeter: f64 = (0..r.len()).map(|i| r[i].dist(r[(i + 1) % r.len()])).sum();
        let tiny_aa = r.len() > 4
            && (4.0..=16.0).contains(&area.abs())
            && image.is_some_and(|img| tiny_has_antialias(img, mask, b));
        if r.len() <= 4
            || (area.abs() <= 16. && !tiny_aa)
            || (area.abs() - other.abs()).abs() > perimeter * 0.5
        {
            result.push(r.clone());
        } else {
            let mut q = candidate[i].clone();
            if area * other < 0. {
                q.reverse();
            }
            result.push(if narrow && !tiny_aa {
                balance_area(&q, area)
            } else {
                q
            });
        }
    }
    // A narrow neck can retain its pixel border without reverting unrelated
    // curves. Validate each loop before the shared topology/crossing check.
    for (before, after) in original.iter().zip(&mut result) {
        let valid = if let Some(e) = tolerance {
            nearby_boundary(before, after, e) && nearby_boundary(after, before, e)
        } else {
            same_loop_coverage(before, after)
        };
        if before != after && !valid {
            *after = before.clone();
        }
    }
    for _ in 0..3 {
        let flags = crossing_flags(&result);
        let mut changed = false;
        for (i, &crosses) in flags.iter().enumerate() {
            if crosses && result[i] != original[i] {
                result[i] = original[i].clone();
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    let topology = |rings: &[Vec<Pt>]| {
        let mut counts: Vec<_> = geom::build_from_rings(rings.to_vec())
            .iter()
            .map(|p| p.holes.len())
            .collect();
        counts.sort_unstable();
        counts
    };
    if (tolerance.is_some() || matches_mask(&result, mask))
        && !has_crossings(&result)
        && topology(original) == topology(&result)
    {
        result
    } else {
        original.to_vec()
    }
}

fn same_loop_coverage(a: &[Pt], b: &[Pt]) -> bool {
    // 活动边表仅计算当前扫描行的边，替代边数×图高的重复扫描。
    // 大闭环不再因旧的四百万次预算整体回退成像素台阶。
    #[derive(Clone, Copy)]
    struct Edge {
        a: Pt,
        b: Pt,
        first: i64,
        end: i64,
    }
    fn edges(r: &[Pt]) -> Vec<Edge> {
        let mut edges = Vec::new();
        for i in 0..r.len() {
            let (mut a, mut b) = (r[i], r[(i + 1) % r.len()]);
            if a.y == b.y {
                continue;
            }
            if a.y > b.y {
                std::mem::swap(&mut a, &mut b);
            }
            let (first, end) = ((a.y - 0.5).ceil() as i64, (b.y - 0.5).ceil() as i64);
            if first < end {
                edges.push(Edge { a, b, first, end });
            }
        }
        edges.sort_by_key(|e| e.first);
        edges
    }
    fn spans(active: &[Edge], y: i64) -> Vec<(i64, i64)> {
        let mut xs: Vec<_> = active
            .iter()
            .map(|e| e.a.x + (y as f64 + 0.5 - e.a.y) * (e.b.x - e.a.x) / (e.b.y - e.a.y))
            .collect();
        xs.sort_by(f64::total_cmp);
        let mut result: Vec<(i64, i64)> = Vec::new();
        for p in xs.chunks_exact(2) {
            let (lo, hi) = ((p[0] - 0.5).ceil() as i64, (p[1] - 0.5).ceil() as i64);
            if hi <= lo {
                continue;
            }
            if let Some(last) = result.last_mut() {
                if last.1 == lo {
                    last.1 = hi;
                    continue;
                }
            }
            result.push((lo, hi));
        }
        result
    }
    let lists = [edges(a), edges(b)];
    let first = lists
        .iter()
        .filter_map(|l| l.first().map(|e| e.first))
        .min()
        .unwrap_or(0);
    let end = lists.iter().flatten().map(|e| e.end).max().unwrap_or(0);
    let mut active = [Vec::new(), Vec::new()];
    let mut cursors = [0, 0];
    let mut work = 0usize;
    for y in first..end {
        for i in 0..2 {
            active[i].retain(|e: &Edge| e.end > y);
            while cursors[i] < lists[i].len() && lists[i][cursors[i]].first == y {
                active[i].push(lists[i][cursors[i]]);
                cursors[i] += 1;
            }
        }
        work += active[0].len() + active[1].len();
        if work > 8_000_000 || spans(&active[0], y) != spans(&active[1], y) {
            return false;
        }
    }
    true
}

fn has_crossings(rings: &[Vec<Pt>]) -> bool {
    crossing_flags(rings).into_iter().any(|v| v)
}
pub(crate) fn crossing_flags(rings: &[Vec<Pt>]) -> Vec<bool> {
    use std::collections::HashMap;
    let edges: Vec<_> = rings
        .iter()
        .enumerate()
        .flat_map(|(owner, r)| (0..r.len()).map(move |i| (r[i], r[(i + 1) % r.len()], owner)))
        .collect();
    let mut flags = vec![false; rings.len()];
    let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    // Per-edge visit stamps replace a growing hash set of all edge pairs.
    // Dense photos otherwise spent tens of MB just remembering comparisons.
    let mut checked = vec![usize::MAX; edges.len()];
    let mut comparisons = 0usize;
    let mut work = 0usize;
    for (index, &(a, b, owner)) in edges.iter().enumerate() {
        let (x0, x1) = (
            (a.x.min(b.x) / 16.).floor() as i64,
            (a.x.max(b.x) / 16.).floor() as i64,
        );
        let (y0, y1) = (
            (a.y.min(b.y) / 16.).floor() as i64,
            (a.y.max(b.y) / 16.).floor() as i64,
        );
        for y in y0..=y1 {
            for x in x0..=x1 {
                work += 1;
                if work > 2_000_000 {
                    return vec![true; rings.len()];
                } // Reject candidate, keep original.
                let cell = cells.entry((x, y)).or_default();
                for &previous in cell.iter() {
                    if checked[previous] == index {
                        continue;
                    }
                    checked[previous] = index;
                    let (c, d, other) = edges[previous];
                    if a.x.max(b.x) < c.x.min(d.x)
                        || c.x.max(d.x) < a.x.min(b.x)
                        || a.y.max(b.y) < c.y.min(d.y)
                        || c.y.max(d.y) < a.y.min(b.y)
                    {
                        continue;
                    }
                    comparisons += 1;
                    if comparisons > 2_000_000 {
                        return vec![true; rings.len()];
                    }
                    let ab = b - a;
                    let cd = d - c;
                    let cross = ab.cross(cd);
                    if cross.abs() < 1e-12 {
                        continue;
                    }
                    let t = (c - a).cross(cd) / cross;
                    let u = (c - a).cross(ab) / cross;
                    if (1e-9..1. - 1e-9).contains(&t) && (1e-9..1. - 1e-9).contains(&u) {
                        flags[owner] = true;
                        flags[other] = true;
                    }
                }
                cell.push(index);
            }
        }
    }
    flags
}

/// Conservatively refuse a denoise candidate that changes any foreground or
/// hole. Explicit pixel removal is available through the correction brush.
pub fn protected_mask(before: &[u8], candidate: Vec<u8>) -> Vec<u8> {
    if before == candidate {
        candidate
    } else {
        before.to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_large_loop_does_not_exhaust_the_budget_by_its_bounding_height() {
        let mut dense = Vec::new();
        for i in 0..2048 {
            dense.push(Pt::new(i as f64, 0.));
        }
        for i in 0..2048 {
            dense.push(Pt::new(2048., i as f64));
        }
        for i in (1..=2048).rev() {
            dense.push(Pt::new(i as f64, 2048.));
        }
        for i in (1..=2048).rev() {
            dense.push(Pt::new(0., i as f64));
        }
        let corners = vec![
            Pt::new(0., 0.),
            Pt::new(2048., 0.),
            Pt::new(2048., 2048.),
            Pt::new(0., 2048.),
        ];
        assert!(same_loop_coverage(&dense, &corners));
        let mut changed = corners.clone();
        changed[1].x -= 2.;
        assert!(!same_loop_coverage(&dense, &changed));
    }
}
