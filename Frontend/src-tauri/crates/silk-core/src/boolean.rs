//! Native vector Boolean normalization for overlapping artwork. No raster pass.
use crate::geom::Shapes;
use crate::geom::{self, Pt};

#[derive(Clone, Copy)]
pub enum Operation {
    Union,
    Intersect,
    Subtract,
    Inset(f32),
    Outset(f32),
}
pub fn inset(shapes: &[crate::Polygon], radius: f64, tolerance: f32) -> Result<Shapes, String> {
    resolve(
        &oriented_rings(shapes),
        &[],
        false,
        Operation::Inset(radius as f32),
        tolerance,
    )
}
pub fn outset(shapes: &[crate::Polygon], radius: f64, tolerance: f32) -> Result<Shapes, String> {
    resolve(
        &oriented_rings(shapes),
        &[],
        false,
        Operation::Outset(radius as f32),
        tolerance,
    )
}
fn oriented_rings(shapes: &[crate::Polygon]) -> Vec<Vec<Pt>> {
    shapes
        .iter()
        .flat_map(|p| {
            p.rings().enumerate().map(|(index, ring)| {
                let mut ring = ring.clone();
                if (geom::ring_area(&ring) > 0.) != (index == 0) {
                    ring.reverse()
                }
                ring
            })
        })
        .collect()
}
pub fn union(shapes: &Shapes) -> Result<Shapes, String> {
    union_with_tolerance(shapes, 0.00001)
}
pub fn union_with_tolerance(shapes: &Shapes, tolerance: f32) -> Result<Shapes, String> {
    resolve(
        &oriented_rings(shapes),
        &[],
        false,
        Operation::Union,
        tolerance,
    )
}
pub fn resolve_rings(rings: &[Vec<Pt>], even_odd: bool, tolerance: f32) -> Result<Shapes, String> {
    resolve(rings, &[], even_odd, Operation::Union, tolerance)
}
pub fn combine(
    left: &Shapes,
    right: &Shapes,
    operation: Operation,
    tolerance: f32,
) -> Result<Shapes, String> {
    resolve(
        &oriented_rings(left),
        &oriented_rings(right),
        false,
        operation,
        tolerance,
    )
}

#[cfg(windows)]
fn resolve(
    left: &[Vec<Pt>],
    right: &[Vec<Pt>],
    even_odd: bool,
    operation: Operation,
    tolerance: f32,
) -> Result<Shapes, String> {
    use std::sync::{Arc, Mutex};
    use windows::{
        core::*,
        Win32::Graphics::Direct2D::{Common::*, *},
    };
    use windows_numerics::Vector2;
    #[implement(ID2D1SimplifiedGeometrySink)]
    struct Collector {
        rings: Arc<Mutex<Vec<Vec<Pt>>>>,
        current: Mutex<Vec<Pt>>,
    }
    impl ID2D1SimplifiedGeometrySink_Impl for Collector_Impl {
        fn SetFillMode(&self, _: D2D1_FILL_MODE) {}
        fn SetSegmentFlags(&self, _: D2D1_PATH_SEGMENT) {}
        fn BeginFigure(&self, p: &Vector2, _: D2D1_FIGURE_BEGIN) {
            *self.current.lock().unwrap() = vec![Pt::new(p.X as f64, p.Y as f64)];
        }
        fn AddLines(&self, points: *const Vector2, count: u32) {
            if count != 0 {
                for p in unsafe { std::slice::from_raw_parts(points, count as usize) } {
                    self.current
                        .lock()
                        .unwrap()
                        .push(Pt::new(p.X as f64, p.Y as f64));
                }
            }
        }
        fn AddBeziers(&self, _: *const D2D1_BEZIER_SEGMENT, _: u32) {}
        fn EndFigure(&self, _: D2D1_FIGURE_END) {
            let r = std::mem::take(&mut *self.current.lock().unwrap());
            if r.len() >= 3 {
                self.rings.lock().unwrap().push(r);
            }
        }
        fn Close(&self) -> windows::core::Result<()> {
            Ok(())
        }
    }
    unsafe fn path(
        factory: &ID2D1Factory,
        rings: &[Vec<Pt>],
        even_odd: bool,
    ) -> windows::core::Result<ID2D1PathGeometry> {
        let source = factory.CreatePathGeometry()?;
        let sink = source.Open()?;
        sink.SetFillMode(if even_odd {
            D2D1_FILL_MODE_ALTERNATE
        } else {
            D2D1_FILL_MODE_WINDING
        });
        for points in rings {
            if points.len() >= 3 {
                let point = |p: Pt| Vector2 {
                    X: p.x as f32,
                    Y: p.y as f32,
                };
                sink.BeginFigure(point(points[0]), D2D1_FIGURE_BEGIN_FILLED);
                for &p in &points[1..] {
                    sink.AddLine(point(p));
                }
                sink.EndFigure(D2D1_FIGURE_END_CLOSED);
            }
        }
        sink.Close()?;
        Ok(source)
    }
    unsafe fn run(
        left: &[Vec<Pt>],
        right: &[Vec<Pt>],
        even_odd: bool,
        operation: Operation,
        tolerance: f32,
    ) -> windows::core::Result<Shapes> {
        let factory: ID2D1Factory = D2D1CreateFactory(D2D1_FACTORY_TYPE_SINGLE_THREADED, None)?;
        let source = path(&factory, left, even_odd)?;
        let other = if let Operation::Inset(radius) | Operation::Outset(radius) = operation {
            let border = factory.CreatePathGeometry()?;
            let sink = border.Open()?;
            let style = factory.CreateStrokeStyle(
                &D2D1_STROKE_STYLE_PROPERTIES {
                    startCap: D2D1_CAP_STYLE_ROUND,
                    endCap: D2D1_CAP_STYLE_ROUND,
                    dashCap: D2D1_CAP_STYLE_ROUND,
                    lineJoin: D2D1_LINE_JOIN_ROUND,
                    miterLimit: 1.,
                    dashStyle: D2D1_DASH_STYLE_SOLID,
                    dashOffset: 0.,
                },
                None,
            )?;
            source.Widen(radius * 2., &style, None, tolerance, &sink)?;
            sink.Close()?;
            border
        } else {
            path(&factory, right, false)?
        };
        let combined = factory.CreatePathGeometry()?;
        let combined_sink = combined.Open()?;
        source.CombineWithGeometry(
            &other,
            match operation {
                Operation::Union | Operation::Outset(_) => D2D1_COMBINE_MODE_UNION,
                Operation::Intersect => D2D1_COMBINE_MODE_INTERSECT,
                Operation::Subtract | Operation::Inset(_) => D2D1_COMBINE_MODE_EXCLUDE,
            },
            None,
            tolerance,
            &combined_sink,
        )?;
        combined_sink.Close()?;
        let rings = Arc::new(Mutex::new(Vec::new()));
        let collector: ID2D1SimplifiedGeometrySink = Collector {
            rings: rings.clone(),
            current: Mutex::new(Vec::new()),
        }
        .into();
        combined.Simplify(
            D2D1_GEOMETRY_SIMPLIFICATION_OPTION_LINES,
            None,
            tolerance,
            &collector,
        )?;
        collector.Close()?;
        let data = std::mem::take(&mut *rings.lock().unwrap());
        Ok(geom::build_from_rings(data))
    }
    unsafe { run(left, right, even_odd, operation, tolerance) }
        .map_err(|e| format!("矢量图案合并失败: {e}"))
}
#[cfg(not(windows))]
fn resolve(
    _left: &[Vec<Pt>],
    _right: &[Vec<Pt>],
    _even_odd: bool,
    _operation: Operation,
    _tolerance: f32,
) -> Result<Shapes, String> {
    Err("矢量布尔合并需要 Windows".into())
}
