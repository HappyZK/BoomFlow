//! User-supplied artwork, compiled into the EXE as thumbnails + precomputed vectors.
//! Geometry is decoded once per mark; selection/resizing never decodes or traces a bitmap.
use crate::geom::{self, Polygon, Pt, Shapes};
use std::sync::OnceLock;

pub struct Mark {
    pub id: &'static str,
    pub name: &'static str,
    pub height_mm: f64,
    pub thumbnail_png: &'static [u8],
    pub svg: &'static [u8],
    vectors: &'static [u8],
}
macro_rules! mark {
    ($id:literal,$name:literal,$height:literal) => {
        Mark {
            id: $id,
            name: $name,
            height_mm: $height,
            thumbnail_png: include_bytes!(concat!("../assets/logos/", $id, "-thumb.png")),
            svg: include_bytes!(concat!("../assets/logos/", $id, ".svg")),
            vectors: include_bytes!(concat!("../assets/logos/", $id, ".l2av")),
        }
    };
}
/// Heights are editable engineering presets; see docs/SilkImport-项目方案与实现.md, section 9, for their basis.
pub static MARKS: [Mark; 16] = [
    mark!("ce", "CE认证", 5.0),
    mark!("fcc", "FCC认证", 5.0),
    mark!("ccc", "3C认证", 5.0),
    mark!("ul", "UL认证", 5.0),
    mark!("rohs", "RoHS认证", 6.0),
    mark!("pbfree", "无铅标识", 6.0),
    mark!("weee", "禁投垃圾桶标识（带横线）", 6.0),
    mark!("weee-no-bar", "禁投垃圾桶标识（不带横线）", 6.0),
    mark!("direction", "方向标识", 3.0),
    mark!("esd", "防静电标识", 6.0),
    mark!("warning", "警告标识", 6.0),
    mark!("recycle", "可回收标识", 6.0),
    mark!("cc", "CC知识产权", 5.0),
    mark!("iso", "ISO认证", 8.0),
    mark!("sgs", "SGS认证", 10.0),
    mark!("tuv", "TÜV认证", 10.0),
];
pub fn category(id: &str) -> &'static str {
    match id {
        "esd" | "warning" | "recycle" | "pbfree" | "weee" | "weee-no-bar" | "direction" => {
            "常用标识"
        }
        "ce" | "rohs" => "欧盟标识",
        "sgs" | "tuv" => "国际认证",
        "ccc" => "国内认证",
        "fcc" | "ul" => "北美认证",
        _ => "其他标识",
    }
}
static CACHE: [OnceLock<Result<Shapes, String>>; MARKS.len()] =
    [const { OnceLock::new() }; MARKS.len()];

/// Unit-width geometry, retaining the exact source aspect ratio.
pub fn get(name: &str) -> Result<(&'static Mark, Shapes), String> {
    let index = MARKS
        .iter()
        .position(|m| m.name == name || (name == "禁投垃圾桶标识" && m.id == "weee"))
        .ok_or("未知内置标识")?;
    let mark = &MARKS[index];
    let shapes = CACHE[index].get_or_init(|| decode(mark.vectors)).clone()?;
    Ok((mark, shapes))
}
pub fn default_shapes(name: &str) -> Result<Shapes, String> {
    let (mark, mut shapes) = get(name)?;
    let factor = mark.height_mm / geom::bounds(&shapes).height();
    geom::scale(&mut shapes, factor, factor);
    Ok(shapes)
}
pub fn builtin() -> Result<Vec<(&'static str, Shapes)>, String> {
    MARKS
        .iter()
        .map(|m| default_shapes(m.name).map(|s| (m.name, s)))
        .collect()
}
fn decode(mut bytes: &[u8]) -> Result<Shapes, String> {
    fn take<const N: usize>(b: &mut &[u8]) -> Result<[u8; N], String> {
        if b.len() < N {
            return Err("内置标识数据不完整".into());
        }
        let result = b[..N].try_into().unwrap();
        *b = &b[N..];
        Ok(result)
    }
    fn count(b: &mut &[u8]) -> Result<usize, String> {
        Ok(u32::from_le_bytes(take(b)?) as usize)
    }
    if take::<5>(&mut bytes)? != *b"L2AV1" {
        return Err("内置标识数据版本错误".into());
    }
    let n = count(&mut bytes)?;
    if n > 10000 {
        return Err("内置标识轮廓超限".into());
    }
    let mut shapes = Vec::with_capacity(n);
    for _ in 0..n {
        let n = count(&mut bytes)?;
        if n == 0 || n > 10000 {
            return Err("内置标识孔洞超限".into());
        }
        let mut rings = Vec::with_capacity(n);
        for _ in 0..n {
            let n = count(&mut bytes)?;
            if n < 3 || n > bytes.len() / 16 {
                return Err("内置标识顶点数据错误".into());
            }
            let mut ring = Vec::with_capacity(n);
            for _ in 0..n {
                let x = f64::from_le_bytes(take(&mut bytes)?);
                let y = f64::from_le_bytes(take(&mut bytes)?);
                if !x.is_finite() || !y.is_finite() {
                    return Err("内置标识坐标错误".into());
                }
                ring.push(Pt::new(x, y));
            }
            rings.push(ring);
        }
        shapes.push(Polygon {
            outer: rings.remove(0),
            holes: rings,
        });
    }
    if !bytes.is_empty() {
        return Err("内置标识含多余数据".into());
    }
    Ok(shapes)
}
/// Explicit CLI size overrides the preset (longest edge, millimetres).
pub fn sized(mut shapes: Shapes, target: f64) -> Shapes {
    let b = geom::bounds(&shapes);
    let k = target / b.width().max(b.height()).max(1e-9);
    geom::scale(&mut shapes, k, k);
    geom::normalize(&mut shapes);
    shapes
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn weee_variants_keep_the_date_bar_only_in_the_named_variant() {
        let with_bar = default_shapes("禁投垃圾桶标识（带横线）").unwrap();
        let without_bar = default_shapes("禁投垃圾桶标识（不带横线）").unwrap();
        let bars = |shapes: &Shapes| {
            shapes
                .iter()
                .filter(|polygon| {
                    let bounds = geom::bounds(std::slice::from_ref(*polygon));
                    polygon.holes.is_empty()
                        && polygon.outer.len() == 4
                        && bounds.width() > bounds.height() * 4.0
                })
                .count()
        };
        assert_eq!(bars(&with_bar), 1);
        assert_eq!(bars(&without_bar), 0);
        assert_eq!(get("禁投垃圾桶标识").unwrap().0.id, "weee");
        assert_eq!(category("weee-no-bar"), "常用标识");
    }
    #[test]
    fn every_builtin_is_svg_and_its_cache_preserves_the_preset_and_detail() {
        assert_eq!(MARKS.len(), 16);
        for mark in &MARKS {
            let doc = crate::svg::Document::parse(mark.svg, mark.name).unwrap();
            let cached = default_shapes(mark.name).unwrap();
            let b = geom::bounds(&cached);
            assert!((b.height() - mark.height_mm).abs() < 1e-8, "{}", mark.id);
            let (exact, _) = doc
                .shapes(b.width(), b.height(), true, 0.0001, true, 1_000_000)
                .unwrap();
            let area = |s: &Shapes| s.iter().map(|p| p.area().abs()).sum::<f64>();
            assert!((area(&cached) - area(&exact)).abs() < 0.002, "{}", mark.id);
            if ["ul", "sgs", "esd"].contains(&mark.id) {
                assert!(
                    area(&cached) < b.width() * b.height() * 0.8,
                    "{} lost its counters",
                    mark.id
                );
            }
            if mark.id == "direction" {
                assert_eq!(category(mark.id), "常用标识");
                assert_eq!(cached.len(), 1);
                assert_eq!(cached[0].holes.len(), 1);
            }
        }
    }
}
