use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, OpenOptions},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::Command,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::error::{CommandError, CommandResult};

use super::{ir::LcscComponentIr, olb_xml};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct CaptureTclToolchain {
    pub cadence_root: PathBuf,
    pub tclsh_exe: PathBuf,
    pub db_dll: PathBuf,
    pub xsd_path: Option<PathBuf>,
}

#[derive(Debug, Clone)]
pub struct OlbBuildOutcome {
    pub olb_path: PathBuf,
    pub per_component_status: BTreeMap<String, String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PeArch {
    X86,
    X64,
}

fn detect_pe_arch(path: &Path) -> Option<PeArch> {
    let mut file = fs::File::open(path).ok()?;
    let mut dos = [0u8; 64];
    file.read_exact(&mut dos).ok()?;
    if &dos[0..2] != b"MZ" {
        return None;
    }
    let pe_offset = u32::from_le_bytes([dos[60], dos[61], dos[62], dos[63]]) as u64;
    file.seek(SeekFrom::Start(pe_offset)).ok()?;
    let mut pe_hdr = [0u8; 6];
    file.read_exact(&mut pe_hdr).ok()?;
    if &pe_hdr[0..4] != b"PE\0\0" {
        return None;
    }
    match u16::from_le_bytes([pe_hdr[4], pe_hdr[5]]) {
        0x8664 => Some(PeArch::X64),
        0x014c => Some(PeArch::X86),
        _ => None,
    }
}

fn pick_compatible_tcl_pair(
    tclsh_files: &[PathBuf],
    dll_files: &[PathBuf],
) -> Option<(PathBuf, PathBuf)> {
    let tclsh_with_arch: Vec<(&PathBuf, Option<PeArch>)> = tclsh_files
        .iter()
        .map(|p| (p, detect_pe_arch(p)))
        .collect();
    let dll_with_arch: Vec<(&PathBuf, Option<PeArch>)> =
        dll_files.iter().map(|p| (p, detect_pe_arch(p))).collect();

    // Pass 1: strict PE bitness match (x64+x64 for SPB 17.2+, x86+x86 for SPB 16.6)
    for (dll, dll_arch) in &dll_with_arch {
        let Some(da) = dll_arch else {
            continue;
        };
        if let Some((tclsh, _)) = tclsh_with_arch
            .iter()
            .find(|(_, ta)| ta.as_ref() == Some(da))
        {
            return Some(((*tclsh).clone(), (*dll).clone()));
        }
    }

    // Pass 2: fallback when PE headers are absent (e.g. non-PE stubs in unit tests),
    // still avoiding explicit bitness conflicts and preferring filename-consistent pairs.
    for (dll, dll_arch) in &dll_with_arch {
        let dll_is_64 = dll
            .file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.to_ascii_lowercase().contains("64"))
            .unwrap_or(false);
        if let Some((tclsh, _)) = tclsh_with_arch.iter().find(|(tclsh, ta)| {
            if let (Some(da), Some(ta)) = (dll_arch, ta) {
                if da != ta {
                    return false;
                }
            }
            let tcl_is_84 = tclsh
                .file_name()
                .and_then(|n| n.to_str())
                .map(|n| n.to_ascii_lowercase().contains("84"))
                .unwrap_or(false);
            !(dll_is_64 && tcl_is_84)
        }) {
            return Some(((*tclsh).clone(), (*dll).clone()));
        }
    }

    None
}

pub fn locate_capture_tcl_toolchain(cadence_root: &Path) -> Option<CaptureTclToolchain> {
    // Ordered to support both SPB 17.2+ (64-bit Tcl 8.6) and SPB 16.6 (32-bit Tcl 8.4).
    // Deliberately excludes ancient tclsh80.exe bundled in tools/tcltk/tcl/bin.
    let tclsh_candidates = [
        cadence_root.join("tools").join("bin").join("tclsh.exe"),
        cadence_root.join("tools").join("bin").join("tclsh86.exe"),
        cadence_root.join("tools").join("bin").join("tclsh84.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("8.4")
            .join("bin")
            .join("tclsh84.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("8.4")
            .join("bin")
            .join("tclsh.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("bin")
            .join("tclsh84.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("bin")
            .join("tclsh.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("tcl")
            .join("bin")
            .join("tclsh.exe"),
        cadence_root
            .join("tools")
            .join("tcltk")
            .join("tcl")
            .join("bin")
            .join("tclsh84.exe"),
        cadence_root.join("tcltk").join("bin").join("tclsh.exe"),
        cadence_root.join("tcltk").join("bin").join("tclsh84.exe"),
    ];
    let existing_tclsh: Vec<PathBuf> = tclsh_candidates
        .into_iter()
        .filter(|p| p.is_file())
        .collect();
    if existing_tclsh.is_empty() {
        return None;
    }

    let dll_candidates = [
        cadence_root
            .join("tools")
            .join("bin")
            .join("orDb_Dll_Tcl64.dll"),
        cadence_root
            .join("tools")
            .join("capture")
            .join("orDb_Dll_Tcl64.dll"),
        cadence_root
            .join("tools")
            .join("capture")
            .join("orDb_Dll_Tcl.dll"),
        cadence_root
            .join("tools")
            .join("bin")
            .join("orDb_Dll_Tcl.dll"),
    ];
    let existing_dlls: Vec<PathBuf> = dll_candidates
        .into_iter()
        .filter(|p| p.is_file())
        .collect();
    if existing_dlls.is_empty() {
        return None;
    }

    let (tclsh_exe, db_dll) = pick_compatible_tcl_pair(&existing_tclsh, &existing_dlls)?;

    let xsd_candidates = [
        cadence_root
            .join("tools")
            .join("capture")
            .join("tclscripts")
            .join("capDB")
            .join("olb.xsd"),
        cadence_root.join("tools").join("capture").join("olb.xsd"),
    ];
    let xsd_path = xsd_candidates.into_iter().find(|p| p.is_file());

    Some(CaptureTclToolchain {
        cadence_root: cadence_root.to_path_buf(),
        tclsh_exe,
        db_dll,
        xsd_path,
    })
}

pub fn build_or_append_olb(
    toolchain: &CaptureTclToolchain,
    target_olb: &Path,
    components: &[LcscComponentIr],
    append_mode: bool,
    duplicate_policy: &str,
    work_dir: &Path,
) -> CommandResult<OlbBuildOutcome> {
    if let Some(parent) = target_olb.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            CommandError::new(
                "OLB_DIR_CREATE_FAILED",
                "Failed to create target OLB directory.",
                e.to_string(),
            )
        })?;
    }
    fs::create_dir_all(work_dir).map_err(|e| {
        CommandError::new(
            "OLB_WORK_DIR_FAILED",
            "Failed to create OLB temp directory.",
            e.to_string(),
        )
    })?;

    let mut per_component_status: BTreeMap<String, String> = BTreeMap::new();
    let mut warnings: Vec<String> = Vec::new();
    // Whenever target_olb already exists and is non-empty (even in "new" mode when
    // exporting multiple batches to the same library name), open it for append/merge
    // instead of deleting and replacing previously exported symbols.
    let _ = append_mode;
    let is_existing_append = should_append_existing_olb(target_olb);

    // Stage into an ASCII temp .olb inside work_dir when possible so:
    // 1) non-ASCII / Chinese target paths never trip Cadence ORDBDLL-1005, and
    // 2) target_olb is never touched until XMATIC_XML2OLB and DboSession verification succeed.
    let use_staging = is_tcl_safe_ascii_path(work_dir);
    let working_olb: PathBuf = if use_staging {
        let staged = work_dir.join("working.olb");
        let _ = fs::remove_file(&staged);
        if is_existing_append {
            fs::copy(target_olb, &staged).map_err(|e| {
                CommandError::new(
                    "OLB_STAGE_FAILED",
                    "准备已有 .olb 临时副本失败，已中止以避免影响原库。",
                    format!("{}: {}", target_olb.display(), e),
                )
            })?;
        }
        staged
    } else {
        target_olb.to_path_buf()
    };

    let mut existing_names: BTreeSet<String> = BTreeSet::new();
    let mut existing_list_verified = false;
    if is_existing_append {
        match list_existing_olb_packages(toolchain, &working_olb, work_dir) {
            Ok(names) => {
                existing_names = names;
                existing_list_verified = true;
            }
            Err(err) => {
                warnings.push(format!(
                    "读取已有 .olb 器件列表失败，将直接尝试合并: {}",
                    err.detail
                ));
            }
        }
    }

    let mut to_emit: Vec<&LcscComponentIr> = Vec::new();
    let mut seen_in_batch: BTreeSet<String> = BTreeSet::new();
    let overwrite = duplicate_policy.eq_ignore_ascii_case("overwrite");

    for comp in components {
        let key = comp.symbol_name.to_uppercase();
        if seen_in_batch.contains(&key) {
            per_component_status.insert(comp.lcsc_code.clone(), "skipped_duplicate".to_string());
            continue;
        }
        if is_existing_append && existing_names.contains(&key) && !overwrite {
            per_component_status.insert(comp.lcsc_code.clone(), "skipped_exists".to_string());
            continue;
        }
        seen_in_batch.insert(key);
        to_emit.push(comp);
    }

    if to_emit.is_empty() {
        return Ok(OlbBuildOutcome {
            olb_path: target_olb.to_path_buf(),
            per_component_status,
            warnings,
        });
    }

    // Pre-flight check only when we actually need to mutate target_olb
    if target_olb.is_file() {
        ensure_olb_writable(target_olb)?;
        if !is_existing_append {
            // Remove empty/0-byte leftover file cleanly before fresh creation
            let _ = fs::remove_file(target_olb);
        }
    }

    let xsd_str = toolchain
        .xsd_path
        .as_ref()
        .map(|p| to_tcl_path(p))
        .unwrap_or_default();
    let xml_content = olb_xml::generate_olb_xml(&to_tcl_path(&working_olb), &xsd_str, &to_emit);
    let xml_path = work_dir.join("boomflow_symbols.xml");
    fs::write(&xml_path, xml_content).map_err(|e| {
        CommandError::new(
            "OLB_XML_WRITE_FAILED",
            "Failed to write intermediate OrCAD XML.",
            e.to_string(),
        )
    })?;

    // When mutating target_olb directly (non-ASCII work_dir fallback), create rollback
    // backup before invoking XMATIC_XML2OLB.
    let direct_backup_path = if !use_staging && is_existing_append {
        Some(create_olb_backups(target_olb, work_dir)?)
    } else {
        None
    };

    let log_path = work_dir.join("xml2olb.log");
    let script_path = work_dir.join("build_olb.tcl");
    // Empirical SPB 17.2 behavior: flag=0 creates a new library (or numbered copy if file exists);
    // flag=1 opens an existing .olb for append/update. Duplicates were already filtered above when policy=="skip".
    let append_flag = if is_existing_append { 1 } else { 0 };

    let script = format!(
        "set rc [catch {{load \"{dll}\" DboTclWriteBasic}} loadErr]\n\
         if {{$rc != 0}} {{ puts stderr \"LOAD_ERR: $loadErr\"; exit 2 }}\n\
         if {{[llength [info commands XMATIC_XML2OLB]] == 0}} {{ puts stderr \"XML2OLB_UNAVAILABLE\"; exit 5 }}\n\
         set xrc [catch {{XMATIC_XML2OLB \"{xml}\" \"{olb}\" {ow} \"{log}\" \"\"}} xres]\n\
         if {{$xrc != 0 && [regexp -nocase {{(no matching function|wrong # args|overload)}} $xres]}} {{\n\
             set xrc [catch {{XMATIC_XML2OLB \"{xml}\" \"{olb}\" {ow} \"{log}\"}} xres]\n\
         }}\n\
         if {{$xrc != 0 && [regexp -nocase {{(no matching function|wrong # args|overload)}} $xres]}} {{\n\
             set xrc [catch {{XMATIC_XML2OLB \"{xml}\" \"{olb}\" {ow}}} xres]\n\
         }}\n\
         if {{$xrc != 0 && {ow} == 0 && [regexp -nocase {{(no matching function|wrong # args|overload)}} $xres]}} {{\n\
             set xrc [catch {{XMATIC_XML2OLB \"{xml}\" \"{olb}\"}} xres]\n\
         }}\n\
         puts \"XMATIC_RC=$xrc RES=$xres\"\n\
         if {{$xrc != 0}} {{ puts stderr \"XML2OLB_ERR: $xres\"; exit 3 }}\n\
         set dboFailed 0\n\
         if {{$xres ne \"\" && $xres ne \"NULL\"}} {{\n\
             if {{[catch {{set dboFailed [$xres Failed]}}] != 0}} {{\n\
                 set dboFailed 0\n\
             }}\n\
         }}\n\
         if {{$dboFailed == 1}} {{ puts stderr \"XML2OLB_DBO_FAILED: $xres\"; exit 4 }}\n\
         exit 0\n",
        dll = to_tcl_path(&toolchain.db_dll),
        xml = to_tcl_path(&xml_path),
        olb = to_tcl_path(&working_olb),
        ow = append_flag,
        log = to_tcl_path(&log_path),
    );
    fs::write(&script_path, script).map_err(|e| {
        CommandError::new(
            "OLB_TCL_WRITE_FAILED",
            "Failed to write OrCAD Tcl build script.",
            e.to_string(),
        )
    })?;

    let output = run_cadence_tclsh(toolchain, &script_path)?;
    let log_text = fs::read_to_string(&log_path).unwrap_or_default();
    let stdout_text = String::from_utf8_lossy(&output.stdout);
    let stderr_text = String::from_utf8_lossy(&output.stderr);
    let has_xml_parse_error = stdout_text.contains("ERROR(SPSMI-")
        || stderr_text.contains("ERROR(SPSMI-")
        || log_text.contains("ERROR(SPSMI-");

    if !output.status.success() || !working_olb.is_file() || has_xml_parse_error {
        rollback_olb_backup(direct_backup_path.as_deref(), target_olb);
        return Err(CommandError::new(
            "OLB_XML2OLB_FAILED",
            "Failed to compile OrCAD .olb library via XMATIC_XML2OLB.",
            format!(
                "exit={:?}; stdout={}; stderr={}; log={}",
                output.status.code(),
                stdout_text.trim(),
                stderr_text.trim(),
                log_text.trim()
            ),
        ));
    }

    // Post-append integrity check via DboSession: verify existing & newly appended packages are readable
    if is_existing_append {
        match list_existing_olb_packages(toolchain, &working_olb, work_dir) {
            Ok(after_names) => {
                let lost_existing: Vec<String> = if existing_list_verified {
                    existing_names
                        .iter()
                        .filter(|n| !after_names.contains(*n))
                        .cloned()
                        .collect()
                } else {
                    Vec::new()
                };
                if !lost_existing.is_empty() {
                    rollback_olb_backup(direct_backup_path.as_deref(), target_olb);
                    return Err(CommandError::new(
                        "OLB_APPEND_VERIFY_FAILED",
                        "追加后校验发现原库器件缺失，已自动回滚恢复原 .olb 文件。",
                        format!("Missing packages after append: {}", lost_existing.join(", ")),
                    ));
                }
                let missing_new: Vec<String> = to_emit
                    .iter()
                    .map(|c| c.symbol_name.to_uppercase())
                    .filter(|n| !after_names.contains(n))
                    .collect();
                if !missing_new.is_empty() {
                    warnings.push(format!(
                        "追加后未在目标 .olb 中检测到以下新器件（请检查 xml2olb.log）: {}",
                        missing_new.join(", ")
                    ));
                }
            }
            Err(verify_err) => {
                rollback_olb_backup(direct_backup_path.as_deref(), target_olb);
                return Err(CommandError::new(
                    "OLB_APPEND_VERIFY_FAILED",
                    "追加后的 .olb 无法通过 DboSession 校验，已自动回滚恢复原 .olb 文件。",
                    verify_err.detail,
                ));
            }
        }
    }

    // Commit verified staged .olb back to target_olb
    if use_staging {
        let commit_backup = if is_existing_append {
            Some(create_olb_backups(target_olb, work_dir)?)
        } else {
            None
        };
        if let Err(err) = fs::copy(&working_olb, target_olb) {
            rollback_olb_backup(commit_backup.as_deref(), target_olb);
            return Err(CommandError::new(
                "OLB_WRITE_FAILED",
                "写入目标 .olb 文件失败，已保持原库不变。",
                format!("{}: {}", target_olb.display(), err),
            ));
        }
    }

    if log_text.contains("ERROR") || log_text.contains("Error") {
        warnings.push(format!(
            "XMATIC_XML2OLB 日志包含提示，请检查生成结果: {}",
            log_text.lines().take(5).collect::<Vec<_>>().join(" | ")
        ));
    }

    for comp in to_emit {
        per_component_status.insert(
            comp.lcsc_code.clone(),
            if is_existing_append {
                "appended".to_string()
            } else {
                "created".to_string()
            },
        );
    }

    Ok(OlbBuildOutcome {
        olb_path: target_olb.to_path_buf(),
        per_component_status,
        warnings,
    })
}

fn create_olb_backups(target_olb: &Path, work_dir: &Path) -> CommandResult<PathBuf> {
    let rollback_bak = work_dir.join("rollback.olb.bak");
    fs::copy(target_olb, &rollback_bak).map_err(|e| {
        CommandError::new(
            "OLB_BACKUP_FAILED",
            "追加前备份已有 .olb 失败，已中止以避免破坏原库。",
            e.to_string(),
        )
    })?;
    let latest_bak = target_olb.with_extension("olb.bak");
    let _ = fs::copy(target_olb, &latest_bak);
    Ok(rollback_bak)
}

fn should_append_existing_olb(target_olb: &Path) -> bool {
    target_olb.is_file()
        && fs::metadata(target_olb)
            .map(|m| m.len() > 0)
            .unwrap_or(false)
}

fn is_tcl_safe_ascii_path(path: &Path) -> bool {
    let s = to_tcl_path(path);
    !s.is_empty()
        && s.is_ascii()
        && !s.bytes()
            .any(|b| matches!(b, b'"' | b'$' | b'[' | b']' | b';' | b'\r' | b'\n'))
}

fn ensure_olb_writable(target_olb: &Path) -> CommandResult<()> {
    match OpenOptions::new().read(true).write(true).open(target_olb) {
        Ok(_) => Ok(()),
        Err(err) => {
            let is_locked = err.raw_os_error() == Some(32) || err.raw_os_error() == Some(33);
            if is_locked {
                Err(CommandError::new(
                    "OLB_FILE_LOCKED",
                    "目标 .olb 文件正被 OrCAD Capture 占用，请先在 Capture 中关闭该库或更换库名称。",
                    format!("{}: {}", target_olb.display(), err),
                ))
            } else {
                Err(CommandError::new(
                    "OLB_NOT_WRITABLE",
                    "目标 .olb 文件不可写，请检查文件权限或只读属性。",
                    format!("{}: {}", target_olb.display(), err),
                ))
            }
        }
    }
}

fn rollback_olb_backup(backup_path: Option<&Path>, target_olb: &Path) {
    if let Some(bak) = backup_path {
        if bak.is_file() {
            let _ = fs::copy(bak, target_olb);
        }
    }
}

pub(crate) fn list_existing_olb_packages(
    toolchain: &CaptureTclToolchain,
    target_olb: &Path,
    work_dir: &Path,
) -> CommandResult<BTreeSet<String>> {
    fs::create_dir_all(work_dir).map_err(|e| {
        CommandError::new(
            "OLB_LIST_SCRIPT_FAILED",
            "Failed to create OLB inspection work directory.",
            e.to_string(),
        )
    })?;
    let script_path = work_dir.join("list_olb_pkgs.tcl");
    let script = format!(
        "load \"{dll}\" DboTclWriteBasic\n\
         set lSession [DboTclHelper_sCreateSession]\n\
         set lLibName [DboTclHelper_sMakeCString \"{olb}\"]\n\
         set lStatus [DboState]\n\
         set lLib [$lSession GetLib $lLibName $lStatus]\n\
         if {{$lLib == \"NULL\" || $lLib == \"\"}} {{ puts stderr \"OPEN_LIB_FAILED\"; exit 2 }}\n\
         set iter [$lLib NewPackageNamesIter $lStatus]\n\
         set pName [DboTclHelper_sMakeCString]\n\
         set lStatus [$iter NextName $pName]\n\
         while {{[$lStatus Failed] != 1}} {{\n\
             puts \"PKG:[DboTclHelper_sGetConstCharPtr $pName]\"\n\
             set lStatus [$iter NextName $pName]\n\
         }}\n\
         delete_DboLibPackageNamesIter $iter\n\
         $lSession RemoveLib $lLib\n\
         DboTclHelper_sDeleteSession $lSession\n\
         exit 0\n",
        dll = to_tcl_path(&toolchain.db_dll),
        olb = to_tcl_path(target_olb),
    );
    fs::write(&script_path, script).map_err(|e| {
        CommandError::new(
            "OLB_LIST_SCRIPT_FAILED",
            "Failed to write OLB inspection script.",
            e.to_string(),
        )
    })?;

    let output = run_cadence_tclsh(toolchain, &script_path)?;
    if !output.status.success() {
        return Err(CommandError::new(
            "OLB_LIST_FAILED",
            "Failed to read existing OLB packages.",
            String::from_utf8_lossy(&output.stderr).trim().to_string(),
        ));
    }

    let mut names = BTreeSet::new();
    let stdout = String::from_utf8_lossy(&output.stdout);
    for line in stdout.lines() {
        if let Some(pkg) = line.strip_prefix("PKG:") {
            let trimmed = pkg.trim();
            if !trimmed.is_empty() {
                names.insert(trimmed.to_uppercase());
            }
        }
    }
    Ok(names)
}

fn run_cadence_tclsh(
    toolchain: &CaptureTclToolchain,
    script_path: &Path,
) -> CommandResult<std::process::Output> {
    let mut cmd = Command::new(&toolchain.tclsh_exe);
    cmd.arg(script_path);
    crate::system::apply_cadence_process_env(&mut cmd, &toolchain.cadence_root);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    cmd.output().map_err(|e| {
        CommandError::new(
            "OLB_TCLSH_EXEC_FAILED",
            "Failed to execute Cadence tclsh.",
            format!("{}: {}", toolchain.tclsh_exe.display(), e),
        )
    })
}

fn to_tcl_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lcsc::ir::{
        FootprintDimensions, FootprintIr, SymbolGraphic, SymbolIr, SymbolPinIr, SymbolUnitIr,
    };
    use std::time::{SystemTime, UNIX_EPOCH};

    fn sample_symbol_component(code: &str, name: &str) -> LcscComponentIr {
        LcscComponentIr {
            lcsc_code: code.to_string(),
            mpn: name.to_string(),
            manufacturer: "TestVendor".to_string(),
            description: format!("Sample {name}"),
            package_raw: "QFP-48".to_string(),
            footprint_name: "QFP-48".to_string(),
            symbol_name: name.to_string(),
            refdes_prefix: "U".to_string(),
            thumb_url: String::new(),
            product_image_url: String::new(),
            datasheet_url: String::new(),
            product_url: String::new(),
            price: None,
            stock: None,
            symbol: SymbolIr {
                is_heterogeneous: false,
                units: vec![SymbolUnitIr {
                    unit_index: 0,
                    unit_label: "A".to_string(),
                    bbox_mil10: [0, 0, 100, 100],
                    graphics: vec![SymbolGraphic::Rect {
                        x1: 0,
                        y1: 0,
                        x2: 100,
                        y2: 100,
                        filled: false,
                    }],
                    pins: vec![SymbolPinIr {
                        number: "1".to_string(),
                        name: "VDD".to_string(),
                        original_number: None,
                        hot_x: -20,
                        hot_y: 10,
                        start_x: 0,
                        start_y: 10,
                        side: "left".to_string(),
                        electrical_type: 7,
                        visible: true,
                        name_visible: true,
                        number_visible: true,
                        is_clock: false,
                        is_inverted: false,
                    }],
                }],
            },
            footprint: FootprintIr {
                origin_x_mm: 0.0,
                origin_y_mm: 0.0,
                pads: vec![],
                holes: vec![],
                graphics: vec![],
                dimensions: FootprintDimensions::default(),
            },
            step_model: None,
            repairs: vec![],
            source_attribution: String::new(),
        }
    }

    fn fake_pe_bytes(machine: u16) -> Vec<u8> {
        let mut buf = vec![0u8; 0x88];
        buf[0] = b'M';
        buf[1] = b'Z';
        buf[60..64].copy_from_slice(&0x80u32.to_le_bytes());
        buf[0x80..0x84].copy_from_slice(b"PE\0\0");
        buf[0x84..0x86].copy_from_slice(&machine.to_le_bytes());
        buf
    }

    #[test]
    fn locates_spb_166_tcl84_toolchain_with_32bit_dll() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("boomflow-olb166-test-{stamp}"));
        let tclsh84 = root
            .join("tools")
            .join("tcltk")
            .join("8.4")
            .join("bin")
            .join("tclsh84.exe");
        let db_dll = root.join("tools").join("capture").join("orDb_Dll_Tcl.dll");
        let xsd = root
            .join("tools")
            .join("capture")
            .join("tclscripts")
            .join("capDB")
            .join("olb.xsd");

        fs::create_dir_all(tclsh84.parent().unwrap()).unwrap();
        fs::create_dir_all(db_dll.parent().unwrap()).unwrap();
        fs::create_dir_all(xsd.parent().unwrap()).unwrap();
        fs::write(&tclsh84, fake_pe_bytes(0x014c)).unwrap();
        fs::write(&db_dll, fake_pe_bytes(0x014c)).unwrap();
        fs::write(&xsd, b"<schema/>").unwrap();

        let tc = locate_capture_tcl_toolchain(&root).expect("should locate SPB 16.6 toolchain");
        assert_eq!(tc.tclsh_exe, tclsh84);
        assert_eq!(tc.db_dll, db_dll);
        assert_eq!(tc.xsd_path, Some(xsd));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn matches_pe_bitness_when_mixed_tclsh_binaries_exist() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("boomflow-olb-arch-test-{stamp}"));
        let tclsh64 = root.join("tools").join("bin").join("tclsh.exe");
        let tclsh32 = root
            .join("tools")
            .join("tcltk")
            .join("8.4")
            .join("bin")
            .join("tclsh84.exe");
        let dll32 = root.join("tools").join("capture").join("orDb_Dll_Tcl.dll");

        fs::create_dir_all(tclsh64.parent().unwrap()).unwrap();
        fs::create_dir_all(tclsh32.parent().unwrap()).unwrap();
        fs::create_dir_all(dll32.parent().unwrap()).unwrap();
        fs::write(&tclsh64, fake_pe_bytes(0x8664)).unwrap();
        fs::write(&tclsh32, fake_pe_bytes(0x014c)).unwrap();
        fs::write(&dll32, fake_pe_bytes(0x014c)).unwrap();

        let tc = locate_capture_tcl_toolchain(&root).expect("should pair x86 tclsh84 with x86 dll");
        assert_eq!(tc.tclsh_exe, tclsh32);
        assert_eq!(tc.db_dll, dll32);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn detects_existing_nonempty_olb_for_append() {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("boomflow-olb-exists-{stamp}"));
        fs::create_dir_all(&root).unwrap();

        let missing = root.join("missing.olb");
        assert!(!should_append_existing_olb(&missing));

        let empty = root.join("empty.olb");
        fs::write(&empty, b"").unwrap();
        assert!(!should_append_existing_olb(&empty));

        let populated = root.join("populated.olb");
        fs::write(&populated, b"OLB_DATA").unwrap();
        assert!(should_append_existing_olb(&populated));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn tcl_safe_ascii_path_rejects_non_ascii_and_metachars() {
        assert!(is_tcl_safe_ascii_path(Path::new(r"C:\Temp\boomflow_olb\working.olb")));
        assert!(!is_tcl_safe_ascii_path(Path::new(r"D:\封装库\JLC.olb")));
        assert!(!is_tcl_safe_ascii_path(Path::new(r"C:\Temp\a[1]\test.olb")));
        assert!(!is_tcl_safe_ascii_path(Path::new(r"C:\Temp\$HOME\test.olb")));
    }

    #[test]
    #[ignore = "Requires local Cadence SPB 17.2"]
    fn appends_sequential_new_mode_exports_into_same_olb_on_spb_172() {
        let cadence_root = Path::new(r"D:\Cadence\SPB_17.2");
        let tc = locate_capture_tcl_toolchain(cadence_root).expect("SPB 17.2 Tcl toolchain");

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let root = std::env::temp_dir().join(format!("boomflow-olb-seq-{stamp}"));
        let target_olb = root.join("Cadence").join("JLC-LIB-TEST.olb");

        let stm32 = sample_symbol_component("C8734", "STM32F103C8T6");
        let esp32 = sample_symbol_component("C2913196", "ESP32-S3-WROOM-1");
        let ams1117 = sample_symbol_component("C6186", "AMS1117-3.3");

        // Run 1 ("new" mode): export STM32
        let res1 = build_or_append_olb(
            &tc,
            &target_olb,
            &[stm32.clone()],
            false,
            "skip",
            &root.join("work1"),
        )
        .expect("run 1 create");
        assert_eq!(res1.per_component_status.get("C8734").map(String::as_str), Some("created"));

        // Run 2 (still "new" mode, same target .olb): export ESP32 -> must append, not replace STM32!
        let res2 = build_or_append_olb(
            &tc,
            &target_olb,
            &[esp32.clone()],
            false,
            "skip",
            &root.join("work2"),
        )
        .expect("run 2 append");
        assert_eq!(res2.per_component_status.get("C2913196").map(String::as_str), Some("appended"));
        assert!(target_olb.with_extension("olb.bak").is_file(), ".olb.bak should exist");

        let pkgs_after_2 = list_existing_olb_packages(&tc, &target_olb, &root.join("verify2"))
            .expect("list packages after run 2");
        assert!(pkgs_after_2.contains("STM32F103C8T6"), "STM32 must remain: {:?}", pkgs_after_2);
        assert!(pkgs_after_2.contains("ESP32-S3-WROOM-1"), "ESP32 must be added: {:?}", pkgs_after_2);

        // Run 3 (skip duplicate STM32, add AMS1117)
        let res3 = build_or_append_olb(
            &tc,
            &target_olb,
            &[stm32.clone(), ams1117.clone()],
            false,
            "skip",
            &root.join("work3"),
        )
        .expect("run 3 skip + append");
        assert_eq!(res3.per_component_status.get("C8734").map(String::as_str), Some("skipped_exists"));
        assert_eq!(res3.per_component_status.get("C6186").map(String::as_str), Some("appended"));

        // Run 4 (overwrite STM32 while keeping ESP32 & AMS1117)
        let res4 = build_or_append_olb(
            &tc,
            &target_olb,
            &[stm32.clone()],
            false,
            "overwrite",
            &root.join("work4"),
        )
        .expect("run 4 overwrite single symbol");
        assert_eq!(res4.per_component_status.get("C8734").map(String::as_str), Some("appended"));

        let pkgs_after_4 = list_existing_olb_packages(&tc, &target_olb, &root.join("verify4"))
            .expect("list packages after run 4");
        assert_eq!(
            pkgs_after_4,
            BTreeSet::from([
                "AMS1117-3.3".to_string(),
                "ESP32-S3-WROOM-1".to_string(),
                "STM32F103C8T6".to_string(),
            ])
        );

        // Run 5 (Chinese target directory path): STM32 then ESP32
        let cn_olb = root.join("原理图封装库").join("立创库.olb");
        build_or_append_olb(&tc, &cn_olb, &[stm32], false, "skip", &root.join("work5a"))
            .expect("cn run 1");
        build_or_append_olb(&tc, &cn_olb, &[esp32], false, "skip", &root.join("work5b"))
            .expect("cn run 2");
        let staged_verify = root.join("verify_cn.olb");
        fs::copy(&cn_olb, &staged_verify).unwrap();
        let cn_pkgs = list_existing_olb_packages(&tc, &staged_verify, &root.join("work5_verify"))
            .expect("verify cn olb");
        assert_eq!(
            cn_pkgs,
            BTreeSet::from(["ESP32-S3-WROOM-1".to_string(), "STM32F103C8T6".to_string()])
        );

        let _ = fs::remove_dir_all(&root);
    }
}
