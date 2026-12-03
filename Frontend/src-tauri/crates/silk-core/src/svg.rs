//! SVG -> polygons. Plain paths remain vectors; compositing effects are rendered
//! with bounded resources before tracing their visible ink coverage.
use crate::{
    boolean::{self, Operation},
    geom::{self, Pt, Shapes},
    scene,
};
use std::sync::Arc;
use usvg::{
    tiny_skia_path::{Path, PathSegment},
    Node, Paint,
};

pub struct Document {
    tree: usvg::Tree,
    composited: bool,
    pub name: String,
}
pub fn is_svg(bytes: &[u8], name: &str) -> bool {
    name.to_ascii_lowercase().ends_with(".svg")
        || std::str::from_utf8(&bytes[..bytes.len().min(4096)]).is_ok_and(|s| s.contains("<svg"))
}
impl Document {
    pub fn parse(bytes: &[u8], name: &str) -> Result<Self, String> {
        if bytes.len() > 64 * 1024 * 1024 {
            return Err("SVG 文件超过64 MiB".into());
        }
        let text = std::str::from_utf8(bytes).map_err(|_| "SVG 需要 UTF-8 编码")?;
        // Many genuine SVG 1.1 assets contain the standard external DOCTYPE.
        // roxmltree does not resolve external entities unless explicitly given
        // a resolver; leave that unset, allowing the declaration without I/O.
        let xml = usvg::roxmltree::Document::parse_with_options(
            text,
            usvg::roxmltree::ParsingOptions {
                allow_dtd: true,
                ..Default::default()
            },
        )
        .map_err(|e| format!("SVG XML 无效: {e}"))?;
        let mut has_text = false;
        for n in xml.descendants().filter(|n| n.is_element()) {
            match n.tag_name().name() {
                "image" => {
                    return Err(
                        "SVG 含嵌入图片：当前仅导入真实矢量，请将图片单独作为位图导入".into(),
                    )
                }
                "foreignObject" => return Err("SVG 含 foreignObject，无法作为 PCB 矢量导入".into()),
                "text" => has_text = true,
                "use" => {
                    if let Some(href) = n
                        .attributes()
                        .find(|a| a.name() == "href")
                        .map(|a| a.value())
                    {
                        let id = href
                            .strip_prefix('#')
                            .ok_or("SVG 外部 use 引用不受支持，请内嵌为路径")?;
                        if !xml.descendants().any(|n| n.attribute("id") == Some(id)) {
                            return Err(format!("SVG use 引用不存在: {id}"));
                        }
                    }
                }
                _ => {}
            }
        }
        let mut options = usvg::Options::default();
        // No external files or raster image resolvers. Pure paths do not scan fonts.
        options.image_href_resolver = usvg::ImageHrefResolver {
            resolve_data: Box::new(|_, _, _| None),
            resolve_string: Box::new(|_, _| None),
        };
        if has_text {
            // Only SVGs containing actual text need font discovery. Keep the
            // database with this document, not in a process-lifetime global.
            let mut fonts = usvg::fontdb::Database::new();
            fonts.load_system_fonts();
            options.fontdb = Arc::new(fonts);
            options.font_family = "Microsoft YaHei".into();
        }
        let tree =
            usvg::Tree::from_xmltree(&xml, &options).map_err(|e| format!("SVG 解析失败: {e}"))?;
        let composited = validate_group(tree.root())?;
        if tree.root().children().is_empty() {
            return Err("SVG 没有可见矢量路径".into());
        }
        Ok(Self {
            tree,
            composited,
            name: name.into(),
        })
    }
    pub fn size(&self) -> (f64, f64) {
        (
            self.tree.size().width() as f64,
            self.tree.size().height() as f64,
        )
    }
    pub fn shapes(
        &self,
        width: f64,
        height: f64,
        keep_ratio: bool,
        tolerance: f64,
        white_cutout: bool,
        max_points: usize,
    ) -> Result<(Shapes, Vec<String>), String> {
        self.shapes_with_source_frame(width,height,keep_ratio,tolerance,white_cutout,max_points)
            .map(|(s,n,_)|(s,n))
    }
    /// Preserve source coordinates for the original-image comparison only.
    pub fn shapes_with_source_frame(
        &self, width:f64, height:f64, keep_ratio:bool, tolerance:f64,
        white_cutout:bool, max_points:usize,
    ) -> Result<(Shapes, Vec<String>, [f64;4]), String> {
        if ![width, height, tolerance]
            .iter()
            .all(|v| v.is_finite() && *v > 0.)
        {
            return Err("SVG 宽高和曲线误差必须是大于0的有限数".into());
        }
        if self.composited {
            return self.composited_shapes(width, height, keep_ratio, tolerance, white_cutout, max_points);
        }
        let (sw, sh) = self.size();
        let mut gain = (width / sw).max(if keep_ratio { width / sw } else { height / sh });
        let mut final_shapes = Vec::new();
        let mut source_frame = [0.;4];
        // Refine again if cropping/clipping means the final fit enlarges curves.
        // The tolerance is a physical error, not a fixed number of samples.
        for _ in 0..5 {
            let mut collector = Collector {
                ops: Vec::new(),
                tolerance: tolerance / gain,
                max_points,
                points: 0,
                white_cutout,
            };
            collector.group(self.tree.root(), Matrix::identity(), None, false)?;
            let mut shapes = collector.finish()?;
            if shapes.is_empty() {
                return Err("SVG 单色轮廓为空；请检查填充、白色镂空和裁剪".into());
            }
            let b = geom::bounds(&shapes);
            source_frame = [b.min.x,b.min.y,b.width(),b.height()];
            let sx = width / b.width();
            let sy = if keep_ratio { sx } else { height / b.height() };
            let actual_gain = sx.max(sy);
            if actual_gain > gain * 1.000001 {
                gain = actual_gain * 1.01;
                continue;
            }
            geom::scale(&mut shapes, sx, -sy);
            geom::normalize(&mut shapes);
            if scene::point_count(&shapes) > max_points {
                return Err(format!(
                    "SVG 轮廓超过 {max_points} 点预算，请调大曲线误差或简化源文件"
                ));
            }
            final_shapes = shapes;
            break;
        }
        if final_shapes.is_empty() {
            return Err("SVG 裁剪后的尺寸未收敛，请检查源文件中极小的可见区域".into());
        }
        Ok((final_shapes, vec![],source_frame))
    }

    /// Bounded transparent rendering for display; never used as an external
    /// resource resolver and never replaces direct plain-vector import.
    pub fn preview_image(&self, max_side:u32) -> Result<crate::raster::ImageData,String> {
        let size=self.tree.size();
        let scale=max_side.clamp(1,2048) as f32/size.width().max(size.height());
        let w=(size.width()*scale).ceil().max(1.) as u32;
        let h=(size.height()*scale).ceil().max(1.) as u32;
        let mut pix=resvg::tiny_skia::Pixmap::new(w,h).ok_or("SVG 预览缓冲区分配失败")?;
        resvg::render(&self.tree,resvg::tiny_skia::Transform::from_scale(scale,scale),&mut pix.as_mut());
        // PNG/ImageData use straight alpha; tiny-skia uses premultiplied alpha.
        let rgba=pix.data().chunks_exact(4).flat_map(|p|{
            let a=u32::from(p[3]);
            let c=|v:u8| if a==0 {0} else {((u32::from(v)*255+a/2)/a).min(255) as u8};
            [c(p[0]),c(p[1]),c(p[2]),p[3]]
        }).collect();
        Ok(crate::raster::ImageData::new(rgba,w as usize,h as usize,&self.name))
    }

    fn composited_shapes(
        &self,
        width: f64,
        height: f64,
        keep_ratio: bool,
        tolerance: f64,
        white_cutout: bool,
        max_points: usize,
    ) -> Result<(Shapes, Vec<String>, [f64;4]), String> {
        use crate::{raster::{ImageData, MaskOptions}, scene::ImageFit};
        // Filters and masks describe rendered coverage, not additional solid
        // paths. Keep their compositing order instead of ignoring their effects.
        // Never use viewport dimensions as an unbounded allocation request.
        let size = self.tree.size();
        let longest = size.width().max(size.height());
        let side = (longest * 4.).clamp(1024., 2048.);
        let scale = side / longest;
        let w = (size.width() * scale).ceil().max(1.) as u32;
        let h = (size.height() * scale).ceil().max(1.) as u32;
        let mut pixels = resvg::tiny_skia::Pixmap::new(w, h)
            .ok_or("SVG 效果合成缓冲区分配失败")?;
        resvg::render(
            &self.tree,
            resvg::tiny_skia::Transform::from_scale(scale, scale),
            &mut pixels.as_mut(),
        );
        // resvg output is premultiplied RGBA. Trace visible alpha, and only
        // treat actual achromatic white as knockout when explicitly enabled.
        // Low-alpha glow tails must not become solid silk or a viewport frame.
        let rgba = pixels.data().chunks_exact(4).flat_map(|p| {
            let a = p[3];
            let white = white_cutout && a != 0 && p[..3].iter().all(|&c| u32::from(c) * 255 >= u32::from(a) * 254);
            [0, 0, 0, if white { 0 } else { a }]
        }).collect();
        let image = ImageData::new(rgba, w as usize, h as usize, &self.name);
        let (mut shapes, _, pitch, mut source_frame) = scene::image_to_shapes_with_source_frame(
            &image,
            &MaskOptions {
                alpha_only: true,
                alpha_threshold: 128,
                denoise: false,
                crop: true,
                ..Default::default()
            },
            &ImageFit {
                width,
                height,
                keep_ratio,
                eps_px: (tolerance * f64::from(w) / width).min(0.2),
                subpixel: true,
            },
            max_points,
            None, None,
        )?;
        // Rendered pixel coordinates back to the original SVG viewport.
        for value in &mut source_frame { *value /= f64::from(scale); }
        // Subpixel interpolation can extend a fraction beyond the binary crop.
        // Fit the actual final contours, as on the direct vector route.
        let bounds = geom::bounds(&shapes);
        let sx = width / bounds.width();
        let sy = if keep_ratio { sx } else { height / bounds.height() };
        geom::scale(&mut shapes, sx, sy);
        geom::normalize(&mut shapes);
        Ok((shapes, vec![format!(
            "SVG 蒙版/滤镜已合成为单色轮廓，保留可见主体；光晕按半透明度边界取形，采样精度约 {:.4} mm",
            pitch * sx.max(sy)
        )], source_frame))
    }
}
fn validate_group(group: &usvg::Group) -> Result<bool, String> {
    let mut composited = group.mask().is_some() || !group.filters().is_empty();
    for node in group.children() {
        match node {
            Node::Group(g) => composited |= validate_group(g)?,
            Node::Text(t) => {
                if t.flattened().children().is_empty() {
                    return Err("SVG 文字缺少可用字体，请转成路径后导入".into());
                }
                composited |= validate_group(t.flattened())?
            }
            Node::Image(_) => return Err("SVG 包含非路径图片，不能静默省略".into()),
            Node::Path(p) => {
                for paint in p
                    .fill()
                    .map(|f| f.paint())
                    .into_iter()
                    .chain(p.stroke().map(|s| s.paint()))
                {
                    if matches!(paint, Paint::Pattern(_)) {
                        composited = true;
                    }
                }
            }
        }
    }
    Ok(composited)
}
#[derive(Clone, Copy)]
struct Matrix {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
}
impl Matrix {
    fn identity() -> Self {
        Self {
            a: 1.,
            b: 0.,
            c: 0.,
            d: 1.,
            e: 0.,
            f: 0.,
        }
    }
    fn from(t: usvg::Transform) -> Self {
        Self {
            a: t.sx as f64,
            b: t.ky as f64,
            c: t.kx as f64,
            d: t.sy as f64,
            e: t.tx as f64,
            f: t.ty as f64,
        }
    }
    fn point(self, p: usvg::tiny_skia_path::Point) -> Pt {
        Pt::new(
            self.a * p.x as f64 + self.c * p.y as f64 + self.e,
            self.b * p.x as f64 + self.d * p.y as f64 + self.f,
        )
    }
    fn mul(self, r: Self) -> Self {
        Self {
            a: self.a * r.a + self.c * r.b,
            b: self.b * r.a + self.d * r.b,
            c: self.a * r.c + self.c * r.d,
            d: self.b * r.c + self.d * r.d,
            e: self.a * r.e + self.c * r.f + self.e,
            f: self.b * r.e + self.d * r.f + self.f,
        }
    }
    fn scale(self) -> f64 {
        (self.a.abs() + self.c.abs()).max(self.b.abs() + self.d.abs())
    }
}
struct Ink {
    shapes: Shapes,
    white: bool,
}
struct Collector {
    ops: Vec<Ink>,
    tolerance: f64,
    max_points: usize,
    points: usize,
    white_cutout: bool,
}
impl Collector {
    fn check(&self) -> Result<(), String> {
        if self.points > self.max_points {
            Err(format!(
                "SVG 曲线细分超过 {} 点预算；请调大曲线误差",
                self.max_points
            ))
        } else {
            Ok(())
        }
    }
    fn tol(&self) -> f32 {
        (self.tolerance * 0.01) as f32
    }
    fn group(
        &mut self,
        g: &usvg::Group,
        base: Matrix,
        clip: Option<&Shapes>,
        clip_mode: bool,
    ) -> Result<(), String> {
        if g.opacity().get() == 0. {
            return Ok(());
        }
        let own_clip = if let Some(cp) = g.clip_path() {
            let mut c = Collector {
                ops: vec![],
                tolerance: self.tolerance,
                max_points: self.max_points,
                points: 0,
                white_cutout: false,
            };
            let m = base
                .mul(Matrix::from(g.abs_transform()))
                .mul(Matrix::from(cp.transform()));
            c.group(cp.root(), m, None, true)?;
            let mut shapes = c.finish()?;
            if cp.clip_path().is_some() {
                return Err("SVG 含链接式嵌套 clipPath，请先展开裁剪路径".into());
            }
            if let Some(parent) = clip {
                shapes = boolean::combine(&shapes, parent, Operation::Intersect, self.tol())?
            }
            Some(shapes)
        } else {
            None
        };
        let clip = own_clip.as_ref().or(clip);
        for node in g.children() {
            match node {
                Node::Group(child) => self.group(child, base, clip, clip_mode)?,
                Node::Text(text) => self.group(text.flattened(), base, clip, clip_mode)?,
                Node::Path(path) if path.is_visible() => {
                    let transform = base.mul(Matrix::from(path.abs_transform()));
                    let mut fill = None;
                    let mut stroke = None;
                    if let Some(style) = path.fill().filter(|f| clip_mode || f.opacity().get() > 0.)
                    {
                        let rings = self.rings(path.data(), transform)?;
                        if !rings.is_empty() {
                            fill = Some(Ink {
                                shapes: boolean::resolve_rings(
                                    &rings,
                                    style.rule() == usvg::FillRule::EvenOdd,
                                    self.tol(),
                                )?,
                                white: !clip_mode && self.white_cutout && is_white(style.paint()),
                            })
                        }
                    }
                    if !clip_mode {
                        if let Some(style) = path.stroke().filter(|s| s.opacity().get() > 0.) {
                            // Expand strokes as vector outlines BEFORE applying nonuniform
                            // transforms, keeping caps, joins and dash patterns.
                            let resolution = (transform.scale() / self.tolerance).max(1.) as f32;
                            let stroke_style = style.to_tiny_skia();
                            let dashed = if let Some(dash) = &stroke_style.dash {
                                Some(
                                    path.data()
                                        .dash(dash, resolution)
                                        .ok_or("SVG 虚线无法展开")?,
                                )
                            } else {
                                None
                            };
                            let expanded = dashed
                                .as_ref()
                                .unwrap_or(path.data())
                                .stroke(&stroke_style, resolution)
                                .ok_or("SVG 描边无法展开，请检查描边参数")?;
                            let rings = self.rings(&expanded, transform)?;
                            if !rings.is_empty() {
                                stroke = Some(Ink {
                                    shapes: boolean::resolve_rings(&rings, false, self.tol())?,
                                    white: self.white_cutout && is_white(style.paint()),
                                })
                            }
                        }
                    }
                    let ordered = if matches!(path.paint_order(), usvg::PaintOrder::StrokeAndFill) {
                        [stroke, fill]
                    } else {
                        [fill, stroke]
                    };
                    for mut ink in ordered.into_iter().flatten() {
                        if let Some(clip) = clip {
                            ink.shapes = boolean::combine(
                                &ink.shapes,
                                clip,
                                Operation::Intersect,
                                self.tol(),
                            )?
                        }
                        self.ops.push(ink)
                    }
                }
                Node::Image(_) => return Err("SVG 图片元素无法直接转换为矢量".into()),
                _ => {}
            }
        }
        Ok(())
    }
    fn rings(&mut self, path: &Path, transform: Matrix) -> Result<Vec<Vec<Pt>>, String> {
        let mut rings = Vec::new();
        let mut ring = Vec::new();
        let mut current = Pt::ZERO;
        let flush = |ring: &mut Vec<Pt>, rings: &mut Vec<Vec<Pt>>| {
            if ring.len() > 1 && ring.first() == ring.last() {
                ring.pop();
            }
            if ring.len() >= 3 {
                rings.push(std::mem::take(ring))
            } else {
                ring.clear()
            }
        };
        for segment in path.segments() {
            match segment {
                PathSegment::MoveTo(p) => {
                    flush(&mut ring, &mut rings);
                    current = transform.point(p);
                    ring.push(current);
                    self.points += 1
                }
                PathSegment::LineTo(p) => {
                    current = transform.point(p);
                    ring.push(current);
                    self.points += 1
                }
                PathSegment::QuadTo(p, end) => {
                    let c = transform.point(p);
                    let end = transform.point(end);
                    self.cubic(
                        [
                            current,
                            current + (c - current) * (2. / 3.),
                            end + (c - end) * (2. / 3.),
                            end,
                        ],
                        &mut ring,
                    )?;
                    current = end
                }
                PathSegment::CubicTo(a, b, end) => {
                    let end = transform.point(end);
                    self.cubic(
                        [current, transform.point(a), transform.point(b), end],
                        &mut ring,
                    )?;
                    current = end
                }
                PathSegment::Close => flush(&mut ring, &mut rings),
            };
            self.check()?
        }
        flush(&mut ring, &mut rings);
        Ok(rings)
    }
    fn cubic(&mut self, curve: [Pt; 4], out: &mut Vec<Pt>) -> Result<(), String> {
        let mut stack = vec![(curve, 0u8)];
        while let Some(([a, b, c, d], depth)) = stack.pop() {
            if distance(b, a, d).max(distance(c, a, d)) <= self.tolerance {
                out.push(d);
                self.points += 1;
                self.check()?;
                continue;
            }
            if depth >= 52 {
                return Err("SVG 请求的曲线误差低于当前数值精度，请调大误差".into());
            }
            let ab = (a + b) * 0.5;
            let bc = (b + c) * 0.5;
            let cd = (c + d) * 0.5;
            let abc = (ab + bc) * 0.5;
            let bcd = (bc + cd) * 0.5;
            let mid = (abc + bcd) * 0.5;
            stack.push(([mid, bcd, cd, d], depth + 1));
            stack.push(([a, ab, abc, mid], depth + 1));
        }
        Ok(())
    }
    fn finish(self) -> Result<Shapes, String> {
        let mut result = Vec::new();
        let mut batch = Vec::new();
        let mut white = false;
        let apply = |result: &mut Shapes, batch: &mut Shapes, white: bool| -> Result<(), String> {
            if batch.is_empty() {
                return Ok(());
            }
            if white {
                if !result.is_empty() {
                    *result = boolean::combine(
                        result,
                        batch,
                        Operation::Subtract,
                        (self.tolerance * 0.01) as f32,
                    )?
                }
            } else {
                result.append(batch);
                *result = boolean::union_with_tolerance(result, (self.tolerance * 0.01) as f32)?
            }
            batch.clear();
            Ok(())
        };
        for ink in self.ops {
            if ink.white != white {
                apply(&mut result, &mut batch, white)?;
                white = ink.white
            }
            batch.extend(ink.shapes);
        }
        apply(&mut result, &mut batch, white)?;
        Ok(result)
    }
}
fn is_white(paint: &Paint) -> bool {
    matches!(paint,Paint::Color(c) if c.red==255 && c.green==255 && c.blue==255)
}
fn distance(p: Pt, a: Pt, b: Pt) -> f64 {
    let v = b - a;
    let n = v.dot(v);
    if n == 0. {
        p.dist(a)
    } else {
        p.dist(a + v * ((p - a).dot(v) / n).clamp(0., 1.))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(body: &str) -> Document {
        Document::parse(
            format!(
                "<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'>{body}</svg>"
            )
            .as_bytes(),
            "fixture.svg",
        )
        .unwrap()
    }
    #[test]
    fn vector_fill_rules_and_white_knockout_preserve_holes() {
        for (rule, expected) in [("evenodd", 1), ("nonzero", 0)] {
            let doc = parse(&format!(
                "<path fill-rule='{rule}' d='M10 10H90V90H10Z M30 30H70V70H30Z'/>"
            ));
            let (shapes, _) = doc.shapes(8., 8., true, 0.001, true, 100000).unwrap();
            assert_eq!(
                shapes.iter().map(|p| p.holes.len()).sum::<usize>(),
                expected
            );
        }
        let doc=parse("<rect x='10' y='10' width='80' height='80'/><circle cx='50' cy='50' r='20' fill='white'/>");
        let (shapes, _) = doc.shapes(8., 8., true, 0.001, true, 100000).unwrap();
        assert_eq!(shapes[0].holes.len(), 1);
        let (solid, _) = doc.shapes(8., 8., true, 0.001, false, 100000).unwrap();
        assert_eq!(solid[0].holes.len(), 0);
    }
    #[test]
    fn transformed_use_strokes_and_multiple_independent_elements_are_vectors() {
        let doc=parse("<defs><path id='p' d='M0 0H10V10H0Z'/></defs><g transform='translate(10 10)'><use href='#p'/><use href='#p' x='30'/></g><path d='M10 70H80' fill='none' stroke='black' stroke-width='4' stroke-linecap='round'/>");
        let (shapes, _) = doc.shapes(20., 20., true, 0.001, true, 100000).unwrap();
        assert_eq!(shapes.len(), 3);
        assert!((geom::bounds(&shapes).width() - 20.).abs() < 0.001);
    }
    #[test]
    fn dashes_caps_and_clips_keep_separate_components() {
        let doc=parse("<path d='M10 50H90' fill='none' stroke='black' stroke-width='2' stroke-dasharray='10 10'/>");
        let (shapes, _) = doc.shapes(8., 8., true, 0.001, true, 100000).unwrap();
        assert_eq!(
            shapes.len(),
            4,
            "Stroke expansion must apply the dash pattern"
        );
        let doc=parse("<defs><clipPath id='c'><rect width='20' height='30'/></clipPath></defs><g transform='translate(10 20) scale(2)' clip-path='url(#c)'><rect width='100' height='100'/></g>");
        let (shapes, _) = doc.shapes(2., 3., true, 0.001, true, 100000).unwrap();
        assert!((geom::bounds(&shapes).height() - 3.).abs() < 0.001);
    }
    #[test]
    fn lower_physical_error_adds_curve_segments_without_pixel_steps() {
        let doc = parse("<circle cx='50' cy='50' r='40'/>");
        let (coarse, _) = doc.shapes(10., 10., true, 0.1, true, 100000).unwrap();
        let (fine, _) = doc.shapes(10., 10., true, 0.0001, true, 100000).unwrap();
        assert!(scene::point_count(&fine) > scene::point_count(&coarse));
        assert!(
            (fine[0].area().abs() - std::f64::consts::PI * 25.).abs() < 0.03,
            "area {}",
            fine[0].area()
        );
        assert!(doc.shapes(10., 10., true, 0., true, 100000).is_err());
    }
    #[test]
    fn svg_system_text_is_outlined_without_a_bitmap() {
        let doc =
            parse("<text x='5' y='40' font-family='Microsoft YaHei' font-size='25'>中文SVG</text>");
        let (shapes, _) = doc.shapes(20., 10., true, 0.003, true, 100000).unwrap();
        assert!(shapes.len() >= 5);
        assert!(scene::point_count(&shapes) > 30);
    }
    #[test]
    fn clips_are_applied_and_unsupported_effects_never_silently_disappear() {
        let doc=parse("<defs><clipPath id='clip'><rect x='10' y='10' width='20' height='30'/></clipPath></defs><g clip-path='url(#clip)'><rect width='100' height='100'/></g>");
        let (shapes, _) = doc.shapes(2., 3., true, 0.001, true, 100000).unwrap();
        assert!((geom::bounds(&shapes).height() - 3.).abs() < 0.001);
        for body in ["<image href='test.png'/>","<foreignObject/>","<use href='#missing'/>"]{
            let svg=format!("<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'>{body}</svg>");assert!(Document::parse(svg.as_bytes(),"bad.svg").is_err());
        }
    }
}
