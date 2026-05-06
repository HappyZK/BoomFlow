use std::{
    env, fs,
    path::{Path, PathBuf},
};

use regex::Regex;
use tauri::AppHandle;

use crate::{
    bridge,
    error::{CommandError, CommandResult},
    models::{AutoDetectPayload, InstallResult},
    settings, system,
};

fn normalize_path(input: impl Into<PathBuf>) -> String {
    let s = input.into().to_string_lossy().to_string();
    strip_extended_path_prefix(&s)
}

fn strip_extended_path_prefix(path: &str) -> String {
    if let Some(rest) = path.strip_prefix("\\\\?\\") {
        rest.to_string()
    } else {
        path.to_string()
    }
}

fn user_home_dir() -> String {
    env::var("USERPROFILE")
        .or_else(|_| env::var("HOME"))
        .unwrap_or_default()
}

fn to_pcbenv_ilinit_path(base_path: &str) -> String {
    if base_path.trim().is_empty() {
        return String::new();
    }
    let base = PathBuf::from(base_path);
    let pcbenv_dir = if base
        .file_name()
        .map(|value| value.to_string_lossy().eq_ignore_ascii_case("pcbenv"))
        .unwrap_or(false)
    {
        base
    } else {
        base.join("pcbenv")
    };
    normalize_path(pcbenv_dir.join("allegro.ilinit"))
}

fn add_pcbenv_ilinit_candidates(base_path: &str, target: &mut Vec<String>) {
    if base_path.trim().is_empty() {
        return;
    }
    let direct = to_pcbenv_ilinit_path(base_path);
    if !direct.is_empty() {
        target.push(direct);
    }

    let base = PathBuf::from(base_path);
    let file_name = base
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_default();
    let spb_regex = Regex::new(r"(?i)^SPB[_-]?\d+(?:\.\d+)?$").expect("valid regex");
    if spb_regex.is_match(&file_name) {
        if let Some(parent) = base.parent() {
            target.push(normalize_path(
                parent
                    .join("SPB_Data")
                    .join("pcbenv")
                    .join("allegro.ilinit"),
            ));
        }
    }
}

fn collect_likely_allegro_roots(allegro_exe_path: &str) -> Vec<String> {
    if allegro_exe_path.trim().is_empty() {
        return Vec::new();
    }

    let mut roots = Vec::new();
    let exe_path = PathBuf::from(allegro_exe_path);
    if let Some(exe_dir) = exe_path.parent() {
        roots.push(normalize_path(exe_dir));
        if let Some(parent) = exe_dir.parent() {
            roots.push(normalize_path(parent));
            if let Some(grand_parent) = parent.parent() {
                roots.push(normalize_path(grand_parent));
            }
        }
    }

    let spb_regex = Regex::new(r"(?i)^SPB[_-]?\d+(?:\.\d+)?$").expect("valid regex");
    for segment in exe_path.components() {
        let value = segment.as_os_str().to_string_lossy().to_string();
        if spb_regex.is_match(&value) {
            let mut upto = PathBuf::new();
            for item in exe_path.components() {
                upto.push(item.as_os_str());
                if item
                    .as_os_str()
                    .to_string_lossy()
                    .eq_ignore_ascii_case(&value)
                {
                    roots.push(normalize_path(&upto));
                    break;
                }
            }
            break;
        }
    }

    roots.sort();
    roots.dedup();
    roots
}

fn add_ilinit_candidates_from_root(root_path: &str, target: &mut Vec<String>) {
    if root_path.trim().is_empty() {
        return;
    }
    let root = PathBuf::from(root_path);
    let candidates: &[&[&str]] = &[
        &["share", "local", "pcb", "skill", "allegro.ilinit"],
        &["share", "pcb", "skill", "allegro.ilinit"],
        &["share", "local", "pcb", "text", "allegro.ilinit"],
        &["share", "pcb", "text", "allegro.ilinit"],
        &["share", "local", "pcb", "etc", "allegro.ilinit"],
        &["share", "pcb", "etc", "allegro.ilinit"],
        &["tools", "pcb", "skill", "allegro.ilinit"],
        &["tools", "pcb", "text", "allegro.ilinit"],
        &["tools", "pcb", "etc", "allegro.ilinit"],
        &["allegro.ilinit"],
    ];
    for relative in candidates {
        let mut candidate = root.clone();
        for part in *relative {
            candidate.push(part);
        }
        target.push(normalize_path(candidate));
    }
}

fn collect_allegro_ilinit_candidates(allegro_exe_path: &str) -> Vec<String> {
    let mut candidates = Vec::new();
    add_pcbenv_ilinit_candidates(&env::var("HOME").unwrap_or_default(), &mut candidates);
    add_pcbenv_ilinit_candidates(&env::var("CDSROOT").unwrap_or_default(), &mut candidates);
    add_pcbenv_ilinit_candidates(&env::var("CDSHOME").unwrap_or_default(), &mut candidates);

    for root in collect_likely_allegro_roots(allegro_exe_path) {
        add_pcbenv_ilinit_candidates(&root, &mut candidates);
        add_ilinit_candidates_from_root(&root, &mut candidates);
    }

    add_pcbenv_ilinit_candidates(&user_home_dir(), &mut candidates);
    candidates.sort();
    candidates.dedup();
    candidates
}

fn pick_offline_install_ilinit_path(candidates: &[String]) -> CommandResult<String> {
    if candidates.is_empty() {
        return Err(CommandError::new(
            "ILINIT_NOT_FOUND",
            "Cannot locate allegro.ilinit.",
            "Set a valid Allegro executable path first.",
        ));
    }

    if let Some(existing) = candidates.iter().find(|item| Path::new(item).is_file()) {
        return Ok(existing.clone());
    }

    let user = to_pcbenv_ilinit_path(&user_home_dir());
    if !user.is_empty() {
        return Ok(user);
    }

    if let Some(existing_parent) = candidates.iter().find(|item| {
        Path::new(item)
            .parent()
            .map(|parent| parent.is_dir())
            .unwrap_or(false)
    }) {
        return Ok(existing_parent.clone());
    }

    Ok(candidates[0].clone())
}

fn normalize_line_for_compare(line: &str) -> String {
    line.split_whitespace().collect::<String>().to_lowercase()
}

fn build_boomflow_load_line(boomflow_main_path: &str) -> String {
    let normalized = boomflow_main_path.replace('\\', "/").replace('"', "\\\"");
    format!("load(\"{}\")", normalized)
}

fn upsert_boomflow_ilinit(
    ilinit_path: &str,
    boomflow_main_path: &str,
) -> CommandResult<(String, String)> {
    if ilinit_path.trim().is_empty() {
        return Err(CommandError::new(
            "ILINIT_PATH_INVALID",
            "Target allegro.ilinit path is invalid.",
            String::new(),
        ));
    }

    let load_line = build_boomflow_load_line(boomflow_main_path);
    let normalized_target = normalize_line_for_compare(&load_line);
    let bridge_load_pattern =
        Regex::new(r"(?i)load\s*\([^)\r\n]*boomflow_bridge\.il[^)\r\n]*\)").expect("valid regex");
    let target_path = PathBuf::from(ilinit_path);
    let exists = target_path.is_file();
    let previous_text = if exists {
        fs::read_to_string(&target_path).map_err(|error| {
            CommandError::new(
                "ILINIT_READ_FAILED",
                "Cannot read allegro.ilinit.",
                format!("{}: {}", target_path.display(), error),
            )
        })?
    } else {
        String::new()
    };

    let source_text = previous_text.replace("\r\n", "\n");
    let lines = source_text.lines().collect::<Vec<_>>();
    let matched_lines = lines
        .iter()
        .filter(|line| bridge_load_pattern.is_match(line))
        .count();
    let exact_lines = lines
        .iter()
        .filter(|line| {
            bridge_load_pattern.is_match(line)
                && normalize_line_for_compare(line) == normalized_target
        })
        .count();
    if matched_lines == 1 && exact_lines == 1 {
        return Ok((
            "already_configured".to_string(),
            normalize_path(target_path),
        ));
    }

    let mut next_lines = lines
        .into_iter()
        .filter(|line| !bridge_load_pattern.is_match(line))
        .map(|line| line.to_string())
        .collect::<Vec<_>>();
    while next_lines
        .last()
        .map(|line| line.trim().is_empty())
        .unwrap_or(false)
    {
        next_lines.pop();
    }
    next_lines.push(load_line);
    let line_ending = if previous_text.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    let next_text = format!("{}{}", next_lines.join(line_ending), line_ending);

    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            CommandError::new(
                "ILINIT_WRITE_FAILED",
                "Cannot write allegro.ilinit.",
                format!("{}: {}", parent.display(), error),
            )
        })?;
    }
    fs::write(&target_path, next_text).map_err(|error| {
        CommandError::new(
            "ILINIT_WRITE_FAILED",
            "Cannot write allegro.ilinit.",
            format!("{}: {}", target_path.display(), error),
        )
    })?;

    let status = if matched_lines > 0 {
        "updated"
    } else if exists {
        "appended"
    } else {
        "created"
    };
    Ok((status.to_string(), normalize_path(target_path)))
}

fn collect_likely_capture_roots(capture_exe_path: &str) -> Vec<String> {
    if capture_exe_path.trim().is_empty() {
        return Vec::new();
    }
    let mut roots = Vec::new();
    let exe_path = PathBuf::from(capture_exe_path);
    if let Some(exe_dir) = exe_path.parent() {
        roots.push(normalize_path(exe_dir));
        if let Some(parent) = exe_dir.parent() {
            roots.push(normalize_path(parent));
            if let Some(grand_parent) = parent.parent() {
                roots.push(normalize_path(grand_parent));
            }
        }
    }
    roots.sort();
    roots.dedup();
    roots
}

fn add_capture_autoload_candidates_from_root(root_path: &str, target: &mut Vec<String>) {
    if root_path.trim().is_empty() {
        return;
    }

    let root = PathBuf::from(root_path);
    let mut base_dirs = Vec::new();
    if root.is_file()
        && root
            .file_name()
            .map(|value| value.to_string_lossy().eq_ignore_ascii_case("capture.exe"))
            .unwrap_or(false)
    {
        if let Some(exe_dir) = root.parent() {
            base_dirs.push(exe_dir.to_path_buf());
            if let Some(parent) = exe_dir.parent() {
                base_dirs.push(parent.to_path_buf());
            }
        }
    } else if root.is_dir() {
        base_dirs.push(root);
    }

    for base_dir in base_dirs {
        target.push(normalize_path(
            base_dir.join("tclscripts").join("capAutoLoad"),
        ));
        target.push(normalize_path(
            base_dir
                .join("tools")
                .join("capture")
                .join("tclscripts")
                .join("capAutoLoad"),
        ));
    }
}

fn collect_capture_autoload_candidates(capture_exe_path: &str) -> Vec<String> {
    let mut candidates = Vec::new();
    if !capture_exe_path.trim().is_empty() {
        add_capture_autoload_candidates_from_root(capture_exe_path, &mut candidates);
        if let Some(parent) = Path::new(capture_exe_path).parent() {
            add_capture_autoload_candidates_from_root(&normalize_path(parent), &mut candidates);
        }
    }
    for root in collect_likely_capture_roots(capture_exe_path) {
        add_capture_autoload_candidates_from_root(&root, &mut candidates);
    }
    add_capture_autoload_candidates_from_root(
        &env::var("CDSROOT").unwrap_or_default(),
        &mut candidates,
    );
    add_capture_autoload_candidates_from_root(
        &env::var("CDSHOME").unwrap_or_default(),
        &mut candidates,
    );
    for root in system::collect_common_cadence_roots() {
        add_capture_autoload_candidates_from_root(&root, &mut candidates);
    }
    for root in system::query_cadence_install_roots() {
        add_capture_autoload_candidates_from_root(&root, &mut candidates);
    }
    candidates.sort();
    candidates.dedup();
    candidates
}

fn pick_capture_autoload_dir(candidates: &[String]) -> CommandResult<String> {
    if candidates.is_empty() {
        return Err(CommandError::new(
            "CAPAUTOLOAD_NOT_FOUND",
            "Cannot locate capAutoLoad directory for OrCAD Capture.",
            "Set a valid Capture executable path first.",
        ));
    }
    if let Some(existing) = candidates.iter().find(|item| Path::new(item).is_dir()) {
        return Ok(existing.clone());
    }
    if let Some(with_existing_parent) = candidates.iter().find(|item| {
        Path::new(item)
            .parent()
            .map(|parent| parent.is_dir())
            .unwrap_or(false)
    }) {
        return Ok(with_existing_parent.clone());
    }
    Ok(candidates[0].clone())
}

fn build_capture_autoload_script(capture_bridge_path: &str) -> String {
    let normalized = capture_bridge_path.replace('\\', "/").replace('"', "\\\"");
    [
        "# Auto-generated by BoomFlow.",
        "# Loads capture_bridge.tcl on OrCAD Capture startup via capAutoLoad.",
        "if {![info exists ::BoomFlowCapture::started] || !$::BoomFlowCapture::started} {",
        &format!("  if {{[file exists \"{}\"]}} {{", normalized),
        &format!("    set rc [catch {{source \"{}\"}} err]", normalized),
        "    if {$rc != 0} {",
        "      puts \"BoomFlow Capture Bridge autoload failed: $err\"",
        "    }",
        "  }",
        "}",
    ]
    .join("\n")
}

fn upsert_capture_autoload_script(
    cap_auto_load_dir: &str,
    capture_bridge_path: &str,
) -> CommandResult<(String, String)> {
    if cap_auto_load_dir.trim().is_empty() {
        return Err(CommandError::new(
            "CAPAUTOLOAD_PATH_INVALID",
            "Target capAutoLoad path is invalid.",
            String::new(),
        ));
    }
    if !Path::new(capture_bridge_path).is_file() {
        return Err(CommandError::new(
            "CAPTURE_BRIDGE_SCRIPT_MISSING",
            "Missing capture_bridge.tcl.",
            capture_bridge_path.to_string(),
        ));
    }

    let target_path = PathBuf::from(cap_auto_load_dir).join("boomflow_autoload.tcl");
    let next_text = format!("{}\n", build_capture_autoload_script(capture_bridge_path));
    let exists = target_path.is_file();
    let previous_text = if exists {
        fs::read_to_string(&target_path).map_err(|error| {
            CommandError::new(
                "CAPAUTOLOAD_READ_FAILED",
                "Cannot read Capture autoload script.",
                format!("{}: {}", target_path.display(), error),
            )
        })?
    } else {
        String::new()
    };

    if previous_text.replace("\r\n", "\n").trim() == next_text.replace("\r\n", "\n").trim() {
        return Ok((
            "already_configured".to_string(),
            normalize_path(target_path),
        ));
    }

    if let Some(parent) = target_path.parent() {
        fs::create_dir_all(parent).map_err(|error| {
            CommandError::new(
                "CAPAUTOLOAD_WRITE_FAILED",
                "Cannot write Capture autoload script.",
                format!("{}: {}", parent.display(), error),
            )
        })?;
    }

    let line_ending = if previous_text.contains("\r\n") {
        "\r\n"
    } else {
        "\n"
    };
    fs::write(&target_path, next_text.replace('\n', line_ending)).map_err(|error| {
        CommandError::new(
            "CAPAUTOLOAD_WRITE_FAILED",
            "Cannot write Capture autoload script.",
            format!("{}: {}", target_path.display(), error),
        )
    })?;

    Ok((
        if exists { "updated" } else { "created" }.to_string(),
        normalize_path(target_path),
    ))
}

/// 检查 Allegro ilinit 是否已配置加载 boomflow_bridge.il
pub fn check_allegro_bridge_configured(
    allegro_exe_path: &str,
    _boomflow_main_path: &str,
) -> (bool, String) {
    let candidates = collect_allegro_ilinit_candidates(allegro_exe_path);
    let ilinit_path = match candidates.iter().find(|item| Path::new(item).is_file()) {
        Some(path) => path.clone(),
        None => return (false, "allegro.ilinit not found".to_string()),
    };

    let bridge_load_pattern =
        Regex::new(r"(?i)load\s*\([^)\r\n]*boomflow_bridge\.il[^)\r\n]*\)").expect("valid regex");

    let content = match fs::read_to_string(&ilinit_path) {
        Ok(text) => text,
        Err(_) => return (false, format!("Cannot read: {}", ilinit_path)),
    };

    let has_load = content.lines().any(|line| bridge_load_pattern.is_match(line));
    (
        has_load,
        if has_load {
            format!("Configured: {}", ilinit_path)
        } else {
            format!("Not configured: {}", ilinit_path)
        },
    )
}

/// 检查 Capture autoload 是否已配置
pub fn check_capture_bridge_configured(capture_exe_path: &str) -> (bool, String) {
    let candidates = collect_capture_autoload_candidates(capture_exe_path);
    let autoload_path = candidates
        .iter()
        .map(|dir| PathBuf::from(dir).join("boomflow_autoload.tcl"))
        .find(|path| path.is_file());

    match autoload_path {
        Some(path) => (true, format!("Configured: {}", path.display())),
        None => (false, "boomflow_autoload.tcl not found".to_string()),
    }
}

pub fn run_install(app: &AppHandle) -> CommandResult<InstallResult> {
    let boomflow_main_path = bridge::get_boomflow_main_path(app)?;
    if !Path::new(&boomflow_main_path).is_file() {
        return Err(CommandError::new(
            "SKILL_MAIN_MISSING",
            "Missing boomflow_bridge.il.",
            boomflow_main_path,
        ));
    }

    let capture_bridge_path = normalize_path(
        bridge::get_boomflow_root(app)?
            .join("Cadence")
            .join("capture")
            .join("capture_bridge.tcl"),
    );
    if !Path::new(&capture_bridge_path).is_file() {
        return Err(CommandError::new(
            "CAPTURE_BRIDGE_SCRIPT_MISSING",
            "Missing capture_bridge.tcl.",
            capture_bridge_path,
        ));
    }

    let current_settings = settings::read_settings(app);
    let allegro_detect = system::discover_allegro_executables(&AutoDetectPayload {
        preferred_path: Some(current_settings.allegro_exe.clone()),
        timeout_ms: Some(7000),
    });
    let capture_detect = system::discover_capture_executables(&AutoDetectPayload {
        preferred_path: Some(current_settings.capture_exe.clone()),
        timeout_ms: Some(7000),
    });

    let mut patch = crate::models::SettingsPatch::default();
    if current_settings.allegro_exe.trim().is_empty() && allegro_detect.found {
        patch.allegro_exe = Some(allegro_detect.path.clone());
    }
    if current_settings.capture_exe.trim().is_empty() && capture_detect.found {
        patch.capture_exe = Some(capture_detect.path.clone());
    }
    if patch.allegro_exe.is_some() || patch.capture_exe.is_some() {
        let _ = settings::save_settings(app, patch)?;
    }

    let settings_after_detect = settings::read_settings(app);
    let allegro_candidates = collect_allegro_ilinit_candidates(&settings_after_detect.allegro_exe);
    let ilinit_path = pick_offline_install_ilinit_path(&allegro_candidates)?;
    let (_allegro_status, final_ilinit_path) =
        upsert_boomflow_ilinit(&ilinit_path, &boomflow_main_path)?;

    let capture_candidates =
        collect_capture_autoload_candidates(&settings_after_detect.capture_exe);
    let capture_auto_load_dir = pick_capture_autoload_dir(&capture_candidates)?;
    let (_capture_status, capture_autoload_path) =
        upsert_capture_autoload_script(&capture_auto_load_dir, &capture_bridge_path)?;

    Ok(InstallResult {
        status: Some("completed".to_string()),
        ilinit_path: Some(final_ilinit_path),
        capture_autoload_path: Some(capture_autoload_path),
    })
}
