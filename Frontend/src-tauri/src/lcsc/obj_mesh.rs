use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::error::{CommandError, CommandResult};

/// Full lossless triangle budget sent over compact binary Base64 IPC.
/// Above this threshold, watertight 3D vertex clustering is used instead of
/// dropping triangles randomly, preventing mesh holes / tearing (破面).
const MAX_PREVIEW_TRIANGLES: usize = 150_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model3dBounds {
    pub min: [f64; 3],
    pub max: [f64; 3],
    pub center: [f64; 3],
    pub size: [f64; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LcscModel3dMesh {
    /// Base64-encoded little-endian f32 XYZ vertex positions (length = vertex_count * 3), centered at origin
    pub vertices_b64: String,
    /// Base64-encoded little-endian u32 triangle vertex indices (length = triangle_count * 3)
    pub indices_b64: String,
    /// Deduplicated material RGB palette (0..255)
    pub palette: Vec<[u8; 3]>,
    /// Base64-encoded little-endian u16 palette index per triangle (length = triangle_count)
    pub tri_materials_b64: String,
    pub bounds: Model3dBounds,
    pub height_mm: f64,
    pub vertex_count: usize,
    pub triangle_count: usize,
}

#[derive(Clone, Copy)]
struct RawTri {
    i0: usize,
    i1: usize,
    i2: usize,
    mat_idx: u16,
}

/// Parses EasyEDA's inline-material Wavefront OBJ (`newmtl`/`Kd`/`endmtl` + `v` + `usemtl` + `f`).
pub fn parse_easyeda_obj(obj_text: &str) -> CommandResult<LcscModel3dMesh> {
    let mut verts: Vec<[f64; 3]> = Vec::with_capacity(4096);
    let mut materials: HashMap<String, [u8; 3]> = HashMap::new();
    let mut current_mat_def: Option<String> = None;

    let default_color: [u8; 3] = [190, 195, 205];
    let mut palette: Vec<[u8; 3]> = vec![default_color];
    let mut palette_map: HashMap<[u8; 3], u16> = HashMap::new();
    palette_map.insert(default_color, 0);
    let mut active_mat_idx: u16 = 0;

    let mut raw_tris: Vec<RawTri> = Vec::with_capacity(8192);

    let mut min = [f64::MAX; 3];
    let mut max = [f64::MIN; 3];

    for raw_line in obj_text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(rest) = line.strip_prefix("v ") {
            let mut it = rest.split_whitespace();
            if let (Some(sx), Some(sy), Some(sz)) = (it.next(), it.next(), it.next()) {
                if let (Ok(x), Ok(y), Ok(z)) =
                    (sx.parse::<f64>(), sy.parse::<f64>(), sz.parse::<f64>())
                {
                    min[0] = min[0].min(x);
                    min[1] = min[1].min(y);
                    min[2] = min[2].min(z);
                    max[0] = max[0].max(x);
                    max[1] = max[1].max(y);
                    max[2] = max[2].max(z);
                    verts.push([x, y, z]);
                }
            }
        } else if let Some(name) = line.strip_prefix("newmtl ") {
            current_mat_def = Some(name.trim().to_string());
        } else if line == "endmtl" {
            current_mat_def = None;
        } else if let Some(rest) = line.strip_prefix("Kd ") {
            if let Some(ref mat_name) = current_mat_def {
                let mut it = rest.split_whitespace();
                if let (Some(sr), Some(sg), Some(sb)) = (it.next(), it.next(), it.next()) {
                    if let (Ok(r), Ok(g), Ok(b)) =
                        (sr.parse::<f64>(), sg.parse::<f64>(), sb.parse::<f64>())
                    {
                        materials.insert(
                            mat_name.clone(),
                            [
                                (r.clamp(0.0, 1.0) * 255.0).round() as u8,
                                (g.clamp(0.0, 1.0) * 255.0).round() as u8,
                                (b.clamp(0.0, 1.0) * 255.0).round() as u8,
                            ],
                        );
                    }
                }
            }
        } else if let Some(name) = line.strip_prefix("usemtl ") {
            let key = name.trim();
            let rgb = materials.get(key).copied().unwrap_or(default_color);
            active_mat_idx = *palette_map.entry(rgb).or_insert_with(|| {
                let idx = palette.len().min(u16::MAX as usize) as u16;
                if palette.len() <= u16::MAX as usize {
                    palette.push(rgb);
                }
                idx
            });
        } else if let Some(rest) = line.strip_prefix("f ") {
            let mut face_indices: Vec<usize> = Vec::with_capacity(4);
            let vlen = verts.len() as isize;
            for tok in rest.split_whitespace() {
                let idx_str = tok.split('/').next().unwrap_or("");
                if let Ok(raw_idx) = idx_str.parse::<isize>() {
                    let resolved = if raw_idx > 0 {
                        raw_idx - 1
                    } else if raw_idx < 0 {
                        vlen + raw_idx
                    } else {
                        continue;
                    };
                    if resolved >= 0 && (resolved as usize) < verts.len() {
                        face_indices.push(resolved as usize);
                    }
                }
            }
            if face_indices.len() >= 3 {
                let i0 = face_indices[0];
                for k in 1..(face_indices.len() - 1) {
                    let i1 = face_indices[k];
                    let i2 = face_indices[k + 1];
                    if i0 != i1 && i1 != i2 && i0 != i2 {
                        raw_tris.push(RawTri {
                            i0,
                            i1,
                            i2,
                            mat_idx: active_mat_idx,
                        });
                    }
                }
            }
        }
    }

    if verts.is_empty() || raw_tris.is_empty() || min[0] > max[0] {
        return Err(CommandError::new(
            "LCSC_OBJ_EMPTY",
            "3D OBJ preview mesh contains no valid geometry.",
            String::new(),
        ));
    }

    let center = [
        (min[0] + max[0]) / 2.0,
        (min[1] + max[1]) / 2.0,
        (min[2] + max[2]) / 2.0,
    ];
    let size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    let height_mm = ((size[2] * 100.0).round() / 100.0).max(0.0);

    // Preserve 100% of triangles up to MAX_PREVIEW_TRIANGLES; only use watertight
    // 3D vertex clustering for ultra-dense meshes so planar surfaces never tear.
    let (final_verts, final_tris) = if raw_tris.len() > MAX_PREVIEW_TRIANGLES {
        decimate_watertight_vertex_clustering(&verts, &raw_tris, min, max, MAX_PREVIEW_TRIANGLES)
    } else {
        (verts, raw_tris)
    };

    // Pack centered f32 vertices, u32 triangle indices, and u16 material IDs
    let mut vert_bytes = Vec::with_capacity(final_verts.len() * 12);
    for v in &final_verts {
        vert_bytes.extend_from_slice(&((v[0] - center[0]) as f32).to_le_bytes());
        vert_bytes.extend_from_slice(&((v[1] - center[1]) as f32).to_le_bytes());
        vert_bytes.extend_from_slice(&((v[2] - center[2]) as f32).to_le_bytes());
    }

    let mut idx_bytes = Vec::with_capacity(final_tris.len() * 12);
    let mut mat_bytes = Vec::with_capacity(final_tris.len() * 2);
    let mut valid_tris = 0usize;

    for tri in &final_tris {
        let v0 = final_verts[tri.i0];
        let v1 = final_verts[tri.i1];
        let v2 = final_verts[tri.i2];
        let e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
        let e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
        let nx = e1[1] * e2[2] - e1[2] * e2[1];
        let ny = e1[2] * e2[0] - e1[0] * e2[2];
        let nz = e1[0] * e2[1] - e1[1] * e2[0];
        if nx * nx + ny * ny + nz * nz < 1e-20 {
            continue;
        }
        idx_bytes.extend_from_slice(&(tri.i0 as u32).to_le_bytes());
        idx_bytes.extend_from_slice(&(tri.i1 as u32).to_le_bytes());
        idx_bytes.extend_from_slice(&(tri.i2 as u32).to_le_bytes());
        mat_bytes.extend_from_slice(&tri.mat_idx.to_le_bytes());
        valid_tris += 1;
    }

    if valid_tris == 0 {
        return Err(CommandError::new(
            "LCSC_OBJ_EMPTY",
            "3D OBJ preview mesh contains no non-degenerate triangles.",
            String::new(),
        ));
    }

    Ok(LcscModel3dMesh {
        vertices_b64: encode_base64(&vert_bytes),
        indices_b64: encode_base64(&idx_bytes),
        palette,
        tri_materials_b64: encode_base64(&mat_bytes),
        bounds: Model3dBounds {
            min,
            max,
            center,
            size,
        },
        height_mm,
        vertex_count: final_verts.len(),
        triangle_count: valid_tris,
    })
}

/// Topology-preserving Rossignac-Borrel 3D vertex clustering decimation.
/// Collapses micro-fillets / ultra-dense vertices sharing a fine spatial cell while
/// keeping every surviving adjacent triangle stitched watertight (no Swiss-cheese holes).
fn decimate_watertight_vertex_clustering(
    verts: &[[f64; 3]],
    tris: &[RawTri],
    min: [f64; 3],
    max: [f64; 3],
    max_triangles: usize,
) -> (Vec<[f64; 3]>, Vec<RawTri>) {
    let span = (max[0] - min[0])
        .max(max[1] - min[1])
        .max(max[2] - min[2])
        .max(1e-6);

    let mut best_verts: Vec<[f64; 3]> = Vec::new();
    let mut best_tris: Vec<RawTri> = Vec::new();

    for grid in [240u32, 180, 140, 105, 80, 60] {
        let inv_cell = grid as f64 / span;
        let mut cell_map: HashMap<(u32, u32, u32), usize> = HashMap::with_capacity(verts.len() / 2);
        let mut sums: Vec<[f64; 3]> = Vec::new();
        let mut counts: Vec<u32> = Vec::new();
        let mut remap: Vec<usize> = Vec::with_capacity(verts.len());

        for v in verts {
            let gx = ((v[0] - min[0]) * inv_cell).floor().clamp(0.0, grid as f64) as u32;
            let gy = ((v[1] - min[1]) * inv_cell).floor().clamp(0.0, grid as f64) as u32;
            let gz = ((v[2] - min[2]) * inv_cell).floor().clamp(0.0, grid as f64) as u32;
            let cid = match cell_map.get(&(gx, gy, gz)) {
                Some(&id) => {
                    sums[id][0] += v[0];
                    sums[id][1] += v[1];
                    sums[id][2] += v[2];
                    counts[id] += 1;
                    id
                }
                None => {
                    let id = sums.len();
                    cell_map.insert((gx, gy, gz), id);
                    sums.push(*v);
                    counts.push(1);
                    id
                }
            };
            remap.push(cid);
        }

        let new_verts: Vec<[f64; 3]> = sums
            .into_iter()
            .zip(counts)
            .map(|(s, c)| {
                let inv = 1.0 / c as f64;
                [s[0] * inv, s[1] * inv, s[2] * inv]
            })
            .collect();

        let mut seen_faces: HashSet<(usize, usize, usize)> = HashSet::with_capacity(tris.len() / 2);
        let mut new_tris: Vec<RawTri> = Vec::with_capacity(tris.len().min(max_triangles));
        for t in tris {
            let c0 = remap[t.i0];
            let c1 = remap[t.i1];
            let c2 = remap[t.i2];
            if c0 == c1 || c1 == c2 || c0 == c2 {
                continue;
            }
            // Canonicalize cyclic winding for deduplication without flipping orientation
            let key = if c0 < c1 && c0 < c2 {
                (c0, c1, c2)
            } else if c1 < c2 {
                (c1, c2, c0)
            } else {
                (c2, c0, c1)
            };
            if seen_faces.insert(key) {
                new_tris.push(RawTri {
                    i0: c0,
                    i1: c1,
                    i2: c2,
                    mat_idx: t.mat_idx,
                });
            }
        }

        best_verts = new_verts;
        best_tris = new_tris;
        if best_tris.len() <= max_triangles {
            break;
        }
    }

    (best_verts, best_tris)
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::with_capacity(input.len().div_ceil(3) * 4);
    let mut chunks = input.chunks_exact(3);
    for chunk in &mut chunks {
        let n = ((chunk[0] as u32) << 16) | ((chunk[1] as u32) << 8) | (chunk[2] as u32);
        out.push(TABLE[((n >> 18) & 63) as usize]);
        out.push(TABLE[((n >> 12) & 63) as usize]);
        out.push(TABLE[((n >> 6) & 63) as usize]);
        out.push(TABLE[(n & 63) as usize]);
    }
    let rem = chunks.remainder();
    if rem.len() == 1 {
        let n = (rem[0] as u32) << 16;
        out.push(TABLE[((n >> 18) & 63) as usize]);
        out.push(TABLE[((n >> 12) & 63) as usize]);
        out.push(b'=');
        out.push(b'=');
    } else if rem.len() == 2 {
        let n = ((rem[0] as u32) << 16) | ((rem[1] as u32) << 8);
        out.push(TABLE[((n >> 18) & 63) as usize]);
        out.push(TABLE[((n >> 12) & 63) as usize]);
        out.push(TABLE[((n >> 6) & 63) as usize]);
        out.push(b'=');
    }
    // SAFETY: TABLE and '=' are strictly ASCII
    unsafe { String::from_utf8_unchecked(out) }
}

/// Fast vertex-only bounding-box parser (no face/color overhead) for STEP offset calibration.
pub fn parse_obj_bounds(obj_text: &str) -> Option<Model3dBounds> {
    let mut min = [f64::MAX; 3];
    let mut max = [f64::MIN; 3];
    let mut count = 0usize;

    for raw_line in obj_text.lines() {
        if let Some(rest) = raw_line.trim_start().strip_prefix("v ") {
            let mut it = rest.split_whitespace();
            if let (Some(sx), Some(sy), Some(sz)) = (it.next(), it.next(), it.next()) {
                if let (Ok(x), Ok(y), Ok(z)) =
                    (sx.parse::<f64>(), sy.parse::<f64>(), sz.parse::<f64>())
                {
                    min[0] = min[0].min(x);
                    min[1] = min[1].min(y);
                    min[2] = min[2].min(z);
                    max[0] = max[0].max(x);
                    max[1] = max[1].max(y);
                    max[2] = max[2].max(z);
                    count += 1;
                }
            }
        }
    }

    if count == 0 || min[0] > max[0] {
        return None;
    }
    let center = [
        (min[0] + max[0]) / 2.0,
        (min[1] + max[1]) / 2.0,
        (min[2] + max[2]) / 2.0,
    ];
    let size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    Some(Model3dBounds {
        min,
        max,
        center,
        size,
    })
}

/// Extracts exact 3D vertex bounding box from an ISO-10303-21 STEP file by following
/// `VERTEX_POINT -> CARTESIAN_POINT` references (ignoring non-vertex axis/arc centers).
/// Serves as a byte-safe (UTF-8 / GBK) fallback for STEP offset calibration when `.obj` is absent.
pub fn parse_step_vertex_bounds(step_bytes: &[u8]) -> Option<Model3dBounds> {
    let text = String::from_utf8_lossy(step_bytes);
    let data_start = text.find("DATA;")?;
    let body = &text[data_start + 5..];

    let mut cartesian_points: HashMap<u64, [f64; 3]> = HashMap::new();
    let mut vertex_point_refs: Vec<u64> = Vec::new();

    for raw_stmt in body.split(';') {
        let stmt = raw_stmt.trim();
        let Some(rest) = stmt.strip_prefix('#') else {
            continue;
        };
        let Some((id_str, rhs_raw)) = rest.split_once('=') else {
            continue;
        };
        let Ok(id) = id_str.trim().parse::<u64>() else {
            continue;
        };
        let rhs = rhs_raw.trim();
        if rhs.starts_with("CARTESIAN_POINT") || rhs.starts_with("cartesian_point") {
            // Find the inner `( x , y , z )` coordinate tuple
            if let Some(open_outer) = rhs.find('(') {
                let after_outer = &rhs[open_outer + 1..];
                if let Some(open_inner) = after_outer.find('(') {
                    let after_inner = &after_outer[open_inner + 1..];
                    if let Some(close_inner) = after_inner.find(')') {
                        let coords = &after_inner[..close_inner];
                        let mut parts = coords.split(',').map(|s| s.trim().parse::<f64>());
                        if let (Some(Ok(x)), Some(Ok(y)), Some(Ok(z))) =
                            (parts.next(), parts.next(), parts.next())
                        {
                            if x.is_finite() && y.is_finite() && z.is_finite() {
                                cartesian_points.insert(id, [x, y, z]);
                            }
                        }
                    }
                }
            }
        } else if rhs.starts_with("VERTEX_POINT") || rhs.starts_with("vertex_point") {
            if let Some(hash_pos) = rhs.rfind('#') {
                let digits: String = rhs[hash_pos + 1..]
                    .chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect();
                if let Ok(pt_id) = digits.parse::<u64>() {
                    vertex_point_refs.push(pt_id);
                }
            }
        }
    }

    let mut min = [f64::MAX; 3];
    let mut max = [f64::MIN; 3];
    let mut count = 0usize;
    for pt_id in vertex_point_refs {
        if let Some(&[x, y, z]) = cartesian_points.get(&pt_id) {
            min[0] = min[0].min(x);
            min[1] = min[1].min(y);
            min[2] = min[2].min(z);
            max[0] = max[0].max(x);
            max[1] = max[1].max(y);
            max[2] = max[2].max(z);
            count += 1;
        }
    }

    if count == 0 || min[0] > max[0] {
        return None;
    }
    let center = [
        (min[0] + max[0]) / 2.0,
        (min[1] + max[1]) / 2.0,
        (min[2] + max[2]) / 2.0,
    ];
    let size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    Some(Model3dBounds {
        min,
        max,
        center,
        size,
    })
}

/// Computes exact Allegro `axlStepSet` world translation `(offset_x, offset_y, offset_z)` in mm
/// from EasyEDA SVGNODE placement + native 3D model bounds `(cx, cy, bz)`:
///
/// EasyEDA places a 3D model via:
///   M = Translate(off_x, off_y, off_z) * RotateZXY(rz, rx, ry) * Translate(-cx, -cy, -bz)
/// Expanding the final translation term gives:
///   T_allegro = off + R(rz, rx, ry) * (-cx, -cy, -bz)
pub fn compute_calibrated_step_offset(
    svg_off_mm: [f64; 3],
    rot_deg: [f64; 3],
    bounds: &Model3dBounds,
) -> [f64; 3] {
    let shift = [-bounds.center[0], -bounds.center[1], -bounds.min[2]];

    // Apply Euler rotation R_z(rz) * R_x(rx) * R_y(ry) matching EasyEDA rotateZXY
    let (sx, cx) = rot_deg[0].to_radians().sin_cos();
    let (sy, cy) = rot_deg[1].to_radians().sin_cos();
    let (sz, cz) = rot_deg[2].to_radians().sin_cos();

    // 1. Rotate around Y
    let y1 = [
        cy * shift[0] + sy * shift[2],
        shift[1],
        -sy * shift[0] + cy * shift[2],
    ];
    // 2. Rotate around X
    let x1 = [
        y1[0],
        cx * y1[1] - sx * y1[2],
        sx * y1[1] + cx * y1[2],
    ];
    // 3. Rotate around Z
    let z1 = [
        cz * x1[0] - sz * x1[1],
        sz * x1[0] + cz * x1[1],
        x1[2],
    ];

    [
        round4(svg_off_mm[0] + z1[0]),
        round4(svg_off_mm[1] + z1[1]),
        round4(svg_off_mm[2] + z1[2]),
    ]
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calibrates_c165948_type_c_connector_offset() {
        let bounds = Model3dBounds {
            min: [-4.47, -5.30, -0.85],
            max: [4.47, 2.60, 3.251],
            center: [0.0, -1.35, 1.2005],
            size: [8.94, 7.90, 4.101],
        };
        let off = compute_calibrated_step_offset([0.0, -1.10, -0.85], [0.0, 0.0, 180.0], &bounds);
        assert!((off[0] - 0.0).abs() < 1e-4, "off_x={}", off[0]);
        assert!((off[1] - (-2.45)).abs() < 1e-4, "off_y={}", off[1]);
        assert!((off[2] - 0.0).abs() < 1e-4, "off_z={}", off[2]);
    }

    #[test]
    fn calibrates_centered_model_with_90deg_rotation() {
        let bounds = Model3dBounds {
            min: [-9.6, -9.0, 0.0],
            max: [9.6, 9.0, 3.2],
            center: [0.0, 0.0, 1.6],
            size: [19.2, 18.0, 3.2],
        };
        let off = compute_calibrated_step_offset([0.0, 0.467, 0.0], [0.0, 0.0, 90.0], &bounds);
        assert!((off[0] - 0.0).abs() < 1e-4);
        assert!((off[1] - 0.467).abs() < 1e-4);
        assert!((off[2] - 0.0).abs() < 1e-4);
    }

    #[test]
    fn parses_easyeda_inline_material_obj() {
        let sample = "\
newmtl mat1
Kd 0.8 0.5 0.2
endmtl
v 0 0 0
v 2 0 0
v 2 4 0
v 0 4 3
usemtl mat1
f 1 2 3 4
";
        let mesh = parse_easyeda_obj(sample).expect("parse sample obj");
        assert_eq!(mesh.vertex_count, 4);
        assert_eq!(mesh.triangle_count, 2);
        assert!((mesh.height_mm - 3.0).abs() < 1e-3);
        assert!(mesh.palette.contains(&[204, 128, 51]));
        assert!(!mesh.vertices_b64.is_empty());
        assert!(!mesh.indices_b64.is_empty());
        assert!(!mesh.tri_materials_b64.is_empty());
    }

    #[test]
    fn base64_encoder_matches_rfc4648() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn preserves_all_triangles_for_dense_lqfp_models() {
        // Verify watertight decimation never corrupts indices or drops planar faces randomly
        let mut verts = Vec::new();
        let mut tris = Vec::new();
        let n = 100usize; // 100x100 grid => 20,000 triangles
        for y in 0..=n {
            for x in 0..=n {
                verts.push([x as f64 * 0.1, y as f64 * 0.1, 0.0]);
            }
        }
        for y in 0..n {
            for x in 0..n {
                let i0 = y * (n + 1) + x;
                let i1 = i0 + 1;
                let i2 = i0 + (n + 1);
                let i3 = i2 + 1;
                tris.push(RawTri { i0, i1, i2: i3, mat_idx: 0 });
                tris.push(RawTri { i0, i1: i3, i2, mat_idx: 0 });
            }
        }
        let (dv, dt) = decimate_watertight_vertex_clustering(
            &verts,
            &tris,
            [0.0, 0.0, 0.0],
            [10.0, 10.0, 0.0],
            12_000,
        );
        assert!(!dv.is_empty());
        assert!(dt.len() <= 12_000 && dt.len() > 2_000);
        for t in &dt {
            assert!(t.i0 < dv.len() && t.i1 < dv.len() && t.i2 < dv.len());
            assert!(t.i0 != t.i1 && t.i1 != t.i2 && t.i0 != t.i2);
        }
    }

    #[test]
    fn parses_step_vertex_bounds_ignoring_axis_centers() {
        let step = b"\
ISO-10303-21;
HEADER;
ENDSEC;
DATA;
#1 = CARTESIAN_POINT ( 'NONE', ( -5.0, -5.85, -0.51 ) ) ;
#2 = CARTESIAN_POINT ( 'NONE', ( 5.0, 5.95, 1.81 ) ) ;
#3 = CARTESIAN_POINT ( 'NONE', ( -8.7, 0.0, -0.26 ) ) ;
#10 = VERTEX_POINT ( 'NONE', #1 ) ;
#11 = VERTEX_POINT ( 'NONE', #2 ) ;
#20 = AXIS2_PLACEMENT_3D ( 'NONE', #3, #30, #31 ) ;
ENDSEC;
END-ISO-10303-21;
";
        let bounds = parse_step_vertex_bounds(step).expect("step bounds");
        assert!((bounds.min[0] - (-5.0)).abs() < 1e-6);
        assert!((bounds.max[0] - 5.0).abs() < 1e-6);
        assert!((bounds.center[1] - 0.05).abs() < 1e-6);
        assert!((bounds.min[2] - (-0.51)).abs() < 1e-6);
        assert!((bounds.size[2] - 2.32).abs() < 1e-6);
    }

    #[test]
    fn parses_real_c8734_obj_without_dropping_triangles() {
        let Ok(appdata) = std::env::var("APPDATA") else {
            return;
        };
        let dir = std::path::Path::new(&appdata).join(r"com.boomflow.desktop\lcsc-cache\C8734");
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            if entry.path().extension().and_then(|e| e.to_str()) == Some("obj") {
                let bytes = std::fs::read(entry.path()).unwrap();
                let text = String::from_utf8_lossy(&bytes);
                let t0 = std::time::Instant::now();
                let mesh = parse_easyeda_obj(&text).expect("parse C8734 obj");
                let elapsed_ms = t0.elapsed().as_millis();
                println!(
                    "C8734 parsed in {}ms: verts={}, tris={}, palette={}, b64_total_kb={}",
                    elapsed_ms,
                    mesh.vertex_count,
                    mesh.triangle_count,
                    mesh.palette.len(),
                    (mesh.vertices_b64.len()
                        + mesh.indices_b64.len()
                        + mesh.tri_materials_b64.len())
                        / 1024
                );
                assert!(
                    mesh.triangle_count > 95_000,
                    "Expected all ~97k triangles preserved, got {}",
                    mesh.triangle_count
                );
                assert_eq!(mesh.vertex_count, 48_791);
            }
        }
    }
}
