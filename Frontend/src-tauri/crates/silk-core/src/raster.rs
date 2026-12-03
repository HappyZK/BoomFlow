//! Bitmap decoding, binarisation and contour tracing.

use crate::geom::Pt;
use std::path::Path;

#[derive(Clone)]
pub struct ImageData {
    pub rgba: Vec<u8>,
    pub w: usize,
    pub h: usize,
    pub name: String,
}

impl ImageData {
    pub fn new(rgba: Vec<u8>, w: usize, h: usize, name: impl Into<String>) -> ImageData {
        ImageData {
            rgba,
            w,
            h,
            name: name.into(),
        }
    }

    pub fn has_alpha(&self) -> bool {
        self.rgba.chunks_exact(4).any(|p| p[3] < 250)
    }
}

pub fn decode_bytes(bytes: &[u8], name: &str) -> Result<ImageData, String> {
    #[cfg(windows)]
    if bytes.starts_with(b"II\x2a\x00") || bytes.starts_with(b"MM\x00\x2a") {
        return decode_wic(bytes, name);
    }
    use std::io::Cursor;
    let reader = || {
        image::ImageReader::new(Cursor::new(bytes))
            .with_guessed_format()
            .map_err(|e| format!("图片格式错误: {e}"))
    };
    let (w, h) = reader()?
        .into_dimensions()
        .map_err(|e| format!("读取尺寸失败: {e}"))?;
    validate_dimensions(w as usize, h as usize)?;
    let mut r = reader()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(256 * 1024 * 1024);
    limits.max_image_width = Some(16384);
    limits.max_image_height = Some(16384);
    r.limits(limits);
    use image::ImageDecoder;
    let mut decoder = r.into_decoder().map_err(|e| format!("图片解码失败: {e}"))?;
    let orientation = decoder.orientation().map_err(|e| e.to_string())?;
    let mut img = image::DynamicImage::from_decoder(decoder).map_err(|e| e.to_string())?;
    img.apply_orientation(orientation);
    let rgba = img.to_rgba8();
    let (w, h) = (rgba.width() as usize, rgba.height() as usize);
    Ok(ImageData::new(rgba.into_raw(), w, h, name))
}
#[cfg(windows)]
fn decode_wic(bytes: &[u8], name: &str) -> Result<ImageData, String> {
    use windows::Win32::{Graphics::Imaging::*, System::Com::*};
    unsafe {
        let initialized = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
        struct Guard(bool);
        impl Drop for Guard {
            fn drop(&mut self) {
                if self.0 {
                    unsafe {
                        CoUninitialize();
                    }
                }
            }
        }
        let _guard = Guard(initialized);
        let result = (|| -> windows::core::Result<ImageData> {
            let factory: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
            let stream = factory.CreateStream()?;
            stream.InitializeFromMemory(bytes)?;
            let decoder = factory.CreateDecoderFromStream(
                &stream,
                std::ptr::null(),
                WICDecodeMetadataCacheOnDemand,
            )?;
            let frame = decoder.GetFrame(0)?;
            let (mut w, mut h) = (0, 0);
            frame.GetSize(&mut w, &mut h)?;
            if validate_dimensions(w as usize, h as usize).is_err() {
                return Err(windows::core::Error::new(
                    windows::core::HRESULT(0x80070057u32 as i32),
                    "图片超过20 MP或长边16384",
                ));
            }
            let converter = factory.CreateFormatConverter()?;
            converter.Initialize(
                &frame,
                &GUID_WICPixelFormat32bppRGBA,
                WICBitmapDitherTypeNone,
                None,
                0.,
                WICBitmapPaletteTypeCustom,
            )?;
            let mut rgba = vec![0u8; w as usize * h as usize * 4];
            converter.CopyPixels(std::ptr::null(), w * 4, &mut rgba)?;
            Ok(ImageData::new(rgba, w as usize, h as usize, name))
        })();
        result.map_err(|e| format!("TIFF/WIC 解码失败: {e}"))
    }
}
pub fn validate_dimensions(w: usize, h: usize) -> Result<(), String> {
    if w == 0 || h == 0 || w > 16384 || h > 16384 || w.checked_mul(h).is_none_or(|n| n > 20_000_000)
    {
        return Err("图片超过处理上限（20 MP，长边16384），请缩小后导入".into());
    }
    Ok(())
}
pub fn decode_file(path: &Path) -> Result<ImageData, String> {
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size > 64 * 1024 * 1024 {
        return Err("图片文件超过64 MiB".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    decode_bytes(
        &bytes,
        &path.file_name().unwrap_or_default().to_string_lossy(),
    )
}

pub fn thumbnail(img: &ImageData, max_side: usize) -> (Vec<u8>, usize, usize) {
    let scale = (max_side as f64 / img.w.max(img.h).max(1) as f64).min(1.0);
    let nw = ((img.w as f64 * scale).round() as usize).max(1);
    let nh = ((img.h as f64 * scale).round() as usize).max(1);
    let mut out = vec![0u8; nw * nh * 4];
    for y in 0..nh {
        let sy = (y as f64 / scale) as usize;
        for x in 0..nw {
            let sx = (x as f64 / scale) as usize;
            let s = ((sy.min(img.h - 1)) * img.w + sx.min(img.w - 1)) * 4;
            let d = (y * nw + x) * 4;
            out[d..d + 4].copy_from_slice(&img.rgba[s..s + 4]);
        }
    }
    (out, nw, nh)
}

/// Exact two-colour artwork has no antialiased coverage to interpolate.
/// Preserve module corners and one-pixel structures without filename rules.
pub fn is_hard_bilevel(image: &ImageData) -> bool {
    let mut colours: Vec<&[u8]> = Vec::with_capacity(2);
    for p in image.rgba.chunks_exact(4) {
        if p[3] != 0 && p[3] != 255 {
            return false;
        }
        if !colours.iter().any(|&c| c == p) {
            if colours.len() == 2 {
                return false;
            }
            colours.push(p);
        }
    }
    true
}

#[derive(Clone, Debug)]
pub struct MaskOptions {
    /// 模型透明度只限制主体范围；内部色调从未合成白底的原图计算。
    pub model_alpha: bool,
    pub structure_mode: crate::recognition::StructureMode,
    pub detail_strength: u8,
    /// 1 preserves every visible alpha sample. Explicit higher coverage cuts
    /// are independent from grayscale thresholding (e.g. photo alpha=128).
    pub alpha_threshold: u8,
    pub alpha_only: bool,
    pub trust_original_alpha: bool,
    /// Minimum RGB separation from measured border background; independent
    /// from grayscale. Lower values retain fainter regions and more noise.
    pub background_tolerance: u8,
    pub corrections: Vec<crate::correction::Stroke>,
    /// 0 = auto (Otsu)
    pub threshold: u8,
    pub invert: bool,
    pub denoise: bool,
    pub crop: bool,
    pub min_area_px: usize,
    /// Preserve enclosed colour contrast in otherwise merged foreground panels.
    pub color_details: bool,
}

impl Default for MaskOptions {
    fn default() -> Self {
        MaskOptions {
            model_alpha: false,
            structure_mode: Default::default(),
            detail_strength: 60,
            alpha_threshold: 1,
            alpha_only: false,
            trust_original_alpha: true,
            background_tolerance: 16,
            corrections: Vec::new(),
            threshold: 0,
            invert: false,
            denoise: false,
            crop: true,
            min_area_px: 6,
            color_details: true,
        }
    }
}

pub struct Mask {
    pub data: Vec<u8>,
    pub w: usize,
    pub h: usize,
    pub threshold_used: u8,
    pub inverted: bool,
}

impl Mask {
    pub fn from_data(data: Vec<u8>, w: usize, h: usize) -> Mask {
        Mask {
            data,
            w,
            h,
            threshold_used: 0,
            inverted: false,
        }
    }
}

/// Non-zero winding scanline fill of closed rings. Used by the text pipeline so
/// that overlapping glyph contours (common in CJK fonts) resolve into a single
/// silhouette with correct counters.
pub fn rasterize_rings(
    rings: &[Vec<Pt>],
    w: usize,
    h: usize,
    to_px: impl Fn(Pt) -> (f64, f64),
) -> Vec<u8> {
    let mut mask = vec![0u8; w * h];
    // pre-transform rings to pixel space
    let px: Vec<Vec<(f64, f64)>> = rings
        .iter()
        .map(|r| r.iter().map(|p| to_px(*p)).collect())
        .collect();
    for y in 0..h {
        let sy = y as f64 + 0.5;
        let mut xs: Vec<(f64, i32)> = Vec::new();
        for r in &px {
            let n = r.len();
            if n < 3 {
                continue;
            }
            for i in 0..n {
                let (ax, ay) = r[i];
                let (bx, by) = r[(i + 1) % n];
                if (ay > sy) != (by > sy) {
                    let t = (sy - ay) / (by - ay);
                    xs.push((ax + t * (bx - ax), if by > ay { 1 } else { -1 }));
                }
            }
        }
        if xs.len() < 2 {
            continue;
        }
        xs.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
        let mut winding = 0i32;
        for i in 0..xs.len() {
            winding += xs[i].1;
            if winding != 0 && i + 1 < xs.len() {
                let x0 = xs[i].0;
                let x1 = xs[i + 1].0;
                if x1 > x0 {
                    let start = ((x0 - 0.5).ceil().max(0.0)) as usize;
                    let end_f = (x1 - 0.5).floor();
                    if end_f >= 0.0 {
                        let end = (end_f as usize).min(w.saturating_sub(1));
                        if start <= end {
                            for x in start..=end {
                                mask[y * w + x] = 1;
                            }
                        }
                    }
                }
            }
        }
    }
    mask
}

/// Build a binary ink mask. Handles transparency (alpha as mask), automatic
/// polarity detection (dark-on-light vs light-on-dark) and Otsu thresholding.
pub fn make_mask(img: &ImageData, opt: &MaskOptions) -> Mask {
    let mut mask = make_layers(img, opt).ink;
    if opt.crop {
        crop_mask(&mut mask);
    }
    mask
}

/// 分割范围和丝印油墨均保持原图尺寸，便于叠加标记、精修和质量检查。
pub fn make_layers(img: &ImageData, opt: &MaskOptions) -> crate::recognition::Layers {
    make_layers_impl(img, opt, None)
}

/// 分割后仍从原 RGB 提取内部线条，不先合成透明图或把背景填成白色再识别。
pub fn make_layers_with_coverage(
    img: &ImageData,
    opt: &MaskOptions,
    coverage: &[u8],
) -> Result<crate::recognition::Layers, String> {
    validate_dimensions(img.w, img.h)?;
    if img.rgba.len() != img.w * img.h * 4 {
        return Err("图片像素长度不正确".into());
    }
    if coverage.len() != img.w * img.h || coverage.iter().any(|&v| v > 1) {
        return Err("主体范围数据无效".into());
    }
    Ok(make_layers_impl(img, opt, Some(coverage)))
}

fn make_layers_impl(
    img: &ImageData,
    opt: &MaskOptions,
    subject: Option<&[u8]>,
) -> crate::recognition::Layers {
    use crate::recognition::StructureMode;
    let palette_filtered;
    let img = if opt.denoise {
        palette_filtered = crate::denoise::palette_noise(img);
        &palette_filtered
    } else {
        img
    };
    let adaptive;
    let opt = if opt.denoise && opt.threshold == 0 && !img.has_alpha() {
        adaptive = MaskOptions {
            background_tolerance: crate::coverage::estimated_tolerance(
                img,
                opt.background_tolerance,
            ),
            ..opt.clone()
        };
        &adaptive
    } else {
        opt
    };
    let filtered;
    let img = if opt.denoise {
        filtered = crate::denoise::colour_noise(img);
        &filtered
    } else {
        img
    };
    let n = img.w * img.h;
    let has_alpha = img.has_alpha();
    let mut gray = vec![0u8; n];
    for i in 0..n {
        let r = img.rgba[i * 4] as f64;
        let g = img.rgba[i * 4 + 1] as f64;
        let b = img.rgba[i * 4 + 2] as f64;
        let a = if opt.model_alpha {
            1.0
        } else {
            img.rgba[i * 4 + 3] as f64 / 255.0
        };
        // composite over white so transparent areas read as background
        let lum = (0.299 * r + 0.587 * g + 0.114 * b) * a + 255.0 * (1.0 - a);
        gray[i] = lum.round().clamp(0.0, 255.0) as u8;
    }

    let mut hist = [0u64; 256];
    for (i, &g) in gray.iter().enumerate() {
        if !opt.model_alpha || img.rgba[i * 4 + 3] >= opt.alpha_threshold.max(1) {
            hist[g as usize] += 1;
        }
    }
    let otsu = otsu(&hist);
    let thr = if opt.threshold == 0 {
        otsu
    } else {
        opt.threshold
    };

    // Prefer border background polarity over minority-area guessing.
    let (border_dark, border_count) = border_pixels(img.w, img.h)
        .fold((0, 0), |(dark, total), i| {
            (dark + usize::from(gray[i] <= thr), total + 1)
        });
    let auto_invert = !opt.model_alpha
        && crate::coverage::background(img)
            .map(|p| {
                (299u32 * u32::from(p[0]) + 587 * u32::from(p[1]) + 114 * u32::from(p[2])) / 1000
                    <= u32::from(thr)
            })
            .unwrap_or(border_dark * 2 > border_count);
    let inverted = opt.invert ^ auto_invert;
    let mut lo = 255u8;
    let mut hi = 0u8;
    let mut transparent = false;
    for px in img.rgba.chunks_exact(4) {
        if px[3] < 16 {
            transparent = true;
        }
        if px[3] >= opt.alpha_threshold.max(1) {
            let lum = ((299u32 * px[0] as u32 + 587u32 * px[1] as u32 + 114u32 * px[2] as u32)
                / 1000) as u8;
            lo = lo.min(lum);
            hi = hi.max(lum);
        }
    }
    let alpha_silhouette = opt.alpha_only
        || (opt.threshold == 0
            && !opt.model_alpha
            && has_alpha
            && transparent
            && (opt.trust_original_alpha || hi.saturating_sub(lo) < 24));
    let mut data = vec![0u8; n];
    for i in 0..n {
        let visible = img.rgba[i * 4 + 3] >= opt.alpha_threshold.max(1);
        let dark = gray[i] <= thr;
        let ink = if alpha_silhouette {
            visible
        } else {
            visible && (if auto_invert { !dark } else { dark })
        };
        if ink {
            data[i] = 1;
        }
    }
    if opt.threshold == 0 && !alpha_silhouette {
        recover_low_contrast_elements(
            img,
            &mut data,
            opt.alpha_threshold.max(1),
            opt.background_tolerance,
        );
    }
    // Coverage is independent of the single-colour structure. In particular,
    // pale facial regions can share the border colour without being exterior.
    let coverage = subject
        .map(<[u8]>::to_vec)
        .unwrap_or_else(|| crate::coverage::extract(img, &data, opt));
    // 可信背景的纸纹不属于油墨；只在自动去噪时约束，手动阈值仍忠实响应。
    if opt.denoise && opt.threshold == 0 && !has_alpha {
        for (ink, &inside) in data.iter_mut().zip(&coverage) {
            *ink *= inside;
        }
    }
    // Alpha defines outside coverage; colour contrast inside that coverage
    // still matters. Explicit alpha-only mode keeps an unmodified silhouette.
    let mut continuous_auto = false;
    if opt.structure_mode == StructureMode::Silhouette {
        data.clone_from(&coverage);
    } else if !opt.alpha_only {
        match opt.structure_mode {
            StructureMode::Tone | StructureMode::Lines => {
                data = crate::detail::render(img, &coverage, opt);
            }
            StructureMode::Auto | StructureMode::Artwork
                if opt.threshold == 0 && opt.color_details =>
            {
                // Paper drawings keep their native noise-protection route.
                // Once semantic coverage is supplied, backdrop noise says
                // nothing about whether the foreground is flat artwork.
                let flat = crate::detail::flat_artwork(img, &coverage)
                    || (subject.is_none() && crate::coverage::estimated_tolerance(img, 0) > 0);
                if opt.structure_mode == StructureMode::Auto && !flat {
                    continuous_auto = true;
                    let reference = data;
                    let sensitivity =
                        ((60. - f32::from(opt.detail_strength.min(100))) * 0.012).exp();
                    data = crate::detail::coherent(
                        img,
                        &coverage,
                        0.6,
                        2.6 * sensitivity,
                        5.8 * sensitivity,
                    );
                    if opt.denoise {
                        crate::coherent::clean_weak_pinholes(img, &coverage, &mut data);
                    }
                    crate::detail::keep_uniform_parts(img, &coverage, &reference, &mut data, opt);
                } else {
                    preserve_internal_colors(img, &mut data);
                }
                if opt.structure_mode == StructureMode::Auto && flat {
                    crate::detail::structure(img, &mut data, opt.detail_strength);
                }
            }
            _ => {}
        }
    }
    if opt.denoise && !opt.alpha_only {
        crate::denoise::fringe(img, &mut data, opt.min_area_px);
        crate::denoise::mask_impulses(img, &mut data);
        if opt.threshold == 0
            && opt.structure_mode == StructureMode::Auto
            && opt.color_details
            && crate::detail::flat_artwork(img, &coverage)
        {
            crate::denoise::flat_colour_consistency(img, &mut data);
        }
    }
    // Semantic coverage includes light foreground as well as dark ink.
    // Preserve observed in-image boundaries after denoising, without inventing
    // lines along the source canvas. Explicit tone routes stay unchanged.
    // Original transparent artwork has its own intentional anti-aliased fringe;
    // only separately segmented coverage is authoritative for this outline.
    if continuous_auto && subject.is_some() {
        crate::detail::keep_subject_boundary(img, &coverage, &mut data);
    }
    if subject.is_some() {
        for (value, &inside) in data.iter_mut().zip(&coverage) {
            *value *= inside;
        }
    }
    if opt.invert {
        for (i, pixel) in data.iter_mut().enumerate() {
            *pixel = u8::from(coverage[i] != 0) * (1 - *pixel);
        }
    }

    // Do not allocate and discard a full median/component pass: a destructive
    // mask change was always rejected by protected_mask. Colour evidence above
    // handles weak noise without eroding valid fine strokes or small holes.
    crate::correction::apply(&mut data, img.w, img.h, &opt.corrections);

    let mask = Mask {
        data,
        w: img.w,
        h: img.h,
        threshold_used: thr,
        inverted,
    };
    crate::recognition::Layers {
        coverage,
        ink: mask,
    }
}

/// Lightweight outer-subject coverage for inversion. Alpha is authoritative;
/// otherwise only border-connected background is excluded. This does not turn
/// internal white regions into exterior merely because they share a colour.
pub fn subject_coverage(img: &ImageData, structure: &[u8], opt: &MaskOptions) -> Vec<u8> {
    crate::coverage::extract(img, structure, opt)
}

/// A global gray threshold can discard entire light/colored objects beside
/// dark artwork. For a reliably uniform border background, recover contrasting
/// components regardless of hue. Areas bordering existing ink are treated as
/// local backgrounds, preserving counters and details in multicolor panels.
/// Photos without a uniform background retain the normal threshold pipeline.
pub(crate) fn border_pixels(w: usize, h: usize) -> impl Iterator<Item = usize> {
    (0..w)
        .chain(
            (0..w)
                .take(if h > 1 { w } else { 0 })
                .map(move |x| (h - 1) * w + x),
        )
        .chain((1..h.saturating_sub(1)).flat_map(move |y| [y * w, y * w + w - 1]))
}

fn recover_low_contrast_elements(
    img: &ImageData,
    data: &mut [u8],
    alpha_threshold: u8,
    minimum_tolerance: u8,
) {
    let composite = |i: usize| {
        let p = &img.rgba[i * 4..i * 4 + 4];
        let a = u32::from(p[3]);
        [0, 1, 2].map(|c| ((u32::from(p[c]) * a + 255 * (255 - a) + 127) / 255) as u8)
    };
    let mut bins = [0u32; 4096];
    let bucket = |rgb: [u8; 3]| {
        ((rgb[0] as usize >> 4) << 8) | ((rgb[1] as usize >> 4) << 4) | (rgb[2] as usize >> 4)
    };
    let mut border_count = 0u32;
    for i in border_pixels(img.w, img.h) {
        bins[bucket(composite(i))] += 1;
        border_count += 1;
    }
    let (dominant, &count) = bins.iter().enumerate().max_by_key(|(_, n)| *n).unwrap();
    let model = crate::coverage::background(img);
    if model.is_none() && u64::from(count) * 100 < u64::from(border_count) * 75 {
        return;
    }
    let mut sum = [0u64; 3];
    for i in border_pixels(img.w, img.h) {
        let rgb = composite(i);
        if bucket(rgb) == dominant {
            for c in 0..3 {
                sum[c] += u64::from(rgb[c]);
            }
        }
    }
    let background = model.unwrap_or_else(|| sum.map(|v| (v / u64::from(count)) as u8));
    // Measure border noise instead of hard-coding a colour difference that
    // discards pale details. This is independent of object hue or identity.
    let mut residuals = [0u32; 256];
    let mut residual_count = 0u64;
    for i in border_pixels(img.w, img.h) {
        let rgb = composite(i);
        if if model.is_some() {
            (0..3).all(|c| rgb[c].abs_diff(background[c]) <= 16)
        } else {
            bucket(rgb) == dominant
        } {
            let delta = (0..3)
                .map(|c| rgb[c].abs_diff(background[c]))
                .max()
                .unwrap();
            residuals[delta as usize] += 1;
            residual_count += 1;
        }
    }
    let mut cumulative = 0u64;
    let noise = residuals
        .iter()
        .position(|n| {
            cumulative += u64::from(*n);
            cumulative * 100 >= residual_count.max(1) * 95
        })
        .unwrap_or(16);
    let tolerance = ((noise + 2).min(255) as u8).max(minimum_tolerance);
    // Scratch flags share the output mask; no additional full-size bitmap.
    for (i, pixel) in data.iter_mut().enumerate() {
        if *pixel != 0 {
            continue;
        }
        let rgb = composite(i);
        if img.rgba[i * 4 + 3] >= alpha_threshold
            && (0..3).any(|c| rgb[c].abs_diff(background[c]) > tolerance)
        {
            *pixel = 2;
        }
    }
    let mut component: Vec<u32> = Vec::new();
    // Label only the actual exterior background, excluding contrasting
    // candidates. A pale region attached to the subject may touch this space;
    // an enclosed yellow warning panel does not. Contact counts cannot tell.
    for p in border_pixels(img.w, img.h) {
        if data[p] == 0 {
            data[p] = 5;
            component.push(p as u32)
        }
    }
    let mut cursor = 0;
    while cursor < component.len() {
        let p = component[cursor] as usize;
        cursor += 1;
        let (x, y) = (p % img.w, p / img.w);
        for q in [
            (x > 0).then(|| p - 1),
            (x + 1 < img.w).then(|| p + 1),
            (y > 0).then(|| p - img.w),
            (y + 1 < img.h).then(|| p + img.w),
        ]
        .into_iter()
        .flatten()
        {
            if data[q] == 0 {
                data[q] = 5;
                component.push(q as u32)
            }
        }
    }
    for start in 0..data.len() {
        if data[start] != 2 {
            continue;
        }
        component.clear();
        component.push(start as u32);
        data[start] = 3;
        let mut cursor = 0;
        let mut exterior = false;
        let mut candidate_box = [usize::MAX, usize::MAX, 0, 0];
        let mut contact_box = [usize::MAX, usize::MAX, 0, 0];
        while cursor < component.len() {
            let p = component[cursor] as usize;
            cursor += 1;
            let (x, y) = (p % img.w, p / img.w);
            candidate_box[0] = candidate_box[0].min(x);
            candidate_box[1] = candidate_box[1].min(y);
            candidate_box[2] = candidate_box[2].max(x);
            candidate_box[3] = candidate_box[3].max(y);
            let adjacent = [
                (x > 0).then(|| p - 1),
                (x + 1 < img.w).then(|| p + 1),
                (y > 0).then(|| p - img.w),
                (y + 1 < img.h).then(|| p + img.w),
            ];
            for q in adjacent.into_iter().flatten() {
                if data[q] == 5 {
                    exterior = true
                }
                if data[q] == 1 {
                    let (qx, qy) = (q % img.w, q / img.w);
                    contact_box[0] = contact_box[0].min(qx);
                    contact_box[1] = contact_box[1].min(qy);
                    contact_box[2] = contact_box[2].max(qx);
                    contact_box[3] = contact_box[3].max(qy);
                }
                if data[q] == 2 {
                    data[q] = 3;
                    component.push(q as u32);
                }
            }
        }
        // Keep local backgrounds clear. Independent foreground elements have
        // no existing ink boundary and become ink irrespective of color.
        // All contrasting regions are foreground candidates. Enclosed colour
        // treatment belongs to the explicit internal-colour pass below, never
        // to an arbitrary count of contacts with a neighbouring dark subject.
        let enclosed = contact_box[0] != usize::MAX
            && contact_box[0] <= candidate_box[0] + 2
            && contact_box[1] <= candidate_box[1] + 2
            && contact_box[2] + 2 >= candidate_box[2]
            && contact_box[3] + 2 >= candidate_box[3];
        let ink = u8::from(exterior && !enclosed);
        for &p in &component {
            data[p as usize] = if ink == 1 { 4 } else { 3 };
        }
    }
    for p in data {
        if *p == 3 || *p == 5 {
            *p = 0
        } else if *p == 4 {
            *p = 1
        }
    }
}

/// Keep internal colour regions as monochrome cutouts, without dropping other
/// disconnected objects. Exterior background is flood-labelled separately from
/// enclosed counters. Only components with a stable dominant colour qualify;
/// continuous-tone photos retain their ordinary threshold result.
fn preserve_internal_colors(img: &ImageData, data: &mut [u8]) {
    let w = img.w;
    let h = img.h;
    let neighbors = |p: usize| {
        let (x, y) = (p % w, p / w);
        [
            (x > 0).then(|| p - 1),
            (x + 1 < w).then(|| p + 1),
            (y > 0).then(|| p - w),
            (y + 1 < h).then(|| p + w),
        ]
    };
    let mut queue = Vec::<u32>::new();
    for p in border_pixels(w, h) {
        if data[p] == 0 {
            data[p] = 2;
            queue.push(p as u32)
        }
    }
    let mut cursor = 0;
    while cursor < queue.len() {
        let p = queue[cursor] as usize;
        cursor += 1;
        for q in neighbors(p).into_iter().flatten() {
            if data[q] == 0 {
                data[q] = 2;
                queue.push(q as u32)
            }
        }
    }
    let mut region = Vec::<u32>::new();
    for start in 0..data.len() {
        if data[start] != 1 {
            continue;
        }
        queue.clear();
        queue.push(start as u32);
        data[start] = 3;
        cursor = 0;
        let mut bins = [0u32; 4096];
        while cursor < queue.len() {
            let p = queue[cursor] as usize;
            cursor += 1;
            let c = &img.rgba[p * 4..p * 4 + 3];
            let b =
                ((c[0] as usize >> 4) << 8) | ((c[1] as usize >> 4) << 4) | (c[2] as usize >> 4);
            bins[b] += 1;
            for q in neighbors(p).into_iter().flatten() {
                if data[q] == 1 {
                    data[q] = 3;
                    queue.push(q as u32)
                }
            }
        }
        if queue.len() < 24 {
            continue;
        }
        let (dominant, &largest) = bins.iter().enumerate().max_by_key(|(_, n)| *n).unwrap();
        // A recovered pale panel may be larger than its original dark drawing.
        // Prefer a well-supported dark ink cluster rather than inverting all
        // dark warning/ESD details merely because their backing panel is larger.
        let luminance = |b: usize| 299 * (b >> 8) + 587 * ((b >> 4) & 15) + 114 * (b & 15);
        let bin = bins
            .iter()
            .enumerate()
            .filter(|(_, n)| **n >= largest.div_ceil(4))
            .min_by_key(|(b, _)| luminance(*b))
            .map(|(b, _)| b)
            .unwrap_or(dominant);
        let colour = [
            ((bin >> 8) * 16 + 8) as i32,
            (((bin >> 4) & 15) * 16 + 8) as i32,
            ((bin & 15) * 16 + 8) as i32,
        ];
        let dominant_colour = [
            ((dominant >> 8) * 16 + 8) as i32,
            (((dominant >> 4) & 15) * 16 + 8) as i32,
            ((dominant & 15) * 16 + 8) as i32,
        ];
        let stable = queue
            .iter()
            .filter(|&&p| {
                (0..3).all(|c| {
                    (i32::from(img.rgba[p as usize * 4 + c]) - dominant_colour[c]).abs() < 32
                })
            })
            .count();
        if stable * 100 < queue.len() * 55 {
            continue;
        }
        // Fit flat-colour classes from supported interior colours. Boundary
        // compression pixels cannot seed their own class. Assigning each
        // colour to the nearest class avoids tiny ink islands in light fills,
        // and avoids turning dark undershoot into false white counters.
        let rgb = |b: usize| {
            [
                ((b >> 8) * 16 + 8) as i32,
                (((b >> 4) & 15) * 16 + 8) as i32,
                ((b & 15) * 16 + 8) as i32,
            ]
        };
        let distance = |a: [i32; 3], b: [i32; 3]| (0..3).map(|k| (a[k] - b[k]).pow(2)).sum::<i32>();
        let luma = |c: [i32; 3]| (299 * c[0] + 587 * c[1] + 114 * c[2]) / 1000;
        let hue = |c: [i32; 3]| {
            let hi = *c.iter().max().unwrap();
            let lo = *c.iter().min().unwrap();
            let d = (hi - lo) as f64;
            if d < 16. {
                return None;
            }
            Some(if hi == c[0] {
                ((c[1] - c[2]) as f64 / d).rem_euclid(6.)
            } else if hi == c[1] {
                (c[2] - c[0]) as f64 / d + 2.
            } else {
                (c[0] - c[1]) as f64 / d + 4.
            })
        };
        let mut interior = [0u32; 4096];
        for &p in &queue {
            let p = p as usize;
            if neighbors(p).into_iter().flatten().all(|j| data[j] == 3) {
                let c = &img.rgba[p * 4..][..3];
                interior[((c[0] as usize >> 4) << 8)
                    | ((c[1] as usize >> 4) << 4)
                    | (c[2] as usize >> 4)] += 1;
            }
        }
        let mut candidates: Vec<_> = (0..4096).filter(|&b| interior[b] >= 3).collect();
        candidates.sort_unstable_by_key(|&b| std::cmp::Reverse(interior[b]));
        let mut palette = vec![colour];
        for b in candidates {
            let c = rgb(b);
            let hue_difference = match (hue(c), hue(colour)) {
                (Some(a), Some(b)) => {
                    let d = (a - b).abs();
                    d.min(6. - d) > 0.75
                }
                _ => false,
            };
            if (luma(c) > luma(colour) + 32 || hue_difference)
                && palette.iter().all(|&p| distance(c, p) > 4096)
            {
                palette.push(c);
                if palette.len() >= 8 {
                    break;
                }
            }
        }
        let cutout: Vec<_> = (0..4096)
            .map(|b| {
                let c = rgb(b);
                let ink = distance(c, colour);
                let other = palette
                    .iter()
                    .skip(1)
                    .map(|&p| distance(c, p))
                    .min()
                    .unwrap_or(i32::MAX);
                other < ink || (palette.len() == 1 && ink > 25600 && luma(c) > luma(colour) + 40)
            })
            .collect();
        for &p in &queue {
            let c = &img.rgba[p as usize * 4..][..3];
            let b =
                ((c[0] as usize >> 4) << 8) | ((c[1] as usize >> 4) << 4) | (c[2] as usize >> 4);
            if cutout[b] {
                data[p as usize] = 4;
            }
        }
        for &start in &queue {
            if data[start as usize] != 4 {
                continue;
            }
            region.clear();
            region.push(start);
            data[start as usize] = 5;
            cursor = 0;
            let mut exterior = false;
            while cursor < region.len() {
                let p = region[cursor] as usize;
                cursor += 1;
                for q in neighbors(p).into_iter().flatten() {
                    if data[q] == 2 {
                        exterior = true
                    } else if data[q] == 4 {
                        data[q] = 5;
                        region.push(q as u32)
                    }
                }
            }
            // Preserve independent colour regions touching the actual outer
            // background. Internal white counters are not exterior background.
            for &p in &region {
                data[p as usize] = if exterior { 3 } else { 0 }
            }
        }
    }
    for p in data {
        *p = u8::from(*p >= 3)
    }
}

pub fn otsu(hist: &[u64; 256]) -> u8 {
    let total: u64 = hist.iter().sum();
    if total == 0 {
        return 128;
    }
    let sum: f64 = hist
        .iter()
        .enumerate()
        .map(|(i, &c)| i as f64 * c as f64)
        .sum();
    let mut sum_b = 0.0;
    let mut w_b = 0u64;
    let mut best = 0.0;
    let mut thr = 128u8;
    for i in 0..256 {
        w_b += hist[i];
        if w_b == 0 {
            continue;
        }
        let w_f = total - w_b;
        if w_f == 0 {
            break;
        }
        sum_b += i as f64 * hist[i] as f64;
        let m_b = sum_b / w_b as f64;
        let m_f = (sum - sum_b) / w_f as f64;
        let between = w_b as f64 * w_f as f64 * (m_b - m_f) * (m_b - m_f);
        if between > best {
            best = between;
            thr = i as u8;
        }
    }
    thr
}

fn crop_mask(mask: &mut Mask) {
    let (mut x0, mut y0, mut x1, mut y1) = (usize::MAX, usize::MAX, 0usize, 0usize);
    for y in 0..mask.h {
        for x in 0..mask.w {
            if mask.data[y * mask.w + x] == 1 {
                x0 = x0.min(x);
                y0 = y0.min(y);
                x1 = x1.max(x);
                y1 = y1.max(y);
            }
        }
    }
    if x0 == usize::MAX || x1 < x0 || y1 < y0 {
        return;
    }
    let (nw, nh) = (x1 - x0 + 1, y1 - y0 + 1);
    if nw == mask.w && nh == mask.h {
        return;
    }
    let mut data = vec![0u8; nw * nh];
    for y in 0..nh {
        for x in 0..nw {
            data[y * nw + x] = mask.data[(y + y0) * mask.w + (x + x0)];
        }
    }
    mask.data = data;
    mask.w = nw;
    mask.h = nh;
}

/// Trace closed rectilinear boundary loops of the mask, in pixel coordinates
/// with the origin at the mask's top-left and Y pointing down.
pub fn trace_rings(mask: &Mask) -> Result<Vec<Vec<Pt>>, String> {
    let (w, h) = (mask.w, mask.h);
    let stride = w + 1;
    // One byte per pixel corner, versus a HashMap + allocation per boundary
    // corner. Direction bits: east, south, west, north. Stable traversal order.
    let mut edges = vec![0u8; stride * (h + 1)];
    let at = |x: usize, y: usize| mask.data[y * w + x] == 1;
    for y in 0..h {
        for x in 0..w {
            if !at(x, y) {
                continue;
            }
            if y == 0 || !at(x, y - 1) {
                edges[y * stride + x] |= 1;
            }
            if x + 1 >= w || !at(x + 1, y) {
                edges[y * stride + x + 1] |= 2;
            }
            if y + 1 >= h || !at(x, y + 1) {
                edges[(y + 1) * stride + x + 1] |= 4;
            }
            if x == 0 || !at(x - 1, y) {
                edges[(y + 1) * stride + x] |= 8;
            }
        }
    }

    let mut rings: Vec<Vec<Pt>> = Vec::new();
    let mut vertices = 0usize;
    for start in 0..edges.len() {
        while edges[start] != 0 {
            let mut cur = start;
            let mut ring: Vec<Pt> = Vec::new();
            let mut previous = None;
            loop {
                let bits = edges[cur];
                if bits == 0 {
                    return Err("轮廓边界未闭合".into());
                }
                // Right turn first keeps diagonally touching foreground
                // pixels as separate simple loops, rather than a figure 8.
                let priority = previous
                    .map(|d| [(d + 1) % 4, d, (d + 3) % 4, (d + 2) % 4])
                    .unwrap_or([0, 1, 2, 3]);
                let direction = *priority.iter().find(|&&d| bits & (1 << d) != 0).unwrap();
                edges[cur] &= !(1 << direction);
                if previous != Some(direction) {
                    vertices += 1;
                    if vertices > 1_000_000 {
                        return Err("原始轮廓超过100万拐点预算，请减少图片复杂度".into());
                    }
                    ring.push(Pt::new((cur % stride) as f64, (cur / stride) as f64));
                }
                previous = Some(direction);
                cur = match direction {
                    0 => cur + 1,
                    1 => cur + stride,
                    2 => cur - 1,
                    _ => cur - stride,
                };
                if cur == start {
                    break;
                }
            }
            if ring.len() >= 4 {
                // 对角相接的背景孔可能共用一个角点；拆成独立简单闭环，
                // 避免原生多边形将八字形自接触边界报告为自交。
                let mut positions = std::collections::HashMap::new();
                let mut path: Vec<Pt> = Vec::with_capacity(ring.len());
                for point in ring.iter().chain(std::iter::once(&ring[0])) {
                    let key = (point.x as usize, point.y as usize);
                    if let Some(&start) = positions.get(&key) {
                        if path.len() - start >= 3 {
                            rings.push(path[start..].to_vec());
                        }
                        for p in &path[start + 1..] {
                            positions.remove(&(p.x as usize, p.y as usize));
                        }
                        path.truncate(start + 1);
                    } else {
                        positions.insert(key, path.len());
                        path.push(*point);
                    }
                }
            }
        }
    }
    Ok(rings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn diagonal_counters_are_simple_native_boundaries() {
        let mut mask = Mask {
            data: vec![1; 25],
            w: 5,
            h: 5,
            threshold_used: 128,
            inverted: false,
        };
        mask.data[6] = 0;
        mask.data[12] = 0;
        let rings = trace_rings(&mask).unwrap();
        assert!(crate::preservation::matches_mask(&rings, &mask));
        assert_eq!(rings.len(), 3, "两个点接触的孔洞必须分别形成简单闭环");
        for ring in rings {
            for (i, p) in ring.iter().enumerate() {
                assert!(!ring[i + 1..].contains(p), "原生 Shape 不接受自接触边界");
            }
        }
    }

    #[test]
    fn otsu_bimodal() {
        let mut hist = [0u64; 256];
        for i in 0..100 {
            hist[i] += 50;
        }
        for i in 200..256 {
            hist[i] += 50;
        }
        let t = otsu(&hist);
        assert!((90..=110).contains(&t), "threshold {t}");
    }

    #[test]
    fn trace_square() {
        let (w, h) = (4usize, 4usize);
        let mut data = vec![0u8; w * h];
        for y in 1..3 {
            for x in 1..3 {
                data[y * w + x] = 1;
            }
        }
        let mask = Mask {
            data,
            w,
            h,
            threshold_used: 128,
            inverted: false,
        };
        let rings = trace_rings(&mask).unwrap();
        assert_eq!(rings.len(), 1);
        assert_eq!(crate::geom::Polygon::new(rings[0].clone()).area(), 4.);
    }

    #[test]
    fn diagonal_pixels_stay_separate_and_holes_keep_area() {
        let mask = Mask::from_data(vec![1, 0, 0, 1], 2, 2);
        let rings = trace_rings(&mask).unwrap();
        assert_eq!(rings.len(), 2);
        let separate = crate::geom::build_from_rings(rings);
        assert_eq!(
            separate.len(),
            2,
            "corner-touching pixels must not become a hole"
        );
        assert_eq!(
            separate.iter().map(crate::geom::Polygon::area).sum::<f64>(),
            2.
        );
        let mask = Mask::from_data(vec![1, 1, 1, 1, 0, 1, 1, 1, 1], 3, 3);
        let shapes = crate::geom::build_from_rings(trace_rings(&mask).unwrap());
        assert_eq!(shapes.len(), 1);
        assert_eq!(shapes[0].holes.len(), 1);
        assert_eq!(shapes[0].area(), 8.);
    }
}
