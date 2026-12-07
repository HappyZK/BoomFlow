use std::{
    collections::{BTreeMap, BTreeSet},
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
    process::Command,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::error::{CommandError, CommandResult};

use super::{
    fixer,
    ir::{
        DrillKind, FootprintGraphic, FootprintLayer, HoleIr, LcscComponentIr, PadIr, PadLayer,
        PadShape,
    },
};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct AllegroBatchOutcome {
    pub per_component: BTreeMap<String, AllegroComponentOutcome>,
    pub warnings: Vec<String>,
    pub retained_script_path: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct AllegroComponentOutcome {
    pub status: String,
    pub dra_path: Option<PathBuf>,
    pub psm_path: Option<PathBuf>,
    #[allow(dead_code)]
    pub step_bound: bool,
    pub warning: Option<String>,
}

struct ShapeDef {
    name: String,
    points: Vec<[f64; 2]>,
}

#[allow(clippy::too_many_arguments)]
pub fn build_allegro_batch(
    allegro_exe: &Path,
    cadence_root: Option<&Path>,
    pcb_out_dir: &Path,
    step_dir: Option<&Path>,
    components: &[LcscComponentIr],
    step_files_by_code: &BTreeMap<String, String>,
    bind_step_3d: bool,
    thermal_paste_windowing: bool,
    skip_existing: bool,
    encrypted_env_mode: bool,
    work_dir: &Path,
) -> CommandResult<AllegroBatchOutcome> {
    fs::create_dir_all(pcb_out_dir).map_err(|e| {
        CommandError::new(
            "ALLEGRO_PCB_DIR_FAILED",
            "Failed to create Allegro PCB output directory.",
            e.to_string(),
        )
    })?;
    fs::create_dir_all(work_dir).map_err(|e| {
        CommandError::new(
            "ALLEGRO_WORK_DIR_FAILED",
            "Failed to create Allegro work directory.",
            e.to_string(),
        )
    })?;

    let mut per_component: BTreeMap<String, AllegroComponentOutcome> = BTreeMap::new();
    let mut active_components: Vec<&LcscComponentIr> = Vec::new();
    let mut seen_fp: BTreeSet<String> = BTreeSet::new();

    for comp in components {
        let dra = pcb_out_dir.join(format!("{}.dra", comp.footprint_name));
        let psm = pcb_out_dir.join(format!("{}.psm", comp.footprint_name));
        let fp_key = comp.footprint_name.to_uppercase();

        if seen_fp.contains(&fp_key) {
            per_component.insert(
                comp.lcsc_code.clone(),
                AllegroComponentOutcome {
                    status: "reused_in_batch".to_string(),
                    dra_path: Some(dra),
                    psm_path: Some(psm),
                    step_bound: false,
                    warning: None,
                },
            );
            continue;
        }
        if skip_existing && dra.is_file() && psm.is_file() {
            per_component.insert(
                comp.lcsc_code.clone(),
                AllegroComponentOutcome {
                    status: "skipped_exists".to_string(),
                    dra_path: Some(dra),
                    psm_path: Some(psm),
                    step_bound: false,
                    warning: None,
                },
            );
            continue;
        }
        seen_fp.insert(fp_key);
        active_components.push(comp);
    }

    if active_components.is_empty() {
        return Ok(AllegroBatchOutcome {
            per_component,
            warnings: Vec::new(),
            retained_script_path: None,
        });
    }

    // Collect deduplicated irregular polygon shape symbols (.ssm):
    // copper shape + outward-expanded soldermask shape.
    // Irregular polygon pads always use the exact 1:1 copper shape symbol for PASTEMASK
    // (centroid scaling distorts concave/comb polygons and pushes paste outside copper).
    let mut shapes: Vec<ShapeDef> = Vec::new();
    let mut seen_shapes: BTreeSet<String> = BTreeSet::new();
    for comp in &active_components {
        for pad in &comp.footprint.pads {
            if let (Some(ssm_name), PadShape::Polygon { points }) =
                (&pad.shape_symbol_name, &pad.shape)
            {
                if seen_shapes.insert(ssm_name.clone()) {
                    let ssm_file = pcb_out_dir.join(format!("{ssm_name}.ssm"));
                    if !(skip_existing && ssm_file.is_file()) {
                        shapes.push(ShapeDef {
                            name: ssm_name.clone(),
                            points: points.clone(),
                        });
                    }
                }
                if let Some(sm_name) = &pad.sm_shape_symbol_name {
                    if seen_shapes.insert(sm_name.clone()) {
                        let sm_file = pcb_out_dir.join(format!("{sm_name}.ssm"));
                        if !(skip_existing && sm_file.is_file()) {
                            let exp = pad.soldermask_expansion_mm.max(0.05);
                            shapes.push(ShapeDef {
                                name: sm_name.clone(),
                                points: fixer::offset_polygon_outward(points, exp),
                            });
                        }
                    }
                }
            }
        }
    }

    // Collect deduplicated padstacks (.pad)
    let mut unique_pads: Vec<&PadIr> = Vec::new();
    let mut seen_pads: BTreeSet<String> = BTreeSet::new();
    for comp in &active_components {
        for pad in &comp.footprint.pads {
            if seen_pads.insert(pad.padstack_name.clone()) {
                let pad_file = pcb_out_dir.join(format!("{}.pad", pad.padstack_name));
                if !(skip_existing && pad_file.is_file()) {
                    unique_pads.push(pad);
                }
            }
        }
    }

    let mut unique_holes: Vec<&HoleIr> = Vec::new();
    for comp in &active_components {
        for hole in &comp.footprint.holes {
            if seen_pads.insert(hole.padstack_name.clone()) {
                let pad_file = pcb_out_dir.join(format!("{}.pad", hole.padstack_name));
                if !(skip_existing && pad_file.is_file()) {
                    unique_holes.push(hole);
                }
            }
        }
    }

    let skill_path = work_dir.join("build_all.il");
    let scr_path = work_dir.join("runner.scr");
    let receipt_path = work_dir.join("allegro_receipt.txt");

    let skill_src = render_batch_skill(
        pcb_out_dir,
        step_dir,
        work_dir,
        &shapes,
        &unique_pads,
        &unique_holes,
        &active_components,
        step_files_by_code,
        bind_step_3d,
        thermal_paste_windowing,
        &receipt_path,
    );
    let scr_src = render_runner_scr(
        pcb_out_dir,
        work_dir,
        &skill_path,
        &shapes,
        &active_components,
    );

    fs::write(&skill_path, skill_src).map_err(|e| {
        CommandError::new(
            "ALLEGRO_SKILL_WRITE_FAILED",
            "Failed to write Allegro SKILL batch script.",
            e.to_string(),
        )
    })?;
    fs::write(&scr_path, scr_src).map_err(|e| {
        CommandError::new(
            "ALLEGRO_SCR_WRITE_FAILED",
            "Failed to write Allegro runner script.",
            e.to_string(),
        )
    })?;

    let effective_cadence_root = cadence_root
        .map(Path::to_path_buf)
        .or_else(|| crate::system::infer_cadence_root_from_exe(allegro_exe));

    // In encrypted-environment mode, also generate a self-contained helper .bat right next to
    // the scripts so if DLP still interferes, the user can double-click to run manually.
    let bat_path = work_dir.join("run_allegro_build.bat");
    if encrypted_env_mode {
        let bat_src = render_manual_bat(
            effective_cadence_root.as_deref(),
            allegro_exe,
            pcb_out_dir,
            &scr_path,
        );
        let _ = fs::write(&bat_path, bat_src);
    }

    let _ui_guard = AllegroUiStateGuard::capture();

    let output = if encrypted_env_mode {
        // Encrypted / DLP compatibility mode:
        // - Visible GUI Allegro window (NO `-nographic`, NO `CREATE_NO_WINDOW`) so DLP UI/Qt
        //   hooks initialize cleanly instead of crashing with 0xC0000005.
        // - Keep user's real `HOME` and omit `-safe` so `allegro.exe` (as a DLP-controlled
        //   process) transparently decrypts its own `pcbenv/allegro.ini` & license cache.
        // - Still apply strict single-version Cadence `CDSROOT`/`PATH` isolation to prevent
        //   cross-version 0xC000007B DLL conflicts.
        let detected_product = detect_user_allegro_product(effective_cadence_root.as_deref());
        let run_visible_allegro =
            |product: Option<&str>| -> CommandResult<std::process::Output> {
                let mut cmd = Command::new(allegro_exe);
                cmd.current_dir(pcb_out_dir);
                if let Some(root) = effective_cadence_root.as_deref() {
                    crate::system::apply_cadence_process_env(&mut cmd, root);
                }
                if let Some(prod) = product {
                    cmd.arg("-product").arg(prod);
                }
                cmd.arg("-s").arg(&scr_path);
                cmd.output().map_err(|e| {
                    CommandError::new(
                        "ALLEGRO_EXEC_FAILED",
                        "Failed to launch Allegro PCB Editor window process.",
                        format!("{}: {}", allegro_exe.display(), e),
                    )
                })
            };

        let mut res = run_visible_allegro(detected_product.as_deref())?;
        if detected_product.is_some() && res.status.code() == Some(2) {
            res = run_visible_allegro(None)?;
        }
        res
    } else {
        // Standard silent headless mode:
        // Isolate Allegro's HOME/pcbenv, prefer `-safe -product <base_license>` so Allegro itself
        // NEVER reads/writes user UI layout (`allegro.ini`, `.geo`, `.mru`, or Qt `dockState`/`windowState`),
        // wrap with a recursive Windows Registry UI guard, and apply strict single-version
        // Cadence `CDSROOT`/`PATH` isolation.
        let isolated_home = work_dir.join("isolated_home");
        let isolated_pcbenv = isolated_home.join("pcbenv");
        let _ = fs::create_dir_all(&isolated_pcbenv);
        let detected_product =
            seed_isolated_pcbenv(&isolated_pcbenv, effective_cadence_root.as_deref());

        let run_allegro = |safe_product: Option<&str>| -> CommandResult<std::process::Output> {
            let mut cmd = Command::new(allegro_exe);
            cmd.current_dir(pcb_out_dir);
            if let Some(root) = effective_cadence_root.as_deref() {
                crate::system::apply_cadence_process_env(&mut cmd, root);
            }
            cmd.env("HOME", &isolated_home);
            if let Some(prod) = safe_product {
                cmd.arg("-safe").arg("-product").arg(prod);
            }
            cmd.arg("-nographic").arg("-s").arg(&scr_path);
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.output().map_err(|e| {
                CommandError::new(
                    "ALLEGRO_EXEC_FAILED",
                    "Failed to launch Allegro PCB Editor batch process.",
                    format!("{}: {}", allegro_exe.display(), e),
                )
            })
        };

        let mut res = run_allegro(detected_product.as_deref())?;
        // If `-safe -product <name>` failed license checkout (exit code 2), fall back once
        // without `-safe` (still protected by isolated HOME + recursive AllegroUiStateGuard).
        if detected_product.is_some() && res.status.code() == Some(2) {
            res = run_allegro(None)?;
        }
        res
    };
    drop(_ui_guard);

    let mut warnings = Vec::new();
    let receipt_map = parse_receipt(&receipt_path);
    let mut had_failure = false;

    for comp in &active_components {
        let dra = pcb_out_dir.join(format!("{}.dra", comp.footprint_name));
        let psm = pcb_out_dir.join(format!("{}.psm", comp.footprint_name));
        let step_bound = receipt_map
            .get(&format!("STEP:{}", comp.lcsc_code))
            .map(|v| v == "OK")
            .unwrap_or(false);

        if dra.is_file() && psm.is_file() {
            per_component.insert(
                comp.lcsc_code.clone(),
                AllegroComponentOutcome {
                    status: if step_bound {
                        "created_with_3d".to_string()
                    } else {
                        "created".to_string()
                    },
                    dra_path: Some(dra),
                    psm_path: Some(psm),
                    step_bound,
                    warning: None,
                },
            );
        } else if dra.is_file() {
            had_failure = true;
            let warn = format!("{} 生成了 .dra 但未生成 .psm", comp.footprint_name);
            warnings.push(warn.clone());
            per_component.insert(
                comp.lcsc_code.clone(),
                AllegroComponentOutcome {
                    status: "partial_dra_only".to_string(),
                    dra_path: Some(dra),
                    psm_path: None,
                    step_bound,
                    warning: Some(warn),
                },
            );
        } else {
            had_failure = true;
            let err_note = receipt_map
                .get(&format!("ERR:{}", comp.lcsc_code))
                .cloned()
                .unwrap_or_else(|| {
                    format_allegro_failure_note(
                        output.status.code(),
                        String::from_utf8_lossy(&output.stderr).trim(),
                        encrypted_env_mode,
                    )
                });
            warnings.push(format!("{} 封装生成失败: {}", comp.footprint_name, err_note));
            per_component.insert(
                comp.lcsc_code.clone(),
                AllegroComponentOutcome {
                    status: "failed".to_string(),
                    dra_path: None,
                    psm_path: None,
                    step_bound: false,
                    warning: Some(err_note),
                },
            );
        }
    }

    let retained_script_path = if encrypted_env_mode {
        if !had_failure && warnings.is_empty() {
            let _ = fs::remove_dir_all(work_dir);
            None
        } else if bat_path.is_file() {
            warnings.push(format!(
                "已保留加密环境编译脚本，可手动双击运行: {}",
                bat_path.display()
            ));
            Some(bat_path)
        } else {
            None
        }
    } else {
        None
    };

    Ok(AllegroBatchOutcome {
        per_component,
        warnings,
        retained_script_path,
    })
}

pub fn write_device_txt(devices_dir: &Path, comp: &LcscComponentIr) -> CommandResult<PathBuf> {
    fs::create_dir_all(devices_dir).map_err(|e| {
        CommandError::new(
            "DEVICES_DIR_FAILED",
            "Failed to create devices output directory.",
            e.to_string(),
        )
    })?;
    let path = devices_dir.join(format!("{}.txt", comp.footprint_name.to_lowercase()));
    let mut content = String::new();
    let _ = writeln!(content, "(DEVICE FILE: {})", comp.footprint_name);
    let _ = writeln!(content, "PACKAGE '{}'", comp.footprint_name);
    let _ = writeln!(content, "CLASS IC");
    let _ = writeln!(content, "PINCOUNT {}", comp.footprint.pads.len());
    let _ = writeln!(content, "PACKAGEPROP VALUE '{}'", comp.mpn.replace('\'', ""));
    let _ = writeln!(content, "PACKAGEPROP LCSC '{}'", comp.lcsc_code);
    let _ = writeln!(content, "END");
    fs::write(&path, content).map_err(|e| {
        CommandError::new(
            "DEVICES_WRITE_FAILED",
            "Failed to write Allegro device txt file.",
            e.to_string(),
        )
    })?;
    Ok(path)
}

fn render_runner_scr(
    pcb_out_dir: &Path,
    work_dir: &Path,
    skill_path: &Path,
    shapes: &[ShapeDef],
    components: &[&LcscComponentIr],
) -> String {
    let mut s = String::new();
    let _ = writeln!(s, "setwindow pcb");
    let _ = writeln!(s, "set noconfirm");
    let _ = writeln!(s, "skill load(\"{}\")", to_skill_path(skill_path));

    // 1. Build irregular shape symbols (.ssm)
    for (idx, shape) in shapes.iter().enumerate() {
        let tmp_dra = work_dir.join(format!("{}.dra", shape.name));
        let _ = writeln!(s, "new");
        let _ = writeln!(
            s,
            "newdrawfillin \"{}\" \"Shape symbol\"",
            to_skill_path(&tmp_dra)
        );
        let _ = writeln!(s, "skill bf_lcsc_build_shape_{idx}()");
    }

    // 2. Build all padstacks (.pad) in a single scratch Package drawing
    let scratch_dra = work_dir.join("_bf_pad_scratch.dra");
    let _ = writeln!(s, "new");
    let _ = writeln!(
        s,
        "newdrawfillin \"{}\" \"Package symbol\"",
        to_skill_path(&scratch_dra)
    );
    let _ = writeln!(s, "skill bf_lcsc_build_all_padstacks()");

    // 3. Build each component package (.dra + .psm + STEP mapping)
    for (idx, comp) in components.iter().enumerate() {
        let dra_path = pcb_out_dir.join(format!("{}.dra", comp.footprint_name));
        let _ = writeln!(s, "new");
        let _ = writeln!(
            s,
            "newdrawfillin \"{}\" \"Package symbol\"",
            to_skill_path(&dra_path)
        );
        let _ = writeln!(s, "skill bf_lcsc_build_pkg_{idx}()");
    }

    let _ = writeln!(s, "exit");
    s
}

#[allow(clippy::too_many_arguments)]
fn render_batch_skill(
    pcb_out_dir: &Path,
    step_dir: Option<&Path>,
    work_dir: &Path,
    shapes: &[ShapeDef],
    pads: &[&PadIr],
    holes: &[&HoleIr],
    components: &[&LcscComponentIr],
    step_files_by_code: &BTreeMap<String, String>,
    bind_step_3d: bool,
    thermal_paste_windowing: bool,
    receipt_path: &Path,
) -> String {
    let pcb_str = to_skill_path(pcb_out_dir);
    let step_str = step_dir
        .map(to_skill_path)
        .unwrap_or_else(|| pcb_str.clone());
    let receipt_str = to_skill_path(receipt_path);

    let mut il = String::with_capacity(16384);
    let _ = writeln!(il, "; BoomFlow LCSC Allegro Batch Builder (SPB 17.2+)");
    let _ = writeln!(
        il,
        "procedure( _bfLcscLog(line)\n\
           let((p)\n\
             p = outfile(\"{receipt_str}\" \"a\")\n\
             when(p fprintf(p \"%s\\n\" line) close(p))\n\
           )\n\
         )\n"
    );
    let _ = writeln!(
        il,
        "procedure( _bfLcscInitEnv()\n\
           let((padPath psmPath stepPath)\n\
             padPath = axlGetVariable(\"PADPATH\")\n\
             when(stringp(padPath) padPath = parseString(padPath \" \"))\n\
             axlSetVariable(\"PADPATH\" cons(\"{pcb_str}\" padPath))\n\
             psmPath = axlGetVariable(\"PSMPATH\")\n\
             when(stringp(psmPath) psmPath = parseString(psmPath \" \"))\n\
             axlSetVariable(\"PSMPATH\" cons(\"{pcb_str}\" psmPath))\n\
             stepPath = axlGetVariable(\"STEPPATH\")\n\
             when(stringp(stepPath) stepPath = parseString(stepPath \" \"))\n\
             axlSetVariable(\"STEPPATH\" cons(\"{step_str}\" stepPath))\n\
           )\n\
         )\n"
    );
    let _ = writeln!(
        il,
        "procedure( _bfLcscSetupMm(halfW halfH)\n\
           let((w h)\n\
             w = max(halfW 50.0)\n\
             h = max(halfH 50.0)\n\
             axlDBChangeDesignUnits(\"millimeters\" 4)\n\
             axlDBChangeDesignExtents(list(list(-w -h) list(w h)))\n\
           )\n\
         )\n"
    );
    let _ = writeln!(
        il,
        "procedure( _bfLcscBindStep(stepFile rx ry rz ox oy oz)\n\
           let((res g scale)\n\
             res = car(errset(axlStepSet('primary nil stepFile list('rotation_x rx 'rotation_y ry 'rotation_z rz 'offset_x ox 'offset_y oy 'offset_z oz))))\n\
             when(res && isCallable('axlStepGet)\n\
               g = car(errset(axlStepGet(nil 'primary nil)))\n\
               when(g\n\
                 scale = nil\n\
                 cond(\n\
                   (abs(ox) >= abs(oy) && abs(ox) >= abs(oz) && abs(ox) > 0.005 && numberp(g->offset_x) && abs(g->offset_x) > 1e-6\n\
                     scale = ox / g->offset_x)\n\
                   (abs(oy) >= abs(oz) && abs(oy) > 0.005 && numberp(g->offset_y) && abs(g->offset_y) > 1e-6\n\
                     scale = oy / g->offset_y)\n\
                   (abs(oz) > 0.005 && numberp(g->offset_z) && abs(g->offset_z) > 1e-6\n\
                     scale = oz / g->offset_z)\n\
                 )\n\
                 when(scale && abs(scale - 1.0) > 0.05 && scale > 0.01 && scale < 1000.0\n\
                   res = car(errset(axlStepSet('primary nil stepFile list('rotation_x rx 'rotation_y ry 'rotation_z rz 'offset_x (ox * scale) 'offset_y (oy * scale) 'offset_z (oz * scale)))))\n\
                 )\n\
               )\n\
             )\n\
             res\n\
           )\n\
         )\n"
    );

    // 1. Shape symbol builders
    for (idx, shape) in shapes.iter().enumerate() {
        let shape_dra = to_skill_path(&work_dir.join(format!("{}.dra", shape.name)));
        let _ = writeln!(il, "procedure( bf_lcsc_build_shape_{idx}()");
        let _ = writeln!(il, "  let((path)");
        let _ = writeln!(il, "    _bfLcscInitEnv()");
        let _ = writeln!(il, "    _bfLcscSetupMm(25.0 25.0)");
        if let Some(first) = shape.points.first() {
            let _ = writeln!(
                il,
                "    path = axlPathStart(list({:.4}:{:.4}))",
                first[0], first[1]
            );
            for pt in shape.points.iter().skip(1) {
                let _ = writeln!(il, "    axlPathLine(path 0.0 {:.4}:{:.4})", pt[0], pt[1]);
            }
            let _ = writeln!(
                il,
                "    axlPathLine(path 0.0 {:.4}:{:.4})",
                first[0], first[1]
            );
            let _ = writeln!(il, "    axlDBCreateShape(path t \"ETCH/TOP\")");
            let _ = writeln!(
                il,
                "    axlCompileSymbol(?symbol \"{}\" ?type \"shape\" ?silent t ?silentOnOverwrite t)",
                shape.name
            );
        }
        let _ = writeln!(
            il,
            "    errset(axlSaveDesign(?design \"{shape_dra}\" ?noConfirm t ?noMru t))"
        );
        let _ = writeln!(il, "  )\n)\n");
    }

    // 2. Padstack builder
    let scratch_dra = to_skill_path(&work_dir.join("_bf_pad_scratch.dra"));
    let _ = writeln!(il, "procedure( bf_lcsc_build_all_padstacks()");
    let _ = writeln!(il, "  let((drillData padList)");
    let _ = writeln!(il, "    _bfLcscInitEnv()");
    let _ = writeln!(il, "    _bfLcscSetupMm(50.0 50.0)");

    for pad in pads {
        emit_padstack_skill(&mut il, pad, thermal_paste_windowing);
    }
    for hole in holes {
        emit_npth_padstack_skill(&mut il, hole);
    }

    let _ = writeln!(
        il,
        "    errset(axlSaveDesign(?design \"{scratch_dra}\" ?noConfirm t ?noMru t))"
    );
    let _ = writeln!(il, "  )\n)\n");

    // 3. Package symbol builders
    for (idx, comp) in components.iter().enumerate() {
        let step_file = step_files_by_code.get(&comp.lcsc_code).map(|s| s.as_str());
        emit_package_skill(
            &mut il,
            idx,
            comp,
            step_file,
            bind_step_3d,
            thermal_paste_windowing,
            pcb_out_dir,
        );
    }

    il
}

fn emit_padstack_skill(il: &mut String, pad: &PadIr, thermal_paste_windowing: bool) {
    let w = pad.width_mm.max(0.05);
    let h = pad.height_mm.max(0.05);
    let sm = (pad.soldermask_expansion_mm * 2.0).max(0.0);

    let (fig_expr, sm_fig_expr, pm_fig_expr, fig_size_expr, sm_size_expr) =
        if let Some(ssm_name) = &pad.shape_symbol_name {
            let sm_fig = pad
                .sm_shape_symbol_name
                .as_deref()
                .map(|n| format!("\"{n}\""))
                .unwrap_or_else(|| format!("\"{ssm_name}\""));
            // Irregular polygon pads always use 1:1 copper shape symbol for PASTEMASK
            let pm_fig = format!("\"{ssm_name}\"");
            (
                format!("\"{ssm_name}\""),
                sm_fig,
                pm_fig,
                format!("list({:.4} {:.4})", w + 0.1, h + 0.1),
                format!("list({:.4} {:.4})", w + sm + 0.1, h + sm + 0.1),
            )
        } else {
            let fig = match pad.shape {
                PadShape::Circle => "'CIRCLE",
                PadShape::Oblong => {
                    if h > w {
                        "'OBLONG_Y"
                    } else {
                        "'OBLONG_X"
                    }
                }
                _ => {
                    if (w - h).abs() < 0.005 {
                        "'SQUARE"
                    } else {
                        "'RECTANGLE"
                    }
                }
            };
            (
                fig.to_string(),
                fig.to_string(),
                fig.to_string(),
                format!("list({:.4} {:.4})", w, h),
                format!("list({:.4} {:.4})", w + sm, h + sm),
            )
        };

    if let Some(drill) = &pad.drill {
        let plating = if drill.plated {
            "'PLATED"
        } else {
            "'NON_PLATED"
        };
        match drill.kind {
            DrillKind::OvalSlot | DrillKind::RectSlot => {
                let hole_type = if matches!(drill.kind, DrillKind::RectSlot) {
                    "'RECTANGLE_SLOT"
                } else {
                    "'OVAL_SLOT"
                };
                // Determine slot orientation (local X vs local Y)
                let vertical = (drill.slot_rotation_deg - 90.0).abs() < 45.0
                    || (drill.slot_rotation_deg - 270.0).abs() < 45.0;
                let (sx, sy, dfig) = if vertical {
                    (drill.diameter_mm, drill.slot_length_mm, "'OBLONG_Y")
                } else {
                    (drill.slot_length_mm, drill.diameter_mm, "'OBLONG_X")
                };
                let _ = writeln!(
                    il,
                    "    drillData = make_axlPadStackDrill(?holeType {hole_type} ?slotSize list({sx:.4} {sy:.4}) ?figure {dfig} ?figureSize list({sx:.4} {sy:.4}) ?plating {plating})"
                );
            }
            DrillKind::Circle => {
                let d = drill.diameter_mm.max(0.1);
                let _ = writeln!(
                    il,
                    "    drillData = make_axlPadStackDrill(?holeType 'CIRCLE_DRILL ?drillDiameter {d:.4} ?figure 'CIRCLE ?figureSize list({d:.4} {d:.4}) ?plating {plating})"
                );
            }
        }
        let _ = writeln!(il, "    padList = list(");
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"TOP\" ?type 'REGULAR ?figure {fig_expr} ?figureSize {fig_size_expr})"
        );
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"DEFAULT INTERNAL\" ?type 'REGULAR ?figure {fig_expr} ?figureSize {fig_size_expr})"
        );
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"BOTTOM\" ?type 'REGULAR ?figure {fig_expr} ?figureSize {fig_size_expr})"
        );
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"SOLDERMASK_TOP\" ?type 'REGULAR ?figure {sm_fig_expr} ?figureSize {sm_size_expr})"
        );
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"SOLDERMASK_BOTTOM\" ?type 'REGULAR ?figure {sm_fig_expr} ?figureSize {sm_size_expr})"
        );
        let _ = writeln!(il, "    )");
        let _ = writeln!(
            il,
            "    errset(axlDBCreatePadStack(\"{}\" drillData padList t))",
            pad.padstack_name
        );
        let _ = writeln!(il, "    errset(axlPadstackToDisk(\"{}\"))", pad.padstack_name);
    } else {
        let (etch, sm_layer, pm_layer) = match pad.layer {
            PadLayer::Bottom => ("BOTTOM", "SOLDERMASK_BOTTOM", "PASTEMASK_BOTTOM"),
            _ => ("TOP", "SOLDERMASK_TOP", "PASTEMASK_TOP"),
        };
        // Convex thermal pads with valid IPC-7525 windows place segmented apertures on
        // PACKAGE GEOMETRY/PASTEMASK_* and omit solid padstack paste; all other pads
        // (including concave polygons) keep exact 1:1 padstack paste.
        let use_segmented_pkg_paste = thermal_paste_windowing
            && pad.is_thermal_pad
            && !fixer::compute_convex_thermal_paste_windows(pad).is_empty();

        let _ = writeln!(il, "    padList = list(");
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"{etch}\" ?type 'REGULAR ?figure {fig_expr} ?figureSize {fig_size_expr})"
        );
        let _ = writeln!(
            il,
            "      make_axlPadStackPad(?layer \"{sm_layer}\" ?type 'REGULAR ?figure {sm_fig_expr} ?figureSize {sm_size_expr})"
        );
        if !use_segmented_pkg_paste {
            let _ = writeln!(
                il,
                "      make_axlPadStackPad(?layer \"{pm_layer}\" ?type 'REGULAR ?figure {pm_fig_expr} ?figureSize {fig_size_expr})"
            );
        }
        let _ = writeln!(il, "    )");
        let _ = writeln!(
            il,
            "    errset(axlDBCreatePadStack(\"{}\" nil padList t))",
            pad.padstack_name
        );
        let _ = writeln!(il, "    errset(axlPadstackToDisk(\"{}\"))", pad.padstack_name);
    }
}

fn emit_npth_padstack_skill(il: &mut String, hole: &HoleIr) {
    let d = hole.diameter_mm.max(0.2);
    let sm = d + 0.1;
    let _ = writeln!(
        il,
        "    drillData = make_axlPadStackDrill(?holeType 'CIRCLE_DRILL ?drillDiameter {d:.4} ?figure 'CIRCLE ?figureSize list({d:.4} {d:.4}) ?plating 'NON_PLATED)"
    );
    let _ = writeln!(
        il,
        "    padList = list(\n\
           make_axlPadStackPad(?layer \"SOLDERMASK_TOP\" ?type 'REGULAR ?figure 'CIRCLE ?figureSize list({sm:.4} {sm:.4}))\n\
           make_axlPadStackPad(?layer \"SOLDERMASK_BOTTOM\" ?type 'REGULAR ?figure 'CIRCLE ?figureSize list({sm:.4} {sm:.4}))\n\
         )"
    );
    let _ = writeln!(
        il,
        "    errset(axlDBCreatePadStack(\"{}\" drillData padList t))",
        hole.padstack_name
    );
    let _ = writeln!(il, "    errset(axlPadstackToDisk(\"{}\"))", hole.padstack_name);
}

fn emit_package_skill(
    il: &mut String,
    idx: usize,
    comp: &LcscComponentIr,
    step_file: Option<&str>,
    bind_step_3d: bool,
    thermal_paste_windowing: bool,
    pcb_out_dir: &Path,
) {
    let dra_path = to_skill_path(&pcb_out_dir.join(format!("{}.dra", comp.footprint_name)));
    let half_w = (comp.footprint.dimensions.total_width_mm + 25.0).max(50.0);
    let half_h = (comp.footprint.dimensions.total_height_mm + 25.0).max(50.0);

    let _ = writeln!(il, "procedure( bf_lcsc_build_pkg_{idx}()");
    let _ = writeln!(
        il,
        "  let((pinTextOrient pinText refOrient path shp stepRes)"
    );
    let _ = writeln!(il, "    _bfLcscInitEnv()");
    let _ = writeln!(il, "    _bfLcscSetupMm({half_w:.2} {half_h:.2})");
    let _ = writeln!(
        il,
        "    pinTextOrient = make_axlTextOrientation(?textBlock \"1\" ?rotation 0.0 ?mirrored nil ?justify \"center\")"
    );

    // Electrical pins
    for pad in &comp.footprint.pads {
        let escaped_num = pad.number.replace('"', "");
        let _ = writeln!(
            il,
            "    pinText = make_axlPinText(?number \"{escaped_num}\" ?offset 0:0 ?text pinTextOrient)"
        );
        let _ = writeln!(
            il,
            "    errset(axlDBCreatePin(\"{}\" {:.4}:{:.4} pinText {:.2}))",
            pad.padstack_name, pad.x_mm, pad.y_mm, pad.rotation_deg
        );

        // Emit IPC-7525 segmented paste mask windows on PACKAGE GEOMETRY/PASTEMASK_*
        // for any convex thermal pad (Rect, Circle, Oblong, or convex Polygon)
        if thermal_paste_windowing && pad.is_thermal_pad && pad.drill.is_none() {
            let windows = fixer::compute_convex_thermal_paste_windows(pad);
            if !windows.is_empty() {
                emit_thermal_paste_windows_skill(il, pad, &windows);
            }
        }
    }

    // NPTH mechanical holes
    for hole in &comp.footprint.holes {
        let _ = writeln!(
            il,
            "    errset(axlDBCreatePin(\"{}\" {:.4}:{:.4} nil 0.0))",
            hole.padstack_name, hole.x_mm, hole.y_mm
        );
    }

    // Footprint graphics (silkscreen / assembly / place_bound)
    let pkg_height_mm = comp
        .step_model
        .as_ref()
        .map(|m| {
            m.model_height_mm
                .filter(|h| *h > 0.1)
                .unwrap_or_else(|| m.offset_z_mm.abs().max(1.0))
        })
        .unwrap_or(1.5);

    for g in &comp.footprint.graphics {
        match g {
            FootprintGraphic::Polyline {
                layer,
                width_mm,
                points,
            } => {
                let Some(allegro_layer) = allegro_line_layer(layer) else {
                    continue;
                };
                if points.len() < 2 {
                    continue;
                }
                let _ = writeln!(
                    il,
                    "    path = axlPathStart(list({:.4}:{:.4}) {:.4})",
                    points[0][0], points[0][1], width_mm
                );
                for pt in points.iter().skip(1) {
                    let _ = writeln!(
                        il,
                        "    axlPathLine(path {:.4} {:.4}:{:.4})",
                        width_mm, pt[0], pt[1]
                    );
                }
                let _ = writeln!(il, "    errset(axlDBCreatePath(path \"{allegro_layer}\"))");
            }
            FootprintGraphic::Circle {
                layer,
                cx_mm,
                cy_mm,
                radius_mm,
                width_mm,
            } => {
                let Some(allegro_layer) = allegro_line_layer(layer) else {
                    continue;
                };
                let _ = writeln!(
                    il,
                    "    errset(axlDBCreateCircle(list({cx_mm:.4}:{cy_mm:.4} {radius_mm:.4}) {width_mm:.4} \"{allegro_layer}\"))"
                );
            }
            FootprintGraphic::Polygon {
                layer,
                points,
                filled,
            } => {
                let cleaned = clean_closed_polygon(points);
                if cleaned.len() < 3 {
                    continue;
                }
                if *layer == FootprintLayer::PlaceBoundTop {
                    let _ = writeln!(
                        il,
                        "    path = axlPathStart(list({:.4}:{:.4}))",
                        cleaned[0][0], cleaned[0][1]
                    );
                    for pt in cleaned.iter().skip(1) {
                        let _ = writeln!(il, "    axlPathLine(path 0.0 {:.4}:{:.4})", pt[0], pt[1]);
                    }
                    let _ = writeln!(
                        il,
                        "    axlPathLine(path 0.0 {:.4}:{:.4})",
                        cleaned[0][0], cleaned[0][1]
                    );
                    let _ = writeln!(
                        il,
                        "    shp = car(errset(axlDBCreateShape(path t \"PACKAGE GEOMETRY/PLACE_BOUND_TOP\")))"
                    );
                    let _ = writeln!(
                        il,
                        "    when(shp && car(shp) errset(axlDBAddProp(car(shp) list(\"PACKAGE_HEIGHT_MAX\" \"{pkg_height_mm:.2} MM\"))))"
                    );
                } else if let Some(allegro_layer) = allegro_line_layer(layer) {
                    if *layer == FootprintLayer::AssemblyTop || *filled {
                        // Emit filled Allegro Shape (e.g. pin assembly regions on PACKAGE GEOMETRY/ASSEMBLY_TOP)
                        let _ = writeln!(
                            il,
                            "    path = axlPathStart(list({:.4}:{:.4}))",
                            cleaned[0][0], cleaned[0][1]
                        );
                        for pt in cleaned.iter().skip(1) {
                            let _ = writeln!(
                                il,
                                "    axlPathLine(path 0.0 {:.4}:{:.4})",
                                pt[0], pt[1]
                            );
                        }
                        let _ = writeln!(
                            il,
                            "    axlPathLine(path 0.0 {:.4}:{:.4})",
                            cleaned[0][0], cleaned[0][1]
                        );
                        let _ = writeln!(
                            il,
                            "    errset(axlDBCreateShape(path t \"{allegro_layer}\"))"
                        );
                    } else {
                        let _ = writeln!(
                            il,
                            "    path = axlPathStart(list({:.4}:{:.4}) 0.12)",
                            cleaned[0][0], cleaned[0][1]
                        );
                        for pt in cleaned.iter().skip(1) {
                            let _ =
                                writeln!(il, "    axlPathLine(path 0.12 {:.4}:{:.4})", pt[0], pt[1]);
                        }
                        let _ = writeln!(
                            il,
                            "    axlPathLine(path 0.12 {:.4}:{:.4})",
                            cleaned[0][0], cleaned[0][1]
                        );
                        let _ = writeln!(il, "    errset(axlDBCreatePath(path \"{allegro_layer}\"))");
                    }
                }
            }
        }
    }

    // RefDes labels (Silkscreen Top & Assembly Top), centered on footprint bounding box
    let ref_x =
        (comp.footprint.dimensions.bbox_min_x_mm + comp.footprint.dimensions.bbox_max_x_mm) * 0.5;
    let asm_y =
        (comp.footprint.dimensions.bbox_min_y_mm + comp.footprint.dimensions.bbox_max_y_mm) * 0.5;
    let ref_y = comp.footprint.dimensions.bbox_max_y_mm + 1.0;
    let ref_text = format!("{}*", comp.refdes_prefix);
    let _ = writeln!(
        il,
        "    refOrient = make_axlTextOrientation(?textBlock \"2\" ?rotation 0.0 ?mirrored nil ?justify \"center\")"
    );
    let _ = writeln!(
        il,
        "    errset(axlDBCreateText(\"{ref_text}\" {ref_x:.4}:{ref_y:.4} refOrient \"REF DES/SILKSCREEN_TOP\"))"
    );
    let _ = writeln!(
        il,
        "    errset(axlDBCreateText(\"{ref_text}\" {ref_x:.4}:{asm_y:.4} refOrient \"REF DES/ASSEMBLY_TOP\"))"
    );

    // Optional native SPB 17.2+ 3D STEP binding via self-calibrating _bfLcscBindStep
    if bind_step_3d {
        if let (Some(step_name), Some(step_meta)) = (step_file, comp.step_model.as_ref()) {
            let _ = writeln!(
                il,
                "    when(isCallable('axlStepSet)\n\
                   stepRes = _bfLcscBindStep(\"{step_name}\" {rx:.2} {ry:.2} {rz:.2} {ox:.4} {oy:.4} {oz:.4})\n\
                   if(stepRes then _bfLcscLog(\"STEP:{code}=OK\") else _bfLcscLog(\"STEP:{code}=FAIL\"))\n\
                 )",
                rx = step_meta.rotation_x_deg,
                ry = step_meta.rotation_y_deg,
                rz = step_meta.rotation_z_deg,
                ox = step_meta.offset_x_mm,
                oy = step_meta.offset_y_mm,
                oz = step_meta.offset_z_mm,
                code = comp.lcsc_code,
            );
        }
    }

    // Compile .psm and save .dra
    let _ = writeln!(
        il,
        "    errset(axlCompileSymbol(?symbol \"{}\" ?type \"package\" ?silent t ?silentOnOverwrite t))",
        comp.footprint_name
    );
    let _ = writeln!(
        il,
        "    errset(axlSaveDesign(?design \"{dra_path}\" ?noConfirm t ?noMru t))"
    );
    let _ = writeln!(il, "    _bfLcscLog(\"PKG:{}=DONE\")", comp.lcsc_code);
    let _ = writeln!(il, "  )\n)\n");
}

fn emit_thermal_paste_windows_skill(
    il: &mut String,
    pad: &PadIr,
    windows: &[Vec<[f64; 2]>],
) {
    let pm_layer = match pad.layer {
        PadLayer::Bottom => "PACKAGE GEOMETRY/PASTEMASK_BOTTOM",
        _ => "PACKAGE GEOMETRY/PASTEMASK_TOP",
    };

    for poly in windows {
        let Some(first) = poly.first() else {
            continue;
        };
        if poly.len() < 3 {
            continue;
        }
        let _ = writeln!(
            il,
            "    path = axlPathStart(list({:.4}:{:.4}))",
            first[0], first[1]
        );
        for pt in poly.iter().skip(1) {
            let _ = writeln!(il, "    axlPathLine(path 0.0 {:.4}:{:.4})", pt[0], pt[1]);
        }
        let _ = writeln!(
            il,
            "    axlPathLine(path 0.0 {:.4}:{:.4})",
            first[0], first[1]
        );
        let _ = writeln!(il, "    errset(axlDBCreateShape(path t \"{pm_layer}\"))");
    }
}

fn clean_closed_polygon(points: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut cleaned: Vec<[f64; 2]> = Vec::with_capacity(points.len());
    for &pt in points {
        if !pt[0].is_finite() || !pt[1].is_finite() {
            continue;
        }
        if let Some(&prev) = cleaned.last() {
            if (pt[0] - prev[0]).hypot(pt[1] - prev[1]) < 1e-4 {
                continue;
            }
        }
        cleaned.push(pt);
    }
    while cleaned.len() > 1 {
        let first = cleaned[0];
        let last = *cleaned.last().unwrap();
        if (first[0] - last[0]).hypot(first[1] - last[1]) < 1e-4 {
            cleaned.pop();
        } else {
            break;
        }
    }
    fixer::ensure_ccw(cleaned)
}

fn allegro_line_layer(layer: &FootprintLayer) -> Option<&'static str> {
    match layer {
        FootprintLayer::SilkTop => Some("PACKAGE GEOMETRY/SILKSCREEN_TOP"),
        FootprintLayer::AssemblyTop => Some("PACKAGE GEOMETRY/ASSEMBLY_TOP"),
        FootprintLayer::BoardOutline => Some("PACKAGE GEOMETRY/ASSEMBLY_TOP"),
        FootprintLayer::PlaceBoundTop | FootprintLayer::Other => None,
    }
}

fn parse_receipt(path: &Path) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    let Ok(text) = fs::read_to_string(path) else {
        return map;
    };
    for line in text.lines() {
        if let Some((k, v)) = line.split_once('=') {
            map.insert(k.trim().to_string(), v.trim().to_string());
        }
    }
    map
}

fn to_skill_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn render_manual_bat(
    cadence_root: Option<&Path>,
    allegro_exe: &Path,
    pcb_out_dir: &Path,
    scr_path: &Path,
) -> String {
    let mut lines = vec![
        "@echo off".to_string(),
        "setlocal".to_string(),
        "chcp 65001 >nul".to_string(),
    ];
    if let Some(root) = cadence_root {
        lines.extend(crate::system::build_cadence_env_bat_lines(root));
    }
    lines.push(format!("cd /d \"{}\"", pcb_out_dir.display()));
    lines.push(format!(
        "\"{}\" -s \"{}\"",
        allegro_exe.display(),
        scr_path.display()
    ));
    lines.push("endlocal".to_string());
    lines.join("\r\n") + "\r\n"
}

fn format_allegro_failure_note(
    exit_code: Option<i32>,
    stderr: &str,
    encrypted_env_mode: bool,
) -> String {
    let base = format!("Allegro exit={exit_code:?} stderr={stderr}");
    match exit_code {
        // 0xC0000005 (STATUS_ACCESS_VIOLATION)
        Some(-1073741819) => {
            if encrypted_env_mode {
                format!(
                    "{base}（提示：加密环境窗口模式仍异常退出 0xC0000005，可尝试双击保留的 run_allegro_build.bat 手动编译）"
                )
            } else {
                format!(
                    "{base}（提示：0xC0000005 常见于电脑透明加密软件拦截无头模式，请勾选「加密环境兼容模式」后重试）"
                )
            }
        }
        // 0xC000007B (STATUS_INVALID_IMAGE_FORMAT)
        Some(-1073741701) => {
            format!(
                "{base}（提示：0xC000007B 通常为多版本 Cadence 的 32/64 位 DLL 冲突，请切换至目标 Cadence 版本后重试）"
            )
        }
        _ => base,
    }
}

fn candidate_pcbenv_dirs(cadence_root: Option<&Path>) -> Vec<PathBuf> {
    let mut candidate_homes: Vec<PathBuf> = Vec::new();
    if let Some(h) = std::env::var_os("HOME") {
        if !h.is_empty() {
            candidate_homes.push(PathBuf::from(h));
        }
    }
    if let Some(root) = cadence_root {
        if let Some(parent) = root.parent() {
            candidate_homes.push(parent.join("SPB_Data"));
        }
    }
    if let Some(up) = std::env::var_os("USERPROFILE") {
        if !up.is_empty() {
            candidate_homes.push(PathBuf::from(up));
        }
    }
    if let (Some(hd), Some(hp)) = (std::env::var_os("HOMEDRIVE"), std::env::var_os("HOMEPATH")) {
        let mut p = PathBuf::from(hd);
        p.push(hp);
        candidate_homes.push(p);
    }

    let mut dirs = Vec::new();
    let mut seen = BTreeSet::new();
    for home in candidate_homes {
        let src_pcbenv = home.join("pcbenv");
        let key = src_pcbenv.to_string_lossy().to_lowercase();
        if src_pcbenv.is_dir() && seen.insert(key) {
            dirs.push(src_pcbenv);
        }
    }
    dirs
}

fn detect_user_allegro_product(cadence_root: Option<&Path>) -> Option<String> {
    for src_pcbenv in candidate_pcbenv_dirs(cadence_root) {
        let ini_src = src_pcbenv.join("allegro.ini");
        if ini_src.is_file() {
            if let Ok(text) = fs::read_to_string(&ini_src) {
                if let Some(prod) = parse_allegro_ini_base_license(&text) {
                    return Some(prod);
                }
            }
        }
        if let Ok(entries) = fs::read_dir(&src_pcbenv) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                let lower = name.to_ascii_lowercase();
                if lower.starts_with("license_cache")
                    && lower.ends_with(".txt")
                    && entry.path().is_file()
                {
                    if let Ok(text) = fs::read_to_string(entry.path()) {
                        if let Some(prod) = parse_license_cache_product(&text) {
                            return Some(prod);
                        }
                    }
                }
            }
        }
    }
    None
}

/// Seeds an isolated `pcbenv` directory with copies of the user's `allegro.ini`
/// and `license_cache*.txt` and extracts the configured `base_license` product name
/// so we can run `allegro.exe -safe -product <product> -nographic` without ever
/// reading or writing the user's real `pcbenv` or Qt dock layout registry keys.
fn seed_isolated_pcbenv(isolated_pcbenv: &Path, cadence_root: Option<&Path>) -> Option<String> {
    let mut detected_product: Option<String> = None;

    for src_pcbenv in candidate_pcbenv_dirs(cadence_root) {
        let ini_src = src_pcbenv.join("allegro.ini");
        if ini_src.is_file() {
            let _ = fs::copy(&ini_src, isolated_pcbenv.join("allegro.ini"));
            if detected_product.is_none() {
                if let Ok(text) = fs::read_to_string(&ini_src) {
                    detected_product = parse_allegro_ini_base_license(&text);
                }
            }
        }
        if let Ok(entries) = fs::read_dir(&src_pcbenv) {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                let lower = name.to_ascii_lowercase();
                if lower.starts_with("license_cache")
                    && lower.ends_with(".txt")
                    && entry.path().is_file()
                {
                    let _ = fs::copy(entry.path(), isolated_pcbenv.join(&name));
                    if detected_product.is_none() {
                        if let Ok(text) = fs::read_to_string(entry.path()) {
                            detected_product = parse_license_cache_product(&text);
                        }
                    }
                }
            }
        }
        if isolated_pcbenv.join("allegro.ini").is_file() {
            break;
        }
    }

    detected_product
}

fn is_valid_allegro_product_name(val: &str) -> bool {
    let bytes = val.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 64
        && bytes[0].is_ascii_alphabetic()
        && bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn parse_allegro_ini_base_license(ini_text: &str) -> Option<String> {
    for line in ini_text.lines() {
        let trimmed = line.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim().eq_ignore_ascii_case("base_license") {
                let val = v.trim();
                if is_valid_allegro_product_name(val) {
                    return Some(val.to_string());
                }
            }
        }
    }
    None
}

fn parse_license_cache_product(cache_text: &str) -> Option<String> {
    const PREFERRED: &[&str] = &[
        "Allegro_Venture_PCB_Designer",
        "Allegro_Enterprise_PCB_Designe",
        "Allegro_performance",
        "OrCAD_PCB_Designer",
        "orcad_pcb_expert_suite",
        "OrCAD_PCB_Editor_Basics",
    ];
    let mut available: Vec<String> = Vec::new();
    for line in cache_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        if let (Some(prod), Some(flag)) = (parts.next(), parts.next()) {
            if flag.eq_ignore_ascii_case("YES") {
                available.push(prod.to_string());
            }
        }
    }
    for pref in PREFERRED {
        if let Some(found) = available.iter().find(|p| p.eq_ignore_ascii_case(pref)) {
            return Some(found.clone());
        }
    }
    None
}

/// RAII guard that recursively snapshots Cadence Allegro/Symbol Qt window/dock layout
/// registry values before headless `-nographic` execution and restores any changed
/// values immediately afterward.
struct AllegroUiStateGuard {
    #[cfg(windows)]
    snapshots: Vec<(String, Vec<(String, winreg::RegValue)>)>,
}

impl AllegroUiStateGuard {
    fn capture() -> Self {
        #[cfg(windows)]
        {
            use winreg::{
                enums::{HKEY_CURRENT_USER, KEY_READ},
                RegKey,
            };
            fn collect_recursive(
                hkcu: &RegKey,
                path: &str,
                depth: usize,
                out: &mut Vec<(String, Vec<(String, winreg::RegValue)>)>,
            ) {
                if depth > 4 {
                    return;
                }
                let Ok(key) = hkcu.open_subkey_with_flags(path, KEY_READ) else {
                    return;
                };
                let vals: Vec<(String, winreg::RegValue)> = key.enum_values().flatten().collect();
                if !vals.is_empty() {
                    out.push((path.to_string(), vals));
                }
                for sub_name in key.enum_keys().flatten() {
                    // Skip unrelated large file-association trees
                    if sub_name.eq_ignore_ascii_case("Cadence Switch Release")
                        || sub_name.eq_ignore_ascii_case("File Associations")
                    {
                        continue;
                    }
                    let child = format!("{path}\\{sub_name}");
                    collect_recursive(hkcu, &child, depth + 1, out);
                }
            }

            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            let mut snapshots = Vec::new();
            collect_recursive(&hkcu, "Software\\Cadence Design Systems", 0, &mut snapshots);
            Self { snapshots }
        }
        #[cfg(not(windows))]
        {
            Self {}
        }
    }
}

impl Drop for AllegroUiStateGuard {
    fn drop(&mut self) {
        #[cfg(windows)]
        {
            use winreg::{
                enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE},
                RegKey,
            };
            let hkcu = RegKey::predef(HKEY_CURRENT_USER);
            for (full_path, vals) in &self.snapshots {
                if let Ok(sub_key) =
                    hkcu.open_subkey_with_flags(full_path, KEY_READ | KEY_SET_VALUE)
                {
                    for (name, orig_val) in vals {
                        let unchanged = sub_key
                            .get_raw_value(name)
                            .map(|cur| cur.vtype == orig_val.vtype && cur.bytes == orig_val.bytes)
                            .unwrap_or(false);
                        if !unchanged {
                            let _ = sub_key.set_raw_value(name, orig_val);
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lcsc::{client, fixer, parser_std};

    #[test]
    fn emits_assembly_polygons_as_allegro_shapes_not_lines() {
        let Ok(appdata) = std::env::var("APPDATA") else {
            return;
        };
        let bundle_path =
            Path::new(&appdata).join(r"com.boomflow.desktop\lcsc-cache\C2913202\bundle.json");
        let Ok(text) = fs::read_to_string(bundle_path) else {
            return;
        };
        let bundle: client::RawComponentBundle = serde_json::from_str(&text).unwrap();
        let mut ir = parser_std::parse_standard_component("C2913202", &bundle).unwrap();
        fixer::normalize_and_repair(&mut ir);

        let mut il = String::new();
        let active: Vec<&LcscComponentIr> = vec![&ir];
        let step_map = BTreeMap::new();
        il.push_str(&render_batch_skill(
            Path::new("C:/tmp/pcb"),
            None,
            Path::new("C:/tmp/work"),
            &[],
            &[],
            &[],
            &active,
            &step_map,
            false,
            true,
            Path::new("C:/tmp/work/receipt.txt"),
        ));

        let shape_count = il
            .matches("axlDBCreateShape(path t \"PACKAGE GEOMETRY/ASSEMBLY_TOP\")")
            .count();
        let asm_line_count = il
            .matches("axlDBCreatePath(path \"PACKAGE GEOMETRY/ASSEMBLY_TOP\")")
            .count();
        let silk_line_count = il
            .matches("axlDBCreatePath(path \"PACKAGE GEOMETRY/SILKSCREEN_TOP\")")
            .count();
        println!(
            "C2913202 ASSEMBLY_TOP: shapes={shape_count}, asm_lines={asm_line_count}, silk_lines={silk_line_count}"
        );
        assert!(
            shape_count >= 49,
            "Expected >= 49 pin assembly shapes, got {shape_count}"
        );
        assert_eq!(
            asm_line_count, silk_line_count,
            "SilkTop outer frame lines must be mirrored onto ASSEMBLY_TOP as Line"
        );
        assert!(silk_line_count > 0, "C2913202 should have silkscreen frame lines");
    }

    #[test]
    fn product_name_validation_rejects_encrypted_garbage() {
        assert!(is_valid_allegro_product_name("Allegro_performance"));
        assert!(is_valid_allegro_product_name("OrCAD_PCB_Designer"));
        assert!(!is_valid_allegro_product_name(""));
        assert!(!is_valid_allegro_product_name("Allegro with spaces"));
        assert!(!is_valid_allegro_product_name("enc\0binary"));
        assert!(!is_valid_allegro_product_name("123invalid"));
    }

    #[test]
    fn failure_note_explains_encrypted_and_multiversion_exit_codes() {
        let av = format_allegro_failure_note(Some(-1073741819), "QFSFileEngine", false);
        assert!(av.contains("加密环境兼容模式"));
        let av_enc = format_allegro_failure_note(Some(-1073741819), "QFSFileEngine", true);
        assert!(av_enc.contains("run_allegro_build.bat"));
        let dll = format_allegro_failure_note(Some(-1073741701), "", false);
        assert!(dll.contains("0xC000007B"));
    }

    #[test]
    fn polygon_pad_pastemask_matches_exact_copper_ssm_even_when_windowing_enabled() {
        let pad = PadIr {
            number: "1".to_string(),
            original_number: None,
            layer: PadLayer::Top,
            x_mm: 0.0,
            y_mm: 0.0,
            rotation_deg: 0.0,
            shape: PadShape::Polygon {
                points: vec![
                    [-4.73, 4.12],
                    [-4.73, -4.12],
                    [2.18, -4.12],
                    [2.18, -0.94],
                    [4.73, -0.94],
                    [4.73, 4.12],
                ],
            },
            width_mm: 9.46,
            height_mm: 8.24,
            drill: None,
            soldermask_expansion_mm: 0.05,
            pastemask_expansion_mm: 0.0,
            padstack_name: "smd_s_deadbeef".to_string(),
            shape_symbol_name: Some("ssm_deadbeef".to_string()),
            sm_shape_symbol_name: Some("ssm_deadbeef_sm".to_string()),
            pm_shape_symbol_name: Some("ssm_deadbeef_pm".to_string()),
            is_thermal_pad: false,
        };

        let mut il = String::new();
        emit_padstack_skill(&mut il, &pad, true);

        assert!(
            il.contains("?layer \"TOP\" ?type 'REGULAR ?figure \"ssm_deadbeef\""),
            "TOP layer should reference exact copper ssm:\n{il}"
        );
        assert!(
            il.contains("?layer \"SOLDERMASK_TOP\" ?type 'REGULAR ?figure \"ssm_deadbeef_sm\""),
            "SOLDERMASK_TOP should reference expanded _sm ssm:\n{il}"
        );
        assert!(
            il.contains("?layer \"PASTEMASK_TOP\" ?type 'REGULAR ?figure \"ssm_deadbeef\""),
            "PASTEMASK_TOP must reference exact 1:1 copper ssm, never scaled _pm:\n{il}"
        );
        assert!(
            !il.contains("ssm_deadbeef_pm"),
            "PASTEMASK_TOP must not reference scaled _pm shape:\n{il}"
        );

        // Convex chamfered QFN EP must omit padstack PASTEMASK_TOP when thermal_paste_windowing=true
        // (using clipped PACKAGE GEOMETRY/PASTEMASK_TOP windows) and restore exact 1:1 ssm when false.
        let chamfer_pad = PadIr {
            number: "EP".to_string(),
            original_number: None,
            layer: PadLayer::Top,
            x_mm: 0.0,
            y_mm: 0.0,
            rotation_deg: 0.0,
            shape: PadShape::Polygon {
                points: vec![
                    [-1.7, -2.5],
                    [2.5, -2.5],
                    [2.5, 2.5],
                    [-2.5, 2.5],
                    [-2.5, -1.7],
                ],
            },
            width_mm: 5.0,
            height_mm: 5.0,
            drill: None,
            soldermask_expansion_mm: 0.05,
            pastemask_expansion_mm: 0.0,
            padstack_name: "smd_s_cafe1234_ep".to_string(),
            shape_symbol_name: Some("ssm_cafe1234".to_string()),
            sm_shape_symbol_name: Some("ssm_cafe1234_sm".to_string()),
            pm_shape_symbol_name: None,
            is_thermal_pad: true,
        };

        let mut il_win = String::new();
        emit_padstack_skill(&mut il_win, &chamfer_pad, true);
        assert!(
            !il_win.contains("PASTEMASK_TOP"),
            "Convex thermal pad should move paste to segmented PACKAGE GEOMETRY windows when windowing=true:\n{il_win}"
        );

        let mut il_solid = String::new();
        emit_padstack_skill(&mut il_solid, &chamfer_pad, false);
        assert!(
            il_solid.contains("?layer \"PASTEMASK_TOP\" ?type 'REGULAR ?figure \"ssm_cafe1234\""),
            "Convex thermal pad should use exact 1:1 copper ssm when windowing=false:\n{il_solid}"
        );
    }
}
