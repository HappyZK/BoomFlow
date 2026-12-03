//! 2D geometry primitives and polygon utilities (all units are millimetres).

use std::ops::{Add, AddAssign, Div, Mul, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Pt {
    pub x: f64,
    pub y: f64,
}

impl Pt {
    pub const fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
    pub const ZERO: Pt = Pt { x: 0.0, y: 0.0 };

    pub fn len(self) -> f64 {
        (self.x * self.x + self.y * self.y).sqrt()
    }
    pub fn dist(self, o: Pt) -> f64 {
        (self - o).len()
    }
    pub fn dot(self, o: Pt) -> f64 {
        self.x * o.x + self.y * o.y
    }
    pub fn cross(self, o: Pt) -> f64 {
        self.x * o.y - self.y * o.x
    }
    pub fn rotated(self, deg: f64) -> Pt {
        let r = deg.to_radians();
        let (s, c) = (r.sin(), r.cos());
        Pt::new(self.x * c - self.y * s, self.x * s + self.y * c)
    }
    pub fn scaled(self, sx: f64, sy: f64) -> Pt {
        Pt::new(self.x * sx, self.y * sy)
    }
}

impl Add for Pt {
    type Output = Pt;
    fn add(self, o: Pt) -> Pt {
        Pt::new(self.x + o.x, self.y + o.y)
    }
}
impl Sub for Pt {
    type Output = Pt;
    fn sub(self, o: Pt) -> Pt {
        Pt::new(self.x - o.x, self.y - o.y)
    }
}
impl Mul<f64> for Pt {
    type Output = Pt;
    fn mul(self, k: f64) -> Pt {
        Pt::new(self.x * k, self.y * k)
    }
}
impl Div<f64> for Pt {
    type Output = Pt;
    fn div(self, k: f64) -> Pt {
        Pt::new(self.x / k, self.y / k)
    }
}
impl AddAssign for Pt {
    fn add_assign(&mut self, o: Pt) {
        self.x += o.x;
        self.y += o.y;
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Rect {
    pub min: Pt,
    pub max: Pt,
}

impl Rect {
    pub fn empty() -> Self {
        Rect {
            min: Pt::new(f64::INFINITY, f64::INFINITY),
            max: Pt::new(f64::NEG_INFINITY, f64::NEG_INFINITY),
        }
    }
    pub fn is_empty(&self) -> bool {
        !(self.max.x >= self.min.x && self.max.y >= self.min.y)
    }
    pub fn add(&mut self, p: Pt) {
        self.min.x = self.min.x.min(p.x);
        self.min.y = self.min.y.min(p.y);
        self.max.x = self.max.x.max(p.x);
        self.max.y = self.max.y.max(p.y);
    }
    pub fn union(&mut self, o: Rect) {
        if o.is_empty() {
            return;
        }
        self.add(o.min);
        self.add(o.max);
    }
    pub fn width(&self) -> f64 {
        if self.is_empty() {
            0.0
        } else {
            self.max.x - self.min.x
        }
    }
    pub fn height(&self) -> f64 {
        if self.is_empty() {
            0.0
        } else {
            self.max.y - self.min.y
        }
    }
    pub fn center(&self) -> Pt {
        if self.is_empty() {
            Pt::ZERO
        } else {
            Pt::new(
                (self.min.x + self.max.x) * 0.5,
                (self.min.y + self.max.y) * 0.5,
            )
        }
    }
    pub fn expand(&self, d: f64) -> Rect {
        if self.is_empty() {
            return *self;
        }
        Rect {
            min: Pt::new(self.min.x - d, self.min.y - d),
            max: Pt::new(self.max.x + d, self.max.y + d),
        }
    }
}

/// A closed polygon: one outer ring plus zero or more holes (counter-clockwise
/// orientation is not assumed anywhere).
#[derive(Clone, Debug, Default)]
pub struct Polygon {
    pub outer: Vec<Pt>,
    pub holes: Vec<Vec<Pt>>,
}

impl Polygon {
    pub fn new(outer: Vec<Pt>) -> Self {
        Polygon {
            outer,
            holes: Vec::new(),
        }
    }
    pub fn area(&self) -> f64 {
        let mut a = ring_area(&self.outer).abs();
        for h in &self.holes {
            a -= ring_area(h).abs();
        }
        a.max(0.0)
    }
    pub fn rings(&self) -> impl Iterator<Item = &Vec<Pt>> {
        std::iter::once(&self.outer).chain(self.holes.iter())
    }
}

pub type Shapes = Vec<Polygon>;

/// Signed area of a ring (shoelace). Positive for counter-clockwise input when
/// Y points up.
pub fn ring_area(ring: &[Pt]) -> f64 {
    if ring.len() < 3 {
        return 0.0;
    }
    let mut s = 0.0;
    for i in 0..ring.len() {
        let a = ring[i];
        let b = ring[(i + 1) % ring.len()];
        s += a.cross(b);
    }
    s * 0.5
}

/// Ray-casting containment test. Points exactly on an edge are treated as
/// inside to keep nesting stable for shared boundaries.
pub fn point_in_ring(p: Pt, ring: &[Pt]) -> bool {
    let n = ring.len();
    if n < 3 {
        return false;
    }
    let mut inside = false;
    let mut j = n - 1;
    for i in 0..n {
        let a = ring[i];
        let b = ring[j];
        // on-segment test
        let ab = b - a;
        let ap = p - a;
        if ab.dot(ab) < 1e-24 {
            j = i;
            continue;
        }
        let cross = ab.cross(ap);
        if cross.abs() < 1e-12 {
            let dot = ap.dot(ab);
            if dot >= -1e-12 && dot <= ab.dot(ab) + 1e-12 {
                return true;
            }
        }
        if (a.y > p.y) != (b.y > p.y) {
            let t = (p.y - a.y) / (b.y - a.y);
            if p.x < a.x + t * (b.x - a.x) {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

pub fn bounds(shapes: &[Polygon]) -> Rect {
    let mut r = Rect::empty();
    for p in shapes {
        for ring in p.rings() {
            for q in ring {
                r.add(*q);
            }
        }
    }
    r
}

pub fn translate(shapes: &mut [Polygon], d: Pt) {
    for p in shapes.iter_mut() {
        for q in p.outer.iter_mut() {
            *q += d;
        }
        for h in p.holes.iter_mut() {
            for q in h.iter_mut() {
                *q += d;
            }
        }
    }
}

/// Rotate around `pivot` by `deg` (counter-clockwise, Y-up).
pub fn rotate(shapes: &mut [Polygon], deg: f64, pivot: Pt) {
    if deg == 0.0 {
        return;
    }
    for p in shapes.iter_mut() {
        for q in p.outer.iter_mut() {
            *q = (*q - pivot).rotated(deg) + pivot;
        }
        for h in p.holes.iter_mut() {
            for q in h.iter_mut() {
                *q = (*q - pivot).rotated(deg) + pivot;
            }
        }
    }
}

/// Mirror about the vertical (h) / horizontal (v) axis through `pivot`.
pub fn mirror(shapes: &mut [Polygon], h: bool, v: bool, pivot: Pt) {
    if !h && !v {
        return;
    }
    for p in shapes.iter_mut() {
        for q in p.outer.iter_mut() {
            if h {
                q.x = 2.0 * pivot.x - q.x;
            }
            if v {
                q.y = 2.0 * pivot.y - q.y;
            }
        }
        for ring in p.holes.iter_mut() {
            for q in ring.iter_mut() {
                if h {
                    q.x = 2.0 * pivot.x - q.x;
                }
                if v {
                    q.y = 2.0 * pivot.y - q.y;
                }
            }
        }
    }
}

pub fn scale(shapes: &mut [Polygon], sx: f64, sy: f64) {
    for p in shapes.iter_mut() {
        for q in p.outer.iter_mut() {
            *q = q.scaled(sx, sy);
        }
        for h in p.holes.iter_mut() {
            for q in h.iter_mut() {
                *q = q.scaled(sx, sy);
            }
        }
    }
}

/// Move the geometry so that its bounding box minimum sits at the origin.
pub fn normalize(shapes: &mut [Polygon]) {
    let b = bounds(shapes);
    if b.is_empty() {
        return;
    }
    translate(shapes, Pt::new(-b.min.x, -b.min.y));
}

/// Remove duplicate consecutive points, drop degenerates and force closure.
pub fn clean_ring(ring: &[Pt], eps: f64) -> Option<Vec<Pt>> {
    let mut out: Vec<Pt> = Vec::with_capacity(ring.len());
    for p in ring {
        if out.is_empty() || (*p - *out.last().unwrap()).len() > eps {
            out.push(*p);
        }
    }
    if out.len() > 1 && (out[0] - *out.last().unwrap()).len() <= eps {
        out.pop();
    }
    if out.len() < 3 || ring_area(&out).abs() < 1e-12 {
        return None;
    }
    Some(out)
}

/// Build polygons from a soup of rings by nesting depth (even = outer,
/// odd = hole of the smallest enclosing outer ring).
pub fn build_from_rings(rings: Vec<Vec<Pt>>) -> Shapes {
    let eps = 1e-9;
    let mut cleaned: Vec<Vec<Pt>> = Vec::new();
    for r in rings {
        if let Some(c) = clean_ring(&r, eps) {
            cleaned.push(c);
        }
    }
    let n = cleaned.len();
    if n == 0 {
        return Vec::new();
    }
    let areas: Vec<f64> = cleaned.iter().map(|r| ring_area(r).abs()).collect();
    let boxes: Vec<Rect> = cleaned
        .iter()
        .map(|r| {
            let mut b = Rect::empty();
            for &p in r {
                b.add(p)
            }
            b
        })
        .collect();
    // A boundary vertex is not an interior witness: two disjoint pixel islands
    // can touch at that vertex. Use a scanline interval strictly inside each
    // ring; a parent must also be larger and enclose the child's bounds.
    let reps: Vec<Pt> = cleaned
        .iter()
        .map(|ring| {
            let mut ys: Vec<f64> = ring.iter().map(|p| p.y).collect();
            ys.sort_by(f64::total_cmp);
            ys.dedup();
            let mut pair = (ys[0], ys[1]);
            for y in ys.windows(2) {
                if y[1] - y[0] > pair.1 - pair.0 {
                    pair = (y[0], y[1]);
                }
            }
            let y = (pair.0 + pair.1) * 0.5;
            let mut xs = Vec::new();
            for (i, &a) in ring.iter().enumerate() {
                let b = ring[(i + 1) % ring.len()];
                if (a.y > y) != (b.y > y) {
                    xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
                }
            }
            xs.sort_by(f64::total_cmp);
            xs.chunks_exact(2)
                .max_by(|a, b| (a[1] - a[0]).total_cmp(&(b[1] - b[0])))
                .map(|x| Pt::new((x[0] + x[1]) * 0.5, y))
                .unwrap_or(ring[0])
        })
        .collect();
    let contains = |parent: usize, child: usize| {
        let a = boxes[parent];
        let b = boxes[child];
        areas[parent] > areas[child]
            && a.min.x <= b.min.x
            && a.min.y <= b.min.y
            && a.max.x >= b.max.x
            && a.max.y >= b.max.y
            && point_in_ring(reps[child], &cleaned[parent])
    };
    let mut depth = vec![0usize; n];
    for i in 0..n {
        let mut d = 0;
        for j in 0..n {
            if i != j && contains(j, i) {
                d += 1;
            }
        }
        depth[i] = d;
    }
    let mut shapes = Shapes::new();
    let mut outer_index: Vec<Option<usize>> = vec![None; n];
    for i in 0..n {
        if depth[i] % 2 == 0 {
            outer_index[i] = Some(shapes.len());
            shapes.push(Polygon::new(cleaned[i].clone()));
        }
    }
    for i in 0..n {
        if depth[i] % 2 == 1 {
            // smallest containing ring at depth-1
            let mut best: Option<usize> = None;
            let mut best_area = f64::INFINITY;
            for j in 0..n {
                if depth[j] + 1 == depth[i] && contains(j, i) {
                    let a = areas[j];
                    if a < best_area {
                        best_area = a;
                        best = Some(j);
                    }
                }
            }
            if let Some(j) = best {
                if let Some(si) = outer_index[j] {
                    shapes[si].holes.push(cleaned[i].clone());
                }
            }
        }
    }
    shapes
}

fn seg_dist(p: Pt, a: Pt, b: Pt) -> f64 {
    let ab = b - a;
    let l2 = ab.dot(ab);
    if l2 <= 1e-18 {
        return p.dist(a);
    }
    let t = ((p - a).dot(ab) / l2).clamp(0.0, 1.0);
    p.dist(a + ab * t)
}

/// Remove duplicate and exactly collinear vertices from a closed ring.
/// No distance tolerance: corners, reversals, holes and pixel coverage stay put.
pub fn compact_ring(points: &[Pt]) -> Vec<Pt> {
    let redundant = |a: Pt, b: Pt, c: Pt| {
        let ab = b - a;
        let bc = c - b;
        ab.cross(bc) == 0. && ab.dot(bc) >= 0.
    };
    let mut out = Vec::with_capacity(points.len());
    for &p in points {
        while out.len() >= 2 && redundant(out[out.len() - 2], out[out.len() - 1], p) {
            out.pop();
        }
        if out.last() != Some(&p) {
            out.push(p);
        }
    }
    if out.len() > 1 && out.first() == out.last() {
        out.pop();
    }
    let mut start = 0;
    while out.len() - start > 3 {
        let n = out.len();
        if redundant(out[n - 2], out[n - 1], out[start]) {
            out.pop();
        } else if redundant(out[n - 1], out[start], out[start + 1]) {
            start += 1;
        } else {
            break;
        }
    }
    out.drain(..start);
    out
}

/// Ramer–Douglas–Peucker simplification of an open/closed polyline.
pub fn simplify(points: &[Pt], eps: f64) -> Vec<Pt> {
    if points.len() < 3 || eps <= 0.0 {
        return points.to_vec();
    }
    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;
    let mut stack = vec![(0usize, points.len() - 1)];
    while let Some((i, j)) = stack.pop() {
        if j <= i + 1 {
            continue;
        }
        let mut best = 0.0;
        let mut idx = i;
        for k in (i + 1)..j {
            let d = seg_dist(points[k], points[i], points[j]);
            if d > best {
                best = d;
                idx = k;
            }
        }
        if best > eps {
            keep[idx] = true;
            stack.push((i, idx));
            stack.push((idx, j));
        }
    }
    let mut out = Vec::new();
    for (i, p) in points.iter().enumerate() {
        if keep[i] {
            out.push(*p);
        }
    }
    out
}

/// All closed rings of the shapes (outer + holes), for stroke/line output.
pub fn rings(shapes: &[Polygon]) -> Vec<Vec<Pt>> {
    let mut out = Vec::new();
    for p in shapes {
        for r in p.rings() {
            out.push(r.clone());
        }
    }
    out
}

/// Horizontal scanline intersections used for hatch fill generation.
/// Returns segments in the same coordinate space as the input.
pub fn hatch_segments(shapes: &[Polygon], spacing: f64, angle_deg: f64) -> Vec<(Pt, Pt)> {
    if spacing <= 1e-6 {
        return Vec::new();
    }
    let inv = -angle_deg;
    // rotate into hatch space so hatch lines are horizontal
    let rotated: Vec<Vec<Pt>> = rings(shapes)
        .into_iter()
        .map(|r| r.into_iter().map(|p| p.rotated(inv)).collect())
        .collect();
    let mut b = Rect::empty();
    for r in &rotated {
        for p in r {
            b.add(*p);
        }
    }
    if b.is_empty() {
        return Vec::new();
    }
    let mut out = Vec::new();
    let y0 = (b.min.y / spacing).ceil() * spacing;
    let mut y = y0;
    // hard cap protects against pathological spacing values
    let mut guard = 0;
    while y <= b.max.y && guard < 200_000 {
        guard += 1;
        let mut xs: Vec<f64> = Vec::new();
        for r in &rotated {
            let n = r.len();
            for i in 0..n {
                let a = r[i];
                let c = r[(i + 1) % n];
                if (a.y > y) != (c.y > y) {
                    let t = (y - a.y) / (c.y - a.y);
                    xs.push(a.x + t * (c.x - a.x));
                }
            }
        }
        xs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let mut i = 0;
        while i + 1 < xs.len() {
            let x1 = xs[i];
            let x2 = xs[i + 1];
            if x2 - x1 > 1e-9 {
                let p1 = Pt::new(x1, y).rotated(angle_deg);
                let p2 = Pt::new(x2, y).rotated(angle_deg);
                out.push((p1, p2));
            }
            i += 2;
        }
        y += spacing;
    }
    out
}

/// Polygon-with-holes fill test used by the preview.
pub fn hit_test(shapes: &[Polygon], p: Pt) -> bool {
    for poly in shapes {
        if point_in_ring(p, &poly.outer) && !poly.holes.iter().any(|h| point_in_ring(p, h)) {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x: f64, y: f64, w: f64, h: f64) -> Vec<Pt> {
        vec![
            Pt::new(x, y),
            Pt::new(x + w, y),
            Pt::new(x + w, y + h),
            Pt::new(x, y + h),
        ]
    }

    #[test]
    fn nesting_detects_hole() {
        let rings = vec![square(0.0, 0.0, 10.0, 10.0), square(3.0, 3.0, 4.0, 4.0)];
        let shapes = build_from_rings(rings);
        assert_eq!(shapes.len(), 1);
        assert_eq!(shapes[0].holes.len(), 1);
        assert!((shapes[0].area() - (100.0 - 16.0)).abs() < 1e-9);
    }

    #[test]
    fn hatch_is_clipped() {
        let shapes = build_from_rings(vec![square(0.0, 0.0, 10.0, 10.0)]);
        let segs = hatch_segments(&shapes, 1.0, 0.0);
        assert_eq!(segs.len(), 10);
        assert!((segs[0].0.x).abs() < 1e-9);
        assert!((segs[0].1.x - 10.0).abs() < 1e-9);
    }

    #[test]
    fn compaction_preserves_closed_boundary_and_original_pixel_coverage() {
        let pts = vec![
            Pt::new(1., 0.),
            Pt::new(2., 0.),
            Pt::new(2., 1.),
            Pt::new(2., 2.),
            Pt::new(1., 2.),
            Pt::new(0., 2.),
            Pt::new(0., 1.),
            Pt::new(0., 0.),
            Pt::new(1., 0.),
        ];
        let compact = compact_ring(&pts);
        assert_eq!(compact.len(), 4);
        assert_eq!(ring_area(&pts), ring_area(&compact));
        assert_eq!(
            crate::raster::rasterize_rings(&[pts], 4, 4, |p| (p.x, p.y)),
            crate::raster::rasterize_rings(&[compact], 4, 4, |p| (p.x, p.y))
        );
    }

    #[test]
    fn compaction_keeps_tiny_corners_and_direction_reversals() {
        for pts in [
            vec![
                Pt::new(0., 0.),
                Pt::new(1., 1e-9),
                Pt::new(2., 0.),
                Pt::new(1., 2.),
            ],
            vec![
                Pt::new(0., 0.),
                Pt::new(1., 0.),
                Pt::new(0., 0.),
                Pt::new(0., 2.),
                Pt::new(2., 2.),
                Pt::new(2., 0.),
            ],
        ] {
            assert_eq!(compact_ring(&pts), pts);
        }
    }

    #[test]
    fn simplify_keeps_corners() {
        let mut pts = vec![Pt::new(0.0, 0.0), Pt::new(5.0, 0.0), Pt::new(10.0, 0.0)];
        pts.push(Pt::new(10.0, 10.0));
        let s = simplify(&pts, 0.01);
        assert_eq!(s.len(), 3);
    }

    #[test]
    fn rotate_roundtrip() {
        let mut shapes = build_from_rings(vec![square(0.0, 0.0, 2.0, 2.0)]);
        rotate(&mut shapes, 90.0, Pt::new(1.0, 1.0));
        let b = bounds(&shapes);
        assert!((b.width() - 2.0).abs() < 1e-9);
        assert!((b.height() - 2.0).abs() < 1e-9);
    }
}
