//! One output scene feeds preview, online placement and offline export.
use crate::geom::{self, Polygon, Pt, Rect, Shapes};
use crate::scene::DrawKind;

/// 默认按原图像素限制最终拟合，优先保留眼部细线与发梢。
pub const IMAGE_CURVE_ERROR_PIXELS: f64 = 0.35;

#[derive(Clone, Debug)]
pub struct OutputScene {
    pub curve_regions: Vec<Vec<crate::curve::Path>>,
    pub curve_lines: Vec<crate::curve::Path>,
    pub polygons: Shapes,
    pub lines: Vec<Vec<Pt>>,
    pub width: f64,
    pub notes: Vec<String>,
}

impl OutputScene {
    pub fn bounds(&self) -> Rect {
        let mut b = geom::bounds(&self.polygons);
        for line in &self.lines {
            for &p in line {
                b.union(Rect { min: p, max: p }.expand(self.width / 2.0));
            }
        }
        for r in self.curve_regions.iter().flatten() {
            b.union(r.bounds());
        }
        for r in &self.curve_lines {
            b.union(r.bounds().expand(self.width / 2.));
        }
        b
    }
    pub fn center(&mut self) {
        let c = self.bounds().center();
        geom::translate(&mut self.polygons, Pt::ZERO - c);
        for r in self.curve_regions.iter_mut().flatten() {
            *r = r.translated(Pt::ZERO - c);
        }
        for r in &mut self.curve_lines {
            *r = r.translated(Pt::ZERO - c);
        }
        for line in &mut self.lines {
            for p in line {
                *p = *p - c;
            }
        }
    }
    /// A layer without native voids can use area-checked triangle decomposition.
    pub fn triangles(&self) -> Result<Shapes, String> {
        let mut out = Vec::new();
        for polygon in &self.polygons {
            if polygon.holes.is_empty() {
                out.push(polygon.clone());
                continue;
            }
            // Earcut's split repair recurses. Photo negatives can have thousands
            // of touching counters; use bounded-stack scanline bands directly.
            if polygon.holes.len() > 64 || polygon.rings().map(Vec::len).sum::<usize>() > 2048 {
                let triangles = scanline_triangles(polygon)?;
                let area: f64 = triangles.iter().map(Polygon::area).sum();
                if (area - polygon.area()).abs() > 1e-7_f64.max(polygon.area() * 1e-7) {
                    return Err("孔洞分解面积校验失败；未导出".into());
                }
                out.extend(triangles);
                continue;
            }
            let output_start = out.len();
            let mut vertices = Vec::new();
            let mut holes = Vec::new();
            for (i, ring) in polygon.rings().enumerate() {
                if i > 0 {
                    holes.push(vertices.len() / 2);
                }
                for p in ring {
                    vertices.extend([p.x, p.y]);
                }
            }
            let indices =
                earcutr::earcut(&vertices, &holes, 2).map_err(|e| format!("孔洞分解失败: {e}"))?;
            let mut area = 0.0;
            for tri in indices.chunks_exact(3) {
                let ring = tri
                    .iter()
                    .map(|&i| Pt::new(vertices[2 * i], vertices[2 * i + 1]))
                    .collect();
                let p = Polygon::new(ring);
                area += p.area();
                out.push(p);
            }
            if (area - polygon.area()).abs() > 1e-7_f64.max(polygon.area() * 1e-7) {
                // Ear clipping can reject touching hole boundaries produced
                // by diagonal pixels. Exact scanline bands preserve those
                // boundaries without changing resolution or simplification.
                out.truncate(output_start);
                let fallback = scanline_triangles(polygon)?;
                let area: f64 = fallback.iter().map(Polygon::area).sum();
                if (area - polygon.area()).abs() > 1e-7_f64.max(polygon.area() * 1e-7) {
                    return Err("孔洞分解面积校验失败；未导出".into());
                }
                out.extend(fallback);
            }
        }
        Ok(out)
    }
}

fn scanline_triangles(polygon: &Polygon) -> Result<Shapes, String> {
    let mut ys: Vec<f64> = polygon.rings().flatten().map(|p| p.y).collect();
    ys.sort_by(f64::total_cmp);
    ys.dedup();
    let edges: Vec<_> = polygon
        .rings()
        .flat_map(|ring| {
            ring.iter().enumerate().filter_map(move |(i, &a)| {
                let b = ring[(i + 1) % ring.len()];
                (a.y != b.y).then_some((a, b))
            })
        })
        .collect();
    let mut out = Vec::new();
    for band in ys.windows(2) {
        let (y0, y1) = (band[0], band[1]);
        let mid = (y0 + y1) * 0.5;
        let mut intersections: Vec<_> = edges
            .iter()
            .filter(|(a, b)| (a.y > mid) != (b.y > mid))
            .map(|&(a, b)| {
                let x = |y| a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y);
                (x(mid), x(y0), x(y1))
            })
            .collect();
        intersections.sort_by(|a, b| a.0.total_cmp(&b.0));
        if intersections.len() % 2 != 0 {
            return Err("孔洞边界未闭合；未导出".into());
        }
        for pair in intersections.chunks_exact(2) {
            let (a, b) = (pair[0], pair[1]);
            let points = [
                Pt::new(a.1, y0),
                Pt::new(b.1, y0),
                Pt::new(b.2, y1),
                Pt::new(a.2, y1),
            ];
            for indices in [[0, 1, 2], [0, 2, 3]] {
                let triangle = Polygon::new(indices.map(|i| points[i]).to_vec());
                if triangle.area() > 1e-18 {
                    out.push(triangle)
                }
            }
            if out.len() > 500_000 {
                return Err("孔洞分解超出实体预算，请减少图片复杂度".into());
            }
        }
    }
    Ok(out)
}

pub fn prepare(
    shapes: &[Polygon],
    kind: DrawKind,
    width: f64,
    gap: f64,
    angle: f64,
) -> Result<OutputScene, String> {
    if shapes.is_empty() {
        return Err("没有可输出的几何".into());
    }
    for p in shapes {
        for r in p.rings() {
            if r.len() < 3
                || r.iter().any(|p| {
                    !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > 1e6 || p.y.abs() > 1e6
                })
            {
                return Err("轮廓包含非法坐标或退化区域".into());
            }
        }
    }
    let mut scene = OutputScene {
        curve_regions: Vec::new(),
        curve_lines: Vec::new(),
        polygons: Vec::new(),
        lines: Vec::new(),
        width: 0.0,
        notes: Vec::new(),
    };
    match kind {
        DrawKind::Shape => scene.polygons = shapes.to_vec(),
        DrawKind::Knockout => {
            let b = geom::bounds(shapes);
            let b = b.expand(0.2_f64.max(b.width().max(b.height()) * 0.02));
            let mut rings = vec![vec![
                b.min,
                Pt::new(b.max.x, b.min.y),
                b.max,
                Pt::new(b.min.x, b.max.y),
            ]];
            rings.extend(geom::rings(shapes));
            scene.polygons = geom::build_from_rings(rings);
        }
        DrawKind::Line => {
            if !width.is_finite()
                || !gap.is_finite()
                || !angle.is_finite()
                || width <= 0.0
                || gap < 0.0
            {
                return Err("线宽必须大于0，间隔必须为非负数".into());
            }
            scene.width = width;
            scene.lines = geom::rings(shapes)
                .into_iter()
                .map(|mut r| {
                    r.push(r[0]);
                    r
                })
                .collect();
            // Tangent strokes leave antialias seams (and marginal physical
            // coverage) in dense QR/logo fills. At zero clear gap overlap 15%
            // inside the same clipped outline; explicit positive gaps retain
            // their requested physical meaning.
            let pitch = if gap == 0.0 {
                width * 0.85
            } else {
                width + gap
            };
            let b = geom::bounds(shapes);
            if (b.width() + b.height()) / pitch > 20000.0 {
                return Err(format!(
                    "当前尺寸和线宽/间隔将生成约 {:.0} 条扫描线，超过 20000 条预算；请缩小内容、增大线宽或间隔，或改用 Shape",
                    (b.width() + b.height()) / pitch
                ));
            }
            scene.lines.extend(
                geom::hatch_segments(shapes, pitch, angle)
                    .into_iter()
                    .filter(|(a, b)| a.dist(*b) > width)
                    .map(|(a, b)| {
                        let d = (b - a) / a.dist(b) * (width / 2.0);
                        vec![a + d, b - d]
                    }),
            );
            scene
                .notes
                .push("Line：轮廓＋密集填充；零间隔时轻微重叠，避免细条纹；边缘按线宽展开".into());
        }
    }
    scene.center();
    Ok(scene)
}

/// Image path: native arc boundaries and finite-width inset fill. Text keeps
/// its existing representation. Zero curve error requests exact source edges.
/// 原生 Shape 不允许拟合后边界相交。按闭环回退，保住其余安全圆弧。
fn fit_image_regions(shapes: &[Polygon], error: f64) -> Vec<Vec<crate::curve::Path>> {
    let mut paths: Vec<Vec<_>> = shapes
        .iter()
        .map(|p| p.rings().map(|r| crate::curve::fit(r, error)).collect())
        .collect();
    if error <= 0. {
        return paths;
    }
    let original: Vec<_> = shapes.iter().flat_map(|p| p.rings()).collect();
    let mut restored = vec![false; original.len()];
    let mut retries = vec![0u32; original.len()];
    for _ in 0..5 {
        // 校验坐标按拟合误差归一化，避免固定网格在毫米坐标下退化为全边两两比较。
        let flat: Vec<_> = paths
            .iter()
            .flatten()
            .map(|r| {
                r.flatten((error / 16.).max(1e-7))
                    .into_iter()
                    .map(|p| p / error)
                    .collect()
            })
            .collect();
        let flags = crate::preservation::crossing_flags(&flat);
        let mut changed = false;
        for (i, path) in paths.iter_mut().flatten().enumerate() {
            if flags[i] && !restored[i] {
                // 只有接近相邻边界的闭环缩小拟合误差，先保留安全的曲线，
                // 连续三次仍不安全才回退；一次局部碰撞不让整个圆环变回台阶。
                if retries[i] < 3 {
                    retries[i] += 1;
                    *path = crate::curve::fit(original[i], error / 2f64.powi(retries[i] as i32));
                } else {
                    *path = crate::curve::Path::line(original[i], true);
                    restored[i] = true;
                }
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }
    paths
}

pub fn prepare_image(
    shapes: &[Polygon],
    kind: DrawKind,
    width: f64,
    gap: f64,
    angle: f64,
    error: f64,
) -> Result<OutputScene, String> {
    if !error.is_finite() || error < 0. {
        return Err("圆弧误差必须为非负有限数".into());
    }
    if shapes.is_empty()
        || shapes
            .iter()
            .flat_map(|p| p.rings())
            .any(|r| r.len() < 3 || r.iter().any(|p| !p.x.is_finite() || !p.y.is_finite()))
    {
        return Err("图片轮廓为空或包含非法坐标".into());
    }
    let regions = fit_image_regions(shapes, error);
    let flat: Shapes = regions
        .iter()
        .map(|p| Polygon {
            outer: p[0].flatten((error / 8.).max(1e-6)),
            holes: p[1..]
                .iter()
                .map(|r| r.flatten((error / 8.).max(1e-6)))
                .collect(),
        })
        .collect();
    // Do not allocate a full polygon clone only to clear it in both modes.
    let mut scene = OutputScene {
        curve_regions: vec![],
        curve_lines: vec![],
        polygons: vec![],
        lines: vec![],
        width: 0.,
        notes: vec![],
    };
    let c = geom::bounds(&flat).center();
    if kind == DrawKind::Shape {
        scene.polygons.clear();
        scene.curve_regions = regions
            .into_iter()
            .map(|p| p.into_iter().map(|r| r.translated(Pt::ZERO - c)).collect())
            .collect();
        scene.center();
    } else if kind == DrawKind::Line {
        if width <= 0. || !width.is_finite() || gap < 0. || !gap.is_finite() {
            return Err("线宽必须为正数，间隔非负".into());
        }
        drop(regions);
        // Raster polygons are separate connected components with their own
        // holes. Inset each independently instead of widening/Booleaning a
        // giant geometry containing thousands of unrelated photo details.
        // This bounds Direct2D's temporary working set and checks each input
        // component, so one vanished island cannot be hidden by a split elsewhere.
        let mut inset = Vec::new();
        for polygon in &flat {
            let part = crate::boolean::inset(
                std::slice::from_ref(polygon),
                width / 2.,
                (width / 64.).min(0.0001).max(1e-7) as f32,
            )?;
            if part.is_empty() {
                return Err(
                    "当前线宽无法保留全部图片小元素；请减小线宽或使用Shape，未省略元素".into(),
                );
            }
            inset.extend(part);
        }
        scene.polygons.clear();
        scene.width = width;
        let fitted = fit_image_regions(&inset, error);
        // Clip fill against the boundary actually emitted. Fitting the outline
        // but retaining the old inset for hatch ends leaves exposed round caps
        // (or uncovered slits) when the fitting error exceeds the line radius.
        let fill_error = (width / 256.).min(0.0001).max(1e-7);
        let fill: Shapes = fitted
            .iter()
            .map(|p| Polygon {
                outer: p[0].flatten(fill_error),
                holes: p[1..].iter().map(|r| r.flatten(fill_error)).collect(),
            })
            .collect();
        scene.curve_lines = fitted.into_iter().flatten().collect();
        drop(inset);
        let pitch = if gap == 0. { width * 0.8 } else { width + gap };
        let b = geom::bounds(&fill);
        if (b.width() + b.height()) / pitch > 20000. {
            return Err("填充扫描线超过20000条预算，请调整线宽/尺寸或使用Shape".into());
        }
        scene.lines = geom::hatch_segments(&fill, pitch, angle)
            .into_iter()
            .map(|(a, b)| vec![a, b])
            .collect();
        scene.center();
        scene
            .notes
            .push("Line：内偏置边界＋有限宽填充，保留短填充线；过细元素会明确提示".into());
    } else {
        return Err("图片只支持Shape和Line".into());
    }
    Ok(scene)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn donut() -> Shapes {
        vec![Polygon {
            outer: vec![
                Pt::new(10., 20.),
                Pt::new(20., 20.),
                Pt::new(20., 30.),
                Pt::new(10., 30.),
            ],
            holes: vec![vec![
                Pt::new(12., 22.),
                Pt::new(18., 22.),
                Pt::new(18., 28.),
                Pt::new(12., 28.),
            ]],
        }]
    }
    #[test]
    fn all_modes_have_one_center_and_preserve_counters() {
        for kind in [DrawKind::Shape, DrawKind::Line, DrawKind::Knockout] {
            let s = prepare(&donut(), kind, 0.08, 0.08, 45.).unwrap();
            assert!(s.bounds().center().len() < 1e-9);
            if kind == DrawKind::Shape {
                assert!(!geom::hit_test(&s.polygons, Pt::ZERO));
            }
            if kind == DrawKind::Knockout {
                assert!(geom::hit_test(&s.polygons, Pt::ZERO));
            }
        }
    }
    #[test]
    fn no_void_fallback_preserves_area() {
        let s = prepare(&donut(), DrawKind::Shape, 0.08, 0.08, 45.).unwrap();
        let triangles = s.triangles().unwrap();
        assert!(triangles.iter().all(|p| p.holes.is_empty()));
        assert!((triangles.iter().map(Polygon::area).sum::<f64>() - 64.).abs() < 1e-8);
        assert!(!geom::hit_test(&triangles, Pt::ZERO));
    }

    #[test]
    fn dense_photo_negative_uses_bounded_stack_and_preserves_area() {
        let mut shapes = Vec::new();
        for y in 0..20 {
            for x in 0..20 {
                let (x, y) = (x as f64, y as f64);
                shapes.push(Polygon::new(vec![
                    Pt::new(x, y),
                    Pt::new(x + 0.6, y),
                    Pt::new(x + 0.6, y + 0.6),
                    Pt::new(x, y + 0.6),
                ]));
            }
        }
        let s = prepare(&shapes, DrawKind::Knockout, 0.08, 0.08, 45.).unwrap();
        let area: f64 = s.polygons.iter().map(Polygon::area).sum();
        let triangles = s.triangles().unwrap();
        assert!((triangles.iter().map(Polygon::area).sum::<f64>() - area).abs() < 1e-7);
    }
    #[test]
    fn scanline_decomposition_preserves_touching_holes_and_sloped_edges() {
        let p = Polygon {
            outer: vec![
                Pt::new(0., 0.),
                Pt::new(8., 0.),
                Pt::new(6., 8.),
                Pt::new(0., 8.),
            ],
            holes: vec![
                vec![
                    Pt::new(1., 1.),
                    Pt::new(3., 1.),
                    Pt::new(3., 3.),
                    Pt::new(1., 3.),
                ],
                vec![
                    Pt::new(3., 3.),
                    Pt::new(5., 3.),
                    Pt::new(5., 5.),
                    Pt::new(3., 5.),
                ],
            ],
        };
        let triangles = scanline_triangles(&p).unwrap();
        assert!((triangles.iter().map(Polygon::area).sum::<f64>() - p.area()).abs() < 1e-9);
        assert!(!geom::hit_test(&triangles, Pt::new(2., 2.)));
        assert!(!geom::hit_test(&triangles, Pt::new(4., 4.)));
        assert!(geom::hit_test(&triangles, Pt::new(0.5, 4.)));
    }
}
