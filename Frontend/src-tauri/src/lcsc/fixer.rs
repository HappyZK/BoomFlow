use std::collections::{BTreeMap, BTreeSet};

use sha2::{Digest, Sha256};

use super::ir::{
    DrillKind, FootprintDimensions, FootprintGraphic, FootprintLayer, HoleIr, LcscComponentIr,
    PadIr, PadLayer, PadShape, RepairItem,
};

pub fn normalize_and_repair(ir: &mut LcscComponentIr) {
    sanitize_names(ir, false);
    simplify_and_classify_polygons(ir);
    repair_duplicate_and_empty_pins(ir);
    assign_padstack_names(ir);
    ensure_required_footprint_layers(ir);
    compute_footprint_dimensions(ir);
}

pub fn apply_compat_naming(ir: &mut LcscComponentIr, compat_31: bool) {
    sanitize_names(ir, compat_31);
}

pub fn sanitize_cadence_identifier(raw: &str, max_len: usize, fallback: &str) -> String {
    let mut out = String::new();
    let mut prev_underscore = false;

    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            if ch == '_' {
                if !prev_underscore && !out.is_empty() {
                    out.push('_');
                    prev_underscore = true;
                }
            } else {
                out.push(ch);
                prev_underscore = false;
            }
        } else if !prev_underscore && !out.is_empty() {
            out.push('_');
            prev_underscore = true;
        }
    }

    let trimmed = out.trim_matches(['_', '-']).to_string();
    let mut safe = if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed
    };

    // Cadence identifiers should not start with punctuation; leading digit is allowed in 17.2+
    if safe.len() > max_len && max_len >= 8 {
        let hash = short_hash(&safe, 6);
        let prefix_len = max_len.saturating_sub(7);
        safe = format!("{}_{}", &safe[..prefix_len], hash);
    }

    safe
}

fn sanitize_names(ir: &mut LcscComponentIr, compat_31: bool) {
    let fp_max = if compat_31 { 31 } else { 64 };
    let sym_max = if compat_31 { 31 } else { 64 };

    let raw_sym = if ir.mpn.trim().is_empty() {
        ir.lcsc_code.as_str()
    } else {
        ir.mpn.as_str()
    };
    let raw_fp = if ir.package_raw.trim().is_empty() {
        ir.mpn.as_str()
    } else {
        ir.package_raw.as_str()
    };

    let clean_sym = sanitize_cadence_identifier(raw_sym, sym_max, &ir.lcsc_code);
    let clean_fp = sanitize_cadence_identifier(raw_fp, fp_max, &format!("FP_{}", ir.lcsc_code));

    if clean_fp != ir.package_raw && !ir.package_raw.is_empty() {
        let already = ir.repairs.iter().any(|r| r.rule_code == "NAME_SANITIZED");
        if !already {
            ir.repairs.push(RepairItem {
                severity: "info".to_string(),
                rule_code: "NAME_SANITIZED".to_string(),
                message: format!("封装名已规范化：{} → {}", ir.package_raw, clean_fp),
            });
        }
    }

    ir.symbol_name = clean_sym;
    ir.footprint_name = clean_fp;

    if let Some(step) = ir.step_model.as_mut() {
        let step_base = sanitize_cadence_identifier(&ir.symbol_name, 48, &ir.lcsc_code);
        step.file_name = format!("{step_base}.step");
    }
}

fn simplify_and_classify_polygons(ir: &mut LcscComponentIr) {
    let mut converted_to_rect = 0usize;
    let mut irregular_count = 0usize;

    for pad in &mut ir.footprint.pads {
        let PadShape::Polygon { points } = &pad.shape else {
            continue;
        };
        let cleaned = dedupe_polygon_points(points, 0.005);
        if cleaned.len() < 3 {
            pad.shape = PadShape::Rect;
            converted_to_rect += 1;
            continue;
        }

        // Check whether this polygon is actually a simple axis-aligned rectangle
        if let Some((w, h, cx_off, cy_off)) = try_axis_aligned_rect(&cleaned, 0.025) {
            pad.x_mm += cx_off;
            pad.y_mm += cy_off;
            pad.width_mm = w;
            pad.height_mm = h;
            pad.shape = PadShape::Rect;
            converted_to_rect += 1;
        } else {
            // Genuine irregular/chamfered/L-shaped polygon -> enforce CCW winding for Allegro .ssm
            let ccw_pts = ensure_ccw(cleaned);
            let (min_x, min_y, max_x, max_y) = polygon_bounds(&ccw_pts);
            pad.width_mm = (max_x - min_x).max(0.1);
            pad.height_mm = (max_y - min_y).max(0.1);
            pad.shape = PadShape::Polygon { points: ccw_pts };
            irregular_count += 1;
        }
    }

    if converted_to_rect > 0 {
        ir.repairs.push(RepairItem {
            severity: "info".to_string(),
            rule_code: "POLYGON_SIMPLIFIED_RECT".to_string(),
            message: format!(
                "已将 {converted_to_rect} 个冗余多边形矩形焊盘优化为标准矩形焊盘"
            ),
        });
    }
    if irregular_count > 0 {
        ir.repairs.push(RepairItem {
            severity: "info".to_string(),
            rule_code: "IRREGULAR_PAD_SSM".to_string(),
            message: format!(
                "检测到 {irregular_count} 个异形多边形焊盘，将自动编译 Allegro Shape Symbol (.ssm)"
            ),
        });
    }
}

fn dedupe_polygon_points(pts: &[[f64; 2]], eps: f64) -> Vec<[f64; 2]> {
    let mut out: Vec<[f64; 2]> = Vec::new();
    for &p in pts {
        if let Some(&last) = out.last() {
            if (p[0] - last[0]).hypot(p[1] - last[1]) < eps {
                continue;
            }
        }
        out.push(p);
    }
    if out.len() > 2 {
        if let (Some(&first), Some(&last)) = (out.first(), out.last()) {
            if (first[0] - last[0]).hypot(first[1] - last[1]) < eps {
                out.pop();
            }
        }
    }
    // Remove collinear redundant midpoints
    if out.len() >= 4 {
        let mut simplified = Vec::new();
        let n = out.len();
        for i in 0..n {
            let prev = out[(i + n - 1) % n];
            let curr = out[i];
            let next = out[(i + 1) % n];
            let cross =
                (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
            if cross.abs() > 1e-4 {
                simplified.push(curr);
            }
        }
        if simplified.len() >= 3 {
            return simplified;
        }
    }
    out
}

fn try_axis_aligned_rect(pts: &[[f64; 2]], tol: f64) -> Option<(f64, f64, f64, f64)> {
    if pts.len() != 4 {
        return None;
    }
    let (min_x, min_y, max_x, max_y) = polygon_bounds(pts);
    let w = max_x - min_x;
    let h = max_y - min_y;
    if w < 0.02 || h < 0.02 {
        return None;
    }
    for &[x, y] in pts {
        let on_x = (x - min_x).abs() <= tol || (x - max_x).abs() <= tol;
        let on_y = (y - min_y).abs() <= tol || (y - max_y).abs() <= tol;
        if !on_x || !on_y {
            return None;
        }
    }
    Some((w, h, (min_x + max_x) / 2.0, (min_y + max_y) / 2.0))
}

fn polygon_bounds(pts: &[[f64; 2]]) -> (f64, f64, f64, f64) {
    let mut min_x = f64::MAX;
    let mut min_y = f64::MAX;
    let mut max_x = f64::MIN;
    let mut max_y = f64::MIN;
    for &[x, y] in pts {
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    }
    (min_x, min_y, max_x, max_y)
}

pub fn polygon_signed_area(pts: &[[f64; 2]]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut area2 = 0.0;
    let n = pts.len();
    for i in 0..n {
        let [x1, y1] = pts[i];
        let [x2, y2] = pts[(i + 1) % n];
        area2 += x1 * y2 - x2 * y1;
    }
    area2 * 0.5
}

pub fn ensure_ccw(mut pts: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    if polygon_signed_area(&pts) < 0.0 {
        pts.reverse();
    }
    pts
}

/// Computes an outward-expanded simple CCW polygon by `delta_mm` (used to build true
/// soldermask `.ssm` shape symbols for irregular polygon pads in Allegro).
pub fn offset_polygon_outward(pts: &[[f64; 2]], delta_mm: f64) -> Vec<[f64; 2]> {
    if pts.len() < 3 || delta_mm.abs() < 1e-4 {
        return pts.to_vec();
    }
    let ccw = ensure_ccw(pts.to_vec());
    let n = ccw.len();
    let mut normals: Vec<[f64; 2]> = Vec::with_capacity(n);
    let mut dirs: Vec<[f64; 2]> = Vec::with_capacity(n);

    for i in 0..n {
        let a = ccw[i];
        let b = ccw[(i + 1) % n];
        let dx = b[0] - a[0];
        let dy = b[1] - a[1];
        let len = dx.hypot(dy);
        if len < 1e-8 {
            dirs.push([1.0, 0.0]);
            normals.push([0.0, -1.0]);
        } else {
            let ux = dx / len;
            let uy = dy / len;
            dirs.push([ux, uy]);
            // Outward normal for CCW edge (ux, uy) is (uy, -ux)
            normals.push([uy, -ux]);
        }
    }

    let mut out = Vec::with_capacity(n);
    let max_miter = delta_mm.abs() * 2.5;
    for i in 0..n {
        let prev = (i + n - 1) % n;
        let p = ccw[i];
        let n1 = normals[prev];
        let n2 = normals[i];
        let d1 = dirs[prev];
        let d2 = dirs[i];

        // Intersect shifted lines: (p + n1*delta + t*d1) = (p + n2*delta + u*d2)
        let cross = d1[0] * d2[1] - d1[1] * d2[0];
        if cross.abs() > 1e-4 {
            let rx = (n2[0] - n1[0]) * delta_mm;
            let ry = (n2[1] - n1[1]) * delta_mm;
            let t = (rx * d2[1] - ry * d2[0]) / cross;
            let ox = n1[0] * delta_mm + t * d1[0];
            let oy = n1[1] * delta_mm + t * d1[1];
            let mlen = ox.hypot(oy);
            if mlen <= max_miter {
                out.push([p[0] + ox, p[1] + oy]);
                continue;
            }
        }
        // Fallback for near-collinear / sharp corners: average outward normal
        let ax = n1[0] + n2[0];
        let ay = n1[1] + n2[1];
        let alen = ax.hypot(ay);
        if alen > 1e-6 {
            out.push([p[0] + (ax / alen) * delta_mm, p[1] + (ay / alen) * delta_mm]);
        } else {
            out.push([p[0] + n2[0] * delta_mm, p[1] + n2[1] * delta_mm]);
        }
    }
    out
}

/// Scales a polygon around its centroid by `scale` (e.g. `0.825` for ~68% paste coverage).
pub fn scale_polygon_about_centroid(pts: &[[f64; 2]], scale: f64) -> Vec<[f64; 2]> {
    if pts.is_empty() {
        return Vec::new();
    }
    let inv = 1.0 / pts.len() as f64;
    let cx: f64 = pts.iter().map(|p| p[0]).sum::<f64>() * inv;
    let cy: f64 = pts.iter().map(|p| p[1]).sum::<f64>() * inv;
    pts.iter()
        .map(|[x, y]| [cx + (x - cx) * scale, cy + (y - cy) * scale])
        .collect()
}

fn repair_duplicate_and_empty_pins(ir: &mut LcscComponentIr) {
    // 1. Convert empty-numbered non-plated THT pads into NPTH mechanical holes
    let mut extra_holes: Vec<HoleIr> = Vec::new();
    let mut kept_pads: Vec<PadIr> = Vec::with_capacity(ir.footprint.pads.len());
    let mut empty_mh_idx = 0usize;

    for mut pad in std::mem::take(&mut ir.footprint.pads) {
        if pad.number.trim().is_empty() {
            if let Some(drill) = &pad.drill {
                if !drill.plated && matches!(drill.kind, DrillKind::Circle) {
                    extra_holes.push(HoleIr {
                        x_mm: pad.x_mm,
                        y_mm: pad.y_mm,
                        diameter_mm: drill.diameter_mm,
                        padstack_name: String::new(),
                    });
                    continue;
                }
            }
            empty_mh_idx += 1;
            pad.original_number = Some(String::new());
            pad.number = format!("MH{empty_mh_idx}");
        }
        kept_pads.push(pad);
    }
    ir.footprint.pads = kept_pads;
    ir.footprint.holes.extend(extra_holes);

    if empty_mh_idx > 0 {
        ir.repairs.push(RepairItem {
            severity: "warning".to_string(),
            rule_code: "EMPTY_PIN_NUMBER_ASSIGNED".to_string(),
            message: format!("发现 {empty_mh_idx} 个空编号镀铜焊盘，已自动分配 MH1..MH{empty_mh_idx}"),
        });
    }

    // 2. Clean illegal whitespace in pin numbers
    for pad in &mut ir.footprint.pads {
        let cleaned = pad.number.trim().replace(' ', "_");
        if cleaned != pad.number {
            pad.original_number = Some(pad.number.clone());
            pad.number = cleaned;
        }
    }
    for unit in &mut ir.symbol.units {
        for pin in &mut unit.pins {
            let cleaned = pin.number.trim().replace(' ', "_");
            if cleaned != pin.number {
                pin.original_number = Some(pin.number.clone());
                pin.number = cleaned;
            }
        }
    }

    // 3. Detect and repair duplicate pad numbers on footprint
    let mut fp_counts: BTreeMap<String, usize> = BTreeMap::new();
    for pad in &ir.footprint.pads {
        *fp_counts.entry(pad.number.clone()).or_default() += 1;
    }

    let dup_keys: Vec<String> = fp_counts
        .iter()
        .filter(|(_, &cnt)| cnt > 1)
        .map(|(k, _)| k.clone())
        .collect();

    if !dup_keys.is_empty() {
        let mut all_existing: BTreeSet<String> = ir
            .footprint
            .pads
            .iter()
            .map(|p| p.number.clone())
            .collect();
        let mut dup_seen: BTreeMap<String, usize> = BTreeMap::new();
        let mut renames: BTreeMap<String, Vec<String>> = BTreeMap::new();

        for pad in &mut ir.footprint.pads {
            if fp_counts.get(&pad.number).copied().unwrap_or(0) > 1 {
                let orig = pad.number.clone();
                let seq = dup_seen.entry(orig.clone()).or_default();
                *seq += 1;
                let new_num = if *seq == 1 {
                    orig.clone()
                } else {
                    let mut suffix = *seq;
                    loop {
                        let cand = format!("{orig}_{suffix}");
                        if !all_existing.contains(&cand) {
                            all_existing.insert(cand.clone());
                            break cand;
                        }
                        suffix += 1;
                    }
                };
                if new_num != orig {
                    pad.original_number = Some(orig.clone());
                    pad.number = new_num.clone();
                }
                renames.entry(orig).or_default().push(new_num);
            }
        }

        // Sync symbol pins: if symbol has duplicate pin numbers matching renamed pads, update them in order;
        // if symbol only has 1 pin for N duplicate pads, clone stacked pins on the same location so Capture→Allegro netlist matches!
        for (orig, new_nums) in &renames {
            let mut matching_sym_indices: Vec<(usize, usize)> = Vec::new();
            for (u_idx, unit) in ir.symbol.units.iter().enumerate() {
                for (p_idx, pin) in unit.pins.iter().enumerate() {
                    if pin.number == *orig {
                        matching_sym_indices.push((u_idx, p_idx));
                    }
                }
            }

            if matching_sym_indices.len() == new_nums.len() {
                for ((u_idx, p_idx), new_num) in matching_sym_indices.iter().zip(new_nums.iter()) {
                    let pin = &mut ir.symbol.units[*u_idx].pins[*p_idx];
                    if pin.number != *new_num {
                        pin.original_number = Some(pin.number.clone());
                        pin.number = new_num.clone();
                    }
                }
            } else if let Some(&(u_idx, p_idx)) = matching_sym_indices.first() {
                let template = ir.symbol.units[u_idx].pins[p_idx].clone();
                for extra_num in new_nums.iter().skip(1) {
                    let mut cloned = template.clone();
                    cloned.original_number = Some(orig.clone());
                    cloned.number = extra_num.clone();
                    // Keep pin stacked at same connection point so single net wires all pads cleanly
                    ir.symbol.units[u_idx].pins.push(cloned);
                }
            }
        }

        ir.repairs.push(RepairItem {
            severity: "warning".to_string(),
            rule_code: "DUPLICATE_PIN_REPAIRED".to_string(),
            message: format!(
                "已自动修复 {} 组重复引脚编号 ({}) 并同步至原理图与封装，避免导网表报错",
                dup_keys.len(),
                dup_keys.join(", ")
            ),
        });
    }

    // 4. Warn if electrical symbol pins and footprint pins still mismatch
    let sym_pins: BTreeSet<String> = ir
        .symbol
        .units
        .iter()
        .flat_map(|u| u.pins.iter().map(|p| p.number.clone()))
        .collect();
    let fp_pins: BTreeSet<String> = ir
        .footprint
        .pads
        .iter()
        .map(|p| p.number.clone())
        .collect();
    let missing_on_fp: Vec<String> = sym_pins.difference(&fp_pins).cloned().collect();
    let extra_on_fp: Vec<String> = fp_pins.difference(&sym_pins).cloned().collect();

    if !missing_on_fp.is_empty() || !extra_on_fp.is_empty() {
        let mut parts = Vec::new();
        if !missing_on_fp.is_empty() {
            parts.push(format!("原理图多出: {}", missing_on_fp.join(",")));
        }
        if !extra_on_fp.is_empty() {
            parts.push(format!("封装多出: {}", extra_on_fp.join(",")));
        }
        ir.repairs.push(RepairItem {
            severity: "warning".to_string(),
            rule_code: "PIN_MISMATCH_CHECK".to_string(),
            message: format!("原理图与封装引脚编号存在差异（{}），请核对", parts.join("；")),
        });
    }
}

fn assign_padstack_names(ir: &mut LcscComponentIr) {
    let mut slot_count = 0usize;
    let mut thermal_count = 0usize;

    for pad in &mut ir.footprint.pads {
        let w = (pad.width_mm * 100.0).round() as i32;
        let h = (pad.height_mm * 100.0).round() as i32;

        // Classify large SMD exposed thermal pads (area >= 9 mm² and >= 2.8 mm on both sides)
        let pad_area_mm2 = match &pad.shape {
            PadShape::Polygon { points } => polygon_signed_area(points).abs(),
            PadShape::Circle => std::f64::consts::FRAC_PI_4 * pad.width_mm * pad.height_mm,
            _ => pad.width_mm * pad.height_mm,
        };
        let is_thermal = pad.drill.is_none()
            && pad_area_mm2 >= 9.0
            && pad.width_mm >= 2.8
            && pad.height_mm >= 2.8;
        pad.is_thermal_pad = is_thermal;
        if is_thermal {
            thermal_count += 1;
        }

        if let PadShape::Polygon { points } = &pad.shape {
            let sig = points
                .iter()
                .map(|[x, y]| format!("{:.2},{:.2}", x, y))
                .collect::<Vec<_>>()
                .join(";");
            let hash = short_hash(&sig, 8);
            let ssm_name = format!("ssm_{hash}");
            pad.shape_symbol_name = Some(ssm_name.clone());
            pad.sm_shape_symbol_name = Some(format!("{ssm_name}_sm"));
            if is_thermal {
                pad.pm_shape_symbol_name = Some(format!("{ssm_name}_pm"));
                pad.padstack_name = format!("smd_s_{hash}_ep");
            } else {
                pad.pm_shape_symbol_name = None;
                pad.padstack_name = format!("smd_s_{hash}");
            }
            continue;
        }

        if let Some(drill) = &pad.drill {
            let d = (drill.diameter_mm * 100.0).round() as i32;
            match drill.kind {
                DrillKind::OvalSlot | DrillKind::RectSlot => {
                    slot_count += 1;
                    let sl = (drill.slot_length_mm * 100.0).round() as i32;
                    let prefix = if drill.plated { "pth" } else { "npth" };
                    let shape_code = match pad.shape {
                        PadShape::Rect => "r",
                        PadShape::Circle => "c",
                        _ => "o",
                    };
                    let srot = ((drill.slot_rotation_deg.round() as i32 % 180) + 180) % 180;
                    let rot_tag = if srot == 0 {
                        String::new()
                    } else {
                        format!("_a{srot}")
                    };
                    pad.padstack_name =
                        format!("{prefix}_{shape_code}{w}x{h}_s{d}x{sl}{rot_tag}");
                }
                DrillKind::Circle => {
                    let prefix = if drill.plated { "pth" } else { "npth" };
                    pad.padstack_name = match pad.shape {
                        PadShape::Circle => format!("{prefix}_c{w}_d{d}"),
                        PadShape::Rect => format!("{prefix}_r{w}x{h}_d{d}"),
                        _ => format!("{prefix}_o{w}x{h}_d{d}"),
                    };
                }
            }
        } else {
            let layer_prefix = match pad.layer {
                PadLayer::Bottom => "smdb",
                _ => "smd",
            };
            let ep_tag = if is_thermal { "_ep" } else { "" };
            pad.padstack_name = match pad.shape {
                PadShape::Circle => format!("{layer_prefix}_c{w}{ep_tag}"),
                PadShape::Oblong => format!("{layer_prefix}_o{w}x{h}{ep_tag}"),
                _ => format!("{layer_prefix}_r{w}x{h}{ep_tag}"),
            };
        }
    }

    for hole in &mut ir.footprint.holes {
        let d = (hole.diameter_mm * 100.0).round() as i32;
        hole.padstack_name = format!("npth_d{d}");
    }

    if slot_count > 0 {
        ir.repairs.push(RepairItem {
            severity: "info".to_string(),
            rule_code: "TRUE_SLOT_HOLE".to_string(),
            message: format!("检测到 {slot_count} 个槽孔焊盘，已映射为 Allegro 真槽孔 (OVAL_SLOT)"),
        });
    }
    if thermal_count > 0 {
        ir.repairs.push(RepairItem {
            severity: "info".to_string(),
            rule_code: "THERMAL_PASTE_WINDOWING".to_string(),
            message: format!(
                "检测到 {thermal_count} 个大面积散热焊盘 (≥9 mm²)，生成时支持钢网分窗开孔 (~65% 覆盖率)"
            ),
        });
    }
}

fn ensure_required_footprint_layers(ir: &mut LcscComponentIr) {
    let (min_x, min_y, max_x, max_y) = compute_overall_bounds(ir);
    if min_x >= max_x || min_y >= max_y {
        return;
    }

    let has_place_bound = ir
        .footprint
        .graphics
        .iter()
        .any(|g| matches!(g, FootprintGraphic::Polygon { layer: FootprintLayer::PlaceBoundTop, .. }));

    if !has_place_bound {
        let m = 0.25;
        let x1 = min_x - m;
        let y1 = min_y - m;
        let x2 = max_x + m;
        let y2 = max_y + m;
        ir.footprint.graphics.push(FootprintGraphic::Polygon {
            layer: FootprintLayer::PlaceBoundTop,
            points: vec![[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]],
            filled: true,
        });
        ir.repairs.push(RepairItem {
            severity: "info".to_string(),
            rule_code: "PLACE_BOUND_GENERATED".to_string(),
            message: "原封装缺少 PLACE_BOUND_TOP，已按外轮廓外扩 0.25mm 自动补齐".to_string(),
        });
    }

    let has_assembly_lines = ir.footprint.graphics.iter().any(|g| {
        matches!(
            g,
            FootprintGraphic::Polyline {
                layer: FootprintLayer::AssemblyTop,
                ..
            }
        )
    });

    if !has_assembly_lines {
        // Mirror silkscreen outer frame lines (and large cylindrical body circles) onto ASSEMBLY_TOP
        // so ASSEMBLY_TOP always contains both Line body outlines and Shape pin indicators.
        let mut copied_assembly_outlines: Vec<FootprintGraphic> = Vec::new();
        for g in &ir.footprint.graphics {
            match g {
                FootprintGraphic::Polyline {
                    layer: FootprintLayer::SilkTop,
                    width_mm,
                    points,
                } => {
                    copied_assembly_outlines.push(FootprintGraphic::Polyline {
                        layer: FootprintLayer::AssemblyTop,
                        width_mm: (*width_mm).clamp(0.08, 0.15),
                        points: points.clone(),
                    });
                }
                FootprintGraphic::Circle {
                    layer: FootprintLayer::SilkTop,
                    cx_mm,
                    cy_mm,
                    radius_mm,
                    ..
                } if *radius_mm >= 0.8 => {
                    copied_assembly_outlines.push(FootprintGraphic::Circle {
                        layer: FootprintLayer::AssemblyTop,
                        cx_mm: *cx_mm,
                        cy_mm: *cy_mm,
                        radius_mm: *radius_mm,
                        width_mm: 0.1,
                    });
                }
                _ => {}
            }
        }

        if !copied_assembly_outlines.is_empty() {
            // Insert before SilkTop so SVG preview keeps bright yellow SilkTop on top of grey AssemblyTop
            ir.footprint
                .graphics
                .splice(0..0, copied_assembly_outlines);
        } else {
            let x1 = min_x;
            let y1 = min_y;
            let x2 = max_x;
            let y2 = max_y;
            let ch = ((x2 - x1).min(y2 - y1) * 0.12).clamp(0.15, 0.6);
            ir.footprint.graphics.insert(
                0,
                FootprintGraphic::Polyline {
                    layer: FootprintLayer::AssemblyTop,
                    width_mm: 0.1,
                    points: vec![
                        [x1 + ch, y2],
                        [x2, y2],
                        [x2, y1],
                        [x1, y1],
                        [x1, y2 - ch],
                        [x1 + ch, y2],
                    ],
                },
            );
        }
    }
}

fn compute_overall_bounds(ir: &LcscComponentIr) -> (f64, f64, f64, f64) {
    let mut min_x = f64::MAX;
    let mut min_y = f64::MAX;
    let mut max_x = f64::MIN;
    let mut max_y = f64::MIN;

    let mut include = |x: f64, y: f64| {
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
    };

    for pad in &ir.footprint.pads {
        let rad = pad.rotation_deg.to_radians();
        let (s, c) = rad.sin_cos();
        let hw = (pad.width_mm * c.abs() + pad.height_mm * s.abs()) / 2.0;
        let hh = (pad.width_mm * s.abs() + pad.height_mm * c.abs()) / 2.0;
        include(pad.x_mm - hw, pad.y_mm - hh);
        include(pad.x_mm + hw, pad.y_mm + hh);
    }
    for hole in &ir.footprint.holes {
        let r = hole.diameter_mm / 2.0;
        include(hole.x_mm - r, hole.y_mm - r);
        include(hole.x_mm + r, hole.y_mm + r);
    }
    for g in &ir.footprint.graphics {
        match g {
            FootprintGraphic::Polyline { points, .. } | FootprintGraphic::Polygon { points, .. } => {
                for &[x, y] in points {
                    include(x, y);
                }
            }
            FootprintGraphic::Circle {
                cx_mm,
                cy_mm,
                radius_mm,
                ..
            } => {
                include(cx_mm - radius_mm, cy_mm - radius_mm);
                include(cx_mm + radius_mm, cy_mm + radius_mm);
            }
        }
    }

    if min_x == f64::MAX {
        (-1.0, -1.0, 1.0, 1.0)
    } else {
        (min_x, min_y, max_x, max_y)
    }
}

fn compute_footprint_dimensions(ir: &mut LcscComponentIr) {
    let (min_x, min_y, max_x, max_y) = compute_overall_bounds(ir);

    // Silkscreen bounds
    let mut s_min_x = f64::MAX;
    let mut s_min_y = f64::MAX;
    let mut s_max_x = f64::MIN;
    let mut s_max_y = f64::MIN;
    for g in &ir.footprint.graphics {
        match g {
            FootprintGraphic::Polyline {
                layer: FootprintLayer::SilkTop,
                points,
                ..
            }
            | FootprintGraphic::Polygon {
                layer: FootprintLayer::SilkTop,
                points,
                ..
            } => {
                for &[x, y] in points {
                    s_min_x = s_min_x.min(x);
                    s_min_y = s_min_y.min(y);
                    s_max_x = s_max_x.max(x);
                    s_max_y = s_max_y.max(y);
                }
            }
            FootprintGraphic::Circle {
                layer: FootprintLayer::SilkTop,
                cx_mm,
                cy_mm,
                radius_mm,
                ..
            } => {
                s_min_x = s_min_x.min(cx_mm - radius_mm);
                s_min_y = s_min_y.min(cy_mm - radius_mm);
                s_max_x = s_max_x.max(cx_mm + radius_mm);
                s_max_y = s_max_y.max(cy_mm + radius_mm);
            }
            _ => {}
        }
    }

    let silk_w = if s_min_x < s_max_x {
        s_max_x - s_min_x
    } else {
        max_x - min_x
    };
    let silk_h = if s_min_y < s_max_y {
        s_max_y - s_min_y
    } else {
        max_y - min_y
    };

    // Estimate typical pitch from nearest-neighbor pad distances
    let mut pitch_histogram: BTreeMap<i32, usize> = BTreeMap::new();
    let pads = &ir.footprint.pads;
    for i in 0..pads.len() {
        let mut best = f64::MAX;
        for j in 0..pads.len() {
            if i == j {
                continue;
            }
            let d = (pads[i].x_mm - pads[j].x_mm).hypot(pads[i].y_mm - pads[j].y_mm);
            if d > 0.15 && d < best {
                best = d;
            }
        }
        if best < 10.0 {
            let bucket = (best * 100.0).round() as i32;
            *pitch_histogram.entry(bucket).or_default() += 1;
        }
    }
    let typical_pitch_mm = pitch_histogram
        .into_iter()
        .max_by_key(|(_, cnt)| *cnt)
        .map(|(bucket, _)| bucket as f64 / 100.0);

    // Estimate most common pad size
    let mut size_histogram: BTreeMap<(i32, i32), usize> = BTreeMap::new();
    for pad in pads {
        let key = (
            (pad.width_mm * 100.0).round() as i32,
            (pad.height_mm * 100.0).round() as i32,
        );
        *size_histogram.entry(key).or_default() += 1;
    }
    let (typical_pad_width_mm, typical_pad_height_mm) = size_histogram
        .into_iter()
        .max_by_key(|(_, cnt)| *cnt)
        .map(|((w, h), _)| (Some(w as f64 / 100.0), Some(h as f64 / 100.0)))
        .unwrap_or((None, None));

    let slot_pad_count = pads
        .iter()
        .filter(|p| {
            matches!(
                p.drill.as_ref().map(|d| &d.kind),
                Some(DrillKind::OvalSlot | DrillKind::RectSlot)
            )
        })
        .count();
    let polygon_pad_count = pads
        .iter()
        .filter(|p| matches!(p.shape, PadShape::Polygon { .. }))
        .count();

    ir.footprint.dimensions = FootprintDimensions {
        total_width_mm: round2(max_x - min_x),
        total_height_mm: round2(max_y - min_y),
        silk_width_mm: round2(silk_w),
        silk_height_mm: round2(silk_h),
        typical_pitch_mm,
        typical_pad_width_mm,
        typical_pad_height_mm,
        pad_count: pads.len(),
        slot_pad_count,
        polygon_pad_count,
        npth_hole_count: ir.footprint.holes.len(),
        bbox_min_x_mm: round2(min_x),
        bbox_min_y_mm: round2(min_y),
        bbox_max_x_mm: round2(max_x),
        bbox_max_y_mm: round2(max_y),
    };
}

fn round2(v: f64) -> f64 {
    (v * 100.0).round() / 100.0
}

fn short_hash(input: &str, len: usize) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    let hex_str = hex::encode(hasher.finalize());
    hex_str.chars().take(len).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ensure_ccw_flips_clockwise_polygon() {
        let cw = vec![[0.0, 0.0], [0.0, 2.0], [2.0, 2.0], [2.0, 0.0]];
        assert!(polygon_signed_area(&cw) < 0.0);
        let ccw = ensure_ccw(cw);
        assert!(polygon_signed_area(&ccw) > 0.0);
        assert!((polygon_signed_area(&ccw) - 4.0).abs() < 1e-6);
    }

    #[test]
    fn offset_polygon_outward_expands_square_and_concave_l_shape() {
        // 2x2 square centered at origin -> expanded by 0.1 mm becomes 2.2x2.2 (area 4.84)
        let sq = vec![[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]];
        let exp = offset_polygon_outward(&sq, 0.1);
        assert_eq!(exp.len(), 4);
        assert!((polygon_signed_area(&exp) - 4.84).abs() < 1e-3);

        // Concave L-shape should expand outward cleanly (area strictly larger, CCW preserved)
        let l_shape = vec![
            [0.0, 0.0],
            [2.0, 0.0],
            [2.0, 0.8],
            [0.8, 0.8],
            [0.8, 2.0],
            [0.0, 2.0],
        ];
        let orig_area = polygon_signed_area(&l_shape);
        let exp_l = offset_polygon_outward(&l_shape, 0.05);
        assert_eq!(exp_l.len(), 6);
        assert!(polygon_signed_area(&exp_l) > orig_area + 0.35);
    }

    #[test]
    fn scale_polygon_about_centroid_produces_target_area_ratio() {
        let sq = vec![[0.0, 0.0], [4.0, 0.0], [4.0, 4.0], [0.0, 4.0]];
        let scaled = scale_polygon_about_centroid(&sq, 0.825);
        let ratio = polygon_signed_area(&scaled) / polygon_signed_area(&sq);
        assert!((ratio - 0.825 * 0.825).abs() < 1e-4);
    }
}
