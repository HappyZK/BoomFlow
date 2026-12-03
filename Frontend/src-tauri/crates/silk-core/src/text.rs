//! Font enumeration, glyph outline extraction and text layout to polygons.

use crate::geom::{build_from_rings, normalize, simplify, Pt, Shapes};
use std::path::PathBuf;
use ttf_parser::OutlineBuilder as _;

#[derive(Clone, Debug)]
pub struct FontEntry {
    pub family: String,
    pub english: String,
    pub path: PathBuf,
    pub index: u32,
    pub coverage: String,
}

#[derive(Clone, Debug)]
pub struct ResolvedFaceVariant {
    pub family: String,
    pub path: PathBuf,
    pub index: u32,
    pub faux_bold: bool,
    pub faux_italic: bool,
}

/// Resolve the closest native DirectWrite face for requested bold/italic flags,
/// reporting whether synthetic vector bold/italic should be applied when the
/// font family does not ship a dedicated Bold or Italic face file.
#[cfg(windows)]
pub fn resolve_font_variant(entry: &FontEntry, bold: bool, italic: bool) -> ResolvedFaceVariant {
    use windows::{
        core::{Interface, HSTRING},
        Win32::Graphics::DirectWrite::*,
    };
    let fallback = ResolvedFaceVariant {
        family: entry.family.clone(),
        path: entry.path.clone(),
        index: entry.index,
        faux_bold: bold,
        faux_italic: italic,
    };
    if !bold && !italic {
        return fallback;
    }
    unsafe fn lookup(
        entry: &FontEntry,
        bold: bool,
        italic: bool,
    ) -> windows::core::Result<ResolvedFaceVariant> {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
        let mut collection = None;
        factory.GetSystemFontCollection(&mut collection, false)?;
        let collection = collection.unwrap();

        let mut family_index = 0u32;
        let mut exists = windows::core::BOOL(0);
        for candidate in [entry.family.as_str(), entry.english.as_str()] {
            if candidate.is_empty() {
                continue;
            }
            let wide = HSTRING::from(candidate);
            collection.FindFamilyName(&wide, &mut family_index, &mut exists)?;
            if exists.as_bool() {
                break;
            }
        }
        if !exists.as_bool() {
            return Err(windows::core::Error::from_thread());
        }

        let family = collection.GetFontFamily(family_index)?;
        let weight = if bold {
            DWRITE_FONT_WEIGHT_BOLD
        } else {
            DWRITE_FONT_WEIGHT_NORMAL
        };
        let style = if italic {
            DWRITE_FONT_STYLE_ITALIC
        } else {
            DWRITE_FONT_STYLE_NORMAL
        };
        let font = family.GetFirstMatchingFont(weight, DWRITE_FONT_STRETCH_NORMAL, style)?;
        let actual_weight = font.GetWeight();
        let actual_style = font.GetStyle();
        let face = font.CreateFontFace()?;

        let mut count = 0;
        face.GetFiles(&mut count, None)?;
        let mut files = vec![None; count as usize];
        face.GetFiles(&mut count, Some(files.as_mut_ptr()))?;
        let file = files
            .first()
            .and_then(Option::as_ref)
            .ok_or_else(windows::core::Error::from_thread)?;
        let mut key = std::ptr::null_mut();
        let mut size = 0;
        file.GetReferenceKey(&mut key, &mut size)?;
        let loader: IDWriteLocalFontFileLoader = file.GetLoader()?.cast()?;
        let mut path = vec![0u16; loader.GetFilePathLengthFromKey(key, size)? as usize + 1];
        loader.GetFilePathFromKey(key, size, &mut path)?;

        Ok(ResolvedFaceVariant {
            family: entry.family.clone(),
            path: PathBuf::from(String::from_utf16_lossy(&path[..path.len() - 1])),
            index: face.GetIndex(),
            faux_bold: bold && actual_weight.0 < DWRITE_FONT_WEIGHT_SEMI_BOLD.0,
            faux_italic: italic && actual_style == DWRITE_FONT_STYLE_NORMAL,
        })
    }
    unsafe { lookup(entry, bold, italic).unwrap_or(fallback) }
}

#[cfg(not(windows))]
pub fn resolve_font_variant(entry: &FontEntry, bold: bool, italic: bool) -> ResolvedFaceVariant {
    ResolvedFaceVariant {
        family: entry.family.clone(),
        path: entry.path.clone(),
        index: entry.index,
        faux_bold: bold,
        faux_italic: italic,
    }
}

/// Enumerate installed families through DirectWrite without reading every font file.
#[cfg(windows)]
pub fn system_fonts() -> Vec<FontEntry> {
    use windows::{core::Interface, Win32::Graphics::DirectWrite::*};
    unsafe fn collect() -> windows::core::Result<Vec<FontEntry>> {
        let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)?;
        let mut collection = None;
        factory.GetSystemFontCollection(&mut collection, false)?;
        let collection = collection.unwrap();
        let mut out = Vec::new();
        for i in 0..collection.GetFontFamilyCount() {
            let result = (|| -> windows::core::Result<FontEntry> {
                let family = collection.GetFontFamily(i)?;
                let names = family.GetFamilyNames()?;
                let mut labels = Vec::new();
                for j in 0..names.GetCount() {
                    let mut buf = vec![0u16; names.GetStringLength(j)? as usize + 1];
                    names.GetString(j, &mut buf)?;
                    labels.push(String::from_utf16_lossy(&buf[..buf.len() - 1]));
                }
                let english = labels
                    .iter()
                    .find(|n| n.is_ascii())
                    .cloned()
                    .unwrap_or_default();
                let label = labels
                    .iter()
                    .find(|n| !n.is_ascii())
                    .or(labels.first())
                    .cloned()
                    .unwrap_or_default();
                let font = family.GetFirstMatchingFont(
                    DWRITE_FONT_WEIGHT_NORMAL,
                    DWRITE_FONT_STRETCH_NORMAL,
                    DWRITE_FONT_STYLE_NORMAL,
                )?;
                let face = font.CreateFontFace()?;
                // Badges describe tested representative characters. Missing
                // glyph validation still runs on the complete entered text.
                let mut coverage = String::new();
                for (label, sample) in [
                    ("简", "中文汉语龙体"),
                    ("繁", "中文漢語龍體"),
                    ("英", "AaZz09"),
                ] {
                    let codes: Vec<u32> = sample.chars().map(u32::from).collect();
                    let mut glyphs = vec![0u16; codes.len()];
                    face.GetGlyphIndices(codes.as_ptr(), codes.len() as u32, glyphs.as_mut_ptr())?;
                    if glyphs.iter().all(|&id| id != 0) {
                        coverage.push_str(label);
                    }
                }
                let mut count = 0;
                face.GetFiles(&mut count, None)?;
                let mut files = vec![None; count as usize];
                face.GetFiles(&mut count, Some(files.as_mut_ptr()))?;
                let file = files
                    .first()
                    .and_then(Option::as_ref)
                    .ok_or_else(windows::core::Error::from_thread)?;
                let mut key = std::ptr::null_mut();
                let mut size = 0;
                file.GetReferenceKey(&mut key, &mut size)?;
                let loader: IDWriteLocalFontFileLoader = file.GetLoader()?.cast()?;
                let mut path = vec![0u16; loader.GetFilePathLengthFromKey(key, size)? as usize + 1];
                loader.GetFilePathFromKey(key, size, &mut path)?;
                Ok(FontEntry {
                    family: label,
                    english,
                    path: PathBuf::from(String::from_utf16_lossy(&path[..path.len() - 1])),
                    index: face.GetIndex(),
                    coverage,
                })
            })();
            if let Ok(entry) = result {
                out.push(entry);
            }
        }
        Ok(out)
    }
    let mut out = unsafe { collect().unwrap_or_default() };
    let priority = |f: &FontEntry| {
        let common = [
            "Microsoft YaHei",
            "SimHei",
            "SimSun",
            "DengXian",
            "KaiTi",
            "FangSong",
            "YouYuan",
            "LiSu",
        ];
        common.iter().position(|&n| f.english == n).unwrap_or(
            if f.coverage.contains('简') || f.coverage.contains('繁') {
                100
            } else {
                200
            },
        )
    };
    out.sort_by(|a, b| {
        priority(a)
            .cmp(&priority(b))
            .then_with(|| a.family.cmp(&b.family))
    });
    out.dedup_by(|a, b| a.family == b.family);
    out
}
#[cfg(not(windows))]
pub fn system_fonts() -> Vec<FontEntry> {
    Vec::new()
}

/// Owned font data plus the collection index, so faces can be re-parsed cheaply.
#[cfg(windows)]
type FontData = memmap2::Mmap;
#[cfg(not(windows))]
type FontData = Vec<u8>;
pub struct LoadedFace {
    pub data: FontData,
    // Keep the read-only file handle for the entire mapping lifetime. Windows
    // denies write/delete sharing so another process cannot truncate a map.
    _file: std::fs::File,
    pub index: u32,
    pub family: String,
    outlines: std::sync::Mutex<std::collections::HashMap<u16, Vec<Vec<Pt>>>>,
}

impl LoadedFace {
    pub fn load(entry: &FontEntry) -> Result<LoadedFace, String> {
        Self::load_path(&entry.path, entry.index, &entry.family)
    }

    pub fn load_variant(variant: &ResolvedFaceVariant) -> Result<LoadedFace, String> {
        Self::load_path(&variant.path, variant.index, &variant.family)
    }

    fn load_path(path: &std::path::Path, index: u32, family: &str) -> Result<LoadedFace, String> {
        let mut options = std::fs::OpenOptions::new();
        options.read(true);
        #[cfg(windows)] {
            use std::os::windows::fs::OpenOptionsExt;
            options.share_mode(1); // FILE_SHARE_READ, no writers or truncation
        }
        let file = options.open(path)
            .map_err(|e| format!("读取字体失败 {}: {e}", path.display()))?;
        // SAFETY: read-only system font; the live handle denies write/delete
        // sharing on the supported Windows desktop. The file outlives the map.
        #[cfg(windows)]
        let data = unsafe { memmap2::Mmap::map(&file) }
            .map_err(|e| format!("映射字体失败 {}: {e}", path.display()))?;
        #[cfg(not(windows))]
        let data = std::fs::read(path).map_err(|e| format!("读取字体失败：{e}"))?;
        Ok(LoadedFace {
            data,
            _file: file,
            index,
            family: family.to_string(),
            outlines: Default::default(),
        })
    }

    pub fn face(&self) -> Result<ttf_parser::Face<'_>, String> {
        ttf_parser::Face::parse(&self.data, self.index)
            .map_err(|e| format!("解析字体失败 ({}): {e}", self.family))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Align {
    Left,
    #[default]
    Center,
    Right,
}

impl Align {
    pub fn label(self) -> &'static str {
        match self {
            Align::Left => "左对齐",
            Align::Center => "居中",
            Align::Right => "右对齐",
        }
    }
}

#[derive(Clone, Debug)]
pub struct TextSpec {
    pub size: f64,
    /// 标准排版字号，单位磅；1磅为1/72英寸，不使用旧版高度校准。
    pub point_size: Option<f64>,
    /// 自定义字形可见宽高，优先于标准字号，单位毫米。
    pub custom_width: Option<f64>,
    pub custom_height: Option<f64>,
    /// 相邻两行可见字形边缘之间的距离，单位毫米。
    pub line_spacing: Option<f64>,
    pub spacing: f64,
    pub width_scale: f64,
    pub line_gap: f64,
    pub align: Align,
    pub em_scale: f64,
    pub bold: bool,
    pub faux_bold: bool,
    pub faux_italic: bool,
    pub underline: bool,
}

impl Default for TextSpec {
    fn default() -> Self {
        TextSpec {
            size: 10.0,
            point_size: None,
            custom_width: None,
            custom_height: None,
            line_spacing: None,
            spacing: 0.1,
            width_scale: 1.0,
            line_gap: 0.15,
            align: Align::Center,
            em_scale: 0.926,
            bold: false,
            faux_bold: false,
            faux_italic: false,
            underline: false,
        }
    }
}

struct RingBuilder {
    rings: Vec<Vec<Pt>>,
    cur: Vec<Pt>,
    tol: f64,
    scale: f64,
}

impl RingBuilder {
    fn push(&mut self, x: f32, y: f32) {
        self.cur
            .push(Pt::new(x as f64 * self.scale, y as f64 * self.scale));
    }

    fn flatten_quad(&mut self, p0: Pt, p1: Pt, p2: Pt, depth: u32) {
        if depth >= 15 || quad_flat_enough(p0, p1, p2, self.tol) {
            self.cur.push(p2);
            return;
        }
        let p01 = (p0 + p1) * 0.5;
        let p12 = (p1 + p2) * 0.5;
        let m = (p01 + p12) * 0.5;
        self.flatten_quad(p0, p01, m, depth + 1);
        self.flatten_quad(m, p12, p2, depth + 1);
    }

    fn flatten_cubic(&mut self, p0: Pt, p1: Pt, p2: Pt, p3: Pt, depth: u32) {
        if depth >= 15 || cubic_flat_enough(p0, p1, p2, p3, self.tol) {
            self.cur.push(p3);
            return;
        }
        let p01 = (p0 + p1) * 0.5;
        let p12 = (p1 + p2) * 0.5;
        let p23 = (p2 + p3) * 0.5;
        let p012 = (p01 + p12) * 0.5;
        let p123 = (p12 + p23) * 0.5;
        let m = (p012 + p123) * 0.5;
        self.flatten_cubic(p0, p01, p012, m, depth + 1);
        self.flatten_cubic(m, p123, p23, p3, depth + 1);
    }
}

fn quad_flat_enough(p0: Pt, p1: Pt, p2: Pt, tol: f64) -> bool {
    let d = p0 - p1 * 2.0 + p2;
    d.len() <= tol * 4.0
}

fn cubic_flat_enough(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tol: f64) -> bool {
    let d1 = p0 - p1 * 2.0 + p2;
    let d2 = p1 - p2 * 2.0 + p3;
    d1.len().max(d2.len()) <= tol * 3.0
}

impl ttf_parser::OutlineBuilder for RingBuilder {
    fn move_to(&mut self, x: f32, y: f32) {
        if self.cur.len() >= 3 {
            self.rings.push(std::mem::take(&mut self.cur));
        } else {
            self.cur.clear();
        }
        self.push(x, y);
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.push(x, y);
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let p0 = *self.cur.last().unwrap_or(&Pt::ZERO);
        let p1 = Pt::new(x1 as f64 * self.scale, y1 as f64 * self.scale);
        let p2 = Pt::new(x as f64 * self.scale, y as f64 * self.scale);
        self.flatten_quad(p0, p1, p2, 0);
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let p0 = *self.cur.last().unwrap_or(&Pt::ZERO);
        let p1 = Pt::new(x1 as f64 * self.scale, y1 as f64 * self.scale);
        let p2 = Pt::new(x2 as f64 * self.scale, y2 as f64 * self.scale);
        let p3 = Pt::new(x as f64 * self.scale, y as f64 * self.scale);
        self.flatten_cubic(p0, p1, p2, p3, 0);
    }
    fn close(&mut self) {
        if self.cur.len() >= 3 {
            self.rings.push(std::mem::take(&mut self.cur));
        } else {
            self.cur.clear();
        }
    }
}

/// Convert a string to polygons laid out at the requested size.
/// Returns the shapes plus the list of characters missing from the font.
pub fn layout_text(
    text: &str,
    loaded: &LoadedFace,
    spec: &TextSpec,
) -> Result<(Shapes, Vec<char>, Vec<String>), String> {
    if text.chars().count() > 4096
        || ![
            spec.size,
            spec.spacing,
            spec.width_scale,
            spec.em_scale,
            spec.line_gap,
        ]
        .iter()
        .all(|v| v.is_finite())
        || spec.size <= 0.
        || spec.size > 500.
        || spec.width_scale <= 0.
        || spec.width_scale > 100.
        || spec
            .point_size
            .is_some_and(|v| !v.is_finite() || !(1. ..=1000.).contains(&v))
        || spec
            .line_spacing
            .is_some_and(|v| !v.is_finite() || !(0. ..=500.).contains(&v))
    {
        return Err("文本过长或字号/字宽参数非法".into());
    }
    let face = loaded.face()?;
    let upem = face.units_per_em().max(1) as f64;
    let lines: Vec<&str> = text.split('\n').collect();
    let mut metrics: Vec<Option<(f64, f64)>> = lines
        .iter()
        .map(|line| {
            line.chars()
                .filter_map(|ch| face.glyph_index(ch))
                .filter_map(|id| face.glyph_bounding_box(id))
                .fold(None::<(f64, f64)>, |extent, b| {
                    Some(match extent {
                        None => (f64::from(b.y_min), f64::from(b.y_max)),
                        Some((lo, hi)) => (lo.min(f64::from(b.y_min)), hi.max(f64::from(b.y_max))),
                    })
                })
        })
        .collect();
    let reference = metrics
        .iter()
        .flatten()
        .copied()
        .max_by(|a, b| (a.1 - a.0).total_cmp(&(b.1 - b.0)))
        .unwrap_or((0., upem));
    let default_sy = spec
        .point_size
        .map_or(spec.size.max(0.01) * spec.em_scale, |pt| pt * 25.4 / 72.)
        / upem;
    for v in [spec.custom_width, spec.custom_height]
        .into_iter()
        .flatten()
    {
        if !v.is_finite() || v <= 0. || v > 500. {
            return Err("自定义字宽、字高须大于0且不超过500mm".into());
        }
    }
    let sy = spec.custom_height.map_or(default_sy, |height| {
        height / (reference.1 - reference.0).max(1.)
    });
    let visible_width = lines
        .iter()
        .flat_map(|s| s.chars())
        .filter_map(|ch| face.glyph_index(ch))
        .filter_map(|id| face.glyph_bounding_box(id))
        .map(|b| f64::from(b.x_max) - f64::from(b.x_min))
        .fold(1., f64::max);
    let sx = spec
        .custom_width
        .map_or(sy * spec.width_scale.max(0.01), |width| {
            width / visible_width
        });
    let em = sy * upem;
    // 空行保留一行高度，不能在轮廓输出时折叠掉。
    for metric in &mut metrics {
        if metric.is_none() {
            *metric = Some(reference);
        }
    }
    let mut all_rings: Vec<Vec<Pt>> = Vec::new();
    let mut missing: Vec<char> = Vec::new();
    let mut cursor_y = 0.0f64;
    let line_step = em * (1.0 + spec.line_gap);

    // Pre-compute line widths (in advance units) for alignment.
    let mut line_adv: Vec<f64> = Vec::new();
    for line in &lines {
        let mut w = 0.0;
        for ch in line.chars() {
            let gid = match face.glyph_index(ch) {
                Some(g) => g,
                None => {
                    if !missing.contains(&ch) {
                        missing.push(ch);
                    }
                    ttf_parser::GlyphId(0)
                }
            };
            let adv = face.glyph_hor_advance(gid).unwrap_or(upem as u16) as f64;
            w += adv * sx + spec.spacing;
        }
        line_adv.push((w - if line.is_empty() { 0.0 } else { spec.spacing }).max(0.0));
    }
    let max_w = line_adv.iter().cloned().fold(0.0f64, f64::max);

    const OBLIQUE_TAN: f64 = 0.24;
    let mut line_spans: Vec<(f64, f64, f64)> = Vec::new();

    for (li, line) in lines.iter().enumerate() {
        let start_x = match spec.align {
            Align::Left => 0.0,
            Align::Center => (max_w - line_adv[li]) * 0.5,
            Align::Right => max_w - line_adv[li],
        };
        let baseline = cursor_y;
        let mut pen_x = start_x;
        let mut line_min_x = f64::INFINITY;
        let mut line_max_x = f64::NEG_INFINITY;
        for ch in line.chars() {
            let gid = match face.glyph_index(ch) {
                Some(g) => g,
                None => {
                    if !missing.contains(&ch) {
                        missing.push(ch);
                    }
                    ttf_parser::GlyphId(0)
                }
            };
            let adv = face.glyph_hor_advance(gid).unwrap_or(upem as u16) as f64;
            let cached = loaded
                .outlines
                .lock()
                .map_err(|_| "字形缓存锁错误")?
                .get(&gid.0)
                .cloned();
            let glyph_rings = if let Some(rings) = cached {
                rings
            } else {
                let mut builder = RingBuilder {
                    rings: Vec::new(),
                    cur: Vec::new(),
                    tol: 0.5,
                    scale: 1.0,
                };
                face.outline_glyph(gid, &mut builder);
                builder.close();
                let mut cache = loaded.outlines.lock().map_err(|_| "字形缓存锁错误")?;
                if cache.len() >= 2048 {
                    cache.clear();
                }
                cache.insert(gid.0, builder.rings.clone());
                builder.rings
            };
            for ring in glyph_rings {
                let transformed: Vec<Pt> = ring
                    .into_iter()
                    .map(|p| {
                        let gx = p.x * sx;
                        let gy = p.y * sy;
                        let x = gx + if spec.faux_italic { gy * OBLIQUE_TAN } else { 0.0 } + pen_x;
                        let y = gy + baseline;
                        line_min_x = line_min_x.min(x);
                        line_max_x = line_max_x.max(x);
                        Pt::new(x, y)
                    })
                    .collect();
                all_rings.push(transformed);
            }
            pen_x += adv * sx + spec.spacing;
        }
        if line_min_x.is_finite() && line_max_x > line_min_x {
            line_spans.push((line_min_x, line_max_x, baseline));
        }
        if let (Some(gap), Some(next)) = (spec.line_spacing, metrics.get(li + 1)) {
            cursor_y += metrics[li].unwrap().0 * sy - gap - next.unwrap().1 * sy;
        } else {
            cursor_y -= line_step;
        }
    }

    if all_rings.is_empty() {
        return Err(if missing.is_empty() {
            "没有可用的字形：文本为空或字体缺少对应字形".to_string()
        } else {
            format!("字体缺少字形：{}", missing.iter().collect::<String>())
        });
    }

    if !missing.is_empty() {
        return Err(format!(
            "所选字体缺少字形：{}；请选择覆盖这些字符的字体",
            missing.iter().collect::<String>()
        ));
    }
    if ![spec.size, spec.spacing, spec.width_scale, spec.em_scale]
        .iter()
        .all(|v| v.is_finite())
        || spec.size <= 0.0
        || spec.width_scale <= 0.0
    {
        return Err("字号和字宽必须为正数，所有参数必须有限".into());
    }
    let all_rings: Vec<Vec<Pt>> = all_rings
        .into_iter()
        .filter_map(|r| crate::geom::clean_ring(&r, 1e-9))
        .collect();

    let (mut shapes, notes) = if !contours_intersect(&all_rings) {
        let rings = nonzero_boundaries(all_rings.clone());
        (build_from_rings(rings), Vec::new())
    } else {
        // Resolve overlapping contours (very common in CJK fonts) by rendering the
        // outline with the non-zero rule and tracing the resulting silhouette.
        let mut ink = crate::geom::Rect::empty();
        for r in &all_rings {
            for p in r {
                ink.add(*p);
            }
        }
        if ink.is_empty() {
            return Err("没有可用的字形".to_string());
        }
        let pad = 0.4_f64;
        let target_em_px = 200.0_f64;
        let mut px_per_mm = (target_em_px / em).clamp(8.0, 250.0);
        let bw = ink.width() + 2.0 * pad;
        let bh = ink.height() + 2.0 * pad;
        let (mut w, mut h) = (
            (bw * px_per_mm).ceil() as usize + 2,
            (bh * px_per_mm).ceil() as usize + 2,
        );
        let longest = w.max(h);
        if longest > 4096 {
            let k = 4096.0 / longest as f64;
            px_per_mm *= k;
            w = ((bw * px_per_mm).ceil() as usize + 2).min(4096);
            h = ((bh * px_per_mm).ceil() as usize + 2).min(4096);
        }
        let to_px = |p: Pt| {
            (
                (p.x - ink.min.x + pad) * px_per_mm,
                (ink.max.y + pad - p.y) * px_per_mm,
            )
        };
        let mask_data = crate::raster::rasterize_rings(&all_rings, w, h, to_px);
        let mask = crate::raster::Mask::from_data(mask_data, w, h);
        let rings_px = crate::raster::trace_rings(&mask)?;
        let eps_mm = 0.45 / px_per_mm;
        let mut rings_mm: Vec<Vec<Pt>> = Vec::new();
        for r in rings_px {
            let mapped: Vec<Pt> = r
                .iter()
                .map(|q| {
                    Pt::new(
                        ink.min.x - pad + q.x / px_per_mm,
                        ink.max.y + pad - q.y / px_per_mm,
                    )
                })
                .collect();
            rings_mm.push(simplify(&mapped, eps_mm));
        }
        let traced = build_from_rings(rings_mm);
        if traced.is_empty() {
            return Err(if missing.is_empty() {
                "没有可用的字形：文本为空或字体缺少对应字形".to_string()
            } else {
                format!("字体缺少字形：{}", missing.iter().collect::<String>())
            });
        }
        (
            traced,
            vec!["相交字形已使用非零填充兼容路径；按当前分辨率输出".into()],
        )
    };

    let bool_tol = (em * 0.002).clamp(0.0005, 0.01) as f32;
    if spec.faux_bold {
        let radius = (em * 0.022).clamp(0.008, 1.5);
        if let Ok(expanded) = crate::boolean::outset(&shapes, radius, bool_tol) {
            if !expanded.is_empty() {
                shapes = expanded;
            }
        }
    }

    if spec.underline && !line_spans.is_empty() {
        let base_thick = face
            .underline_metrics()
            .filter(|m| m.thickness > 0)
            .map_or(em * 0.068, |m| (f64::from(m.thickness) * sy).max(em * 0.05));
        let thick = if spec.bold || spec.faux_bold {
            base_thick * 1.25
        } else {
            base_thick
        };
        let raw_top = face
            .underline_metrics()
            .map_or(-em * 0.10, |m| f64::from(m.position) * sy);
        let top_offset = raw_top.min(-em * 0.05);
        let pad_x = if spec.faux_bold {
            (em * 0.022).clamp(0.008, 1.5)
        } else {
            0.0
        };
        let underlines: Shapes = line_spans
            .iter()
            .map(|&(min_x, max_x, baseline)| {
                let y_top = baseline + top_offset;
                let y_bot = y_top - thick;
                crate::geom::Polygon::new(vec![
                    Pt::new(min_x - pad_x, y_bot),
                    Pt::new(max_x + pad_x, y_bot),
                    Pt::new(max_x + pad_x, y_top),
                    Pt::new(min_x - pad_x, y_top),
                ])
            })
            .collect();
        if let Ok(merged) = crate::boolean::combine(
            &shapes,
            &underlines,
            crate::boolean::Operation::Union,
            bool_tol,
        ) {
            if !merged.is_empty() {
                shapes = merged;
            } else {
                shapes.extend(underlines);
            }
        } else {
            shapes.extend(underlines);
        }
    }

    normalize(&mut shapes);
    Ok((shapes, missing, notes))
}

fn contours_intersect(rings: &[Vec<Pt>]) -> bool {
    let boxes: Vec<_> = rings
        .iter()
        .map(|r| {
            let mut b = crate::geom::Rect::empty();
            for &p in r {
                b.add(p);
            }
            b
        })
        .collect();
    for (i, a) in rings.iter().enumerate() {
        for (j, b) in rings.iter().enumerate().skip(i + 1) {
            let (ra, rb) = (boxes[i], boxes[j]);
            if ra.max.x < rb.min.x
                || rb.max.x < ra.min.x
                || ra.max.y < rb.min.y
                || rb.max.y < ra.min.y
            {
                continue;
            }
            for j in 0..a.len() {
                for k in 0..b.len() {
                    let (p, q, r, t) = (a[j], a[(j + 1) % a.len()], b[k], b[(k + 1) % b.len()]);
                    let (u, v) = ((q - p).cross(r - p), (q - p).cross(t - p));
                    let (w, z) = ((t - r).cross(p - r), (t - r).cross(q - r));
                    if u * v < -1e-14 && w * z < -1e-14 {
                        return true;
                    }
                }
            }
        }
    }
    false
}
fn nonzero_boundaries(rings: Vec<Vec<Pt>>) -> Vec<Vec<Pt>> {
    rings
        .iter()
        .enumerate()
        .filter(|(i, r)| {
            if r.len() < 3 {
                return false;
            }
            let outside: i32 = rings
                .iter()
                .enumerate()
                .filter(|(j, other)| i != j && crate::geom::point_in_ring(r[0], other))
                .map(|(_, other)| {
                    if crate::geom::ring_area(other) > 0.0 {
                        1
                    } else {
                        -1
                    }
                })
                .sum();
            let inside = outside
                + if crate::geom::ring_area(r) > 0.0 {
                    1
                } else {
                    -1
                };
            (outside == 0) != (inside == 0)
        })
        .map(|(_, r)| r.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pick_font() -> Option<FontEntry> {
        let fonts = system_fonts();
        fonts
            .into_iter()
            .find(|f| f.family.contains("黑体") || f.english.contains("SimHei"))
            .or_else(|| {
                let f2 = system_fonts();
                f2.into_iter()
                    .find(|f| f.family.contains("宋体") || f.english.contains("SimSun"))
            })
    }

    #[test]
    fn layout_produces_shapes() {
        let Some(entry) = pick_font() else {
            return;
        };
        let loaded = LoadedFace::load(&entry).unwrap();
        let spec = TextSpec::default();
        let (shapes, missing, _) = layout_text("中文丝印", &loaded, &spec).unwrap();
        assert!(missing.is_empty());
        assert!(
            (4..=12).contains(&shapes.len()),
            "expected at least one polygon per glyph, got {}",
            shapes.len()
        );
        let b = crate::geom::bounds(&shapes);
        assert!(b.width() > 1.0 && b.height() > 1.0);
    }

    #[test]
    fn standard_points_and_line_spacing_are_independent() {
        let Some(entry) = pick_font() else {
            return;
        };
        let font = LoadedFace::load(&entry).unwrap();
        let mut spec = TextSpec {
            point_size: Some(12.),
            line_spacing: Some(0.7),
            ..Default::default()
        };
        let single = layout_text("中中", &font, &spec).unwrap().0;
        let two = layout_text("中中\n中", &font, &spec).unwrap().0;
        let one = crate::geom::bounds(&single);
        let both = crate::geom::bounds(&two);
        assert!(
            (both.height() - (one.height() * 2. + 0.7)).abs() < 0.005,
            "{both:?}"
        );
        spec.point_size = Some(24.);
        let double = crate::geom::bounds(&layout_text("中中", &font, &spec).unwrap().0);
        assert!((double.height() - 2. * one.height()).abs() < 0.005);
        spec.point_size = Some(12.);
        spec.line_spacing = Some(1.7);
        let wider = crate::geom::bounds(&layout_text("中中\n中", &font, &spec).unwrap().0);
        assert!((wider.height() - both.height() - 1.).abs() < 0.005);
        assert!((wider.width() - both.width()).abs() < 0.005);
        spec.width_scale = 1.5;
        let stretched = crate::geom::bounds(&layout_text("中中\n中", &font, &spec).unwrap().0);
        assert!((stretched.height() - wider.height()).abs() < 0.005);
        assert!(stretched.width() > wider.width());
        spec.line_spacing = Some(f64::NAN);
        assert!(layout_text("中", &font, &spec).is_err());
    }

    #[test]
    fn explicit_glyph_dimensions_override_point_presets() {
        let Some(entry) = pick_font() else {
            return;
        };
        let font = LoadedFace::load(&entry).unwrap();
        let mut spec = TextSpec {
            point_size: Some(12.),
            custom_width: Some(3.),
            custom_height: Some(4.),
            ..Default::default()
        };
        let a = crate::geom::bounds(&layout_text("中", &font, &spec).unwrap().0);
        assert!((a.width() - 3.).abs() < 0.005 && (a.height() - 4.).abs() < 0.005);
        spec.point_size = Some(72.);
        let b = crate::geom::bounds(&layout_text("中", &font, &spec).unwrap().0);
        assert!((a.width() - b.width()).abs() < 0.005 && (a.height() - b.height()).abs() < 0.005);
        spec.custom_width = None;
        let c = crate::geom::bounds(&layout_text("中", &font, &spec).unwrap().0);
        assert!((c.height() - 4.).abs() < 0.005);
        spec.custom_height = None;
        let d = crate::geom::bounds(&layout_text("中", &font, &spec).unwrap().0);
        assert!(d.height() > c.height());
    }

    #[test]
    fn text_styles_bold_italic_and_underline_transform_vectors() {
        let Some(entry) = pick_font() else {
            return;
        };
        let font = LoadedFace::load(&entry).unwrap();
        let base_spec = TextSpec {
            point_size: Some(12.),
            ..Default::default()
        };
        let base = layout_text("BoomFlow", &font, &base_spec).unwrap().0;
        let base_area: f64 = base.iter().map(|p| p.area()).sum();
        let base_box = crate::geom::bounds(&base);

        let bold_shapes = layout_text(
            "BoomFlow",
            &font,
            &TextSpec {
                bold: true,
                faux_bold: true,
                ..base_spec.clone()
            },
        )
        .unwrap()
        .0;
        let bold_area: f64 = bold_shapes.iter().map(|p| p.area()).sum();
        assert!(bold_area > base_area * 1.05, "bold={bold_area} base={base_area}");

        let italic_shapes = layout_text(
            "BoomFlow",
            &font,
            &TextSpec {
                faux_italic: true,
                ..base_spec.clone()
            },
        )
        .unwrap()
        .0;
        let italic_box = crate::geom::bounds(&italic_shapes);
        assert!(italic_box.width() > base_box.width());

        let underline_shapes = layout_text(
            "BoomFlow",
            &font,
            &TextSpec {
                underline: true,
                ..base_spec
            },
        )
        .unwrap()
        .0;
        let underline_box = crate::geom::bounds(&underline_shapes);
        assert!(underline_box.height() > base_box.height());
    }
}
