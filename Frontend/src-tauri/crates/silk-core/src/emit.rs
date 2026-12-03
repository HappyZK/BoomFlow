//! ASCII L2A/1 and L2A/2 (native circular arc) geometry payload emitter for Allegro SKILL.
use crate::{
    geom::Polygon,
    output::{prepare, OutputScene},
    scene::DrawKind,
};
use std::fmt::Write;

#[derive(Clone, Debug)]
pub struct EmitOptions {
    pub class: String,
    pub subclass: String,
    pub kind: DrawKind,
    pub hatch_width: f64,
    pub hatch_gap: f64,
    pub hatch_angle: f64,
    pub stroke_width: f64,
    pub pick_point: bool,
}

impl Default for EmitOptions {
    fn default() -> Self {
        Self {
            class: "BOARD GEOMETRY".into(),
            subclass: "SILKSCREEN_TOP".into(),
            kind: DrawKind::Shape,
            hatch_width: 0.08,
            hatch_gap: 0.08,
            hatch_angle: 45.,
            stroke_width: 0.08,
            pick_point: true,
        }
    }
}

pub fn skill_string(value: &str) -> Result<String, String> {
    if value.chars().any(|c| c.is_control() || !c.is_ascii()) {
        return Err("协议字符串必须为 ASCII；请使用兼容路径和图层名称".into());
    }
    Ok(format!(
        "\"{}\"",
        value.replace('\\', "/").replace('"', "\\\"")
    ))
}

fn flat(ring: &[crate::geom::Pt]) -> String {
    let mut out = String::from("(");
    for (i, p) in ring.iter().enumerate() {
        if i > 0 {
            out.push(' ');
        }
        write!(out, "{:.9} {:.9}", p.x, p.y).unwrap();
    }
    out.push(')');
    out
}

pub fn payload(scene: &OutputScene, layer: &str, id: &str) -> Result<String, String> {
    payload_for_design(scene, layer, id, None)
}

pub fn payload_for_design(
    scene: &OutputScene,
    layer: &str,
    id: &str,
    design_id: Option<&str>,
) -> Result<String, String> {
    let curved = !scene.curve_regions.is_empty() || !scene.curve_lines.is_empty();
    let fallback = if curved {
        Vec::new()
    } else {
        scene.triangles()?
    };
    let points = scene
        .polygons
        .iter()
        .flat_map(|p| p.rings())
        .map(Vec::len)
        .sum::<usize>()
        + scene.lines.iter().map(Vec::len).sum::<usize>()
        + fallback.iter().map(|p| p.outer.len()).sum::<usize>()
        + scene
            .curve_regions
            .iter()
            .flatten()
            .chain(&scene.curve_lines)
            .map(|p| 2 + p.segments.len() * 6)
            .sum::<usize>();
    if points > 1_000_000 {
        return Err("输出及孔洞分解超过 Allegro 协议顶点预算".into());
    }
    let mut s = format!(
        "(\"{}\" {} {} {:.9}\n(",
        if curved { "L2A/2" } else { "L2A/1" },
        skill_string(id)?,
        skill_string(layer)?,
        scene.width
    );
    for p in &scene.polygons {
        s.push('(');
        for r in p.rings() {
            s.push_str(&flat(r));
            s.push(' ');
        }
        s.push_str(")\n");
    }
    s.push_str(")\n(");
    for line in &scene.lines {
        s.push_str(&flat(line));
        s.push('\n');
    }
    s.push_str(")\n(");
    for p in fallback {
        s.push_str(&flat(&p.outer));
        s.push('\n');
    }
    if curved {
        let b = scene.bounds();
        s.push_str(&flat(&[
            b.min,
            crate::Pt::new(b.max.x, b.min.y),
            b.max,
            crate::Pt::new(b.min.x, b.max.y),
        ]));
    }
    s.push(')');
    if curved {
        s.push(' ');
        s.push_str(&skill_string(design_id.unwrap_or(""))?);
        let curve = |p: &crate::curve::Path| {
            let mut out = format!("({:.12} {:.12} (", p.start[0], p.start[1]);
            for v in &p.segments {
                if let Some(c) = v.center {
                    write!(
                        out,
                        "(A {:.12} {:.12} {:.12} {:.12} {})",
                        v.end[0],
                        v.end[1],
                        c[0],
                        c[1],
                        if v.clockwise { "t" } else { "nil" }
                    )
                    .unwrap();
                } else {
                    write!(out, "(L {:.12} {:.12})", v.end[0], v.end[1]).unwrap();
                }
            }
            out.push_str("))");
            out
        };
        s.push_str(" (");
        for group in &scene.curve_regions {
            s.push('(');
            for p in group {
                s.push_str(&curve(p));
            }
            s.push(')');
        }
        s.push_str(") (");
        for p in &scene.curve_lines {
            s.push_str(&curve(p));
        }
        s.push(')');
    } else if let Some(design_id) = design_id {
        s.push(' ');
        s.push_str(&skill_string(design_id)?);
    }
    s.push_str(")\n");
    Ok(s)
}

pub fn output(shapes: &[Polygon], opt: &EmitOptions) -> Result<OutputScene, String> {
    prepare(
        shapes,
        opt.kind,
        opt.stroke_width,
        opt.hatch_gap,
        opt.hatch_angle,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::{Polygon, Pt};

    #[test]
    fn layer_strings_cannot_inject_code() {
        assert_eq!(skill_string("A\"B").unwrap(), "\"A\\\"B\"");
        assert!(skill_string("A\nB").is_err());
    }

    #[test]
    fn emits_valid_ascii_payload() {
        let p = Polygon::new(vec![Pt::new(0., 0.), Pt::new(2., 0.), Pt::new(0., 1.)]);
        let scene = output(&[p], &EmitOptions::default()).unwrap();
        let data = payload(&scene, "BOARD GEOMETRY/SILKSCREEN_TOP", "job1").unwrap();
        assert!(data.is_ascii());
        assert!(data.starts_with("(\"L2A/"));
    }
}
