//! Scene assembly: geometry transforms, image pipeline and text pipeline glue.

use crate::geom::{build_from_rings, normalize, rotate, scale, Polygon, Pt, Shapes};
use crate::raster::{make_mask, trace_rings, ImageData, MaskOptions};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DrawKind {
    Shape,
    Line,
    Knockout,
}

impl DrawKind {
    pub fn label(self) -> &'static str {
        match self {
            DrawKind::Shape => "Shape",
            DrawKind::Line => "Line",
            DrawKind::Knockout => "反白字",
        }
    }
    pub fn from_label(s: &str) -> DrawKind {
        match s {
            "Line" => DrawKind::Line,
            "反白字" => DrawKind::Knockout,
            _ => DrawKind::Shape,
        }
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Transform {
    pub mirror_h: bool,
    pub mirror_v: bool,
    pub angle: f64,
}

pub fn apply_transform(shapes: &mut Shapes, t: &Transform) {
    if shapes.is_empty() {
        return;
    }
    normalize(shapes);
    let b = crate::geom::bounds(shapes);
    let c = b.center();
    if t.mirror_h || t.mirror_v {
        crate::geom::mirror(shapes, t.mirror_h, t.mirror_v, c);
    }
    if t.angle.abs() > 1e-9 {
        rotate(shapes, t.angle, c);
    }
    normalize(shapes);
}

#[derive(Clone, Copy, Debug)]
pub struct ImageFit {
    pub width: f64,
    pub height: f64,
    pub keep_ratio: bool,
    pub eps_px: f64,
    pub subpixel: bool,
}

impl Default for ImageFit {
    fn default() -> Self {
        ImageFit {
            width: 50.0,
            height: 50.0,
            keep_ratio: true,
            eps_px: 0.,
            subpixel: false,
        }
    }
}

/// Vectorise a bitmap into polygons sized in millimetres.
pub fn image_to_shapes(
    img: &ImageData,
    mask_opt: &MaskOptions,
    fit: &ImageFit,
    max_points: usize,
) -> Result<(Shapes, Vec<String>), String> {
    image_to_shapes_with_pitch(img, mask_opt, fit, max_points).map(|(s, n, _)| (s, n))
}
pub fn image_to_shapes_with_pitch(
    img: &ImageData,
    mask_opt: &MaskOptions,
    fit: &ImageFit,
    max_points: usize,
) -> Result<(Shapes, Vec<String>, f64), String> {
    image_to_shapes_with_region(img, mask_opt, fit, max_points, None)
}

/// Recognize the original image structure first, then clip the mask to an
/// explicit source-space selection. Changing source alpha before recognition
/// can turn a painted skin/hair patch into a solid brush-shaped colour panel.
pub fn image_to_shapes_with_region(
    img: &ImageData,
    mask_opt: &MaskOptions,
    fit: &ImageFit,
    max_points: usize,
    region: Option<&[u8]>,
) -> Result<(Shapes, Vec<String>, f64), String> {
    image_to_shapes_impl(img, mask_opt, fit, max_points, region, None).map(|(s,n,p,_)|(s,n,p))
}

/// 已核对的主体覆盖层只限制识别范围；内部细节始终取自原图。
pub fn image_to_shapes_with_coverage(
    img: &ImageData,
    mask_opt: &MaskOptions,
    fit: &ImageFit,
    max_points: usize,
    coverage: &[u8],
) -> Result<(Shapes, Vec<String>, f64), String> {
    image_to_shapes_impl(img, mask_opt, fit, max_points, None, Some(coverage)).map(|(s,n,p,_)|(s,n,p))
}

/// Source-pixel bounds retained only for aligning the original-image preview.
/// The recognition, contour fitting and output geometry use the same pipeline.
pub fn image_to_shapes_with_source_frame(
    img: &ImageData, mask_opt: &MaskOptions, fit: &ImageFit, max_points: usize,
    region: Option<&[u8]>, coverage: Option<&[u8]>,
) -> Result<(Shapes, Vec<String>, f64, [f64;4]), String> {
    image_to_shapes_impl(img, mask_opt, fit, max_points, region, coverage)
}

fn image_to_shapes_impl(
    img: &ImageData,
    mask_opt: &MaskOptions,
    fit: &ImageFit,
    max_points: usize,
    region: Option<&[u8]>,
    coverage: Option<&[u8]>,
) -> Result<(Shapes, Vec<String>, f64, [f64;4]), String> {
    crate::raster::validate_dimensions(img.w, img.h)?;
    crate::correction::validate(&mask_opt.corrections)?;
    if img.rgba.len() != img.w * img.h * 4 {
        return Err("图片像素长度不正确".into());
    }
    let mut options = mask_opt.clone();
    // Trace and sample in source coordinates. Cropping changes the size
    // reference below, without shifting the mask relative to the RGBA image.
    options.crop = false;
    let mut mask = if let Some(coverage) = coverage {
        crate::raster::make_layers_with_coverage(img, &options, coverage)?.ink
    } else {
        make_mask(img, &options)
    };
    if let Some(allowed) = region {
        if allowed.len() != mask.data.len() {
            return Err("选区与原图尺寸不一致".into());
        }
        for (value, &selected) in mask.data.iter_mut().zip(allowed) {
            if selected == 0 {
                *value = 0;
            }
        }
    }
    let ink = mask.data.iter().filter(|&&v| v == 1).count();
    if ink == 0 {
        return Err("识别结果为空：图像可能全透明或阈值不合适".to_string());
    }
    let mut rings_px = trace_rings(&mask)?;
    let mut notes = Vec::new();
    if fit.subpixel && !crate::raster::is_hard_bilevel(img) {
        let candidate = crate::contour::trace(img, &mask)?;
        let refined = crate::preservation::refine_image_loops(&rings_px, candidate, &mask, img);
        if refined == rings_px {
            notes.push("细节保护：未通过覆盖校验的局部轮廓保持原样".into());
        }
        rings_px = refined;
        let fitted = crate::tracing::refine(img, &rings_px, &mask);
        if fitted != rings_px {
            notes.push("曲线平滑：边界移动小于一像素，已校验细线距离、交叉与孔洞".into());
        }
        rings_px = fitted;
    }
    if rings_px.is_empty() {
        return Err("未找到任何轮廓，请调整阈值或对比度".to_string());
    }
    // Marching squares can emit several vertices along one exact straight edge.
    // Compact those runs without approximation before applying the point budget.
    // In particular eps=0 still preserves the complete original boundary.
    rings_px = rings_px
        .iter()
        .map(|r| crate::geom::compact_ring(r))
        .collect();
    if !fit.width.is_finite() || !fit.height.is_finite() || fit.width <= 0.0 || fit.height <= 0.0 {
        return Err("图片宽高必须为正数".into());
    }
    let (frame_w, frame_h) = if mask_opt.crop {
        let (mut left, mut top, mut right, mut bottom) = (mask.w, mask.h, 0, 0);
        for (i, &value) in mask.data.iter().enumerate() {
            if value != 0 {
                left = left.min(i % mask.w);
                right = right.max(i % mask.w);
                top = top.min(i / mask.w);
                bottom = bottom.max(i / mask.w);
            }
        }
        ((right - left + 1) as f64, (bottom - top + 1) as f64)
    } else {
        (mask.w as f64, mask.h as f64)
    };
    let sx = fit.width / frame_w;
    let sy = if fit.keep_ratio {
        sx
    } else {
        fit.height / frame_h
    };

    if !fit.eps_px.is_finite() || fit.eps_px < 0. {
        return Err("轮廓误差必须为大于等于0的有限数，0表示保留原始轮廓".into());
    }
    let eps = fit.eps_px;
    if eps > 0. {
        let candidate = crate::preservation::simplify_loops(&rings_px, &mask, eps);
        if candidate == rings_px {
            notes.push("细节保护：请求的简化会改变主体或孔洞，已回退保真轮廓".into());
        }
        rings_px = candidate;
    }
    let mut shapes: Shapes = Vec::new();
    {
        shapes.clear();
        for ring in &rings_px {
            let mapped: Vec<Pt> = ring
                .iter()
                .map(|p| Pt::new(p.x * sx, (mask.h as f64 - p.y) * sy))
                .collect();
            shapes.push(Polygon::new(mapped));
        }
        let built = build_from_rings(shapes.drain(..).map(|p| p.outer).collect());
        if built.iter().map(|p| 1 + p.holes.len()).sum::<usize>() != rings_px.len() {
            return Err("当前物理尺寸使轮廓退化，未省略小元素或孔洞；请增大尺寸".into());
        }
        if built
            .iter()
            .any(|p| !p.area().is_finite() || p.area() <= 0.)
        {
            return Err("轮廓存在退化区域，未省略元素或导出；请调整尺寸/精度".into());
        }
        let total: usize = built
            .iter()
            .map(|p| p.outer.len() + p.holes.iter().map(|h| h.len()).sum::<usize>())
            .sum();
        shapes = built;
        if total > max_points {
            return Err(format!(
                "轮廓含 {total} 点，超过 {max_points} 点预算；未降低精度或省略元素，请调整配置预算或源图"
            ));
        }
    }
    if shapes.is_empty() {
        return Err("轮廓面积过小，已被过滤".to_string());
    }
    let b = crate::geom::bounds(&shapes);
    let source_frame = [b.min.x / sx, mask.h as f64 - b.max.y / sy, b.width() / sx, b.height() / sy];
    normalize(&mut shapes);
    Ok((shapes, notes, sx, source_frame))
}

/// Scale a scene to an exact bounding-box width (used by the size inputs).
pub fn fit_width(shapes: &mut Shapes, width: f64) {
    let b = crate::geom::bounds(shapes);
    if b.width() <= 1e-9 || width <= 0.0 {
        return;
    }
    let k = width / b.width();
    scale(shapes, k, k);
    normalize(shapes);
}

pub fn fit_height(shapes: &mut Shapes, height: f64) {
    let b = crate::geom::bounds(shapes);
    if b.height() <= 1e-9 || height <= 0.0 {
        return;
    }
    let k = height / b.height();
    scale(shapes, k, k);
    normalize(shapes);
}

pub fn point_count(shapes: &[Polygon]) -> usize {
    shapes
        .iter()
        .map(|p| p.outer.len() + p.holes.iter().map(|h| h.len()).sum::<usize>())
        .sum()
}

pub fn size_of(shapes: &[Polygon]) -> (f64, f64) {
    let b = crate::geom::bounds(shapes);
    (b.width(), b.height())
}

#[cfg(test)]
mod image_fidelity_tests {
    use super::*;
    #[test]
    fn zero_tolerance_keeps_source_pixel_corners_and_small_disconnected_elements() {
        let (w, h) = (20, 16);
        let mut rgba = vec![255; w * h * 4];
        for y in 2..13 {
            for x in 2..(y + 2) {
                let i = (y * w + x) * 4;
                rgba[i..i + 3].fill(0);
            }
        }
        let i = (2 * w + 17) * 4;
        rgba[i..i + 3].fill(0);
        let img = ImageData::new(rgba, w, h, "fidelity");
        let opt = MaskOptions {
            threshold: 128,
            crop: false,
            min_area_px: 0,
            ..Default::default()
        };
        let mask = make_mask(&img, &opt);
        let expected = trace_rings(&mask)
            .unwrap()
            .iter()
            .map(|r| r.len())
            .sum::<usize>();
        let fit = ImageFit {
            width: w as f64,
            height: h as f64,
            keep_ratio: false,
            eps_px: 0.,
            subpixel: false,
        };
        let (shapes, _) = image_to_shapes(&img, &opt, &fit, 10000).unwrap();
        assert_eq!(point_count(&shapes), expected);
        assert_eq!(shapes.len(), 2, "Keep the isolated one-pixel element");
        let (simplified, _) =
            image_to_shapes(&img, &opt, &ImageFit { eps_px: 0.5, ..fit }, 10000).unwrap();
        assert!(point_count(&simplified) <= point_count(&shapes));
        for eps in [-0.1, f64::NAN, f64::INFINITY] {
            assert!(image_to_shapes(&img, &opt, &ImageFit { eps_px: eps, ..fit }, 10000).is_err());
        }
    }
}
