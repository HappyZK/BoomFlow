//! Native circular segments. Fits are bounded approximations, never a blur or
//! a replacement for image segmentation. Sharp long-edge corners are locked.
use crate::geom::{self, Pt, Rect};
use serde::Serialize;
use std::f64::consts::TAU;

#[derive(Clone, Debug, Serialize)]
pub struct Segment {
    pub end: [f64; 2],
    #[serde(skip_serializing_if = "Option::is_none")]
    pub center: Option<[f64; 2]>,
    pub clockwise: bool,
}
#[derive(Clone, Debug, Serialize)]
pub struct Path {
    pub start: [f64; 2],
    pub segments: Vec<Segment>,
    pub closed: bool,
}
fn pt(p: [f64; 2]) -> Pt {
    Pt::new(p[0], p[1])
}
fn xy(p: Pt) -> [f64; 2] {
    [p.x, p.y]
}
fn sweep(a: f64, b: f64, cw: bool) -> f64 {
    if cw {
        -((a - b).rem_euclid(TAU))
    } else {
        (b - a).rem_euclid(TAU)
    }
}
pub fn distance(p: Pt, a: Pt, b: Pt) -> f64 {
    let d = b - a;
    let t = ((p - a).dot(d) / d.dot(d).max(1e-30)).clamp(0., 1.);
    p.dist(a + d * t)
}
impl Path {
    pub fn line(points: &[Pt], closed: bool) -> Self {
        let mut segments: Vec<_> = points
            .iter()
            .skip(1)
            .map(|&p| Segment {
                end: xy(p),
                center: None,
                clockwise: false,
            })
            .collect();
        if closed {
            segments.push(Segment {
                end: xy(points[0]),
                center: None,
                clockwise: false,
            });
        }
        Self {
            start: xy(points[0]),
            segments,
            closed,
        }
    }
    pub fn arcs(&self) -> usize {
        self.segments.iter().filter(|s| s.center.is_some()).count()
    }
    pub fn translated(&self, d: Pt) -> Self {
        let mut p = self.clone();
        p.start = xy(pt(p.start) + d);
        for s in &mut p.segments {
            s.end = xy(pt(s.end) + d);
            s.center = s.center.map(|c| xy(pt(c) + d));
        }
        p
    }
    pub fn flatten(&self, error: f64) -> Vec<Pt> {
        let mut out = vec![pt(self.start)];
        let mut a = pt(self.start);
        for s in &self.segments {
            let b = pt(s.end);
            if let Some(c) = s.center {
                let c = pt(c);
                let r = a.dist(c);
                let angle = (a.y - c.y).atan2(a.x - c.x);
                let delta = sweep(angle, (b.y - c.y).atan2(b.x - c.x), s.clockwise);
                let step = (2. * (1. - (error / r.max(1e-30)).min(1.)).acos()).max(0.001);
                let n = (delta.abs() / step).ceil().max(1.) as usize;
                for i in 1..n {
                    let t = angle + delta * i as f64 / n as f64;
                    out.push(c + Pt::new(t.cos(), t.sin()) * r);
                }
            }
            out.push(b);
            a = b;
        }
        if self.closed && out.len() > 1 && out[0].dist(*out.last().unwrap()) < 1e-12 {
            out.pop();
        }
        out
    }
    pub fn bounds(&self) -> Rect {
        let mut b = Rect::empty();
        let mut a = pt(self.start);
        b.add(a);
        for s in &self.segments {
            let end = pt(s.end);
            b.add(end);
            if let Some(c) = s.center {
                let c = pt(c);
                let r = a.dist(c);
                let angle = (a.y - c.y).atan2(a.x - c.x);
                let extent = sweep(angle, (end.y - c.y).atan2(end.x - c.x), s.clockwise).abs();
                for t in [0., TAU / 4., TAU / 2., TAU * 3. / 4.] {
                    if sweep(angle, t, s.clockwise).abs() <= extent + 1e-10 {
                        b.add(c + Pt::new(t.cos(), t.sin()) * r);
                    }
                }
            }
            a = end;
        }
        b
    }
}
fn circle(points: &[Pt], eps: f64) -> Option<Segment> {
    let a = points[0];
    let m = points[points.len() / 2];
    let b = *points.last()?;
    let u = m - a;
    let v = b - a;
    let det = 2. * u.cross(v);
    if det.abs() < (u.len() * v.len() * 1e-7).max(1e-16) || a.dist(b) < eps * 3. {
        return None;
    }
    // Endpoints remain exact, while all interior samples estimate the centre
    // on the chord's perpendicular bisector. Three arbitrary noisy pixels
    // must not determine an entire arc's curvature.
    let mid = (a + b) * 0.5;
    let normal = Pt::new(-v.y, v.x) / v.len();
    let half = v.dot(v) / 4.;
    let (mut numerator, mut denominator) = (0., 0.);
    for &p in points {
        let q = p - mid;
        let projection = q.dot(normal);
        numerator += projection * (q.dot(q) - half);
        denominator += 2. * projection * projection;
    }
    if denominator < 1e-20 {
        return None;
    }
    let c = mid + normal * (numerator / denominator);
    let r = c.dist(a);
    if !r.is_finite()
        || r < eps * 3.
        || r > a.dist(b) * 1000.
        || c.x.abs() > 1e6
        || c.y.abs() > 1e6
        || points.iter().any(|p| (p.dist(c) - r).abs() > eps)
    {
        return None;
    }
    let clockwise = u.cross(v) < 0.;
    let start = (a.y - c.y).atan2(a.x - c.x);
    let end = (b.y - c.y).atan2(b.x - c.x);
    let total = sweep(start, end, clockwise).abs();
    if total > std::f64::consts::PI + 1e-8
        || total * r < eps * 6.
        || r * (1. - (total / 2.).cos()) < eps * 3.
    {
        return None;
    }
    let mut prev = 0.;
    for p in points {
        let t = sweep(start, (p.y - c.y).atan2(p.x - c.x), clockwise).abs();
        if t + eps / r < prev || t > total + eps / r {
            return None;
        }
        prev = t;
    }
    // Reverse distance too: no arc shortcut across an unsampled concavity.
    for i in 1..=points.len() * 2 {
        let t =
            start + if clockwise { -1. } else { 1. } * total * i as f64 / (points.len() * 2) as f64;
        let p = c + Pt::new(t.cos(), t.sin()) * r;
        if points
            .windows(2)
            .map(|s| distance(p, s[0], s[1]))
            .fold(f64::INFINITY, f64::min)
            > eps
        {
            return None;
        }
    }
    Some(Segment {
        end: xy(b),
        center: Some(xy(c)),
        clockwise,
    })
}
fn regression(points: &[Pt], eps: f64) -> (Pt, Pt) {
    let original = points;
    let mut lo = 0;
    let mut hi = points.len() - 1;
    if points[0].dist(points[hi]) > eps * 10. {
        while lo + 2 < hi && points[lo].dist(points[0]) < eps * 1.5 {
            lo += 1;
        }
        while hi > lo + 2 && points[hi].dist(*points.last().unwrap()) < eps * 1.5 {
            hi -= 1;
        }
    }
    let points = &points[lo..=hi];
    let mut mean = Pt::ZERO;
    let mut weight = 0.;
    for s in points.windows(2) {
        let w = s[0].dist(s[1]);
        mean = mean + (s[0] + s[1]) * (w / 2.);
        weight += w;
    }
    mean = mean / weight.max(1e-30);
    let (mut xx, mut yy, mut xy) = (0., 0., 0.);
    for s in points.windows(2) {
        let w = s[0].dist(s[1]);
        for p in s {
            let d = *p - mean;
            xx += d.x * d.x * w;
            yy += d.y * d.y * w;
            xy += d.x * d.y * w;
        }
    }
    let angle = (2. * xy).atan2(xx - yy) / 2.;
    let mut d = Pt::new(angle.cos(), angle.sin());
    if d.dot(*points.last().unwrap() - points[0]) < 0. {
        d = d * -1.;
    }
    // Prefer an exact axis only if it fits every source sample within the
    // requested distance. General oblique lines retain their measured angle.
    let axis = if d.x.abs() > d.y.abs() {
        Pt::new(d.x.signum(), 0.)
    } else {
        Pt::new(0., d.y.signum())
    };
    if d.cross(axis).abs() < 0.04
        && points.iter().all(|p| (*p - mean).cross(axis).abs() <= eps)
        && original
            .iter()
            .all(|p| (*p - mean).cross(axis).abs() <= eps * 2.)
    {
        d = axis;
    }
    (mean, d)
}
fn intersection(a: (Pt, Pt), b: (Pt, Pt)) -> Option<Pt> {
    let den = a.1.cross(b.1);
    (den.abs() > 1e-8).then(|| a.0 + a.1 * ((b.0 - a.0).cross(b.1) / den))
}
fn straighten(points: &[Pt], spans: &mut Vec<(usize, usize, Segment)>, eps: f64) -> Path {
    // Merge a subpixel corner cap into the intersection of its two supported
    // straight sides. Real chamfers larger than the tolerance are retained.
    let mut changed = true;
    while changed && spans.len() > 3 {
        changed = false;
        for j in 0..spans.len() {
            let a = (j + spans.len() - 1) % spans.len();
            let b = (j + 1) % spans.len();
            if spans[a].2.center.is_some() || spans[b].2.center.is_some() {
                continue;
            }
            let (lo, hi, _) = &spans[j];
            if points[*lo].dist(points[*hi]) > eps * 3. {
                continue;
            }
            let la = regression(&points[spans[a].0..=spans[a].1], eps);
            let lb = regression(&points[spans[b].0..=spans[b].1], eps);
            if let Some(p) = intersection(la, lb) {
                if p.dist(points[*lo]) <= eps * 2.5 && p.dist(points[*hi]) <= eps * 2.5 {
                    // Joining samples, rather than deleting a region, keeps
                    // the same contour and its original component identity.
                    if j > 0 && b > j {
                        spans[a].1 = spans[j].1;
                        spans.remove(j);
                        changed = true;
                        break;
                    }
                }
            }
        }
    }
    let lines: Vec<_> = spans
        .iter()
        .map(|(lo, hi, s)| {
            if s.center.is_some() {
                return None;
            }
            let samples = &points[*lo..=*hi];
            let line = regression(samples, eps);
            let max = samples
                .iter()
                .map(|p| (*p - line.0).cross(line.1).abs())
                .fold(0., f64::max);
            (max <= eps * 2.).then_some(line)
        })
        .collect();
    let mut vertices: Vec<_> = spans.iter().map(|(lo, _, _)| points[*lo]).collect();
    for j in 0..spans.len() {
        let prev = (j + spans.len() - 1) % spans.len();
        if let (Some(a), Some(b)) = (lines[prev], lines[j]) {
            let p = if a.1.cross(b.1).abs() < 0.08 {
                let v = vertices[j];
                let pa = a.0 + a.1 * ((v - a.0).dot(a.1));
                let pb = b.0 + b.1 * ((v - b.0).dot(b.1));
                Some((pa + pb) / 2.)
            } else {
                intersection(a, b)
            };
            if let Some(p) = p {
                if p.dist(vertices[j]) <= eps * 2.5 {
                    vertices[j] = p;
                }
            }
        }
    }
    let mut segments: Vec<_> = spans
        .iter()
        .enumerate()
        .map(|(j, (_, _, s))| {
            let mut s = s.clone();
            s.end = xy(vertices[(j + 1) % vertices.len()]);
            s
        })
        .collect();
    // An arc endpoint is constrained to its original circle. Only line/line
    // junctions moved above; preserve arcs byte-for-byte.
    for j in 0..segments.len() {
        if segments[j].center.is_some() {
            segments[j] = spans[j].2.clone();
        }
    }
    Path {
        start: xy(vertices[0]),
        segments,
        closed: true,
    }
}
pub fn fit(ring: &[Pt], eps: f64) -> Path {
    if eps <= 0. || !eps.is_finite() || ring.len() < 6 {
        return Path::line(ring, true);
    }
    let n = ring.len();
    // Detect corners at the scale of the fit tolerance, not between adjacent
    // marching-square samples. Adjacent samples are tiny even at a real right
    // angle; conversely every pixel step used to look like a locked corner.
    let mut closed = ring.to_vec();
    closed.push(ring[0]);
    let polygon = geom::simplify(&closed, eps * 0.8);
    let polygon = &polygon[..polygon.len().saturating_sub(1)];
    let mut corner = vec![false; n];
    let mut scores = vec![0.; n];
    if polygon.len() >= 3 {
        let mut cursor = 0;
        for (i, &p) in polygon.iter().enumerate() {
            while cursor < n && ring[cursor] != p {
                cursor += 1;
            }
            if cursor == n {
                break;
            }
            let a = p - polygon[(i + polygon.len() - 1) % polygon.len()];
            let b = polygon[(i + 1) % polygon.len()] - p;
            corner[cursor] =
                a.len() > eps * 3. && b.len() > eps * 3. && a.dot(b) / (a.len() * b.len()) < 0.65;
            if corner[cursor] {
                scores[cursor] = a.len().min(b.len());
            }
        }
    }
    let start = (0..n)
        .max_by(|&a, &b| scores[a].total_cmp(&scores[b]))
        .filter(|&i| scores[i] > 0.)
        .unwrap_or(0);
    let mut points: Vec<_> = (0..n).map(|i| ring[(start + i) % n]).collect();
    points.push(points[0]);
    let mut locked = vec![false; n + 1];
    locked[n] = true;
    for i in 0..n {
        locked[i] = corner[(start + i) % n];
    }
    let mut segments = Vec::new();
    let mut i = 0;
    while i < n {
        let limit = ((i + 1)..=n.min(i + 96))
            .find(|&j| locked[j])
            .unwrap_or(n.min(i + 96));
        let mut best = Segment {
            end: xy(points[i + 1]),
            center: None,
            clockwise: false,
        };
        let mut finish = i + 1;
        for j in i + 2..=limit {
            let samples = &points[i..=j];
            if samples
                .iter()
                .all(|&p| distance(p, points[i], points[j]) <= eps)
            {
                best = Segment {
                    end: xy(points[j]),
                    center: None,
                    clockwise: false,
                };
                finish = j;
            } else if j >= i + 5 {
                if let Some(arc) = circle(samples, eps) {
                    best = arc;
                    finish = j;
                }
            }
        }
        segments.push((i, finish, best));
        i = finish;
    }
    let result = straighten(&points, &mut segments, eps);
    let flat = result.flatten(eps / 8.);
    let area = geom::ring_area(ring);
    let candidate = geom::ring_area(&flat);
    // Area and orientation protect tiny components; failed local fits are lines.
    let perimeter: f64 = (0..ring.len())
        .map(|i| ring[i].dist(ring[(i + 1) % ring.len()]))
        .sum();
    if area * candidate <= 0. || (area - candidate).abs() > perimeter * eps * 0.5 {
        Path::line(ring, true)
    } else {
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn circular_outline_has_native_arcs_and_square_has_none() {
        let ring: Vec<_> = (0..96)
            .map(|i| {
                let a = TAU * i as f64 / 96.;
                Pt::new(a.cos() * 10., a.sin() * 10.)
            })
            .collect();
        let path = fit(&ring, 0.02);
        assert!(path.arcs() > 0);
        assert!(path.segments.len() < 20);
        assert!((path.bounds().width() - 20.).abs() < 0.02);
        let square = [
            Pt::new(0., 0.),
            Pt::new(10., 0.),
            Pt::new(10., 10.),
            Pt::new(0., 10.),
        ];
        assert_eq!(fit(&square, 0.02).arcs(), 0);
        assert_eq!(fit(&ring, 0.).arcs(), 0);
    }
}
