use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

use regex::Regex;
use winreg::{
    enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ},
    RegKey,
};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

use crate::models::{AutoDetectPayload, AutoDetectResult, CadenceInstallation};

const DEFAULT_TIMEOUT_MS: u64 = 9000;
const PROCESS_CACHE_TTL_MS: Duration = Duration::from_secs(3);
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Default)]
struct ProcessCache {
    image_name: String,
    value: bool,
    expires_at: Option<Instant>,
}

static ALLEGRO_PROCESS_CACHE: LazyLock<Mutex<ProcessCache>> =
    LazyLock::new(|| Mutex::new(ProcessCache::default()));
static CAPTURE_PROCESS_CACHE: LazyLock<Mutex<ProcessCache>> =
    LazyLock::new(|| Mutex::new(ProcessCache::default()));

pub fn normalize_windows_path(input: impl AsRef<str>) -> String {
    let value = input.as_ref().trim();
    if value.is_empty() {
        return String::new();
    }
    PathBuf::from(value).to_string_lossy().to_string()
}

pub fn is_existing_file(path: &str) -> bool {
    Path::new(path).is_file()
}

pub fn is_existing_directory(path: &str) -> bool {
    Path::new(path).is_dir()
}

fn try_read_directory_names(base_dir: &str) -> Vec<String> {
    fs::read_dir(base_dir)
        .ok()
        .into_iter()
        .flat_map(|entries| entries.flatten())
        .filter_map(|entry| {
            entry
                .file_type()
                .ok()
                .filter(|file_type| file_type.is_dir())
                .map(|_| entry.file_name().to_string_lossy().to_string())
        })
        .collect()
}

fn version_score_from_path(target_path: &str) -> i32 {
    let regex = Regex::new(r"(?i)SPB[_-]?(\d+)(?:\.(\d+))?").expect("valid regex");
    let Some(captures) = regex.captures(target_path) else {
        return 0;
    };
    let major = captures
        .get(1)
        .and_then(|item| item.as_str().parse::<i32>().ok())
        .unwrap_or(0);
    let minor = captures
        .get(2)
        .and_then(|item| item.as_str().parse::<i32>().ok())
        .unwrap_or(0);
    major * 100 + minor
}

pub fn cadence_version_from_path(target_path: &str) -> String {
    let normalized = target_path.replace('\\', "/");
    for part in normalized.split('/') {
        if version_score_from_path(part) > 0 {
            return part.to_string();
        }
    }
    String::new()
}

pub fn cadence_install_root_from_path(target_path: &str) -> Option<String> {
    let normalized = normalize_windows_path(target_path);
    if normalized.is_empty() {
        return None;
    }

    let mut root = PathBuf::new();
    for component in Path::new(&normalized).components() {
        root.push(component.as_os_str());
        if version_score_from_path(&component.as_os_str().to_string_lossy()) > 0 {
            let value = normalize_windows_path(root.to_string_lossy());
            return is_existing_directory(&value).then_some(value);
        }
    }
    None
}

pub fn discover_cadence_version() -> String {
    discover_cadence_installations()
        .into_iter()
        .map(|installation| installation.version)
        .max_by(|left, right| {
            version_score_from_path(left)
                .cmp(&version_score_from_path(right))
                .then_with(|| left.cmp(right))
        })
        .unwrap_or_default()
}

pub fn discover_cadence_installations() -> Vec<CadenceInstallation> {
    discover_cadence_installations_from_paths(&[])
}

pub fn discover_cadence_installations_from_paths(paths: &[String]) -> Vec<CadenceInstallation> {
    let mut roots = BTreeSet::new();

    for path in paths {
        collect_cadence_installation_roots_from_path(path, &mut roots);
    }
    for root in collect_common_cadence_roots()
        .into_iter()
        .chain(query_cadence_install_roots())
    {
        collect_cadence_installation_roots_from_path(&root, &mut roots);
    }

    let mut installations = roots
        .into_iter()
        .filter_map(|root| build_cadence_installation(&root))
        .collect::<Vec<_>>();
    installations.sort_by(|left, right| {
        version_score_from_path(&right.version)
            .cmp(&version_score_from_path(&left.version))
            .then_with(|| left.root.cmp(&right.root))
    });
    installations
}

fn collect_cadence_installation_roots_from_path(path: &str, target: &mut BTreeSet<String>) {
    let normalized = normalize_windows_path(path);
    if normalized.is_empty() {
        return;
    }

    if let Some(root) = cadence_install_root_from_path(&normalized) {
        target.insert(root);
    }

    let root = Path::new(&normalized);
    let scan_dir = if root.is_file() {
        root.parent()
    } else {
        Some(root)
    };
    let Some(scan_dir) = scan_dir.filter(|value| value.is_dir()) else {
        return;
    };

    let Ok(entries) = fs::read_dir(scan_dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if version_score_from_path(&name) > 0 {
            let child = normalize_windows_path(entry.path().to_string_lossy());
            if is_existing_directory(&child) {
                target.insert(child);
            }
        }
    }
}

fn first_existing_relative_file(root: &Path, relatives: &[&[&str]]) -> Option<String> {
    for relative in relatives {
        let mut candidate = root.to_path_buf();
        for part in *relative {
            candidate.push(part);
        }
        let normalized = normalize_windows_path(candidate.to_string_lossy());
        if is_existing_file(&normalized) {
            return Some(normalized);
        }
    }
    None
}

fn build_cadence_installation(root: &str) -> Option<CadenceInstallation> {
    let version = cadence_version_from_path(root);
    if version.is_empty() || !is_existing_directory(root) {
        return None;
    }

    let root_path = Path::new(root);
    let allegro_exe = first_existing_relative_file(
        root_path,
        &[&["tools", "bin", "allegro.exe"], &["allegro.exe"]],
    );
    let capture_exe = first_existing_relative_file(
        root_path,
        &[
            &["tools", "capture", "capture.exe"],
            &["tools", "bin", "capture.exe"],
            &["capture.exe"],
        ],
    );

    Some(CadenceInstallation {
        version,
        root: normalize_windows_path(root),
        allegro_exe,
        capture_exe,
    })
}

fn compare_candidate_paths(left: &str, right: &str) -> std::cmp::Ordering {
    version_score_from_path(right)
        .cmp(&version_score_from_path(left))
        .then_with(|| left.cmp(right))
}

fn trimmed_path_candidate(value: &str) -> String {
    value.trim().trim_matches('"').trim().to_string()
}

fn collect_registry_roots(root: winreg::HKEY, path: &str) -> Vec<String> {
    let hkey = RegKey::predef(root);
    let Ok(key) = hkey.open_subkey_with_flags(path, KEY_READ) else {
        return Vec::new();
    };

    key.enum_keys()
        .flatten()
        .filter_map(|subkey_name| key.open_subkey_with_flags(&subkey_name, KEY_READ).ok())
        .flat_map(|subkey| {
            [
                "ROOT",
                "Root",
                "InstallPath",
                "InstallLocation",
                "Path",
                "CDSROOT",
            ]
            .into_iter()
            .filter_map(move |name| subkey.get_value::<String, _>(name).ok())
        })
        .map(|value| normalize_windows_path(trimmed_path_candidate(&value)))
        .filter(|value| !value.is_empty())
        .collect()
}

fn collect_uninstall_roots(root: winreg::HKEY, path: &str) -> Vec<String> {
    let hkey = RegKey::predef(root);
    let Ok(key) = hkey.open_subkey_with_flags(path, KEY_READ) else {
        return Vec::new();
    };

    key.enum_keys()
        .flatten()
        .filter_map(|subkey_name| key.open_subkey_with_flags(&subkey_name, KEY_READ).ok())
        .flat_map(|subkey| {
            let display_name = subkey
                .get_value::<String, _>("DisplayName")
                .unwrap_or_default();
            let lowered = display_name.to_lowercase();
            if !(lowered.contains("cadence")
                || lowered.contains("orcad")
                || lowered.contains("allegro")
                || lowered.contains("spb"))
            {
                return Vec::new();
            }

            let mut roots = Vec::new();
            if let Ok(value) = subkey.get_value::<String, _>("InstallLocation") {
                roots.push(value);
            }
            if let Ok(value) = subkey.get_value::<String, _>("DisplayIcon") {
                let icon_dir = PathBuf::from(trimmed_path_candidate(&value));
                if let Some(parent) = icon_dir.parent() {
                    roots.push(parent.to_string_lossy().to_string());
                }
            }
            roots
        })
        .map(|value| normalize_windows_path(trimmed_path_candidate(&value)))
        .filter(|value| !value.is_empty())
        .collect()
}

pub fn query_cadence_install_roots() -> Vec<String> {
    let mut roots = BTreeSet::new();

    for (root, path) in [
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
    ] {
        for value in collect_uninstall_roots(root, path) {
            roots.insert(value);
        }
    }

    for (root, path) in [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Cadence Design Systems"),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Cadence Design Systems",
        ),
    ] {
        for value in collect_registry_roots(root, path) {
            roots.insert(value);
        }
    }

    roots.into_iter().collect()
}

pub fn collect_common_cadence_roots() -> Vec<String> {
    let mut roots = Vec::new();
    for drive in ["C", "D", "E", "F", "G", "H"] {
        roots.push(format!(r"{}:\Cadence", drive));
        roots.push(format!(r"{}:\Cadence\SPB_17.2", drive));
        roots.push(format!(r"{}:\Cadence\SPB_17.4", drive));
        roots.push(format!(r"{}:\Cadence\SPB_24.1", drive));
    }
    roots
        .into_iter()
        .filter(|value| is_existing_directory(value))
        .collect()
}

fn add_allegro_candidates_from_root(root_path: &str, target: &mut BTreeSet<String>) {
    let normalized_root = normalize_windows_path(root_path);
    if normalized_root.is_empty() {
        return;
    }

    let mut push_candidate = |candidate_path: PathBuf| {
        let normalized = normalize_windows_path(candidate_path.to_string_lossy());
        if !normalized.is_empty()
            && normalized.to_lowercase().ends_with("allegro.exe")
            && is_existing_file(&normalized)
        {
            target.insert(normalized);
        }
    };

    if is_existing_file(&normalized_root) {
        push_candidate(PathBuf::from(&normalized_root));
        return;
    }
    if !is_existing_directory(&normalized_root) {
        return;
    }

    let root = PathBuf::from(&normalized_root);
    push_candidate(root.join("allegro.exe"));
    push_candidate(root.join("tools").join("bin").join("allegro.exe"));

    for child_name in try_read_directory_names(&normalized_root) {
        if child_name.to_lowercase().starts_with("spb") {
            push_candidate(
                root.join(&child_name)
                    .join("tools")
                    .join("bin")
                    .join("allegro.exe"),
            );
        }
    }
}

fn add_capture_candidates_from_root(root_path: &str, target: &mut BTreeSet<String>) {
    let normalized_root = normalize_windows_path(root_path);
    if normalized_root.is_empty() {
        return;
    }

    let mut push_candidate = |candidate_path: PathBuf| {
        let normalized = normalize_windows_path(candidate_path.to_string_lossy());
        if !normalized.is_empty()
            && normalized.to_lowercase().ends_with("capture.exe")
            && is_existing_file(&normalized)
        {
            target.insert(normalized);
        }
    };

    if is_existing_file(&normalized_root) {
        push_candidate(PathBuf::from(&normalized_root));
        return;
    }
    if !is_existing_directory(&normalized_root) {
        return;
    }

    let root = PathBuf::from(&normalized_root);
    push_candidate(root.join("capture.exe"));
    push_candidate(root.join("tools").join("capture").join("capture.exe"));
    push_candidate(root.join("tools").join("bin").join("capture.exe"));

    for child_name in try_read_directory_names(&normalized_root) {
        if child_name.to_lowercase().starts_with("spb") {
            push_candidate(
                root.join(&child_name)
                    .join("tools")
                    .join("capture")
                    .join("capture.exe"),
            );
            push_candidate(
                root.join(&child_name)
                    .join("tools")
                    .join("bin")
                    .join("capture.exe"),
            );
        }
    }
}

pub fn discover_allegro_executables(payload: &AutoDetectPayload) -> AutoDetectResult {
    let _timeout_ms = payload.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    let preferred = payload
        .preferred_path
        .as_deref()
        .map(normalize_windows_path)
        .unwrap_or_default();
    let mut candidate_roots = BTreeSet::new();
    let mut candidates = BTreeSet::new();

    if !preferred.is_empty() {
        if is_existing_file(&preferred) {
            candidates.insert(preferred.clone());
        }
        candidate_roots.insert(preferred.clone());
        if let Some(parent) = Path::new(&preferred).parent() {
            candidate_roots.insert(parent.to_string_lossy().to_string());
        }
    }

    for value in collect_common_cadence_roots() {
        candidate_roots.insert(value);
    }
    for value in query_cadence_install_roots() {
        candidate_roots.insert(value);
    }

    for root in candidate_roots {
        add_allegro_candidates_from_root(&root, &mut candidates);
    }

    let mut ordered = candidates.into_iter().collect::<Vec<_>>();
    ordered.sort_by(|left, right| compare_candidate_paths(left, right));
    let best_path = ordered.first().cloned().unwrap_or_default();
    AutoDetectResult {
        found: !best_path.is_empty(),
        path: best_path,
        candidates: ordered,
    }
}

pub fn discover_capture_executables(payload: &AutoDetectPayload) -> AutoDetectResult {
    let _timeout_ms = payload.timeout_ms.unwrap_or(DEFAULT_TIMEOUT_MS);
    let preferred = payload
        .preferred_path
        .as_deref()
        .map(normalize_windows_path)
        .unwrap_or_default();
    let mut candidate_roots = BTreeSet::new();
    let mut candidates = BTreeSet::new();

    if !preferred.is_empty() {
        if is_existing_file(&preferred) {
            candidates.insert(preferred.clone());
        }
        candidate_roots.insert(preferred.clone());
        if let Some(parent) = Path::new(&preferred).parent() {
            candidate_roots.insert(parent.to_string_lossy().to_string());
        }
    }

    for value in collect_common_cadence_roots() {
        candidate_roots.insert(value);
    }
    for value in query_cadence_install_roots() {
        candidate_roots.insert(value);
    }

    for root in candidate_roots {
        add_capture_candidates_from_root(&root, &mut candidates);
    }

    let mut ordered = candidates.into_iter().collect::<Vec<_>>();
    ordered.sort_by(|left, right| compare_candidate_paths(left, right));
    let best_path = ordered.first().cloned().unwrap_or_default();
    AutoDetectResult {
        found: !best_path.is_empty(),
        path: best_path,
        candidates: ordered,
    }
}

fn query_font_names_from_registry(root: winreg::HKEY, path: &str) -> Vec<String> {
    let hkey = RegKey::predef(root);
    let Ok(key) = hkey.open_subkey_with_flags(path, KEY_READ) else {
        return Vec::new();
    };
    let suffix = Regex::new(r"\s*\((TrueType|OpenType|All Res)\)$").expect("valid regex");
    let style = Regex::new(
        r"\s+(Regular|Bold|Italic|Oblique|Light|SemiBold|Semi Bold|DemiBold|Medium|Black|Narrow|Condensed|Heavy|Thin|ExtraLight|UltraLight|常规|标准|粗体|斜体|粗斜体|细体|中等|半粗|特粗|窄体)$",
    )
    .expect("valid regex");

    key.enum_values()
        .flatten()
        .flat_map(|(name, _)| {
            let normalized = suffix.replace(&name, "").to_string();
            normalized
                .split('&')
                .map(|alias| style.replace(alias.trim(), "").trim().to_string())
                .filter(|name| !name.is_empty())
                .collect::<Vec<_>>()
        })
        .collect()
}

pub fn query_system_font_families() -> Vec<String> {
    let mut fonts = BTreeSet::new();
    for (root, path) in [
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts",
        ),
        (
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts",
        ),
    ] {
        for font in query_font_names_from_registry(root, path) {
            fonts.insert(font);
        }
    }
    fonts.into_iter().collect()
}

fn normalized_image_name(exe_path_or_default: &str) -> String {
    Path::new(exe_path_or_default)
        .file_name()
        .map(|value| value.to_string_lossy().to_lowercase())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| exe_path_or_default.trim().to_lowercase())
}

fn is_cached_process_running(
    exe_path_or_default: &str,
    cache: &Mutex<ProcessCache>,
) -> Option<bool> {
    let image_name = normalized_image_name(exe_path_or_default);
    if image_name.is_empty() {
        return Some(false);
    }

    let guard = cache.lock().ok()?;
    if guard.image_name == image_name
        && guard
            .expires_at
            .map(|value| value > Instant::now())
            .unwrap_or(false)
    {
        return Some(guard.value);
    }
    None
}

fn store_process_cache(exe_path_or_default: &str, value: bool, cache: &Mutex<ProcessCache>) {
    let image_name = normalized_image_name(exe_path_or_default);
    if image_name.is_empty() {
        return;
    }
    if let Ok(mut guard) = cache.lock() {
        guard.image_name = image_name;
        guard.value = value;
        guard.expires_at = Some(Instant::now() + PROCESS_CACHE_TTL_MS);
    }
}

fn query_process_running(exe_path_or_default: &str) -> bool {
    let image_name = normalized_image_name(exe_path_or_default);
    if image_name.is_empty() {
        return false;
    }

    let mut command = Command::new("tasklist");
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let Ok(output) = command
        .args([
            "/FI",
            &format!("IMAGENAME eq {}", image_name),
            "/FO",
            "CSV",
            "/NH",
        ])
        .output()
    else {
        return false;
    };

    if !output.status.success() {
        return false;
    }

    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|line| line.trim().to_lowercase())
        .any(|line| line.starts_with(&format!("\"{}\"", image_name)))
}

pub fn is_allegro_process_running(exe_path_or_default: &str) -> bool {
    if let Some(value) = is_cached_process_running(exe_path_or_default, &ALLEGRO_PROCESS_CACHE) {
        return value;
    }
    let value = query_process_running(exe_path_or_default);
    store_process_cache(exe_path_or_default, value, &ALLEGRO_PROCESS_CACHE);
    value
}

pub fn is_capture_process_running(exe_path_or_default: &str) -> bool {
    if let Some(value) = is_cached_process_running(exe_path_or_default, &CAPTURE_PROCESS_CACHE) {
        return value;
    }
    let value = query_process_running(exe_path_or_default);
    store_process_cache(exe_path_or_default, value, &CAPTURE_PROCESS_CACHE);
    value
}

