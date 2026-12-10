use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::{
    bridge,
    error::{CommandError, CommandResult},
    lcsc::allegro_builder::{discover_pcbenv_dirs, run_allegro_script_batch, WarmAllegroWorker},
    settings, system,
};

const CACHE_VERSION: u32 = 1;
const PROGRESS_EVENT: &str = "footprint-hub:progress";
const ENGINE_EVENT: &str = "footprint-hub:engine";
const SKIP_DIR_NAMES: &[&str] = &[
    "logfile",
    ".boomflow_backup",
    "stepfacetfiles4map",
    "signoise.run",
    ".git",
    "node_modules",
];
const MAX_PREVIEW_PADS: usize = 240;
const MAX_PREVIEW_LINES: usize = 160;

// =============================================================================
// Shared State
// =============================================================================

#[derive(Clone)]
pub struct FootprintHubState {
    cancel_flag: Arc<AtomicBool>,
    allegro_lock: Arc<Mutex<()>>,
    warm_worker: Arc<Mutex<Option<WarmAllegroWorker>>>,
    worker_wanted: Arc<AtomicBool>,
    worker_gen: Arc<AtomicU64>,
}

impl FootprintHubState {
    pub fn new() -> Self {
        Self {
            cancel_flag: Arc::new(AtomicBool::new(false)),
            allegro_lock: Arc::new(Mutex::new(())),
            warm_worker: Arc::new(Mutex::new(None)),
            worker_wanted: Arc::new(AtomicBool::new(false)),
            worker_gen: Arc::new(AtomicU64::new(0)),
        }
    }

    /// Cancels any in-flight warmup and terminates the persistent headless Allegro worker
    /// under a fresh `AllegroUiStateGuard` snapshot.
    pub(crate) fn shutdown_worker_sync(&self) {
        self.worker_wanted.store(false, Ordering::SeqCst);
        self.worker_gen.fetch_add(1, Ordering::SeqCst);
        let mut slot = self.warm_worker.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(worker) = slot.take() {
            worker.shutdown();
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintEngineStatus {
    pub mode: String, // "gui_bridge" | "warming" | "warm_worker" | "on_demand" | "stopped"
    pub detail: String,
}

fn emit_engine_status(app: &AppHandle, mode: &str, detail: impl Into<String>) -> FootprintEngineStatus {
    let status = FootprintEngineStatus {
        mode: mode.to_string(),
        detail: detail.into(),
    };
    let _ = app.emit(ENGINE_EVENT, &status);
    status
}

// =============================================================================
// API Models
// =============================================================================

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintHubConfig {
    #[serde(default)]
    pub dra_dirs: Vec<String>,
    #[serde(default)]
    pub psm_dirs: Vec<String>,
    #[serde(default)]
    pub pad_dirs: Vec<String>,
    #[serde(default)]
    pub psm_output_dir: String,
    #[serde(default)]
    pub include_subdirs: bool,
    #[serde(default)]
    pub encrypted_env_mode: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintHubEnvDetect {
    pub allegro_detected: bool,
    pub cadence_version: String,
    pub cadence_root: String,
    pub allegro_exe: String,
    pub env_files_read: Vec<String>,
    pub dra_dirs: Vec<String>,
    pub psm_dirs: Vec<String>,
    pub pad_dirs: Vec<String>,
    pub default_psm_output_dir: String,
    pub pad_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintAuditIssue {
    pub code: String,
    pub severity: String, // "error" | "warn" | "info"
    pub message: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintPreview {
    pub bb: [f64; 4],
    /// Simplified pad boxes: [minX, minY, maxX, maxY, isThrough(0|1)]
    pub pads: Vec<[f64; 5]>,
    /// Simplified outline segments: [x1, y1, x2, y2, kind(0=silk,1=assy,2=etch,3=bound)]
    pub lines: Vec<[f64; 5]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintCatalogItem {
    pub id: String,
    pub name: String,
    pub name_key: String,
    pub dra_path: Option<String>,
    pub dra_size: u64,
    pub dra_mtime_ms: u64,
    pub psm_path: Option<String>,
    pub psm_size: u64,
    pub psm_mtime_ms: u64,
    pub source_kind: String, // "both" | "dra_only" | "psm_only"
    pub psm_outdated: bool,
    pub duplicate_dra_paths: Vec<String>,
    pub duplicate_psm_paths: Vec<String>,
    pub indexed: bool,
    pub indexed_from: Option<String>, // "dra" | "psm"
    pub load_error: Option<String>,
    pub units: String,
    pub symbol_type: String,
    pub width_mm: f64,
    pub height_mm: f64,
    pub b_box_mm: [f64; 4],
    pub pin_count: usize,
    pub th_count: usize,
    pub smd_count: usize,
    pub mount_type: String, // "SMD" | "PTH" | "MIX" | "NONE"
    pub estimated_pitch_mm: Option<f64>,
    pub padstacks: Vec<String>,
    pub missing_padstacks: Vec<String>,
    pub has_place_bound: bool,
    pub place_bound_height_max: Option<String>,
    pub has_silk: bool,
    pub has_assembly: bool,
    pub has_ref_des_silk: bool,
    pub has_ref_des_assy: bool,
    pub has_solder_mask: bool,
    pub has_paste: bool,
    pub silk_over_pad_count: usize,
    pub missing_mask_pin_count: usize,
    pub missing_paste_pin_count: usize,
    pub path_count: usize,
    pub shape_count: usize,
    pub text_count: usize,
    pub issues: Vec<FootprintAuditIssue>,
    pub preview: Option<FootprintPreview>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintAuditSummary {
    pub total: usize,
    pub indexed: usize,
    pub both_count: usize,
    pub dra_only_count: usize,
    pub psm_only_count: usize,
    pub outdated_count: usize,
    pub duplicate_name_count: usize,
    pub load_error_count: usize,
    pub missing_padstack_count: usize,
    pub missing_place_bound_count: usize,
    pub missing_height_count: usize,
    pub missing_ref_des_count: usize,
    pub silk_over_pad_items: usize,
    pub missing_mask_paste_items: usize,
    pub items_with_errors: usize,
    pub items_with_warnings: usize,
    pub total_pad_files: usize,
    pub orphan_pads: Vec<String>,
    pub orphan_pads_complete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintScanResult {
    pub items: Vec<FootprintCatalogItem>,
    pub pad_names: Vec<String>,
    pub summary: FootprintAuditSummary,
    pub cache_dir: String,
    pub scan_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintHubProgress {
    pub phase: String,
    pub done: usize,
    pub total: usize,
    pub current: String,
    pub succeeded: usize,
    pub failed: usize,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexBatchPayload {
    pub config: FootprintHubConfig,
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub force: bool,
    #[serde(default)]
    pub batch_size: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexBatchResult {
    pub requested: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub cancelled: bool,
    pub elapsed_ms: u64,
    pub warning: Option<String>,
    pub scan: FootprintScanResult,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetDetailPayload {
    pub config: FootprintHubConfig,
    pub id: String,
    #[serde(default)]
    pub source_path: Option<String>,
    #[serde(default)]
    pub force: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootprintDetailResult {
    pub item: Option<FootprintCatalogItem>,
    pub detail: Value,
    pub from_cache: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompilePsmPayload {
    pub config: FootprintHubConfig,
    pub dra_paths: Vec<String>,
    #[serde(default)]
    pub output_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchFileReceipt {
    pub dra_path: String,
    pub name: String,
    pub ok: bool,
    pub psm_path: Option<String>,
    pub backup_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchActionResult {
    pub total: usize,
    pub succeeded: usize,
    pub failed: usize,
    pub elapsed_ms: u64,
    pub results: Vec<BatchFileReceipt>,
    pub scan: FootprintScanResult,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizeOps {
    pub silk_width_mm: Option<f64>,
    pub ref_des_text_block: Option<String>,
    #[serde(default)]
    pub center_ref_des: bool,
    #[serde(default)]
    pub center_value: bool,
    pub origin_mode: Option<String>, // "pins_center" | "pin1" | "place_bound_center"
    pub replace_pad_from: Option<String>,
    pub replace_pad_to: Option<String>,
    pub place_bound_height_max: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchNormalizePayload {
    pub config: FootprintHubConfig,
    pub dra_paths: Vec<String>,
    #[serde(default = "default_true")]
    pub create_backup: bool,
    #[serde(default = "default_true")]
    pub compile_psm: bool,
    #[serde(default)]
    pub psm_output_dir: String,
    pub ops: NormalizeOps,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PinEditOp {
    pub op: String, // "update" | "add" | "delete"
    #[serde(default)]
    pub orig_number: String,
    #[serde(default)]
    pub orig_x_mm: f64,
    #[serde(default)]
    pub orig_y_mm: f64,
    #[serde(default)]
    pub number: String,
    #[serde(default)]
    pub x_mm: f64,
    #[serde(default)]
    pub y_mm: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default)]
    pub padstack: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextEditOp {
    pub op: String, // "update" | "add" | "delete"
    #[serde(default)]
    pub layer: String,
    #[serde(default)]
    pub orig_text: String,
    #[serde(default)]
    pub orig_x_mm: f64,
    #[serde(default)]
    pub orig_y_mm: f64,
    #[serde(default)]
    pub text: String,
    #[serde(default)]
    pub x_mm: f64,
    #[serde(default)]
    pub y_mm: f64,
    #[serde(default)]
    pub rotation: f64,
    #[serde(default)]
    pub justify: String,
    #[serde(default)]
    pub mirrored: bool,
    #[serde(default)]
    pub text_block: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditDraPayload {
    pub config: FootprintHubConfig,
    pub id: String,
    pub dra_path: String,
    #[serde(default = "default_true")]
    pub create_backup: bool,
    #[serde(default = "default_true")]
    pub compile_psm: bool,
    #[serde(default)]
    pub psm_output_dir: String,
    #[serde(default)]
    pub pin_edits: Vec<PinEditOp>,
    #[serde(default)]
    pub text_edits: Vec<TextEditOp>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditDraResult {
    pub ok: bool,
    pub dra_path: String,
    pub psm_path: Option<String>,
    pub backup_path: Option<String>,
    pub applied_notes: Vec<String>,
    pub elapsed_ms: u64,
    pub item: FootprintCatalogItem,
    pub detail: Option<Value>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PathPayload {
    pub path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshSymbolPayload {
    pub symbol_name: String,
}

fn default_true() -> bool {
    true
}

// =============================================================================
// On-disk Persistent Index Cache
// =============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedIndexFile {
    version: u32,
    entries: HashMap<String, CachedFootprintMeta>,
}

impl Default for CachedIndexFile {
    fn default() -> Self {
        Self {
            version: CACHE_VERSION,
            entries: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedFootprintMeta {
    source_path: String,
    source_kind: String, // "dra" | "psm"
    size: u64,
    mtime_ms: u64,
    detail_key: String,
    load_error: Option<String>,
    units: String,
    symbol_type: String,
    width_mm: f64,
    height_mm: f64,
    b_box_mm: [f64; 4],
    pin_count: usize,
    th_count: usize,
    smd_count: usize,
    mount_type: String,
    estimated_pitch_mm: Option<f64>,
    padstacks: Vec<String>,
    has_place_bound: bool,
    place_bound_height_max: Option<String>,
    has_silk: bool,
    has_assembly: bool,
    has_ref_des_silk: bool,
    has_ref_des_assy: bool,
    has_solder_mask: bool,
    has_paste: bool,
    silk_over_pad_count: usize,
    missing_mask_pin_count: usize,
    missing_paste_pin_count: usize,
    path_count: usize,
    shape_count: usize,
    text_count: usize,
    preview: Option<FootprintPreview>,
}

fn cache_root_dir(app: &AppHandle) -> CommandResult<PathBuf> {
    let base = app.path().app_data_dir().map_err(|e| {
        CommandError::new(
            "APP_DATA_DIR_UNAVAILABLE",
            "App data directory is unavailable.",
            e.to_string(),
        )
    })?;
    let dir = base.join("footprint_hub_cache");
    fs::create_dir_all(dir.join("details")).map_err(|e| {
        CommandError::new(
            "CACHE_DIR_CREATE_FAILED",
            "Failed to create footprint cache directory.",
            e.to_string(),
        )
    })?;
    Ok(dir)
}

static MEM_INDEX_CACHE: std::sync::LazyLock<Mutex<Option<(String, u64, CachedIndexFile)>>> =
    std::sync::LazyLock::new(|| Mutex::new(None));

static STD_PAD_CACHE: std::sync::LazyLock<Mutex<HashMap<String, Vec<(String, String)>>>> =
    std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

fn read_cache_index(cache_dir: &Path) -> CachedIndexFile {
    let path = cache_dir.join("index_v1.json");
    let key = path.to_string_lossy().to_ascii_lowercase();
    let disk_mtime = fs::metadata(&path).map(|m| file_mtime_ms(&m)).unwrap_or(0);
    if let Ok(guard) = MEM_INDEX_CACHE.lock() {
        if let Some((cached_key, cached_mtime, cached_data)) = guard.as_ref() {
            if *cached_key == key && *cached_mtime == disk_mtime {
                return cached_data.clone();
            }
        }
    }
    let parsed = match fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<CachedIndexFile>(&raw).ok())
    {
        Some(p) if p.version == CACHE_VERSION => p,
        _ => CachedIndexFile::default(),
    };
    if let Ok(mut guard) = MEM_INDEX_CACHE.lock() {
        *guard = Some((key, disk_mtime, parsed.clone()));
    }
    parsed
}

fn lookup_cached_meta(cache_dir: &Path, ckey: &str) -> Option<CachedFootprintMeta> {
    let path = cache_dir.join("index_v1.json");
    let key = path.to_string_lossy().to_ascii_lowercase();
    let disk_mtime = fs::metadata(&path).map(|m| file_mtime_ms(&m)).unwrap_or(0);
    if let Ok(guard) = MEM_INDEX_CACHE.lock() {
        if let Some((cached_key, cached_mtime, cached_data)) = guard.as_ref() {
            if *cached_key == key && *cached_mtime == disk_mtime {
                return cached_data.entries.get(ckey).cloned();
            }
        }
    }
    read_cache_index(cache_dir).entries.get(ckey).cloned()
}

fn write_cache_index(cache_dir: &Path, cache: &CachedIndexFile) {
    let path = cache_dir.join("index_v1.json");
    let tmp = cache_dir.join("index_v1.json.tmp");
    if let Ok(serialized) = serde_json::to_string(cache) {
        if fs::write(&tmp, serialized).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
    let key = path.to_string_lossy().to_ascii_lowercase();
    let disk_mtime = fs::metadata(&path).map(|m| file_mtime_ms(&m)).unwrap_or(0);
    if let Ok(mut guard) = MEM_INDEX_CACHE.lock() {
        *guard = Some((key, disk_mtime, cache.clone()));
    }
}

fn clear_mem_cache_index() {
    if let Ok(mut guard) = MEM_INDEX_CACHE.lock() {
        *guard = None;
    }
}

fn cache_key_for_path(path: &str) -> String {
    system::normalize_windows_path(path).to_ascii_lowercase()
}

fn detail_hash_for_key(key: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(key.as_bytes());
    let digest = hasher.finalize();
    hex::encode(&digest[..12])
}

// =============================================================================
// Allegro Environment & pcbenv/env Parsing
// =============================================================================

fn resolve_allegro_binary(app: &AppHandle) -> CommandResult<(PathBuf, Option<PathBuf>, String)> {
    let settings_state = settings::read_settings(app);
    let env = system::resolve_cadence_env(&settings_state, None);
    let exe_str = env.allegro_exe.trim();
    if exe_str.is_empty() || !Path::new(exe_str).is_file() {
        return Err(CommandError::new(
            "ALLEGRO_NOT_FOUND",
            "未检测到可用的 Allegro PCB Editor（allegro.exe）。请先在设置页配置或切换 Cadence SPB 路径。",
            env.root,
        ));
    }
    let exe = PathBuf::from(exe_str);
    let root = if !env.root.trim().is_empty() && Path::new(&env.root).is_dir() {
        Some(PathBuf::from(env.root))
    } else {
        system::infer_cadence_root_from_exe(&exe)
    };
    Ok((exe, root, env.version))
}

fn tokenize_env_value(raw: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let chars = raw.chars();
    for ch in chars {
        match quote {
            Some(q) => {
                if ch == q {
                    quote = None;
                } else {
                    current.push(ch);
                }
            }
            None => {
                if ch == '#' {
                    break;
                } else if ch == '"' || ch == '\'' {
                    quote = Some(ch);
                } else if ch.is_whitespace() {
                    if !current.is_empty() {
                        tokens.push(std::mem::take(&mut current));
                    }
                } else {
                    current.push(ch);
                }
            }
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn parse_env_path_vars(content: &str, vars: &mut HashMap<String, Vec<String>>) {
    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some(rest) = trimmed
            .strip_prefix("set ")
            .or_else(|| trimmed.strip_prefix("SET "))
            .or_else(|| trimmed.strip_prefix("set\t"))
        else {
            continue;
        };
        let rest = rest.trim();
        let Some(eq_idx) = rest.find('=') else {
            continue;
        };
        let key = rest[..eq_idx].trim().to_ascii_lowercase();
        if key != "psmpath" && key != "padpath" {
            continue;
        }
        let val_str = rest[eq_idx + 1..].trim();
        let tokens = tokenize_env_value(val_str);
        let mut expanded = Vec::new();
        for tok in tokens {
            if tok.eq_ignore_ascii_case(&format!("${key}")) {
                if let Some(prev) = vars.get(&key) {
                    expanded.extend(prev.iter().cloned());
                }
            } else if !tok.is_empty() {
                expanded.push(tok);
            }
        }
        vars.insert(key, expanded);
    }
}

fn is_absolute_existing_dir(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('.') || trimmed.starts_with('$') {
        return None;
    }
    let normalized = system::normalize_windows_path(trimmed);
    let p = Path::new(&normalized);
    if p.is_absolute() && p.is_dir() {
        Some(normalized)
    } else {
        None
    }
}

fn push_unique_dir(target: &mut Vec<String>, seen: &mut HashSet<String>, dir: String) {
    let norm = system::normalize_windows_path(&dir);
    let clean = norm.trim_end_matches('\\').to_string();
    let final_dir = if clean.len() == 2 && clean.ends_with(':') {
        format!("{clean}\\")
    } else {
        clean
    };
    let key = final_dir.to_ascii_lowercase();
    if !key.is_empty() && seen.insert(key) {
        target.push(final_dir);
    }
}

fn dir_has_extension_shallow(dir: &Path, ext_lower: &str) -> bool {
    let Ok(rd) = fs::read_dir(dir) else {
        return false;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                if ext.eq_ignore_ascii_case(ext_lower) {
                    return true;
                }
            }
        }
    }
    false
}

fn is_standard_cadence_share_dir(dir: &str, cadence_root: Option<&Path>) -> bool {
    let low = dir.to_ascii_lowercase().replace('/', "\\");
    if let Some(root) = cadence_root {
        let r_low = system::normalize_windows_path(root.to_string_lossy()).to_ascii_lowercase();
        if low.starts_with(&r_low) {
            return true;
        }
    }
    low.contains("\\share\\pcb\\pcb_lib\\") || low.contains("\\share\\local\\pcb\\")
}

fn detect_library_dirs(app: &AppHandle) -> FootprintHubEnvDetect {
    let settings_state = settings::read_settings(app);
    let env = system::resolve_cadence_env(&settings_state, None);
    let cadence_root = if !env.root.trim().is_empty() && Path::new(&env.root).is_dir() {
        Some(PathBuf::from(&env.root))
    } else if !env.allegro_exe.trim().is_empty() {
        system::infer_cadence_root_from_exe(Path::new(&env.allegro_exe))
    } else {
        None
    };

    let pcbenv_dirs = discover_pcbenv_dirs(cadence_root.as_deref());
    let mut env_files_read = Vec::new();
    let mut psm_dirs = Vec::new();
    let mut psm_seen = HashSet::new();
    let mut pad_dirs = Vec::new();
    let mut pad_seen = HashSet::new();

    for pcbenv in pcbenv_dirs {
        let env_file = pcbenv.join("env");
        if !env_file.is_file() {
            continue;
        }
        let Ok(bytes) = fs::read(&env_file) else {
            continue;
        };
        let text = String::from_utf8_lossy(&bytes);
        env_files_read.push(system::normalize_windows_path(env_file.to_string_lossy()));
        let mut vars = HashMap::new();
        parse_env_path_vars(&text, &mut vars);
        if let Some(list) = vars.get("psmpath") {
            for raw in list {
                if let Some(d) = is_absolute_existing_dir(raw) {
                    if !is_standard_cadence_share_dir(&d, cadence_root.as_deref()) {
                        push_unique_dir(&mut psm_dirs, &mut psm_seen, d);
                    }
                }
            }
        }
        if let Some(list) = vars.get("padpath") {
            for raw in list {
                if let Some(d) = is_absolute_existing_dir(raw) {
                    push_unique_dir(&mut pad_dirs, &mut pad_seen, d);
                }
            }
        }
        // Prefer the highest-priority active pcbenv/env file that defines user paths
        if !psm_dirs.is_empty() || !pad_dirs.is_empty() {
            break;
        }
    }

    // Focus default psm_dirs on directories that actually contain .psm (keep others if none do)
    let psm_with_files: Vec<String> = psm_dirs
        .iter()
        .filter(|d| dir_has_extension_shallow(Path::new(d), "psm"))
        .cloned()
        .collect();
    if !psm_with_files.is_empty() {
        psm_dirs = psm_with_files;
    }

    // Infer .dra roots from psm_dirs and their immediate parent folder (e.g. Package_Symble/PSM -> Package_Symble)
    let mut dra_dirs = Vec::new();
    let mut dra_seen = HashSet::new();
    for d in &psm_dirs {
        let p = Path::new(d);
        if dir_has_extension_shallow(p, "dra") {
            push_unique_dir(&mut dra_dirs, &mut dra_seen, d.clone());
        }
        if let Some(parent) = p.parent() {
            if dir_has_extension_shallow(parent, "dra") {
                push_unique_dir(
                    &mut dra_dirs,
                    &mut dra_seen,
                    system::normalize_windows_path(parent.to_string_lossy()),
                );
            }
        }
    }

    let default_psm_output_dir = psm_dirs
        .first()
        .or_else(|| dra_dirs.first())
        .cloned()
        .unwrap_or_default();

    let (pad_names, _) = collect_pad_files(&pad_dirs, cadence_root.as_deref());

    FootprintHubEnvDetect {
        allegro_detected: env.has_allegro && Path::new(&env.allegro_exe).is_file(),
        cadence_version: env.version,
        cadence_root: env.root,
        allegro_exe: env.allegro_exe,
        env_files_read,
        dra_dirs,
        psm_dirs,
        pad_dirs,
        default_psm_output_dir,
        pad_count: pad_names.len(),
    }
}

// =============================================================================
// Filesystem Scanning & Pairing
// =============================================================================

#[derive(Debug, Clone)]
struct DiscoveredFile {
    path: String,
    stem: String,
    stem_key: String,
    size: u64,
    mtime_ms: u64,
}

fn file_mtime_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn walk_files_with_ext(dir: &Path, ext_lower: &str, recursive: bool, out: &mut Vec<DiscoveredFile>) {
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            if recursive {
                let dir_name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if !SKIP_DIR_NAMES.contains(&dir_name.as_str()) {
                    walk_files_with_ext(&p, ext_lower, true, out);
                }
            }
            continue;
        }
        if !p.is_file() {
            continue;
        }
        let Some(ext) = p.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        if !ext.eq_ignore_ascii_case(ext_lower) {
            continue;
        }
        let Some(stem) = p.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let stem_low = stem.to_ascii_lowercase();
        if stem_low == "autosave" || stem_low.starts_with("autosave ") || stem.starts_with('#') {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        out.push(DiscoveredFile {
            path: system::normalize_windows_path(p.to_string_lossy()),
            stem: stem.to_string(),
            stem_key: stem.to_ascii_lowercase(),
            size: meta.len(),
            mtime_ms: file_mtime_ms(&meta),
        });
    }
}

fn collect_unique_files(dirs: &[String], ext_lower: &str, recursive: bool) -> Vec<DiscoveredFile> {
    let mut raw = Vec::new();
    let mut seen_paths = HashSet::new();
    for dir in dirs {
        let p = Path::new(dir.trim());
        if p.is_dir() {
            walk_files_with_ext(p, ext_lower, recursive, &mut raw);
        }
    }
    raw.retain(|f| seen_paths.insert(f.path.to_ascii_lowercase()));
    raw.sort_by(|a, b| a.path.to_ascii_lowercase().cmp(&b.path.to_ascii_lowercase()));
    raw
}

/// Returns `(all_pad_names_sorted, user_pad_stems_map_lower_to_display)`.
fn collect_pad_files(
    pad_dirs: &[String],
    cadence_root: Option<&Path>,
) -> (Vec<String>, BTreeMap<String, String>) {
    let mut all_map: BTreeMap<String, String> = BTreeMap::new();
    let mut user_map: BTreeMap<String, String> = BTreeMap::new();
    for dir in pad_dirs {
        let p = Path::new(dir.trim());
        if !p.is_dir() {
            continue;
        }
        let is_std = is_standard_cadence_share_dir(dir, cadence_root);
        let mut files = Vec::new();
        walk_files_with_ext(p, "pad", false, &mut files);
        for f in files {
            all_map.entry(f.stem_key.clone()).or_insert_with(|| f.stem.clone());
            if !is_std {
                user_map.entry(f.stem_key).or_insert(f.stem);
            }
        }
    }
    if let Some(root) = cadence_root {
        let root_key = root.to_string_lossy().to_ascii_lowercase();
        let cached_std = STD_PAD_CACHE.lock().ok().and_then(|m| m.get(&root_key).cloned());
        let std_entries = match cached_std {
            Some(list) => list,
            None => {
                let mut list = Vec::new();
                for rel in ["share\\local\\pcb\\padstacks", "share\\pcb\\pcb_lib\\symbols"] {
                    let p = root.join(rel);
                    if p.is_dir() {
                        let mut files = Vec::new();
                        walk_files_with_ext(&p, "pad", false, &mut files);
                        for f in files {
                            list.push((f.stem_key, f.stem));
                        }
                    }
                }
                if let Ok(mut m) = STD_PAD_CACHE.lock() {
                    m.insert(root_key, list.clone());
                }
                list
            }
        };
        for (k, v) in std_entries {
            all_map.entry(k).or_insert(v);
        }
    }
    (all_map.into_values().collect(), user_map)
}

fn build_scan_result(
    cache_dir: &Path,
    config: &FootprintHubConfig,
    cadence_root: Option<&Path>,
    started: std::time::Instant,
) -> FootprintScanResult {
    let cache = read_cache_index(cache_dir);
    let dras = collect_unique_files(&config.dra_dirs, "dra", config.include_subdirs);
    let psms = collect_unique_files(&config.psm_dirs, "psm", config.include_subdirs);

    let (pad_names, user_pad_map) = collect_pad_files(&config.pad_dirs, cadence_root);
    let mut avail_pad_set: HashSet<String> = pad_names
        .iter()
        .map(|s| s.to_ascii_lowercase())
        .collect();
    let pad_dir_keys: HashSet<String> = config
        .pad_dirs
        .iter()
        .map(|d| d.trim().to_ascii_lowercase())
        .collect();
    for d in config.dra_dirs.iter().chain(config.psm_dirs.iter()) {
        let dk = d.trim().to_ascii_lowercase();
        if dk.is_empty() || pad_dir_keys.contains(&dk) {
            continue;
        }
        let p = Path::new(d.trim());
        if p.is_dir() {
            let mut extra = Vec::new();
            walk_files_with_ext(p, "pad", false, &mut extra);
            for f in extra {
                avail_pad_set.insert(f.stem_key);
            }
        }
    }

    let mut dra_by_key: BTreeMap<String, Vec<DiscoveredFile>> = BTreeMap::new();
    for f in dras {
        dra_by_key.entry(f.stem_key.clone()).or_default().push(f);
    }
    let mut psm_by_key: BTreeMap<String, Vec<DiscoveredFile>> = BTreeMap::new();
    for f in psms {
        psm_by_key.entry(f.stem_key.clone()).or_default().push(f);
    }

    let mut keys: BTreeSet<String> = BTreeSet::new();
    keys.extend(dra_by_key.keys().cloned());
    keys.extend(psm_by_key.keys().cloned());

    let mut items = Vec::with_capacity(keys.len());
    let mut summary = FootprintAuditSummary {
        total_pad_files: user_pad_map.len(),
        ..Default::default()
    };
    let mut referenced_pads: HashSet<String> = HashSet::new();

    for key in keys {
        let d_list = dra_by_key.remove(&key).unwrap_or_default();
        let p_list = psm_by_key.remove(&key).unwrap_or_default();
        let primary_dra = d_list.first();
        let primary_psm = p_list.first();
        let display_name = primary_dra
            .map(|f| f.stem.clone())
            .or_else(|| primary_psm.map(|f| f.stem.clone()))
            .unwrap_or_else(|| key.clone());

        let dup_dras = if d_list.len() > 1 {
            d_list.iter().skip(1).map(|f| f.path.clone()).collect()
        } else {
            Vec::new()
        };
        let dup_psms = if p_list.len() > 1 {
            p_list.iter().skip(1).map(|f| f.path.clone()).collect()
        } else {
            Vec::new()
        };

        let (source_kind, primary_path, primary_size, primary_mtime) =
            match (primary_dra, primary_psm) {
                (Some(d), Some(_)) => ("both", d.path.as_str(), d.size, d.mtime_ms),
                (Some(d), None) => ("dra_only", d.path.as_str(), d.size, d.mtime_ms),
                (None, Some(p)) => ("psm_only", p.path.as_str(), p.size, p.mtime_ms),
                (None, None) => continue,
            };

        let psm_outdated = match (primary_dra, primary_psm) {
            (Some(d), Some(p)) => d.mtime_ms > p.mtime_ms.saturating_add(2000),
            _ => false,
        };

        let ckey = cache_key_for_path(primary_path);
        let cached = cache.entries.get(&ckey).filter(|entry| {
            entry.size == primary_size && entry.mtime_ms == primary_mtime
        });

        let mut issues = Vec::new();
        if source_kind == "dra_only" {
            issues.push(FootprintAuditIssue {
                code: "MISSING_PSM".into(),
                severity: "warn".into(),
                message: "仅有 .dra 源文件，尚未编译对应 .psm".into(),
            });
        } else if source_kind == "psm_only" {
            issues.push(FootprintAuditIssue {
                code: "ORPHAN_PSM".into(),
                severity: "info".into(),
                message: "仅有编译产物 .psm，未找到同名 .dra（仅支持只读预览/对比）".into(),
            });
        }
        if psm_outdated {
            issues.push(FootprintAuditIssue {
                code: "PSM_OUTDATED".into(),
                severity: "warn".into(),
                message: ".dra 修改时间晚于 .psm，建议重新编译".into(),
            });
        }
        if !dup_dras.is_empty() || !dup_psms.is_empty() {
            issues.push(FootprintAuditIssue {
                code: "DUPLICATE_NAME".into(),
                severity: "warn".into(),
                message: format!(
                    "检测到同名重复文件（{} 个 .dra / {} 个 .psm）",
                    d_list.len(),
                    p_list.len()
                ),
            });
        }

        let mut item = FootprintCatalogItem {
            id: key.clone(),
            name: display_name,
            name_key: key,
            dra_path: primary_dra.map(|f| f.path.clone()),
            dra_size: primary_dra.map(|f| f.size).unwrap_or(0),
            dra_mtime_ms: primary_dra.map(|f| f.mtime_ms).unwrap_or(0),
            psm_path: primary_psm.map(|f| f.path.clone()),
            psm_size: primary_psm.map(|f| f.size).unwrap_or(0),
            psm_mtime_ms: primary_psm.map(|f| f.mtime_ms).unwrap_or(0),
            source_kind: source_kind.to_string(),
            psm_outdated,
            duplicate_dra_paths: dup_dras,
            duplicate_psm_paths: dup_psms,
            indexed: false,
            indexed_from: None,
            load_error: None,
            units: String::new(),
            symbol_type: String::new(),
            width_mm: 0.0,
            height_mm: 0.0,
            b_box_mm: [0.0; 4],
            pin_count: 0,
            th_count: 0,
            smd_count: 0,
            mount_type: "NONE".into(),
            estimated_pitch_mm: None,
            padstacks: Vec::new(),
            missing_padstacks: Vec::new(),
            has_place_bound: false,
            place_bound_height_max: None,
            has_silk: false,
            has_assembly: false,
            has_ref_des_silk: false,
            has_ref_des_assy: false,
            has_solder_mask: false,
            has_paste: false,
            silk_over_pad_count: 0,
            missing_mask_pin_count: 0,
            missing_paste_pin_count: 0,
            path_count: 0,
            shape_count: 0,
            text_count: 0,
            issues,
            preview: None,
        };

        if let Some(meta) = cached {
            item.indexed = true;
            item.indexed_from = Some(meta.source_kind.clone());
            item.load_error = meta.load_error.clone();
            item.units = meta.units.clone();
            item.symbol_type = meta.symbol_type.clone();
            item.width_mm = meta.width_mm;
            item.height_mm = meta.height_mm;
            item.b_box_mm = meta.b_box_mm;
            item.pin_count = meta.pin_count;
            item.th_count = meta.th_count;
            item.smd_count = meta.smd_count;
            item.mount_type = meta.mount_type.clone();
            item.estimated_pitch_mm = meta.estimated_pitch_mm;
            item.padstacks = meta.padstacks.clone();
            for ps in &meta.padstacks {
                let low = ps.to_ascii_lowercase();
                referenced_pads.insert(low.clone());
                if !avail_pad_set.is_empty() && !avail_pad_set.contains(&low) {
                    item.missing_padstacks.push(ps.clone());
                }
            }
            item.has_place_bound = meta.has_place_bound;
            item.place_bound_height_max = meta.place_bound_height_max.clone();
            item.has_silk = meta.has_silk;
            item.has_assembly = meta.has_assembly;
            item.has_ref_des_silk = meta.has_ref_des_silk;
            item.has_ref_des_assy = meta.has_ref_des_assy;
            item.has_solder_mask = meta.has_solder_mask;
            item.has_paste = meta.has_paste;
            item.silk_over_pad_count = meta.silk_over_pad_count;
            item.missing_mask_pin_count = meta.missing_mask_pin_count;
            item.missing_paste_pin_count = meta.missing_paste_pin_count;
            item.path_count = meta.path_count;
            item.shape_count = meta.shape_count;
            item.text_count = meta.text_count;
            item.preview = meta.preview.clone();

            append_geometry_audit_issues(&mut item);
        }

        summary.total += 1;
        if item.indexed {
            summary.indexed += 1;
        }
        match item.source_kind.as_str() {
            "both" => summary.both_count += 1,
            "dra_only" => summary.dra_only_count += 1,
            "psm_only" => summary.psm_only_count += 1,
            _ => {}
        }
        if item.psm_outdated {
            summary.outdated_count += 1;
        }
        if !item.duplicate_dra_paths.is_empty() || !item.duplicate_psm_paths.is_empty() {
            summary.duplicate_name_count += 1;
        }
        if item.load_error.is_some() {
            summary.load_error_count += 1;
        }
        if !item.missing_padstacks.is_empty() {
            summary.missing_padstack_count += 1;
        }
        if item.indexed && item.load_error.is_none() {
            if !item.has_place_bound {
                summary.missing_place_bound_count += 1;
            } else if item.place_bound_height_max.is_none() {
                summary.missing_height_count += 1;
            }
            if !item.has_ref_des_silk || !item.has_ref_des_assy {
                summary.missing_ref_des_count += 1;
            }
            if item.silk_over_pad_count > 0 {
                summary.silk_over_pad_items += 1;
            }
            if item.missing_mask_pin_count > 0 || item.missing_paste_pin_count > 0 {
                summary.missing_mask_paste_items += 1;
            }
        }
        if item.issues.iter().any(|i| i.severity == "error") {
            summary.items_with_errors += 1;
        }
        if item.issues.iter().any(|i| i.severity == "warn") {
            summary.items_with_warnings += 1;
        }

        items.push(item);
    }

    summary.orphan_pads_complete = summary.total > 0 && summary.indexed == summary.total;
    if summary.indexed > 0 {
        summary.orphan_pads = user_pad_map
            .into_iter()
            .filter(|(k, _)| !referenced_pads.contains(k))
            .map(|(_, v)| v)
            .collect();
    }

    FootprintScanResult {
        items,
        pad_names,
        summary,
        cache_dir: system::normalize_windows_path(cache_dir.to_string_lossy()),
        scan_ms: started.elapsed().as_millis() as u64,
    }
}

fn append_geometry_audit_issues(item: &mut FootprintCatalogItem) {
    if let Some(err) = &item.load_error {
        item.issues.push(FootprintAuditIssue {
            code: "LOAD_FAILED".into(),
            severity: "error".into(),
            message: format!("Allegro 加载失败：{err}"),
        });
        return;
    }
    if !item.missing_padstacks.is_empty() {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_PADSTACK".into(),
            severity: "error".into(),
            message: format!("当前 padpath 中缺失焊盘文件：{}", item.missing_padstacks.join(", ")),
        });
    }
    let is_package = item.symbol_type.is_empty() || item.symbol_type.eq_ignore_ascii_case("PACKAGE");
    if is_package && !item.has_place_bound {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_PLACE_BOUND".into(),
            severity: "warn".into(),
            message: "缺少 PACKAGE GEOMETRY/PLACE_BOUND_TOP 占位轮廓".into(),
        });
    } else if is_package && item.place_bound_height_max.is_none() {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_HEIGHT".into(),
            severity: "info".into(),
            message: "PLACE_BOUND_TOP 未填写 PACKAGE_HEIGHT_MAX 高度属性".into(),
        });
    }
    if is_package && !item.has_ref_des_silk {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_REFDES_SILK".into(),
            severity: "warn".into(),
            message: "缺少 REF DES/SILKSCREEN_TOP 位号字符".into(),
        });
    }
    if is_package && !item.has_ref_des_assy {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_REFDES_ASSY".into(),
            severity: "info".into(),
            message: "缺少 REF DES/ASSEMBLY_TOP 装配位号".into(),
        });
    }
    if item.silk_over_pad_count > 0 {
        item.issues.push(FootprintAuditIssue {
            code: "SILK_OVER_PAD".into(),
            severity: "warn".into(),
            message: format!("检测到 {} 段顶层丝印与焊盘区域重叠", item.silk_over_pad_count),
        });
    }
    if item.missing_mask_pin_count > 0 {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_SOLDERMASK".into(),
            severity: "warn".into(),
            message: format!("有 {} 个焊盘缺少顶/底层阻焊开窗", item.missing_mask_pin_count),
        });
    }
    if item.missing_paste_pin_count > 0 {
        item.issues.push(FootprintAuditIssue {
            code: "MISSING_PASTEMASK".into(),
            severity: "info".into(),
            message: format!("有 {} 个贴片焊盘未定义引脚钢网开窗", item.missing_paste_pin_count),
        });
    }
}

// =============================================================================
// Geometry Summary, Pitch Estimator & Silkscreen-over-Pad Audit
// =============================================================================

fn sample_arc_points(
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    cx: f64,
    cy: f64,
    cw: bool,
    steps: usize,
) -> Vec<[f64; 2]> {
    let r = (x1 - cx).hypot(y1 - cy);
    if r < 1e-6 {
        return vec![[x2, y2]];
    }
    let a0 = (y1 - cy).atan2(x1 - cx);
    let a1 = (y2 - cy).atan2(x2 - cx);
    let mut da = if (x2 - x1).hypot(y2 - y1) < 1e-4 {
        if cw {
            -std::f64::consts::TAU
        } else {
            std::f64::consts::TAU
        }
    } else {
        let mut d = a1 - a0;
        if cw {
            while d >= 0.0 {
                d -= std::f64::consts::TAU;
            }
        } else {
            while d <= 0.0 {
                d += std::f64::consts::TAU;
            }
        }
        d
    };
    if !da.is_finite() {
        da = 0.0;
    }
    let n = ((da.abs() / std::f64::consts::TAU) * steps as f64)
        .ceil()
        .max(4.0) as usize;
    (1..=n)
        .map(|i| {
            let a = a0 + da * (i as f64) / (n as f64);
            [cx + r * a.cos(), cy + r * a.sin()]
        })
        .collect()
}

fn pad_geom_local_bbox(contours_val: &Value) -> [f64; 4] {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut push_pt = |x: f64, y: f64| {
        if x < min_x {
            min_x = x;
        }
        if y < min_y {
            min_y = y;
        }
        if x > max_x {
            max_x = x;
        }
        if y > max_y {
            max_y = y;
        }
    };
    if let Some(contours) = contours_val.as_array() {
        for contour in contours {
            let Some(items) = contour.as_array() else {
                continue;
            };
            let Some(first) = items.first().and_then(Value::as_array) else {
                continue;
            };
            let mut px = first.first().and_then(Value::as_f64).unwrap_or(0.0);
            let mut py = first.get(1).and_then(Value::as_f64).unwrap_or(0.0);
            push_pt(px, py);
            for seg in items.iter().skip(1) {
                let Some(arr) = seg.as_array() else { continue };
                match arr.first().and_then(Value::as_str) {
                    Some("L") => {
                        px = arr.get(1).and_then(Value::as_f64).unwrap_or(px);
                        py = arr.get(2).and_then(Value::as_f64).unwrap_or(py);
                        push_pt(px, py);
                    }
                    Some("A") => {
                        let ex = arr.get(1).and_then(Value::as_f64).unwrap_or(px);
                        let ey = arr.get(2).and_then(Value::as_f64).unwrap_or(py);
                        let cx = arr.get(3).and_then(Value::as_f64).unwrap_or(px);
                        let cy = arr.get(4).and_then(Value::as_f64).unwrap_or(py);
                        let cw = arr.get(5).and_then(Value::as_i64).unwrap_or(0) != 0;
                        for pt in sample_arc_points(px, py, ex, ey, cx, cy, cw, 16) {
                            push_pt(pt[0], pt[1]);
                        }
                        px = ex;
                        py = ey;
                    }
                    _ => {}
                }
            }
        }
    }
    if !min_x.is_finite() {
        [0.0, 0.0, 0.0, 0.0]
    } else {
        [min_x, min_y, max_x, max_y]
    }
}

/// Liang-Barsky segment vs axis-aligned box intersection test.
fn segment_intersects_aabb(
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
) -> bool {
    let dx = x2 - x1;
    let dy = y2 - y1;
    let checks = [
        (-dx, x1 - min_x),
        (dx, max_x - x1),
        (-dy, y1 - min_y),
        (dy, max_y - y1),
    ];
    let mut t0 = 0.0_f64;
    let mut t1 = 1.0_f64;
    for (p, q) in checks {
        if p.abs() < 1e-12 {
            if q < 0.0 {
                return false;
            }
        } else {
            let r = q / p;
            if p < 0.0 {
                if r > t1 {
                    return false;
                }
                if r > t0 {
                    t0 = r;
                }
            } else {
                if r < t0 {
                    return false;
                }
                if r < t1 {
                    t1 = r;
                }
            }
        }
    }
    t0 <= t1
}

/// Estimate nominal lead/ball pitch (mm) from mode of nearest-neighbor pin center distances,
/// ignoring unusually large thermal/exposed pads.
fn estimate_pitch_mm(pins: &[(f64, f64, f64)]) -> Option<f64> {
    if pins.len() < 2 {
        return None;
    }
    let mut areas: Vec<f64> = pins.iter().map(|p| p.2).filter(|a| *a > 0.0).collect();
    let max_area = if !areas.is_empty() {
        areas.sort_by(|a, b| a.total_cmp(b));
        let median = areas[areas.len() / 2];
        median * 4.0
    } else {
        f64::INFINITY
    };
    let filtered: Vec<(f64, f64)> = pins
        .iter()
        .filter(|p| p.2 <= max_area || p.2 <= 0.0)
        .map(|p| (p.0, p.1))
        .collect();
    if filtered.len() < 2 || filtered.len() > 2500 {
        return None;
    }
    let mut buckets: HashMap<i64, usize> = HashMap::new();
    for i in 0..filtered.len() {
        let mut best = f64::INFINITY;
        let (xi, yi) = filtered[i];
        for (j, (xj, yj)) in filtered.iter().enumerate() {
            if i == j {
                continue;
            }
            let d = (xi - xj).hypot(yi - yj);
            if d > 0.05 && d < best {
                best = d;
            }
        }
        if best.is_finite() && best <= 25.4 {
            let key = (best * 100.0).round() as i64;
            *buckets.entry(key).or_insert(0) += 1;
        }
    }
    buckets
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0)))
        .map(|(k, _)| (k as f64) / 100.0)
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn summarize_detail_json(
    source_path: &str,
    source_kind: &str,
    size: u64,
    mtime_ms: u64,
    detail_key: &str,
    detail: &Value,
) -> CachedFootprintMeta {
    let pad_geoms_obj = detail.get("padGeoms").and_then(Value::as_object);
    let mut geom_bboxes: HashMap<&str, [f64; 4]> = HashMap::new();
    if let Some(map) = pad_geoms_obj {
        for (k, v) in map {
            geom_bboxes.insert(k.as_str(), pad_geom_local_bbox(v));
        }
    }

    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut expand = |x0: f64, y0: f64, x1: f64, y1: f64| {
        if x0 < min_x {
            min_x = x0;
        }
        if y0 < min_y {
            min_y = y0;
        }
        if x1 > max_x {
            max_x = x1;
        }
        if y1 > max_y {
            max_y = y1;
        }
    };

    let mut th_count = 0usize;
    let mut smd_count = 0usize;
    let mut padstack_set: BTreeSet<String> = BTreeSet::new();
    let mut top_copper_boxes: Vec<[f64; 4]> = Vec::new();
    let mut pitch_samples: Vec<(f64, f64, f64)> = Vec::new();
    let mut preview_pads_all: Vec<[f64; 5]> = Vec::new();
    let mut has_solder_mask = false;
    let mut has_paste = false;
    let mut missing_mask_pin_count = 0usize;
    let mut missing_paste_pin_count = 0usize;

    let shapes = detail.get("shapes").and_then(Value::as_array);
    let has_pkg_paste_shape = shapes
        .map(|arr| {
            arr.iter().any(|s| {
                s.get("l")
                    .and_then(Value::as_str)
                    .map(|l| l.to_ascii_uppercase().contains("PASTEMASK"))
                    .unwrap_or(false)
            })
        })
        .unwrap_or(false);
    if has_pkg_paste_shape {
        has_paste = true;
    }

    let pins = detail.get("pins").and_then(Value::as_array);
    let pin_count = pins.map(Vec::len).unwrap_or(0);
    if let Some(pin_arr) = pins {
        for pin in pin_arr {
            let x = pin.get("x").and_then(Value::as_f64).unwrap_or(0.0);
            let y = pin.get("y").and_then(Value::as_f64).unwrap_or(0.0);
            let th = pin.get("th").and_then(Value::as_bool).unwrap_or(false);
            if th {
                th_count += 1;
            } else {
                smd_count += 1;
            }
            if let Some(ps) = pin.get("ps").and_then(Value::as_str) {
                if !ps.trim().is_empty() {
                    padstack_set.insert(ps.to_string());
                }
            }
            let pmap = pin.get("p").and_then(Value::as_object);
            let et_id = pmap.and_then(|m| m.get("ET")).and_then(Value::as_str);
            let eb_id = pmap.and_then(|m| m.get("EB")).and_then(Value::as_str);
            let smt_id = pmap.and_then(|m| m.get("SMT")).and_then(Value::as_str);
            let smb_id = pmap.and_then(|m| m.get("SMB")).and_then(Value::as_str);
            let pmt_id = pmap.and_then(|m| m.get("PMT")).and_then(Value::as_str);
            let pmb_id = pmap.and_then(|m| m.get("PMB")).and_then(Value::as_str);

            if smt_id.is_some() || smb_id.is_some() {
                has_solder_mask = true;
            } else if et_id.is_some() || eb_id.is_some() {
                missing_mask_pin_count += 1;
            }
            if pmt_id.is_some() || pmb_id.is_some() {
                has_paste = true;
            } else if !th && (et_id.is_some() || eb_id.is_some()) && !has_pkg_paste_shape {
                missing_paste_pin_count += 1;
            }

            if let Some(et) = et_id.and_then(|id| geom_bboxes.get(id)) {
                let wb = [x + et[0], y + et[1], x + et[2], y + et[3]];
                if (wb[2] - wb[0]) > 1e-4 && (wb[3] - wb[1]) > 1e-4 {
                    top_copper_boxes.push(wb);
                }
            }

            let ref_bb = et_id
                .or(eb_id)
                .or(smt_id)
                .or(smb_id)
                .and_then(|id| geom_bboxes.get(id))
                .copied();
            if let Some(bb) = ref_bb {
                let wx0 = x + bb[0];
                let wy0 = y + bb[1];
                let wx1 = x + bb[2];
                let wy1 = y + bb[3];
                expand(wx0, wy0, wx1, wy1);
                let area = (wx1 - wx0).max(0.0) * (wy1 - wy0).max(0.0);
                pitch_samples.push((x, y, area));
                preview_pads_all.push([
                    round3(wx0),
                    round3(wy0),
                    round3(wx1),
                    round3(wy1),
                    if th { 1.0 } else { 0.0 },
                ]);
            } else if let Some(h) = pin.get("h").and_then(Value::as_object) {
                let hw = h.get("w").and_then(Value::as_f64).unwrap_or(0.0) / 2.0;
                let hh = h.get("h").and_then(Value::as_f64).unwrap_or(0.0) / 2.0;
                if hw > 0.0 || hh > 0.0 {
                    expand(x - hw, y - hh, x + hw, y + hh);
                }
            }
        }
    }

    let mut has_place_bound = false;
    let mut has_silk = false;
    let mut has_assembly = false;
    let mut has_ref_des_silk = false;
    let mut has_ref_des_assy = false;
    let mut silk_over_pad_count = 0usize;
    let mut preview_lines_all: Vec<[f64; 5]> = Vec::new();

    if let Some(shape_arr) = shapes {
        for sh in shape_arr {
            let layer = sh.get("l").and_then(Value::as_str).unwrap_or("");
            let lu = layer.to_ascii_uppercase();
            let kind = if lu.contains("PLACE_BOUND") {
                has_place_bound = true;
                Some(3.0)
            } else if lu.contains("SILKSCREEN") {
                has_silk = true;
                Some(0.0)
            } else if lu.contains("ASSEMBLY") {
                has_assembly = true;
                Some(1.0)
            } else if lu == "ETCH/TOP" {
                Some(2.0)
            } else {
                None
            };
            if let Some(segs) = sh.get("o").and_then(Value::as_array) {
                for seg in segs {
                    let Some(arr) = seg.as_array() else { continue };
                    match arr.first().and_then(Value::as_str) {
                        Some("L") => {
                            let x1 = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let y1 = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let x2 = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            let y2 = arr.get(4).and_then(Value::as_f64).unwrap_or(0.0);
                            expand(x1.min(x2), y1.min(y2), x1.max(x2), y1.max(y2));
                            if let Some(k) = kind {
                                preview_lines_all.push([round3(x1), round3(y1), round3(x2), round3(y2), k]);
                            }
                        }
                        Some("A") => {
                            let x1 = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let y1 = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let x2 = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            let y2 = arr.get(4).and_then(Value::as_f64).unwrap_or(0.0);
                            let cx = arr.get(5).and_then(Value::as_f64).unwrap_or(0.0);
                            let cy = arr.get(6).and_then(Value::as_f64).unwrap_or(0.0);
                            let cw = arr.get(7).and_then(Value::as_i64).unwrap_or(0) != 0;
                            let mut prev = [x1, y1];
                            for pt in sample_arc_points(x1, y1, x2, y2, cx, cy, cw, 12) {
                                expand(prev[0].min(pt[0]), prev[1].min(pt[1]), prev[0].max(pt[0]), prev[1].max(pt[1]));
                                if let Some(k) = kind {
                                    preview_lines_all.push([round3(prev[0]), round3(prev[1]), round3(pt[0]), round3(pt[1]), k]);
                                }
                                prev = pt;
                            }
                        }
                        Some("C") => {
                            let cx = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let cy = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let r = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            expand(cx - r, cy - r, cx + r, cy + r);
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    let paths = detail.get("paths").and_then(Value::as_array);
    if let Some(path_arr) = paths {
        for pa in path_arr {
            let layer = pa.get("l").and_then(Value::as_str).unwrap_or("");
            let lu = layer.to_ascii_uppercase();
            let is_top_silk = lu == "PACKAGE GEOMETRY/SILKSCREEN_TOP";
            let kind = if lu.contains("SILKSCREEN") {
                has_silk = true;
                Some(0.0)
            } else if lu.contains("ASSEMBLY") {
                has_assembly = true;
                Some(1.0)
            } else if lu == "ETCH/TOP" {
                Some(2.0)
            } else if lu.contains("PLACE_BOUND") {
                has_place_bound = true;
                Some(3.0)
            } else {
                None
            };
            if let Some(segs) = pa.get("s").and_then(Value::as_array) {
                for seg in segs {
                    let Some(arr) = seg.as_array() else { continue };
                    match arr.first().and_then(Value::as_str) {
                        Some("L") => {
                            let x1 = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let y1 = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let x2 = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            let y2 = arr.get(4).and_then(Value::as_f64).unwrap_or(0.0);
                            let w = arr.get(5).and_then(Value::as_f64).unwrap_or(0.0);
                            expand(x1.min(x2), y1.min(y2), x1.max(x2), y1.max(y2));
                            if let Some(k) = kind {
                                preview_lines_all.push([round3(x1), round3(y1), round3(x2), round3(y2), k]);
                            }
                            if is_top_silk {
                                let pad_margin = (w * 0.5 - 0.025).max(-0.02);
                                if top_copper_boxes.iter().any(|b| {
                                    segment_intersects_aabb(
                                        x1,
                                        y1,
                                        x2,
                                        y2,
                                        b[0] - pad_margin,
                                        b[1] - pad_margin,
                                        b[2] + pad_margin,
                                        b[3] + pad_margin,
                                    )
                                }) {
                                    silk_over_pad_count += 1;
                                }
                            }
                        }
                        Some("A") => {
                            let x1 = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let y1 = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let x2 = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            let y2 = arr.get(4).and_then(Value::as_f64).unwrap_or(0.0);
                            let cx = arr.get(5).and_then(Value::as_f64).unwrap_or(0.0);
                            let cy = arr.get(6).and_then(Value::as_f64).unwrap_or(0.0);
                            let cw = arr.get(7).and_then(Value::as_i64).unwrap_or(0) != 0;
                            let w = arr.get(8).and_then(Value::as_f64).unwrap_or(0.0);
                            let mut prev = [x1, y1];
                            let mut arc_hit = false;
                            let pad_margin = (w * 0.5 - 0.025).max(-0.02);
                            for pt in sample_arc_points(x1, y1, x2, y2, cx, cy, cw, 12) {
                                expand(prev[0].min(pt[0]), prev[1].min(pt[1]), prev[0].max(pt[0]), prev[1].max(pt[1]));
                                if let Some(k) = kind {
                                    preview_lines_all.push([round3(prev[0]), round3(prev[1]), round3(pt[0]), round3(pt[1]), k]);
                                }
                                if is_top_silk && !arc_hit {
                                    arc_hit = top_copper_boxes.iter().any(|b| {
                                        segment_intersects_aabb(
                                            prev[0],
                                            prev[1],
                                            pt[0],
                                            pt[1],
                                            b[0] - pad_margin,
                                            b[1] - pad_margin,
                                            b[2] + pad_margin,
                                            b[3] + pad_margin,
                                        )
                                    });
                                }
                                prev = pt;
                            }
                            if arc_hit {
                                silk_over_pad_count += 1;
                            }
                        }
                        Some("C") => {
                            let cx = arr.get(1).and_then(Value::as_f64).unwrap_or(0.0);
                            let cy = arr.get(2).and_then(Value::as_f64).unwrap_or(0.0);
                            let r = arr.get(3).and_then(Value::as_f64).unwrap_or(0.0);
                            let w = arr.get(4).and_then(Value::as_f64).unwrap_or(0.0);
                            let rr = if w >= r * 1.9 { r + w * 0.5 } else { r };
                            expand(cx - rr, cy - rr, cx + rr, cy + rr);
                        }
                        _ => {}
                    }
                }
            }
        }
    }

    let texts = detail.get("texts").and_then(Value::as_array);
    if let Some(txt_arr) = texts {
        for tx in txt_arr {
            let lu = tx
                .get("l")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_ascii_uppercase();
            if lu == "REF DES/SILKSCREEN_TOP" {
                has_ref_des_silk = true;
            } else if lu == "REF DES/ASSEMBLY_TOP" {
                has_ref_des_assy = true;
            }
        }
    }

    let b_box_mm = if min_x.is_finite() {
        [round3(min_x), round3(min_y), round3(max_x), round3(max_y)]
    } else if let Some(arr) = detail.get("bBox").and_then(Value::as_array) {
        [
            arr.first().and_then(Value::as_f64).unwrap_or(0.0),
            arr.get(1).and_then(Value::as_f64).unwrap_or(0.0),
            arr.get(2).and_then(Value::as_f64).unwrap_or(0.0),
            arr.get(3).and_then(Value::as_f64).unwrap_or(0.0),
        ]
    } else {
        [0.0; 4]
    };

    let preview_pads = downsample_vec(preview_pads_all, MAX_PREVIEW_PADS);
    let preview_lines = downsample_vec(preview_lines_all, MAX_PREVIEW_LINES);

    let mount_type = match (smd_count > 0, th_count > 0) {
        (true, true) => "MIX",
        (false, true) => "PTH",
        (true, false) => "SMD",
        (false, false) => "NONE",
    }
    .to_string();

    let height_max = detail
        .get("heightMax")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    CachedFootprintMeta {
        source_path: source_path.to_string(),
        source_kind: source_kind.to_string(),
        size,
        mtime_ms,
        detail_key: detail_key.to_string(),
        load_error: None,
        units: detail
            .get("units")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        symbol_type: detail
            .get("symbolType")
            .and_then(Value::as_str)
            .unwrap_or("PACKAGE")
            .to_string(),
        width_mm: round3((b_box_mm[2] - b_box_mm[0]).max(0.0)),
        height_mm: round3((b_box_mm[3] - b_box_mm[1]).max(0.0)),
        b_box_mm,
        pin_count,
        th_count,
        smd_count,
        mount_type,
        estimated_pitch_mm: estimate_pitch_mm(&pitch_samples),
        padstacks: padstack_set.into_iter().collect(),
        has_place_bound,
        place_bound_height_max: height_max,
        has_silk,
        has_assembly,
        has_ref_des_silk,
        has_ref_des_assy,
        has_solder_mask,
        has_paste,
        silk_over_pad_count,
        missing_mask_pin_count,
        missing_paste_pin_count,
        path_count: paths.map(Vec::len).unwrap_or(0),
        shape_count: shapes.map(Vec::len).unwrap_or(0),
        text_count: texts.map(Vec::len).unwrap_or(0),
        preview: Some(FootprintPreview {
            bb: b_box_mm,
            pads: preview_pads,
            lines: preview_lines,
        }),
    }
}

fn downsample_vec<T: Copy>(mut items: Vec<T>, cap: usize) -> Vec<T> {
    if items.len() <= cap {
        return items;
    }
    let step = items.len() as f64 / cap as f64;
    let mut out = Vec::with_capacity(cap);
    for i in 0..cap {
        let idx = ((i as f64) * step) as usize;
        if let Some(v) = items.get(idx) {
            out.push(*v);
        }
    }
    items.clear();
    out
}

fn ingest_exported_detail(
    cache_dir: &Path,
    cache: &mut CachedIndexFile,
    source_path: &str,
    source_kind: &str,
    tmp_json_path: &Path,
) -> Result<(CachedFootprintMeta, Value), String> {
    let meta_fs = fs::metadata(source_path).map_err(|e| format!("无法读取文件信息：{e}"))?;
    let size = meta_fs.len();
    let mtime_ms = file_mtime_ms(&meta_fs);
    let ckey = cache_key_for_path(source_path);
    let detail_key = detail_hash_for_key(&ckey);

    let raw = fs::read_to_string(tmp_json_path).map_err(|e| format!("未生成导出数据：{e}"))?;
    let mut detail: Value = serde_json::from_str(&raw).map_err(|e| format!("JSON 解析失败：{e}"))?;
    let summary = summarize_detail_json(source_path, source_kind, size, mtime_ms, &detail_key, &detail);
    // Write back authoritative union bbox computed from normalized local pad coordinates
    if let Some(obj) = detail.as_object_mut() {
        obj.insert("bBox".into(), serde_json::json!(summary.b_box_mm));
    }
    let dst = cache_dir.join("details").join(format!("{detail_key}.json"));
    if let Ok(compact) = serde_json::to_string(&detail) {
        let _ = fs::write(dst, compact);
    }
    cache.entries.insert(ckey, summary.clone());
    Ok((summary, detail))
}

fn record_load_error(
    cache: &mut CachedIndexFile,
    source_path: &str,
    source_kind: &str,
    message: String,
) {
    let (size, mtime_ms) = fs::metadata(source_path)
        .map(|m| (m.len(), file_mtime_ms(&m)))
        .unwrap_or((0, 0));
    let ckey = cache_key_for_path(source_path);
    let detail_key = detail_hash_for_key(&ckey);
    cache.entries.insert(
        ckey,
        CachedFootprintMeta {
            source_path: source_path.to_string(),
            source_kind: source_kind.to_string(),
            size,
            mtime_ms,
            detail_key,
            load_error: Some(message),
            units: String::new(),
            symbol_type: String::new(),
            width_mm: 0.0,
            height_mm: 0.0,
            b_box_mm: [0.0; 4],
            pin_count: 0,
            th_count: 0,
            smd_count: 0,
            mount_type: "NONE".into(),
            estimated_pitch_mm: None,
            padstacks: Vec::new(),
            has_place_bound: false,
            place_bound_height_max: None,
            has_silk: false,
            has_assembly: false,
            has_ref_des_silk: false,
            has_ref_des_assy: false,
            has_solder_mask: false,
            has_paste: false,
            silk_over_pad_count: 0,
            missing_mask_pin_count: 0,
            missing_paste_pin_count: 0,
            path_count: 0,
            shape_count: 0,
            text_count: 0,
            preview: None,
        },
    );
}

// =============================================================================
// Embedded Allegro SKILL Runtime (Streaming Export, Compile, Normalize, Edit)
// =============================================================================

const SKILL_COMMON_LIB: &str = r#"
; BoomFlow Footprint Workbench - Streaming SKILL runtime (SPB 16.6 - 24.1)
procedure(bfh_jsonEsc(str)
    let((s)
        s = or(str "")
        unless(stringp(s) s = sprintf(nil "%L" s))
        rexCompile("\\\\")
        s = rexReplace(s "\\\\\\\\" 0)
        rexCompile("\"")
        s = rexReplace(s "\\\\\"" 0)
        rexCompile("\r")
        s = rexReplace(s "" 0)
        rexCompile("\n")
        s = rexReplace(s "\\\\n" 0)
        rexCompile("\t")
        s = rexReplace(s "\\\\t" 0)
        s
    )
)

procedure(bfh_wStr(port str)
    fprintf(port "\"%s\"" bfh_jsonEsc(str))
)

procedure(bfh_fmt(v)
    let((r s)
        r = round(float(v) * 1000.0) / 1000.0
        when(r == -0.0 r = 0.0)
        s = sprintf(nil "%.3f" r)
        rexCompile("0+$")
        s = rexReplace(s "" 1)
        rexCompile("\\.$")
        s = rexReplace(s "" 1)
        if(s == "-0" || s == "" then "0" else s)
    )
)

procedure(bfh_toMm()
    let((u name)
        u = axlDBGetDesignUnits()
        name = lowerCase(or(car(u) "mils"))
        cond(
            (name == "millimeters" 1.0)
            (name == "mils" 0.0254)
            (name == "inches" 25.4)
            (name == "microns" 0.001)
            (name == "centimeters" 10.0)
            (t 0.0254)
        )
    )
)

procedure(bfh_serRPath(rp scale dx dy)
    let((segs items first pt ctr cw)
        segs = axlPathGetPathSegs(rp)
        items = nil
        first = t
        foreach(s segs
            pt = axlPathSegGetEndPoint(s)
            ctr = axlPathSegGetArcCenter(s)
            cw = axlPathSegGetArcClockwise(s)
            if(first then
                items = cons(sprintf(nil "[%s,%s]"
                    bfh_fmt((car(pt) + dx) * scale)
                    bfh_fmt((cadr(pt) + dy) * scale)) items)
                first = nil
            else
                if(ctr then
                    items = cons(sprintf(nil "[\"A\",%s,%s,%s,%s,%d]"
                        bfh_fmt((car(pt) + dx) * scale)
                        bfh_fmt((cadr(pt) + dy) * scale)
                        bfh_fmt((car(ctr) + dx) * scale)
                        bfh_fmt((cadr(ctr) + dy) * scale)
                        if(cw 1 0)) items)
                else
                    items = cons(sprintf(nil "[\"L\",%s,%s]"
                        bfh_fmt((car(pt) + dx) * scale)
                        bfh_fmt((cadr(pt) + dy) * scale)) items)
                )
            )
        )
        sprintf(nil "[%s]" buildString(reverse(items) ","))
    )
)

procedure(bfh_serCircleContour(cx cy r scale)
    let((sx sy scx scy)
        sx = bfh_fmt((cx + r) * scale)
        sy = bfh_fmt(cy * scale)
        scx = bfh_fmt(cx * scale)
        scy = bfh_fmt(cy * scale)
        sprintf(nil "[[%s,%s],[\"A\",%s,%s,%s,%s,0]]" sx sy sx sy scx scy)
    )
)

procedure(bfh_serPadFig(pin layer scale subtractPinXy)
    let((pad figs dx dy pxy poly pb fb pcx pcy fcx fcy contours orad irad ox oy)
        pad = errset(axlDBGetPad(pin layer "regular") nil)
        pad = when(listp(pad) car(pad))
        pxy = pin->xy
        when(pad && pad->figureName != "NULL"
            cond(
                (pad->figureName == "DONUT" && pad->inside && pad->bBox
                    orad = abs(caadr(pad->bBox) - caar(pad->bBox)) / 2.0
                    irad = float(pad->inside) / 2.0
                    ox = if(pad->offset car(pad->offset) 0.0)
                    oy = if(pad->offset cadr(pad->offset) 0.0)
                    when(orad > 0.0
                        if(irad > 0.0 && irad < orad then
                            sprintf(nil "[%s,%s]"
                                bfh_serCircleContour(ox oy orad scale)
                                bfh_serCircleContour(ox oy irad scale))
                        else
                            sprintf(nil "[%s]" bfh_serCircleContour(ox oy orad scale))
                        )
                    )
                )
                (pad->figure
                    figs = if(listp(pad->figure) pad->figure list(pad->figure))
                    if(subtractPinXy then
                        ; For pins on an open .dra design, axlDBGetPad->figure already includes pin->xy.
                        dx = -float(car(pxy))
                        dy = -float(cadr(pxy))
                    else
                        ; For pins on a loaded .psm symdef, axlDBGetPad->figure is already pin-local.
                        dx = 0.0
                        dy = 0.0
                        when(pad->offset && (car(pad->offset) != 0.0 || cadr(pad->offset) != 0.0)
                            poly = errset(axlPolyFromDB(pin ?layer layer ?padType 'REGULAR) nil)
                            poly = when(listp(poly) && listp(car(poly)) caar(poly))
                            when(poly && poly->bBox && pad->bBox
                                pb = poly->bBox
                                fb = pad->bBox
                                pcx = (caar(pb) + caadr(pb)) / 2.0 - car(pxy)
                                pcy = (cadar(pb) + cadadr(pb)) / 2.0 - cadr(pxy)
                                fcx = (caar(fb) + caadr(fb)) / 2.0
                                fcy = (cadar(fb) + cadadr(fb)) / 2.0
                                dx = pcx - fcx
                                dy = pcy - fcy
                            )
                        )
                    )
                    contours = nil
                    foreach(rp figs
                        when(rp
                            contours = cons(bfh_serRPath(rp scale dx dy) contours)
                        )
                    )
                    when(contours
                        sprintf(nil "[%s]" buildString(reverse(contours) ","))
                    )
                )
                (t nil)
            )
        )
    )
)

procedure(bfh_writeDbSegs(port segs scale includeWidth)
    let((first se p1 p2 ctr r cw w)
        fprintf(port "[")
        first = t
        foreach(s segs
            w = or(s->width 0.0)
            cond(
                (s->isCircle && s->xy && s->radius
                    unless(first fprintf(port ","))
                    first = nil
                    ctr = s->xy
                    r = s->radius
                    if(includeWidth then
                        fprintf(port "[\"C\",%s,%s,%s,%s]"
                            bfh_fmt(car(ctr) * scale) bfh_fmt(cadr(ctr) * scale)
                            bfh_fmt(r * scale) bfh_fmt(w * scale))
                    else
                        fprintf(port "[\"C\",%s,%s,%s]"
                            bfh_fmt(car(ctr) * scale) bfh_fmt(cadr(ctr) * scale)
                            bfh_fmt(r * scale))
                    )
                )
                ((s->objType == "arc" || s->radius) && s->startEnd && s->xy
                    unless(first fprintf(port ","))
                    first = nil
                    se = s->startEnd
                    p1 = car(se)
                    p2 = cadr(se)
                    ctr = s->xy
                    cw = if(s->isClockwise 1 0)
                    if(includeWidth then
                        fprintf(port "[\"A\",%s,%s,%s,%s,%s,%s,%d,%s]"
                            bfh_fmt(car(p1) * scale) bfh_fmt(cadr(p1) * scale)
                            bfh_fmt(car(p2) * scale) bfh_fmt(cadr(p2) * scale)
                            bfh_fmt(car(ctr) * scale) bfh_fmt(cadr(ctr) * scale)
                            cw bfh_fmt(w * scale))
                    else
                        fprintf(port "[\"A\",%s,%s,%s,%s,%s,%s,%d]"
                            bfh_fmt(car(p1) * scale) bfh_fmt(cadr(p1) * scale)
                            bfh_fmt(car(p2) * scale) bfh_fmt(cadr(p2) * scale)
                            bfh_fmt(car(ctr) * scale) bfh_fmt(cadr(ctr) * scale)
                            cw)
                    )
                )
                (s->startEnd
                    unless(first fprintf(port ","))
                    first = nil
                    se = s->startEnd
                    p1 = car(se)
                    p2 = cadr(se)
                    if(includeWidth then
                        fprintf(port "[\"L\",%s,%s,%s,%s,%s]"
                            bfh_fmt(car(p1) * scale) bfh_fmt(cadr(p1) * scale)
                            bfh_fmt(car(p2) * scale) bfh_fmt(cadr(p2) * scale)
                            bfh_fmt(w * scale))
                    else
                        fprintf(port "[\"L\",%s,%s,%s,%s]"
                            bfh_fmt(car(p1) * scale) bfh_fmt(cadr(p1) * scale)
                            bfh_fmt(car(p2) * scale) bfh_fmt(cadr(p2) * scale))
                    )
                )
            )
        )
        fprintf(port "]")
    )
)

procedure(bfh_writeTextStrokes(port txtObj scale)
    let((plRes pathLists firstLine firstPt segs pt)
        fprintf(port "[")
        when(stringp(txtObj->text) && strlen(txtObj->text) > 0 && strlen(txtObj->text) <= 100
            plRes = errset(axlText2Lines(txtObj) nil)
            pathLists = when(listp(plRes) car(plRes))
            firstLine = t
            foreach(pathList pathLists
                foreach(rp if(listp(pathList) pathList list(pathList))
                    segs = errset(axlPathGetPathSegs(rp) nil)
                    segs = when(listp(segs) car(segs))
                    when(segs && length(segs) >= 2
                        unless(firstLine fprintf(port ","))
                        firstLine = nil
                        fprintf(port "[")
                        firstPt = t
                        foreach(seg segs
                            pt = axlPathSegGetEndPoint(seg)
                            when(pt
                                unless(firstPt fprintf(port ","))
                                firstPt = nil
                                fprintf(port "[%s,%s]" bfh_fmt(car(pt) * scale) bfh_fmt(cadr(pt) * scale))
                            )
                        )
                        fprintf(port "]")
                    )
                )
            )
        )
        fprintf(port "]")
    )
)

procedure(bfh_writeTextBlocks(port scale)
    let((first i tbId tb)
        fprintf(port "[")
        first = t
        for(i 1 64
            tbId = sprintf(nil "%d" i)
            tb = errset(axlGetParam(sprintf(nil "paramTextBlock:%s" tbId)) nil)
            tb = when(listp(tb) car(tb))
            when(tb && tb->height && tb->height > 0.0
                unless(first fprintf(port ","))
                first = nil
                fprintf(port "{\"id\":\"%s\",\"h\":%s,\"w\":%s,\"pw\":%s}"
                    tbId
                    bfh_fmt(tb->height * scale)
                    bfh_fmt(or(tb->width tb->height * 0.65) * scale)
                    bfh_fmt(or(tb->photoWidth 0.0) * scale))
            )
        )
        fprintf(port "]")
    )
)

procedure(bfh_streamExport(outPath symName symType pins graphics subtractPinXy includeTextBlocks @optional (includeStrokes t))
    let((port scale uInfo padMap padOrder padIdx layerPairs layerSet pinRefs heightMax first pfirst)
        scale = bfh_toMm()
        uInfo = axlDBGetDesignUnits()
        padMap = makeTable("bfhPadMap" nil)
        padOrder = tconc(nil nil)
        padIdx = 0
        layerSet = makeTable("bfhLayers" t)
        heightMax = nil
        layerPairs = '(
            ("ET" "ETCH/TOP")
            ("EB" "ETCH/BOTTOM")
            ("SMT" "PIN/SOLDERMASK_TOP")
            ("SMB" "PIN/SOLDERMASK_BOTTOM")
            ("PMT" "PIN/PASTEMASK_TOP")
            ("PMB" "PIN/PASTEMASK_BOTTOM")
        )

        ; Collect deduplicated pad contours first so we can stream padGeoms cleanly
        pinRefs = tconc(nil nil)
        foreach(p pins
            let((pl raw id)
                pl = nil
                foreach(lp layerPairs
                    raw = bfh_serPadFig(p cadr(lp) scale subtractPinXy)
                    when(raw
                        id = padMap[raw]
                        unless(id
                            id = sprintf(nil "g%d" padIdx)
                            padIdx = padIdx + 1
                            padMap[raw] = id
                            tconc(padOrder list(id raw))
                        )
                        pl = cons(list(car(lp) id) pl)
                    )
                )
                tconc(pinRefs list(p reverse(pl)))
            )
        )

        foreach(ch graphics
            let((ly hProp)
                ly = or(ch->layer "")
                when(ly != "" layerSet[ly] = t)
                when(!heightMax && member(ch->objType '("shape" "polygon" "rectangle")) && upperCase(ly) == "PACKAGE GEOMETRY/PLACE_BOUND_TOP"
                    hProp = errset(ch->prop->PACKAGE_HEIGHT_MAX nil)
                    hProp = when(listp(hProp) car(hProp))
                    when(hProp
                        heightMax = if(stringp(hProp) hProp sprintf(nil "%L" hProp))
                    )
                )
            )
        )

        port = outfile(outPath "w")
        when(port
            fprintf(port "{\"name\":")
            bfh_wStr(port or(symName ""))
            fprintf(port ",\"symbolType\":")
            bfh_wStr(port or(symType "PACKAGE"))
            fprintf(port ",\"sourceKind\":")
            bfh_wStr(port if(subtractPinXy "dra" "psm"))
            fprintf(port ",\"units\":")
            bfh_wStr(port sprintf(nil "%s (%L)" or(car(uInfo) "mils") cadr(uInfo)))
            fprintf(port ",\"heightMax\":")
            if(heightMax then bfh_wStr(port heightMax) else fprintf(port "null"))

            fprintf(port ",\"layers\":[")
            let((lKeys)
                lKeys = nil
                foreach(k layerSet lKeys = cons(k lKeys))
                first = t
                foreach(k sort(lKeys 'alphalessp)
                    unless(first fprintf(port ","))
                    first = nil
                    bfh_wStr(port k)
                )
            )
            fprintf(port "]")

            fprintf(port ",\"textBlocks\":")
            if(includeTextBlocks then bfh_writeTextBlocks(port scale) else fprintf(port "[]"))

            fprintf(port ",\"padGeoms\":{")
            first = t
            foreach(entry cdr(car(padOrder))
                unless(first fprintf(port ","))
                first = nil
                fprintf(port "\"%s\":%s" car(entry) cadr(entry))
            )
            fprintf(port "}")

            fprintf(port ",\"pins\":[")
            first = t
            foreach(pr cdr(car(pinRefs))
                let((p pl ps xy ht dw dh dox doy)
                    p = car(pr)
                    pl = cadr(pr)
                    ps = p->definition
                    xy = p->xy
                    unless(first fprintf(port ","))
                    first = nil
                    fprintf(port "{\"n\":")
                    bfh_wStr(port or(p->number ""))
                    fprintf(port ",\"x\":%s,\"y\":%s,\"r\":%s,\"ps\":"
                        bfh_fmt(car(xy) * scale)
                        bfh_fmt(cadr(xy) * scale)
                        bfh_fmt(or(p->rotation 0.0)))
                    bfh_wStr(port if(ps or(ps->name "") ""))
                    fprintf(port ",\"th\":%s,\"p\":{" if(ps && ps->isThrough "true" "false"))
                    pfirst = t
                    foreach(pair pl
                        unless(pfirst fprintf(port ","))
                        pfirst = nil
                        fprintf(port "\"%s\":\"%s\"" car(pair) cadr(pair))
                    )
                    fprintf(port "},\"h\":")
                    if(ps then
                        ht = lowerCase(or(ps->holeType ""))
                        dw = or(ps->drillSizeWidth ps->drillDiameter 0.0)
                        dh = or(ps->drillSizeHeight ps->drillDiameter 0.0)
                        if(ht != "" && ht != "none" && (dw > 0.0 || dh > 0.0) then
                            dox = if(ps->drillOffset car(ps->drillOffset) 0.0)
                            doy = if(ps->drillOffset cadr(ps->drillOffset) 0.0)
                            fprintf(port "{\"t\":")
                            bfh_wStr(port ht)
                            fprintf(port ",\"w\":%s,\"h\":%s,\"ox\":%s,\"oy\":%s}"
                                bfh_fmt(dw * scale) bfh_fmt(dh * scale)
                                bfh_fmt(dox * scale) bfh_fmt(doy * scale))
                        else
                            fprintf(port "null")
                        )
                    else
                        fprintf(port "null")
                    )
                    fprintf(port "}")
                )
            )
            fprintf(port "]\n")

            fprintf(port ",\"paths\":[")
            first = t
            foreach(ch graphics
                when(member(ch->objType '("path" "line" "cline")) && ch->segments
                    unless(first fprintf(port ","))
                    first = nil
                    fprintf(port "{\"l\":")
                    bfh_wStr(port or(ch->layer ""))
                    fprintf(port ",\"s\":")
                    bfh_writeDbSegs(port ch->segments scale t)
                    fprintf(port "}")
                )
            )
            fprintf(port "]\n")

            fprintf(port ",\"shapes\":[")
            first = t
            foreach(ch graphics
                when(member(ch->objType '("shape" "polygon" "rectangle")) && ch->segments
                    let((vfirst)
                        unless(first fprintf(port ","))
                        first = nil
                        fprintf(port "{\"l\":")
                        bfh_wStr(port or(ch->layer ""))
                        fprintf(port ",\"o\":")
                        bfh_writeDbSegs(port ch->segments scale nil)
                        fprintf(port ",\"v\":[")
                        vfirst = t
                        foreach(v ch->voids
                            when(v->segments
                                unless(vfirst fprintf(port ","))
                                vfirst = nil
                                bfh_writeDbSegs(port v->segments scale nil)
                            )
                        )
                        fprintf(port "]}")
                    )
                )
            )
            fprintf(port "]\n")

            fprintf(port ",\"texts\":[")
            first = t
            foreach(ch graphics
                when(ch->objType == "text" && ch->text && ch->xy
                    let((tb th tw pw)
                        tb = when(ch->textBlock errset(axlGetParam(sprintf(nil "paramTextBlock:%s" ch->textBlock)) nil))
                        tb = when(listp(tb) car(tb))
                        th = if(tb && tb->height tb->height * scale 0.8)
                        tw = if(tb && tb->width tb->width * scale 0.5)
                        pw = if(tb && tb->photoWidth tb->photoWidth * scale 0.1)
                        unless(first fprintf(port ","))
                        first = nil
                        fprintf(port "{\"l\":")
                        bfh_wStr(port or(ch->layer ""))
                        fprintf(port ",\"t\":")
                        bfh_wStr(port ch->text)
                        fprintf(port ",\"x\":%s,\"y\":%s,\"r\":%s,\"j\":"
                            bfh_fmt(car(ch->xy) * scale)
                            bfh_fmt(cadr(ch->xy) * scale)
                            bfh_fmt(or(ch->rotation 0.0)))
                        bfh_wStr(port or(ch->justify "LEFT"))
                        fprintf(port ",\"m\":%s,\"h\":%s,\"w\":%s,\"pw\":%s,\"tb\":"
                            if(ch->isMirrored "true" "false")
                            bfh_fmt(th) bfh_fmt(tw) bfh_fmt(pw))
                        bfh_wStr(port or(ch->textBlock "1"))
                        fprintf(port ",\"st\":")
                        if(includeStrokes then bfh_writeTextStrokes(port ch scale) else fprintf(port "[]"))
                        fprintf(port "}")
                    )
                )
            )
            fprintf(port "]}")
            close(port)
            t
        )
    )
)

procedure(bfh_collectOpenDraObjects()
    let((objs)
        axlVisibleDesign(t)
        axlClearSelSet()
        axlSetFindFilter(
            ?enabled '("noall" "pins" "lines" "shapes" "text" "vias" "clines")
            ?onButtons '("all")
        )
        objs = axlGetSelSet(axlAddSelectAll())
        axlClearSelSet()
        objs
    )
)

procedure(bfh_exportCurrentDra(outPath @optional (includeRich t))
    let((objs pins graphics)
        axlDBRefreshId(nil)
        objs = bfh_collectOpenDraObjects()
        pins = nil
        graphics = nil
        foreach(o objs
            if(o->objType == "pin" then
                pins = cons(o pins)
            else
                graphics = cons(o graphics)
            )
        )
        bfh_streamExport(outPath axlCurrentDesign() axlDesignType(t) reverse(pins) reverse(graphics) t includeRich includeRich)
    )
)

procedure(bfh_replaceTextObj(txtObj newText newXy newRot newJust newMir newTb)
    let((layer orient res)
        layer = txtObj->layer
        orient = make_axlTextOrientation(
            ?textBlock or(newTb "1")
            ?rotation float(or(newRot 0.0))
            ?mirrored if(newMir t nil)
            ?justify lowerCase(or(newJust "left"))
        )
        res = errset(axlDBCreateText(newText newXy orient layer nil) nil)
        when(listp(res) && caar(res)
            axlDeleteObject(txtObj)
            caar(res)
        )
    )
)
"#;

fn skill_path_list_expr(dirs: &[String], cadence_root: Option<&Path>, extra: &[String]) -> String {
    let mut all = Vec::new();
    let mut seen = HashSet::new();
    for d in extra.iter().chain(dirs.iter()) {
        let trimmed = d.trim();
        if trimmed.is_empty() {
            continue;
        }
        let sp = bridge::to_skill_path(trimmed);
        let key = sp.to_ascii_lowercase();
        if seen.insert(key) {
            all.push(bridge::to_skill_literal(&sp));
        }
    }
    if let Some(root) = cadence_root {
        for rel in ["share/local/pcb/padstacks", "share/pcb/pcb_lib/symbols"] {
            let p = root.join(rel);
            if p.is_dir() {
                let sp = bridge::to_skill_path(&p.to_string_lossy());
                if seen.insert(sp.to_ascii_lowercase()) {
                    all.push(bridge::to_skill_literal(&sp));
                }
            }
        }
    }
    if all.is_empty() {
        "'(\".\")".to_string()
    } else {
        format!("list({})", all.join(" "))
    }
}

fn write_runner_scr(scr_path: &Path, il_path: &Path) -> CommandResult<()> {
    let il_lit = bridge::to_skill_path_literal(&il_path.to_string_lossy());
    let src = format!("setwindow pcb\nskill (load {il_lit})\nskill (axlKillDesign)\nexit\n");
    fs::write(scr_path, src).map_err(|e| {
        CommandError::new(
            "SKILL_SCR_WRITE_FAILED",
            "Failed to write Allegro runner script.",
            e.to_string(),
        )
    })
}

fn new_temp_work_dir(prefix: &str) -> CommandResult<PathBuf> {
    let dir = std::env::temp_dir()
        .join("boomflow_footprint_hub")
        .join(format!("{prefix}_{}", uuid::Uuid::new_v4().simple()));
    fs::create_dir_all(&dir).map_err(|e| {
        CommandError::new(
            "WORK_DIR_CREATE_FAILED",
            "Failed to create temporary Allegro work directory.",
            e.to_string(),
        )
    })?;
    Ok(dir)
}

fn make_backup_copy(dra_path: &Path) -> CommandResult<String> {
    let parent = dra_path.parent().ok_or_else(|| {
        CommandError::new("INVALID_DRA_PATH", "Invalid .dra file path.", "")
    })?;
    let stem = dra_path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("symbol");
    let backup_dir = parent.join(".boomflow_backup");
    fs::create_dir_all(&backup_dir).map_err(|e| {
        CommandError::new(
            "BACKUP_DIR_FAILED",
            "无法创建封装备份目录 .boomflow_backup。",
            e.to_string(),
        )
    })?;
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let dst = backup_dir.join(format!("{stem}_{ts}.dra"));
    fs::copy(dra_path, &dst).map_err(|e| {
        CommandError::new(
            "BACKUP_COPY_FAILED",
            format!("备份封装失败：{}", dra_path.display()),
            e.to_string(),
        )
    })?;
    Ok(system::normalize_windows_path(dst.to_string_lossy()))
}

fn parse_receipt_lines(path: &Path) -> HashMap<usize, (String, String)> {
    let mut map = HashMap::new();
    let Ok(text) = fs::read_to_string(path) else {
        return map;
    };
    for line in text.lines() {
        let mut parts = line.splitn(3, '\t');
        let Some(tag) = parts.next() else { continue };
        let Some(idx_str) = parts.next() else { continue };
        let msg = parts.next().unwrap_or("").to_string();
        if let Ok(idx) = idx_str.parse::<usize>() {
            map.insert(idx, (tag.to_string(), msg));
        }
    }
    map
}

#[derive(Clone)]
struct ExportTarget {
    /// Canonical primary file path used for cache key & (size, mtime) validation.
    source_path: String,
    source_kind: String, // "dra" | "psm"
    /// Optional up-to-date compiled .psm allowing fast single-board `axlLoadSymbol` export
    /// without opening/locking the full `.dra` database on disk.
    psm_fast_path: Option<String>,
    stem: String,
}

fn ensure_gui_common_lib_file() -> CommandResult<(String, PathBuf)> {
    let mut hasher = Sha256::new();
    hasher.update(SKILL_COMMON_LIB.as_bytes());
    let version = hex::encode(hasher.finalize())[..12].to_string();
    let path = std::env::temp_dir().join(format!("boomflow_bfh_lib_{version}.il"));
    if !path.is_file() {
        let tmp = path.with_extension("il.tmp");
        fs::write(&tmp, SKILL_COMMON_LIB).map_err(|e| {
            CommandError::new("SKILL_WRITE_FAILED", "Failed to cache GUI SKILL library.", e.to_string())
        })?;
        let _ = fs::rename(&tmp, &path);
    }
    Ok((version, path))
}

fn probe_gui_layout_port(app: &AppHandle) -> Option<u16> {
    let ports = bridge::candidate_allegro_layout_ports();
    if ports.is_empty() {
        return None;
    }
    let expr = r#"let((dt ok) dt = upperCase(or(axlDesignType(nil) "")) ok = if(getd('axlOKToProceed) then axlOKToProceed() else t) if(and(equal(dt "LAYOUT") ok) then "LAYOUT_OK" else dt))"#;
    for port in ports {
        if let Ok(res) = bridge::allegro_expression_on_port(app, port, expr, 1_200) {
            let text = res
                .result
                .as_ref()
                .map(bridge::normalize_skill_result_text)
                .unwrap_or_default();
            if text.eq_ignore_ascii_case("LAYOUT_OK") {
                return Some(port);
            }
        }
    }
    None
}

fn collect_target_extra_dirs(targets: &[ExportTarget]) -> Vec<String> {
    let mut extra_dirs = Vec::new();
    for t in targets {
        if let Some(p) = Path::new(&t.source_path).parent() {
            extra_dirs.push(p.to_string_lossy().to_string());
        }
        if let Some(pf) = &t.psm_fast_path {
            if let Some(p) = Path::new(pf).parent() {
                extra_dirs.push(p.to_string_lossy().to_string());
            }
        }
    }
    extra_dirs
}

#[allow(clippy::too_many_arguments)]
fn render_gui_psm_export_skill(
    lib_version: &str,
    lib_path: &Path,
    receipt_path: &Path,
    out_dir: &Path,
    targets: &[ExportTarget],
    pad_expr: &str,
    psm_expr: &str,
    include_rich_text: bool,
) -> String {
    let ver_lit = bridge::to_skill_literal(lib_version);
    let lib_lit = bridge::to_skill_path_literal(&lib_path.to_string_lossy());
    let rpt_lit = bridge::to_skill_path_literal(&receipt_path.to_string_lossy());
    let rich_sym = if include_rich_text { "t" } else { "nil" };

    let mut skill = String::new();
    let _ = writeln!(
        skill,
        r#"unless(and(boundp('bfh_libVersion) equal(bfh_libVersion {ver_lit}) getd('bfh_streamExport))
    load({lib_lit})
    bfh_libVersion = {ver_lit}
)
let((rpt dt ok origPad origPsm existingSyms)
    rpt = outfile({rpt_lit} "w")
    dt = upperCase(or(axlDesignType(nil) ""))
    ok = if(getd('axlOKToProceed) then axlOKToProceed() else t)
    if(and(rpt equal(dt "LAYOUT") ok) then
        origPad = axlGetVariableList("padpath")
        origPsm = axlGetVariableList("psmpath")
        existingSyms = makeTable('bfhExist nil)
        foreach(s axlDBGetDesign()->symdefs
            when(s->name
                existingSyms[upperCase(s->name)] = t
            )
        )
        errset(
            progn(
                axlSetVariable("padpath" {pad_expr})
                axlSetVariable("psmpath" {psm_expr})"#
    );

    for (idx, t) in targets.iter().enumerate() {
        let out_file = out_dir.join(format!("{idx}.json"));
        let out_lit = bridge::to_skill_path_literal(&out_file.to_string_lossy());
        let stem_lit = bridge::to_skill_literal(&t.stem);
        let _ = writeln!(
            skill,
            r#"                if(existingSyms[upperCase({stem_lit})] then
                    fprintf(rpt "SKIP\t{idx}\texists\n")
                else
                    let((txMark sd exported rolledBack valid)
                        txMark = when(getd('axlDBTransactionStart) car(errset(axlDBTransactionStart() nil)))
                        sd = errset(axlLoadSymbol("package" {stem_lit}) nil)
                        sd = when(listp(sd) car(sd))
                        if(sd then
                            exported = errset(bfh_streamExport({out_lit} sd->name "PACKAGE" sd->pins sd->children nil nil {rich_sym}) nil)
                            if(listp(exported) && car(exported) then
                                fprintf(rpt "OKP\t{idx}\t\n")
                            else
                                fprintf(rpt "SKIP\t{idx}\texport_failed\n")
                            )
                        else
                            fprintf(rpt "SKIP\t{idx}\tload_failed\n")
                        )
                        rolledBack = when(and(txMark getd('axlDBTransactionRollback))
                            car(errset(axlDBTransactionRollback(txMark) nil))
                        )
                        when(and(sd !rolledBack)
                            valid = if(getd('axlDBIsId) then car(errset(axlDBIsId(sd) nil)) else t)
                            when(and(valid null(sd->instances))
                                errset(axlDeleteObject(sd) nil)
                            )
                        )
                    )
                )"#
        );
    }

    let _ = writeln!(
        skill,
        r#"            )
            t
        )
        if(origPad then
            axlSetVariable("padpath" origPad)
        else
            when(getd('axlUnsetVariable) axlUnsetVariable("padpath"))
        )
        if(origPsm then
            axlSetVariable("psmpath" origPsm)
        else
            when(getd('axlUnsetVariable) axlUnsetVariable("psmpath"))
        )
    else
        when(rpt fprintf(rpt "SKIP_GUI\t0\tnot_ready\n"))
    )
    when(rpt close(rpt))
    "BFH_GUI_DONE"
)"#
    );
    skill
}

struct GuiExportOutcome {
    exported: Vec<(String, PathBuf)>,
    remaining: Vec<ExportTarget>,
    work_dirs: Vec<PathBuf>,
    port_used: Option<u16>,
}

/// Opportunistically exports `.psm`-eligible targets through an already-connected Allegro GUI
/// `LAYOUT` session without mutating the open board (skips symbols already embedded in the board,
/// saves/restores `padpath`/`psmpath`, and rolls back each load transaction). Any target skipped
/// or unsupported is returned in `remaining` for the headless worker.
fn try_export_via_gui_bridge(
    app: &AppHandle,
    cadence_root: Option<&Path>,
    config: &FootprintHubConfig,
    targets: &[ExportTarget],
    include_rich_text: bool,
    cancel_flag: Option<&AtomicBool>,
) -> GuiExportOutcome {
    let mut psm_candidates = Vec::new();
    let mut remaining = Vec::new();
    for t in targets {
        if t.source_kind == "psm" || t.psm_fast_path.is_some() {
            psm_candidates.push(t.clone());
        } else {
            remaining.push(t.clone());
        }
    }
    if psm_candidates.is_empty() {
        return GuiExportOutcome {
            exported: Vec::new(),
            remaining,
            work_dirs: Vec::new(),
            port_used: None,
        };
    }
    let ports = bridge::candidate_allegro_layout_ports();
    if ports.is_empty() {
        remaining.extend(psm_candidates);
        return GuiExportOutcome {
            exported: Vec::new(),
            remaining,
            work_dirs: Vec::new(),
            port_used: None,
        };
    }
    let Ok((lib_version, lib_path)) = ensure_gui_common_lib_file() else {
        remaining.extend(psm_candidates);
        return GuiExportOutcome {
            exported: Vec::new(),
            remaining,
            work_dirs: Vec::new(),
            port_used: None,
        };
    };

    let mut exported = Vec::new();
    let mut work_dirs = Vec::new();
    let mut active_port: Option<u16> = None;

    // Keep each GUI RPC brief so an interactive Allegro window stays responsive.
    const GUI_SUB_BATCH: usize = 25;
    for (chunk_idx, sub) in psm_candidates.chunks(GUI_SUB_BATCH).enumerate() {
        if cancel_flag.map(|f| f.load(Ordering::SeqCst)).unwrap_or(false) {
            remaining.extend(psm_candidates[chunk_idx * GUI_SUB_BATCH..].iter().cloned());
            break;
        }
        let Ok(work_dir) = new_temp_work_dir("gui") else {
            remaining.extend(sub.iter().cloned());
            continue;
        };
        let out_dir = work_dir.join("out");
        let _ = fs::create_dir_all(&out_dir);
        let il_path = work_dir.join("gui_job.il");
        let receipt_path = work_dir.join("receipt.txt");
        let extra_dirs = collect_target_extra_dirs(sub);
        let pad_expr = skill_path_list_expr(&config.pad_dirs, cadence_root, &extra_dirs);
        let psm_expr = skill_path_list_expr(&config.psm_dirs, cadence_root, &extra_dirs);
        let skill = render_gui_psm_export_skill(
            &lib_version,
            &lib_path,
            &receipt_path,
            &out_dir,
            sub,
            &pad_expr,
            &psm_expr,
            include_rich_text,
        );
        if fs::write(&il_path, skill).is_err() {
            let _ = fs::remove_dir_all(&work_dir);
            remaining.extend(sub.iter().cloned());
            continue;
        }
        let load_expr = format!(
            "load({})",
            bridge::to_skill_path_literal(&il_path.to_string_lossy())
        );
        let timeout_ms = (8_000 + (sub.len() as u64) * 1_500).min(90_000);
        let try_ports: Vec<u16> = if let Some(p) = active_port {
            vec![p]
        } else {
            ports.clone()
        };

        let mut handled = false;
        let mut receipts = HashMap::new();
        for port in try_ports {
            let _ = fs::remove_file(&receipt_path);
            if bridge::allegro_expression_on_port(app, port, &load_expr, timeout_ms).is_err() {
                continue;
            }
            let parsed = parse_receipt_lines(&receipt_path);
            if matches!(parsed.get(&0), Some((tag, _)) if tag == "SKIP_GUI") {
                continue;
            }
            if !parsed.is_empty() {
                active_port = Some(port);
                receipts = parsed;
                handled = true;
                break;
            }
        }

        if !handled {
            let _ = fs::remove_dir_all(&work_dir);
            remaining.extend(psm_candidates[chunk_idx * GUI_SUB_BATCH..].iter().cloned());
            break;
        }

        let mut kept_any = false;
        for (idx, t) in sub.iter().enumerate() {
            let tmp_json = out_dir.join(format!("{idx}.json"));
            if matches!(receipts.get(&idx), Some((tag, _)) if tag == "OKP") && tmp_json.is_file() {
                exported.push((t.source_path.clone(), tmp_json));
                kept_any = true;
            } else {
                remaining.push(t.clone());
            }
        }
        if kept_any {
            work_dirs.push(work_dir);
        } else {
            let _ = fs::remove_dir_all(&work_dir);
        }
    }

    GuiExportOutcome {
        exported,
        remaining,
        work_dirs,
        port_used: active_port,
    }
}

fn ingest_gui_outcome(
    cache_dir: &Path,
    cache: &mut CachedIndexFile,
    outcome: &GuiExportOutcome,
    source_kinds: &HashMap<String, String>,
) -> (usize, usize) {
    let mut ok = 0usize;
    let mut fail = 0usize;
    for (source_path, tmp_json) in &outcome.exported {
        match ingest_exported_detail(cache_dir, cache, source_path, "psm", tmp_json) {
            Ok(_) => ok += 1,
            Err(err) => {
                let kind = source_kinds.get(source_path).map(String::as_str).unwrap_or("psm");
                record_load_error(cache, source_path, kind, err);
                fail += 1;
            }
        }
    }
    for dir in &outcome.work_dirs {
        let _ = fs::remove_dir_all(dir);
    }
    (ok, fail)
}

#[allow(clippy::too_many_arguments)]
fn render_export_job_skill(
    receipt_path: &Path,
    out_dir: &Path,
    targets: &[ExportTarget],
    pad_expr: &str,
    psm_expr: &str,
    include_rich_text: bool,
    for_warm_worker: bool,
) -> String {
    let rich_sym = if include_rich_text { "t" } else { "nil" };
    let mut psm_indices = Vec::new();
    let mut dra_indices = Vec::new();
    for (idx, t) in targets.iter().enumerate() {
        if t.source_kind == "psm" || t.psm_fast_path.is_some() {
            psm_indices.push(idx);
        } else {
            dra_indices.push(idx);
        }
    }

    let mut skill = if for_warm_worker {
        String::new()
    } else {
        String::from(SKILL_COMMON_LIB)
    };
    let _ = writeln!(skill, "\nlet((rpt draFallbacks bfhLayoutOk)");
    let _ = writeln!(
        skill,
        "    rpt = outfile({} \"w\")",
        bridge::to_skill_path_literal(&receipt_path.to_string_lossy())
    );
    let _ = writeln!(skill, "    draFallbacks = nil");
    let _ = writeln!(skill, "    bfhLayoutOk = t");
    if for_warm_worker {
        let pad_key_lit = bridge::to_skill_literal(pad_expr);
        let psm_key_lit = bridge::to_skill_literal(psm_expr);
        let _ = writeln!(
            skill,
            "    bfh_applyPaths({pad_key_lit} {pad_expr} {psm_key_lit} {psm_expr})"
        );
    } else {
        let _ = writeln!(skill, "    axlSetVariable(\"padpath\" {pad_expr})");
        let _ = writeln!(skill, "    axlSetVariable(\"psmpath\" {psm_expr})");
    }

    if !psm_indices.is_empty() {
        if for_warm_worker {
            let _ = writeln!(skill, "    bfhLayoutOk = bfh_ensureLayoutBoard()");
        } else {
            let _ = writeln!(
                skill,
                r#"    unless(car(errset(axlDBChangeDesignUnits("millimeters" 3) nil))
        errset(axlDBChangeDesignUnits(list("millimeters" 3)) nil)
    )"#
            );
        }
        let inc_reset = if for_warm_worker {
            "                bfh_psmSinceReset = bfh_psmSinceReset + 1\n"
        } else {
            ""
        };
        for idx in psm_indices {
            let t = &targets[idx];
            let out_file = out_dir.join(format!("{idx}.json"));
            let out_lit = bridge::to_skill_path_literal(&out_file.to_string_lossy());
            let stem_lit = bridge::to_skill_literal(&t.stem);
            if t.source_kind == "dra" {
                let dra_lit = bridge::to_skill_path_literal(&t.source_path);
                let _ = writeln!(
                    skill,
                    r#"    if(bfhLayoutOk then
        let((sd exported)
            sd = errset(axlLoadSymbol("package" {stem_lit}) nil)
            sd = when(listp(sd) car(sd))
            if(sd then
                exported = errset(bfh_streamExport({out_lit} sd->name "PACKAGE" sd->pins sd->children nil nil {rich_sym}) nil)
{inc_reset}                when(null(sd->instances) errset(axlDeleteObject(sd) nil))
                if(listp(exported) && car(exported) then
                    fprintf(rpt "OKP\t{idx}\t\n")
                else
                    draFallbacks = cons(list({idx} {dra_lit} {out_lit}) draFallbacks)
                )
            else
                draFallbacks = cons(list({idx} {dra_lit} {out_lit}) draFallbacks)
            )
        )
    else
        draFallbacks = cons(list({idx} {dra_lit} {out_lit}) draFallbacks)
    )"#
                );
            } else {
                let _ = writeln!(
                    skill,
                    r#"    if(bfhLayoutOk then
        let((sd exported)
            sd = errset(axlLoadSymbol("package" {stem_lit}) nil)
            sd = when(listp(sd) car(sd))
            if(sd then
                exported = errset(bfh_streamExport({out_lit} sd->name "PACKAGE" sd->pins sd->children nil nil {rich_sym}) nil)
{inc_reset}                when(null(sd->instances) errset(axlDeleteObject(sd) nil))
                if(listp(exported) && car(exported) then
                    fprintf(rpt "OKP\t{idx}\t\n")
                else
                    fprintf(rpt "ERR\t{idx}\t导出 .psm 几何失败\n")
                )
            else
                fprintf(rpt "ERR\t{idx}\taxlLoadSymbol 失败（可能缺少依赖 .pad/.ssm 或版本不兼容）\n")
            )
        )
    else
        fprintf(rpt "ERR\t{idx}\t无头工作进程未能切回空板环境\n")
    )"#
                );
            }
        }
        let _ = writeln!(skill, "    drain(rpt)");
    }

    for idx in dra_indices {
        let t = &targets[idx];
        let out_file = out_dir.join(format!("{idx}.json"));
        let out_lit = bridge::to_skill_path_literal(&out_file.to_string_lossy());
        let dra_lit = bridge::to_skill_path_literal(&t.source_path);
        let _ = writeln!(
            skill,
            "    draFallbacks = cons(list({idx} {dra_lit} {out_lit}) draFallbacks)"
        );
    }

    let _ = writeln!(
        skill,
        r#"    foreach(item reverse(draFallbacks)
        let((idx draPath outPath opened exported)
            idx = car(item)
            draPath = cadr(item)
            outPath = caddr(item)
            ; Use "wfl" (discard previous without confirm + disable .lck file locking on synced drives).
            ; Per SPB 17.2 algroskill docs, "r" is unsupported for axlOpenDesignForBatch; fall back to "wf".
            opened = or(
                car(errset(axlOpenDesignForBatch(draPath "wfl") nil))
                car(errset(axlOpenDesignForBatch(draPath "wf") nil))
            )
            if(opened then
                exported = errset(bfh_exportCurrentDra(outPath {rich_sym}) nil)
                if(listp(exported) && car(exported) then
                    fprintf(rpt "OKD\t%d\t\n" idx)
                else
                    fprintf(rpt "ERR\t%d\t导出几何失败\n" idx)
                )
            else
                fprintf(rpt "ERR\t%d\t无法打开 .dra（版本过高、文件损坏或被占用）\n" idx)
            )
            drain(rpt)
        )
    )
    when(rpt close(rpt))
)"#
    );
    skill
}

fn ingest_receipt_map(
    cache_dir: &Path,
    cache: &mut CachedIndexFile,
    targets: &[ExportTarget],
    out_dir: &Path,
    receipts: &HashMap<usize, (String, String)>,
) -> (usize, usize) {
    let mut ok_count = 0usize;
    let mut fail_count = 0usize;
    for (idx, t) in targets.iter().enumerate() {
        let tmp_json = out_dir.join(format!("{idx}.json"));
        match receipts.get(&idx) {
            Some((tag, _)) if (tag == "OK" || tag == "OKP" || tag == "OKD") && tmp_json.is_file() => {
                let indexed_from = if tag == "OKP" { "psm" } else { "dra" };
                match ingest_exported_detail(cache_dir, cache, &t.source_path, indexed_from, &tmp_json) {
                    Ok(_) => ok_count += 1,
                    Err(err) => {
                        record_load_error(cache, &t.source_path, &t.source_kind, err);
                        fail_count += 1;
                    }
                }
            }
            Some((_, msg)) => {
                record_load_error(cache, &t.source_path, &t.source_kind, msg.clone());
                fail_count += 1;
            }
            None => {
                if !receipts.is_empty() {
                    record_load_error(
                        cache,
                        &t.source_path,
                        &t.source_kind,
                        "批处理未返回结果（可能触发超时或异常退出）".into(),
                    );
                }
                fail_count += 1;
            }
        }
    }
    (ok_count, fail_count)
}

#[allow(clippy::too_many_arguments)]
fn run_export_chunk_headless(
    app: &AppHandle,
    hub_state: &FootprintHubState,
    allegro_exe: &Path,
    cadence_root: Option<&Path>,
    config: &FootprintHubConfig,
    cache_dir: &Path,
    cache: &mut CachedIndexFile,
    targets: &[ExportTarget],
    include_rich_text: bool,
    respect_batch_cancel: bool,
) -> CommandResult<(usize, usize, Option<String>)> {
    if targets.is_empty() {
        return Ok((0, 0, None));
    }
    let work_dir = new_temp_work_dir("idx")?;
    let out_dir = work_dir.join("out");
    let _ = fs::create_dir_all(&out_dir);
    let receipt_path = work_dir.join("receipt.txt");
    let extra_dirs = collect_target_extra_dirs(targets);
    let pad_expr = skill_path_list_expr(&config.pad_dirs, cadence_root, &extra_dirs);
    let psm_expr = skill_path_list_expr(&config.psm_dirs, cadence_root, &extra_dirs);
    let timeout_secs = (45 + (targets.len() as u64) * 3).min(240);

    // Tier 2: reuse (or lazily start) the persistent silent headless worker unless running in
    // visible encrypted-environment mode.
    if !config.encrypted_env_mode {
        let worker_il_path = work_dir.join("worker_job.il");
        let worker_skill = render_export_job_skill(
            &receipt_path,
            &out_dir,
            targets,
            &pad_expr,
            &psm_expr,
            include_rich_text,
            true,
        );
        if fs::write(&worker_il_path, worker_skill).is_ok() {
            let mut slot = hub_state.warm_worker.lock().unwrap_or_else(|e| e.into_inner());
            let need_start = if let Some(w) = slot.as_mut() {
                if w.is_alive_for(allegro_exe) {
                    false
                } else {
                    if let Some(dead) = slot.take() {
                        dead.shutdown();
                    }
                    true
                }
            } else {
                true
            };
            if need_start {
                emit_engine_status(app, "warming", "正在后台静默启动 Allegro 无头引擎...");
                let cancel_flag = hub_state.cancel_flag.clone();
                let cancel_fn = move || respect_batch_cancel && cancel_flag.load(Ordering::SeqCst);
                if let Ok(started_worker) = WarmAllegroWorker::start(
                    allegro_exe,
                    cadence_root,
                    SKILL_COMMON_LIB,
                    &cancel_fn,
                    Duration::from_secs(30),
                ) {
                    *slot = Some(started_worker);
                }
            }
            if let Some(worker) = slot.as_mut() {
                let job_res = worker.run_job_skill(&worker_il_path, Duration::from_secs(timeout_secs));
                let receipts = parse_receipt_lines(&receipt_path);
                let keep_alive = hub_state.worker_wanted.load(Ordering::SeqCst);
                if job_res.is_ok() && !receipts.is_empty() {
                    if !keep_alive {
                        if let Some(w) = slot.take() {
                            w.shutdown();
                        }
                        emit_engine_status(app, "stopped", "后台无头引擎已关闭");
                    } else {
                        emit_engine_status(app, "warm_worker", "后台无头引擎就绪");
                    }
                    drop(slot);
                    let (ok_count, fail_count) =
                        ingest_receipt_map(cache_dir, cache, targets, &out_dir, &receipts);
                    let _ = fs::remove_dir_all(&work_dir);
                    return Ok((ok_count, fail_count, None));
                }
                if let Some(broken) = slot.take() {
                    broken.shutdown();
                }
                emit_engine_status(app, "on_demand", "已回退按需启动模式");
            }
        }
        let _ = fs::remove_file(&receipt_path);
    }

    // Tier 3: standalone one-shot guarded Allegro batch process.
    let il_path = work_dir.join("export_chunk.il");
    let scr_path = work_dir.join("run.scr");
    let jrl_path = work_dir.join("run.jrl");
    let skill = render_export_job_skill(
        &receipt_path,
        &out_dir,
        targets,
        &pad_expr,
        &psm_expr,
        include_rich_text,
        false,
    );
    fs::write(&il_path, skill).map_err(|e| {
        CommandError::new("SKILL_WRITE_FAILED", "Failed to write export SKILL.", e.to_string())
    })?;
    write_runner_scr(&scr_path, &il_path)?;

    let run = run_allegro_script_batch(
        allegro_exe,
        cadence_root,
        &work_dir,
        &scr_path,
        &jrl_path,
        &work_dir,
        config.encrypted_env_mode,
        Duration::from_secs(timeout_secs),
    )?;

    let receipts = parse_receipt_lines(&receipt_path);
    let batch_warning = if receipts.is_empty() {
        Some(run.failure_note.clone())
    } else {
        None
    };
    let (ok_count, fail_count) =
        ingest_receipt_map(cache_dir, cache, targets, &out_dir, &receipts);

    if run.timed_out {
        for t in targets {
            let lck = format!("{}.lck", t.source_path);
            let _ = fs::remove_file(lck);
        }
    }
    let _ = fs::remove_dir_all(&work_dir);
    Ok((ok_count, fail_count, batch_warning))
}

fn resolve_psm_out_stem(dra_path: &Path, explicit_out_dir: &str, config: &FootprintHubConfig) -> CommandResult<PathBuf> {
    let stem = dra_path
        .file_stem()
        .and_then(|s| s.to_str())
        .ok_or_else(|| CommandError::new("INVALID_DRA_PATH", "无效的 .dra 文件名。", ""))?;
    let dir_str = if !explicit_out_dir.trim().is_empty() {
        explicit_out_dir.trim().to_string()
    } else if !config.psm_output_dir.trim().is_empty() {
        config.psm_output_dir.trim().to_string()
    } else {
        dra_path
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default()
    };
    let out_dir = PathBuf::from(dir_str);
    fs::create_dir_all(&out_dir).map_err(|e| {
        CommandError::new(
            "PSM_OUT_DIR_FAILED",
            "无法创建 .psm 输出目录。",
            format!("{}: {}", out_dir.display(), e),
        )
    })?;
    Ok(out_dir.join(stem))
}

// =============================================================================
// Tauri Commands
// =============================================================================

#[tauri::command]
pub async fn footprint_hub_warmup_worker(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: FootprintHubConfig,
) -> CommandResult<FootprintEngineStatus> {
    let hub_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if payload.encrypted_env_mode {
            hub_state.shutdown_worker_sync();
            return Ok(emit_engine_status(
                &app,
                "on_demand",
                "加密可见模式：按需启动 Allegro",
            ));
        }

        hub_state.worker_wanted.store(true, Ordering::SeqCst);
        let my_gen = hub_state.worker_gen.fetch_add(1, Ordering::SeqCst) + 1;

        let Ok((allegro_exe, cadence_root, _)) = resolve_allegro_binary(&app) else {
            return Ok(emit_engine_status(&app, "on_demand", "未检测到 Allegro"));
        };

        if let Ok(mut slot) = hub_state.warm_worker.try_lock() {
            if let Some(w) = slot.as_mut() {
                if w.is_alive_for(&allegro_exe) {
                    return Ok(emit_engine_status(&app, "warm_worker", "后台无头引擎就绪"));
                }
            }
        }

        if let Some(port) = probe_gui_layout_port(&app) {
            return Ok(emit_engine_status(
                &app,
                "gui_bridge",
                format!("复用 Allegro GUI (:{port})"),
            ));
        }

        if !hub_state.worker_wanted.load(Ordering::SeqCst)
            || hub_state.worker_gen.load(Ordering::SeqCst) != my_gen
        {
            return Ok(emit_engine_status(&app, "stopped", "后台无头引擎已关闭"));
        }

        emit_engine_status(&app, "warming", "正在后台静默启动无头引擎...");
        let mut slot = hub_state.warm_worker.lock().unwrap_or_else(|e| e.into_inner());
        if !hub_state.worker_wanted.load(Ordering::SeqCst)
            || hub_state.worker_gen.load(Ordering::SeqCst) != my_gen
        {
            return Ok(emit_engine_status(&app, "stopped", "后台无头引擎已关闭"));
        }
        if let Some(w) = slot.as_mut() {
            if w.is_alive_for(&allegro_exe) {
                return Ok(emit_engine_status(&app, "warm_worker", "后台无头引擎就绪"));
            }
            if let Some(dead) = slot.take() {
                dead.shutdown();
            }
        }

        let wanted = hub_state.worker_wanted.clone();
        let gen = hub_state.worker_gen.clone();
        let cancel_fn = move || !wanted.load(Ordering::SeqCst) || gen.load(Ordering::SeqCst) != my_gen;
        match WarmAllegroWorker::start(
            &allegro_exe,
            cadence_root.as_deref(),
            SKILL_COMMON_LIB,
            &cancel_fn,
            Duration::from_secs(30),
        ) {
            Ok(worker) => {
                if !hub_state.worker_wanted.load(Ordering::SeqCst)
                    || hub_state.worker_gen.load(Ordering::SeqCst) != my_gen
                {
                    worker.shutdown();
                    Ok(emit_engine_status(&app, "stopped", "后台无头引擎已关闭"))
                } else {
                    *slot = Some(worker);
                    Ok(emit_engine_status(&app, "warm_worker", "后台无头引擎就绪"))
                }
            }
            Err(err) if err.code == "WORKER_CANCELLED" => {
                Ok(emit_engine_status(&app, "stopped", "后台无头引擎已关闭"))
            }
            Err(err) => Ok(emit_engine_status(&app, "on_demand", err.detail)),
        }
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_shutdown_worker(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
) -> CommandResult<()> {
    let hub_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        hub_state.shutdown_worker_sync();
        emit_engine_status(&app, "stopped", "后台无头引擎已关闭");
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))
}

#[tauri::command]
pub async fn footprint_hub_detect_dirs(app: AppHandle) -> CommandResult<FootprintHubEnvDetect> {
    tauri::async_runtime::spawn_blocking(move || Ok(detect_library_dirs(&app)))
        .await
        .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_scan(
    app: AppHandle,
    payload: FootprintHubConfig,
) -> CommandResult<FootprintScanResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        let cache_dir = cache_root_dir(&app)?;
        let settings_state = settings::read_settings(&app);
        let env = system::resolve_cadence_env(&settings_state, None);
        let root = if !env.root.trim().is_empty() {
            Some(PathBuf::from(env.root))
        } else {
            None
        };
        Ok(build_scan_result(&cache_dir, &payload, root.as_deref(), started))
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_clear_cache(app: AppHandle) -> CommandResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = cache_root_dir(&app)?;
        let _ = fs::remove_file(dir.join("index_v1.json"));
        clear_mem_cache_index();
        let details = dir.join("details");
        if details.is_dir() {
            let _ = fs::remove_dir_all(&details);
        }
        let _ = fs::create_dir_all(details);
        Ok(())
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub fn footprint_hub_cancel_index(state: State<'_, FootprintHubState>) {
    state.cancel_flag.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub async fn footprint_hub_index_batch(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: IndexBatchPayload,
) -> CommandResult<IndexBatchResult> {
    let cancel_flag = state.cancel_flag.clone();
    let allegro_lock = state.allegro_lock.clone();
    let hub_state = state.inner().clone();
    cancel_flag.store(false, Ordering::SeqCst);

    tauri::async_runtime::spawn_blocking(move || {
        let _guard = allegro_lock
            .lock()
            .map_err(|_| CommandError::new("LOCK_POISONED", "后台调度锁异常。", ""))?;
        let started = std::time::Instant::now();
        let settings_state = settings::read_settings(&app);
        let env = system::resolve_cadence_env(&settings_state, None);
        let mut cadence_root = if !env.root.trim().is_empty() {
            Some(PathBuf::from(&env.root))
        } else {
            None
        };
        let mut resolved_exe: Option<PathBuf> = None;
        let cache_dir = cache_root_dir(&app)?;
        let initial = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), started);

        let id_filter: Option<HashSet<String>> = if payload.ids.is_empty() {
            None
        } else {
            Some(payload.ids.iter().map(|s| s.to_ascii_lowercase()).collect())
        };

        let mut targets = Vec::new();
        for item in &initial.items {
            if let Some(ref set) = id_filter {
                if !set.contains(&item.name_key) {
                    continue;
                }
            }
            if !payload.force && item.indexed {
                continue;
            }
            if let Some(dra) = &item.dra_path {
                targets.push(ExportTarget {
                    source_path: dra.clone(),
                    source_kind: "dra".into(),
                    psm_fast_path: if !item.psm_outdated {
                        item.psm_path.clone()
                    } else {
                        None
                    },
                    stem: item.name.clone(),
                });
            } else if let Some(psm) = &item.psm_path {
                targets.push(ExportTarget {
                    source_path: psm.clone(),
                    source_kind: "psm".into(),
                    psm_fast_path: Some(psm.clone()),
                    stem: item.name.clone(),
                });
            }
        }

        let total = targets.len();
        if total == 0 {
            return Ok(IndexBatchResult {
                requested: 0,
                succeeded: 0,
                failed: 0,
                cancelled: false,
                elapsed_ms: started.elapsed().as_millis() as u64,
                warning: None,
                scan: initial,
            });
        }

        let chunk_size = payload.batch_size.unwrap_or(80).clamp(1, 200);
        let mut cache = read_cache_index(&cache_dir);
        let mut done = 0usize;
        let mut succeeded = 0usize;
        let mut failed = 0usize;
        let mut cancelled = false;
        let mut warning = None;

        for chunk in targets.chunks(chunk_size) {
            if cancel_flag.load(Ordering::SeqCst) {
                cancelled = true;
                break;
            }
            let current_label = chunk.first().map(|c| c.stem.clone()).unwrap_or_default();
            let _ = app.emit(
                PROGRESS_EVENT,
                FootprintHubProgress {
                    phase: "index".into(),
                    done,
                    total,
                    current: current_label,
                    succeeded,
                    failed,
                    cancelled: false,
                },
            );

            let source_kinds: HashMap<String, String> = chunk
                .iter()
                .map(|t| (t.source_path.clone(), t.source_kind.clone()))
                .collect();
            let gui_outcome = try_export_via_gui_bridge(
                &app,
                cadence_root.as_deref(),
                &payload.config,
                chunk,
                false,
                Some(&cancel_flag),
            );
            if let Some(port) = gui_outcome.port_used {
                emit_engine_status(&app, "gui_bridge", format!("复用 Allegro GUI (:{port})"));
            }
            let (ok_gui, fail_gui) =
                ingest_gui_outcome(&cache_dir, &mut cache, &gui_outcome, &source_kinds);
            let (ok_hl, fail_hl, warn_c) = if gui_outcome.remaining.is_empty()
                || cancel_flag.load(Ordering::SeqCst)
            {
                (0, 0, None)
            } else {
                let exe = if let Some(ref existing) = resolved_exe {
                    existing.clone()
                } else {
                    let (found_exe, found_root, _) = resolve_allegro_binary(&app)?;
                    if found_root.is_some() {
                        cadence_root = found_root;
                    }
                    resolved_exe = Some(found_exe.clone());
                    found_exe
                };
                run_export_chunk_headless(
                    &app,
                    &hub_state,
                    &exe,
                    cadence_root.as_deref(),
                    &payload.config,
                    &cache_dir,
                    &mut cache,
                    &gui_outcome.remaining,
                    false,
                    true,
                )?
            };
            let ok_c = ok_gui + ok_hl;
            let fail_c = fail_gui + fail_hl;
            done += chunk.len();
            succeeded += ok_c;
            failed += fail_c;
            write_cache_index(&cache_dir, &cache);
            let _ = app.emit(
                PROGRESS_EVENT,
                FootprintHubProgress {
                    phase: "chunk".into(),
                    done,
                    total,
                    current: String::new(),
                    succeeded,
                    failed,
                    cancelled: false,
                },
            );

            if let Some(w) = warn_c {
                warning = Some(w);
                break;
            }
        }

        let _ = app.emit(
            PROGRESS_EVENT,
            FootprintHubProgress {
                phase: "done".into(),
                done,
                total,
                current: String::new(),
                succeeded,
                failed,
                cancelled,
            },
        );

        let scan_start = std::time::Instant::now();
        let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), scan_start);
        Ok(IndexBatchResult {
            requested: total,
            succeeded,
            failed,
            cancelled,
            elapsed_ms: started.elapsed().as_millis() as u64,
            warning,
            scan,
        })
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_get_detail(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: GetDetailPayload,
) -> CommandResult<FootprintDetailResult> {
    let allegro_lock = state.allegro_lock.clone();
    let hub_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let cache_dir = cache_root_dir(&app)?;

        // Instant O(1) cache fast path: verify a single file's (size, mtime) against the
        // in-memory index instead of walking thousands of library files via build_scan_result.
        if !payload.force {
            if let Some(sp) = payload.source_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let ckey = cache_key_for_path(sp);
                if let (Some(meta), Ok(fs_meta)) = (lookup_cached_meta(&cache_dir, &ckey), fs::metadata(sp)) {
                    if meta.size == fs_meta.len() && meta.mtime_ms == file_mtime_ms(&fs_meta) {
                        if let Some(err) = meta.load_error {
                            return Err(CommandError::new("FOOTPRINT_LOAD_FAILED", err, sp));
                        }
                        let detail_file = cache_dir.join("details").join(format!("{}.json", meta.detail_key));
                        if detail_file.is_file() {
                            if let Ok(raw) = fs::read_to_string(&detail_file) {
                                if let Ok(detail) = serde_json::from_str::<Value>(&raw) {
                                    return Ok(FootprintDetailResult {
                                        item: None,
                                        detail,
                                        from_cache: true,
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }

        let started = std::time::Instant::now();
        let settings_state = settings::read_settings(&app);
        let env = system::resolve_cadence_env(&settings_state, None);
        let cadence_root = if !env.root.trim().is_empty() {
            Some(PathBuf::from(&env.root))
        } else {
            None
        };

        let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), started);
        let target_key = payload.id.to_ascii_lowercase();
        let item = scan
            .items
            .into_iter()
            .find(|i| i.name_key == target_key)
            .ok_or_else(|| CommandError::new("FOOTPRINT_NOT_FOUND", "未在当前目录中找到该封装。", &payload.id))?;

        let (source_path, source_kind, psm_fast_path) = if let Some(dra) = &item.dra_path {
            let fast = if !payload.force && !item.psm_outdated {
                item.psm_path.clone()
            } else {
                None
            };
            (dra.clone(), "dra".to_string(), fast)
        } else if let Some(psm) = &item.psm_path {
            (psm.clone(), "psm".to_string(), Some(psm.clone()))
        } else {
            return Err(CommandError::new("FOOTPRINT_NOT_FOUND", "封装缺少源文件。", &payload.id));
        };

        let ckey = cache_key_for_path(&source_path);
        let detail_file = cache_dir
            .join("details")
            .join(format!("{}.json", detail_hash_for_key(&ckey)));

        if !payload.force && item.indexed {
            if let Some(err) = &item.load_error {
                return Err(CommandError::new("FOOTPRINT_LOAD_FAILED", err.clone(), source_path));
            }
            if detail_file.is_file() {
                if let Ok(raw) = fs::read_to_string(&detail_file) {
                    if let Ok(detail) = serde_json::from_str::<Value>(&raw) {
                        return Ok(FootprintDetailResult {
                            item: Some(item),
                            detail,
                            from_cache: true,
                        });
                    }
                }
            }
        }

        let target = ExportTarget {
            source_path: source_path.clone(),
            source_kind: source_kind.clone(),
            psm_fast_path,
            stem: item.name.clone(),
        };

        // Tier 1: try connected Allegro GUI layout bridge before waiting on headless worker lock.
        let gui_outcome = try_export_via_gui_bridge(
            &app,
            cadence_root.as_deref(),
            &payload.config,
            std::slice::from_ref(&target),
            true,
            None,
        );
        if let Some(port) = gui_outcome.port_used {
            emit_engine_status(&app, "gui_bridge", format!("复用 Allegro GUI (:{port})"));
        }

        let _guard = allegro_lock
            .lock()
            .map_err(|_| CommandError::new("LOCK_POISONED", "后台调度锁异常。", ""))?;
        let mut cache = read_cache_index(&cache_dir);
        let mut source_kinds = HashMap::new();
        source_kinds.insert(source_path.clone(), source_kind);
        ingest_gui_outcome(&cache_dir, &mut cache, &gui_outcome, &source_kinds);

        let mut root = cadence_root;
        let warn = if gui_outcome.remaining.is_empty() {
            None
        } else {
            let (allegro_exe, found_root, _) = resolve_allegro_binary(&app)?;
            if found_root.is_some() {
                root = found_root;
            }
            let (_, _, w) = run_export_chunk_headless(
                &app,
                &hub_state,
                &allegro_exe,
                root.as_deref(),
                &payload.config,
                &cache_dir,
                &mut cache,
                &gui_outcome.remaining,
                true,
                false,
            )?;
            w
        };
        write_cache_index(&cache_dir, &cache);

        let updated_scan = build_scan_result(&cache_dir, &payload.config, root.as_deref(), started);
        let updated_item = updated_scan
            .items
            .into_iter()
            .find(|i| i.name_key == target_key)
            .unwrap_or(item);

        if let Some(w) = warn {
            return Err(CommandError::new("ALLEGRO_EXPORT_FAILED", "调用 Allegro 读取封装失败。", w));
        }
        if let Some(err) = &updated_item.load_error {
            return Err(CommandError::new("FOOTPRINT_LOAD_FAILED", err.clone(), source_path));
        }
        let raw = fs::read_to_string(&detail_file).map_err(|e| {
            CommandError::new("DETAIL_READ_FAILED", "读取导出的封装几何缓存失败。", e.to_string())
        })?;
        let detail: Value = serde_json::from_str(&raw).map_err(|e| {
            CommandError::new("DETAIL_PARSE_FAILED", "解析封装几何 JSON 失败。", e.to_string())
        })?;
        Ok(FootprintDetailResult {
            item: Some(updated_item),
            detail,
            from_cache: false,
        })
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_compile_psm(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: CompilePsmPayload,
) -> CommandResult<BatchActionResult> {
    let allegro_lock = state.allegro_lock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = allegro_lock
            .lock()
            .map_err(|_| CommandError::new("LOCK_POISONED", "后台调度锁异常。", ""))?;
        let started = std::time::Instant::now();
        let (allegro_exe, cadence_root, _) = resolve_allegro_binary(&app)?;
        let cache_dir = cache_root_dir(&app)?;
        let total = payload.dra_paths.len();
        if total == 0 {
            let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), started);
            return Ok(BatchActionResult {
                total: 0,
                succeeded: 0,
                failed: 0,
                elapsed_ms: 0,
                results: Vec::new(),
                scan,
            });
        }

        let work_dir = new_temp_work_dir("cmp")?;
        let il_path = work_dir.join("compile.il");
        let scr_path = work_dir.join("run.scr");
        let jrl_path = work_dir.join("run.jrl");
        let receipt_path = work_dir.join("receipt.txt");

        let mut extra_dirs = Vec::new();
        let mut out_stems = Vec::with_capacity(total);
        for raw_p in &payload.dra_paths {
            let p = Path::new(raw_p);
            if let Some(parent) = p.parent() {
                extra_dirs.push(parent.to_string_lossy().to_string());
            }
            out_stems.push(resolve_psm_out_stem(p, &payload.output_dir, &payload.config)?);
        }
        let pad_expr = skill_path_list_expr(&payload.config.pad_dirs, cadence_root.as_deref(), &extra_dirs);
        let psm_expr = skill_path_list_expr(&payload.config.psm_dirs, cadence_root.as_deref(), &extra_dirs);

        let mut skill = String::new();
        let _ = writeln!(skill, "let((rpt)");
        let _ = writeln!(
            skill,
            "    rpt = outfile({} \"w\")",
            bridge::to_skill_path_literal(&receipt_path.to_string_lossy())
        );
        let _ = writeln!(skill, "    axlSetVariable(\"padpath\" {pad_expr})");
        let _ = writeln!(skill, "    axlSetVariable(\"psmpath\" {psm_expr})");
        for (idx, (dra, out_stem)) in payload.dra_paths.iter().zip(out_stems.iter()).enumerate() {
            let dra_lit = bridge::to_skill_path_literal(dra);
            let stem_lit = bridge::to_skill_path_literal(&out_stem.to_string_lossy());
            let _ = writeln!(
                skill,
                r#"    let((opened symType compRes)
        opened = errset(axlOpenDesignForBatch({dra_lit} "wf") nil)
        if(listp(opened) && car(opened) then
            axlSetVariable("padpath" {pad_expr})
            axlSetVariable("psmpath" {psm_expr})
            symType = or(axlDesignType(t) "PACKAGE")
            compRes = errset(axlCompileSymbol(?symbol {stem_lit} ?type symType ?silent t ?silentOnOverwrite t) nil)
            if(listp(compRes) && car(compRes) then
                fprintf(rpt "OK\t{idx}\t%s\n" car(compRes))
            else
                fprintf(rpt "ERR\t{idx}\taxlCompileSymbol 失败（请检查焊盘依赖、封装错误或写入权限）\n")
            )
        else
            fprintf(rpt "ERR\t{idx}\t无法打开 .dra 文件\n")
        )
        drain(rpt)
    )"#
            );
        }
        let _ = writeln!(skill, "    when(rpt close(rpt))\n)");

        fs::write(&il_path, skill).map_err(|e| {
            CommandError::new("SKILL_WRITE_FAILED", "Failed to write compile script.", e.to_string())
        })?;
        write_runner_scr(&scr_path, &il_path)?;

        let _ = app.emit(
            PROGRESS_EVENT,
            FootprintHubProgress {
                phase: "compile".into(),
                done: 0,
                total,
                current: Path::new(&payload.dra_paths[0])
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string(),
                succeeded: 0,
                failed: 0,
                cancelled: false,
            },
        );

        let run = run_allegro_script_batch(
            &allegro_exe,
            cadence_root.as_deref(),
            &work_dir,
            &scr_path,
            &jrl_path,
            &work_dir,
            payload.config.encrypted_env_mode,
            Duration::from_secs((45 + total as u64 * 4).min(300)),
        )?;
        let receipts = parse_receipt_lines(&receipt_path);
        let mut results = Vec::with_capacity(total);
        let mut succeeded = 0usize;
        let mut failed = 0usize;

        for (idx, dra) in payload.dra_paths.iter().enumerate() {
            let name = Path::new(dra)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(dra)
                .to_string();
            match receipts.get(&idx) {
                Some((tag, psm)) if tag == "OK" => {
                    succeeded += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: true,
                        psm_path: Some(system::normalize_windows_path(psm)),
                        backup_path: None,
                        message: "编译成功".into(),
                    });
                }
                Some((_, msg)) => {
                    failed += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: false,
                        psm_path: None,
                        backup_path: None,
                        message: msg.clone(),
                    });
                }
                None => {
                    failed += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: false,
                        psm_path: None,
                        backup_path: None,
                        message: run.failure_note.clone(),
                    });
                }
            }
        }

        let _ = fs::remove_dir_all(&work_dir);
        let _ = app.emit(
            PROGRESS_EVENT,
            FootprintHubProgress {
                phase: "done".into(),
                done: total,
                total,
                current: String::new(),
                succeeded,
                failed,
                cancelled: false,
            },
        );

        let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), std::time::Instant::now());
        Ok(BatchActionResult {
            total,
            succeeded,
            failed,
            elapsed_ms: started.elapsed().as_millis() as u64,
            results,
            scan,
        })
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_batch_normalize(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: BatchNormalizePayload,
) -> CommandResult<BatchActionResult> {
    let allegro_lock = state.allegro_lock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = allegro_lock
            .lock()
            .map_err(|_| CommandError::new("LOCK_POISONED", "后台调度锁异常。", ""))?;
        let started = std::time::Instant::now();
        let (allegro_exe, cadence_root, _) = resolve_allegro_binary(&app)?;
        let cache_dir = cache_root_dir(&app)?;
        let total = payload.dra_paths.len();
        if total == 0 {
            let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), started);
            return Ok(BatchActionResult {
                total: 0,
                succeeded: 0,
                failed: 0,
                elapsed_ms: 0,
                results: Vec::new(),
                scan,
            });
        }

        let work_dir = new_temp_work_dir("norm")?;
        let out_dir = work_dir.join("out");
        let _ = fs::create_dir_all(&out_dir);
        let il_path = work_dir.join("normalize.il");
        let scr_path = work_dir.join("run.scr");
        let jrl_path = work_dir.join("run.jrl");
        let receipt_path = work_dir.join("receipt.txt");

        let mut backups: Vec<Option<String>> = Vec::with_capacity(total);
        let mut out_stems: Vec<PathBuf> = Vec::with_capacity(total);
        let mut extra_dirs = Vec::new();
        for dra in &payload.dra_paths {
            let p = Path::new(dra);
            if !p.is_file() {
                return Err(CommandError::new("DRA_NOT_FOUND", format!("文件不存在：{dra}"), ""));
            }
            if let Some(parent) = p.parent() {
                extra_dirs.push(parent.to_string_lossy().to_string());
            }
            out_stems.push(resolve_psm_out_stem(p, &payload.psm_output_dir, &payload.config)?);
            backups.push(if payload.create_backup {
                Some(make_backup_copy(p)?)
            } else {
                None
            });
        }

        let pad_expr = skill_path_list_expr(&payload.config.pad_dirs, cadence_root.as_deref(), &extra_dirs);
        let psm_expr = skill_path_list_expr(&payload.config.psm_dirs, cadence_root.as_deref(), &extra_dirs);
        let ops = &payload.ops;

        let mut skill = String::from(SKILL_COMMON_LIB);
        let _ = writeln!(skill, "\nlet((rpt)");
        let _ = writeln!(
            skill,
            "    rpt = outfile({} \"w\")",
            bridge::to_skill_path_literal(&receipt_path.to_string_lossy())
        );

        for (idx, (dra, out_stem)) in payload.dra_paths.iter().zip(out_stems.iter()).enumerate() {
            let dra_lit = bridge::to_skill_path_literal(dra);
            let out_json = out_dir.join(format!("{idx}.json"));
            let out_json_lit = bridge::to_skill_path_literal(&out_json.to_string_lossy());
            let stem_lit = bridge::to_skill_path_literal(&out_stem.to_string_lossy());

            let _ = writeln!(
                skill,
                r#"    let((opened scale inv objs notes saveRes compRes psmOut)
        opened = errset(axlOpenDesignForBatch({dra_lit} "wf") nil)
        notes = nil
        psmOut = ""
        if(listp(opened) && car(opened) then
            axlSetVariable("padpath" {pad_expr})
            axlSetVariable("psmpath" {psm_expr})
            scale = bfh_toMm()
            inv = 1.0 / scale
            objs = bfh_collectOpenDraObjects()"#
            );

            if let Some(silk_mm) = ops.silk_width_mm.filter(|v| *v > 0.0 && v.is_finite()) {
                let _ = writeln!(
                    skill,
                    r#"            let((wNat cnt)
                wNat = {silk_mm:.4} * inv
                cnt = 0
                foreach(o objs
                    when(member(o->objType '("path" "line")) && member(upperCase(or(o->layer "")) '("PACKAGE GEOMETRY/SILKSCREEN_TOP" "PACKAGE GEOMETRY/SILKSCREEN_BOTTOM"))
                        foreach(seg o->segments
                            ; Preserve filled polarity pin-1 dots drawn as circles with width ~= 2 * radius
                            unless(seg->isCircle && seg->radius && seg->width && seg->width >= seg->radius * 1.9
                                when(car(errset(axlChangeWidth(seg wNat) nil))
                                    cnt = cnt + 1
                                )
                            )
                        )
                    )
                )
                notes = cons(sprintf(nil "丝印线宽(%d段)" cnt) notes)
            )"#
                );
            }

            if let (Some(from_ps), Some(to_ps)) = (
                ops.replace_pad_from.as_deref().map(str::trim).filter(|s| !s.is_empty()),
                ops.replace_pad_to.as_deref().map(str::trim).filter(|s| !s.is_empty()),
            ) {
                let from_lit = bridge::to_skill_literal(&from_ps.to_ascii_lowercase());
                let to_lit = bridge::to_skill_literal(to_ps);
                let _ = writeln!(
                    skill,
                    r#"            let((cnt)
                cnt = 0
                errset(axlLoadPadstack({to_lit}) nil)
                foreach(p axlDBGetDesign()->pins
                    when(p->definition && lowerCase(or(p->definition->name "")) == {from_lit}
                        when(car(errset(axlReplacePadstack(p {to_lit}) nil))
                            cnt = cnt + 1
                        )
                    )
                )
                notes = cons(sprintf(nil "换焊盘(%d脚)" cnt) notes)
            )"#
                );
            }

            if let Some(tb) = ops.ref_des_text_block.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let tb_lit = bridge::to_skill_literal(tb);
                let _ = writeln!(
                    skill,
                    r#"            let((cnt)
                cnt = 0
                foreach(tObj copy(axlDBGetDesign()->text)
                    when(member(upperCase(or(tObj->layer "")) '("REF DES/SILKSCREEN_TOP" "REF DES/ASSEMBLY_TOP" "COMPONENT VALUE/SILKSCREEN_TOP" "COMPONENT VALUE/ASSEMBLY_TOP"))
                        when(bfh_replaceTextObj(tObj tObj->text tObj->xy tObj->rotation tObj->justify tObj->isMirrored {tb_lit})
                            cnt = cnt + 1
                        )
                    )
                )
                notes = cons(sprintf(nil "字号TB{tb}(%d字)" cnt) notes)
            )"#
                );
            }

            if ops.center_ref_des || ops.center_value {
                let mut target_layers = Vec::new();
                if ops.center_ref_des {
                    target_layers.push("\"REF DES/SILKSCREEN_TOP\"");
                    target_layers.push("\"REF DES/ASSEMBLY_TOP\"");
                }
                if ops.center_value {
                    target_layers.push("\"COMPONENT VALUE/SILKSCREEN_TOP\"");
                    target_layers.push("\"COMPONENT VALUE/ASSEMBLY_TOP\"");
                }
                let _ = writeln!(
                    skill,
                    r#"            let((cnt)
                cnt = 0
                foreach(tObj copy(axlDBGetDesign()->text)
                    when(member(upperCase(or(tObj->layer "")) '({layers}))
                        when(bfh_replaceTextObj(tObj tObj->text list(0.0 0.0) 0.0 "center" tObj->isMirrored tObj->textBlock)
                            cnt = cnt + 1
                        )
                    )
                )
                notes = cons(sprintf(nil "字符归中(%d字)" cnt) notes)
            )"#,
                    layers = target_layers.join(" ")
                );
            }

            if let Some(h_val) = ops.place_bound_height_max.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let h_lit = bridge::to_skill_literal(h_val);
                let _ = writeln!(
                    skill,
                    r#"            let((cnt)
                cnt = 0
                foreach(o objs
                    when(member(o->objType '("shape" "polygon" "rectangle")) && upperCase(or(o->layer "")) == "PACKAGE GEOMETRY/PLACE_BOUND_TOP"
                        errset(axlDBAddProp(o list("PACKAGE_HEIGHT_MAX" {h_lit})) nil)
                        cnt = cnt + 1
                    )
                )
                notes = cons(sprintf(nil "最大高度(%d框)" cnt) notes)
            )"#
                );
            }

            if let Some(mode) = ops.origin_mode.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let _ = writeln!(skill, "            let((minX minY maxX maxY ox oy found)");
                let _ = writeln!(skill, "                minX = 1e9  minY = 1e9  maxX = -1e9  maxY = -1e9  found = nil");
                match mode {
                    "pin1" => {
                        let _ = writeln!(
                            skill,
                            r#"                let((p1)
                    p1 = car(setof(p axlDBGetDesign()->pins member(upperCase(or(p->number "")) '("1" "A1" "A"))))
                    when(p1 ox = car(p1->xy) oy = cadr(p1->xy) found = t)
                )"#
                        );
                    }
                    "place_bound_center" => {
                        let _ = writeln!(
                            skill,
                            r#"                foreach(o objs
                    when(member(o->objType '("shape" "polygon" "rectangle")) && upperCase(or(o->layer "")) == "PACKAGE GEOMETRY/PLACE_BOUND_TOP" && o->bBox
                        when(caar(o->bBox) < minX minX = caar(o->bBox))
                        when(cadar(o->bBox) < minY minY = cadar(o->bBox))
                        when(caadr(o->bBox) > maxX maxX = caadr(o->bBox))
                        when(cadadr(o->bBox) > maxY maxY = cadadr(o->bBox))
                        found = t
                    )
                )
                when(found ox = (minX + maxX) / 2.0 oy = (minY + maxY) / 2.0)"#
                        );
                    }
                    _ => {
                        // pins_center
                        let _ = writeln!(
                            skill,
                            r#"                foreach(p axlDBGetDesign()->pins
                    when(p->xy
                        when(car(p->xy) < minX minX = car(p->xy))
                        when(cadr(p->xy) < minY minY = cadr(p->xy))
                        when(car(p->xy) > maxX maxX = car(p->xy))
                        when(cadr(p->xy) > maxY maxY = cadr(p->xy))
                        found = t
                    )
                )
                when(found ox = (minX + maxX) / 2.0 oy = (minY + maxY) / 2.0)"#
                        );
                    }
                }
                let _ = writeln!(
                    skill,
                    r#"                when(found && (abs(ox) * scale > 0.002 || abs(oy) * scale > 0.002)
                    when(car(errset(axlDBChangeDesignOrigin(list(-ox -oy)) nil))
                        axlDBRefreshId(nil)
                        notes = cons(sprintf(nil "原点归一(%s,%smm)" bfh_fmt(ox * scale) bfh_fmt(oy * scale)) notes)
                    )
                )
            )"#
                );
            }

            let compile_block = if payload.compile_psm {
                format!(
                    r#"                compRes = errset(axlCompileSymbol(?symbol {stem_lit} ?type or(axlDesignType(t) "PACKAGE") ?silent t ?silentOnOverwrite t) nil)
                if(listp(compRes) && car(compRes) then
                    psmOut = car(compRes)
                    notes = cons("已编译.psm" notes)
                else
                    notes = cons(".psm编译失败" notes)
                )"#
                )
            } else {
                String::new()
            };

            let _ = writeln!(
                skill,
                r#"            axlDBRefreshId(nil)
            saveRes = errset(axlSaveDesign(?design t ?noMru t ?noConfirm t) nil)
            if(listp(saveRes) && car(saveRes) then
{compile_block}
                errset(bfh_exportCurrentDra({out_json_lit}) nil)
                fprintf(rpt "OK\t{idx}\t%s||%s\n" psmOut buildString(reverse(notes) " · "))
            else
                fprintf(rpt "ERR\t{idx}\taxlSaveDesign 保存失败\n")
            )
        else
            fprintf(rpt "ERR\t{idx}\t无法打开 .dra 文件\n")
        )
        drain(rpt)
    )"#
            );
        }
        let _ = writeln!(skill, "    when(rpt close(rpt))\n)");

        fs::write(&il_path, skill).map_err(|e| {
            CommandError::new("SKILL_WRITE_FAILED", "Failed to write normalize script.", e.to_string())
        })?;
        write_runner_scr(&scr_path, &il_path)?;

        let run = run_allegro_script_batch(
            &allegro_exe,
            cadence_root.as_deref(),
            &work_dir,
            &scr_path,
            &jrl_path,
            &work_dir,
            payload.config.encrypted_env_mode,
            Duration::from_secs((50 + total as u64 * 5).min(300)),
        )?;

        let receipts = parse_receipt_lines(&receipt_path);
        let mut cache = read_cache_index(&cache_dir);
        let mut results = Vec::with_capacity(total);
        let mut succeeded = 0usize;
        let mut failed = 0usize;

        for (idx, (dra, backup_path)) in payload.dra_paths.iter().zip(backups.into_iter()).enumerate() {
            let name = Path::new(dra)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or(dra)
                .to_string();
            let out_json = out_dir.join(format!("{idx}.json"));
            match receipts.get(&idx) {
                Some((tag, raw_msg)) if tag == "OK" => {
                    let mut sp = raw_msg.splitn(2, "||");
                    let psm_raw = sp.next().unwrap_or("").trim();
                    let note = sp.next().unwrap_or("已保存").trim();
                    if out_json.is_file() {
                        let _ = ingest_exported_detail(&cache_dir, &mut cache, dra, "dra", &out_json);
                    }
                    succeeded += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: true,
                        psm_path: if psm_raw.is_empty() {
                            None
                        } else {
                            Some(system::normalize_windows_path(psm_raw))
                        },
                        backup_path,
                        message: if note.is_empty() { "已保存".into() } else { note.into() },
                    });
                }
                Some((_, msg)) => {
                    failed += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: false,
                        psm_path: None,
                        backup_path,
                        message: msg.clone(),
                    });
                }
                None => {
                    failed += 1;
                    results.push(BatchFileReceipt {
                        dra_path: system::normalize_windows_path(dra),
                        name,
                        ok: false,
                        psm_path: None,
                        backup_path,
                        message: run.failure_note.clone(),
                    });
                }
            }
        }

        write_cache_index(&cache_dir, &cache);
        let _ = fs::remove_dir_all(&work_dir);
        let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), std::time::Instant::now());
        Ok(BatchActionResult {
            total,
            succeeded,
            failed,
            elapsed_ms: started.elapsed().as_millis() as u64,
            results,
            scan,
        })
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_edit_dra(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: EditDraPayload,
) -> CommandResult<EditDraResult> {
    let allegro_lock = state.allegro_lock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = allegro_lock
            .lock()
            .map_err(|_| CommandError::new("LOCK_POISONED", "后台调度锁异常。", ""))?;
        let started = std::time::Instant::now();
        let dra_path = PathBuf::from(system::normalize_windows_path(&payload.dra_path));
        if !dra_path.is_file() {
            return Err(CommandError::new(
                "DRA_NOT_FOUND",
                "目标 .dra 文件不存在。",
                dra_path.display().to_string(),
            ));
        }
        let (allegro_exe, cadence_root, _) = resolve_allegro_binary(&app)?;
        let cache_dir = cache_root_dir(&app)?;
        let backup_path = if payload.create_backup {
            Some(make_backup_copy(&dra_path)?)
        } else {
            None
        };
        let out_stem = resolve_psm_out_stem(&dra_path, &payload.psm_output_dir, &payload.config)?;

        let work_dir = new_temp_work_dir("edit")?;
        let il_path = work_dir.join("edit_dra.il");
        let scr_path = work_dir.join("run.scr");
        let jrl_path = work_dir.join("run.jrl");
        let receipt_path = work_dir.join("receipt.txt");
        let out_json = work_dir.join("after.json");

        let extra_dirs = dra_path
            .parent()
            .map(|p| vec![p.to_string_lossy().to_string()])
            .unwrap_or_default();
        let pad_expr = skill_path_list_expr(&payload.config.pad_dirs, cadence_root.as_deref(), &extra_dirs);
        let psm_expr = skill_path_list_expr(&payload.config.psm_dirs, cadence_root.as_deref(), &extra_dirs);

        let mut skill = String::from(SKILL_COMMON_LIB);
        let _ = writeln!(
            skill,
            r#"
procedure(bfh_matchPin(origNum oxMm oyMm scale)
    let((best bestD)
        best = nil
        bestD = 0.25
        foreach(p axlDBGetDesign()->pins
            when(or(p->number "") == origNum && p->xy
                let((d)
                    d = sqrt(expt(car(p->xy) * scale - oxMm 2) + expt(cadr(p->xy) * scale - oyMm 2))
                    when(d < bestD bestD = d best = p)
                )
            )
        )
        best
    )
)

procedure(bfh_matchText(layer origTxt oxMm oyMm scale)
    let((best bestD)
        best = nil
        bestD = 0.5
        foreach(tObj axlDBGetDesign()->text
            when(upperCase(or(tObj->layer "")) == upperCase(layer) && or(tObj->text "") == origTxt && tObj->xy
                let((d)
                    d = sqrt(expt(car(tObj->xy) * scale - oxMm 2) + expt(cadr(tObj->xy) * scale - oyMm 2))
                    when(d < bestD bestD = d best = tObj)
                )
            )
        )
        best
    )
)

let((rpt opened scale inv notes saveRes compRes psmOut)
    rpt = outfile({receipt_lit} "w")
    notes = nil
    psmOut = ""
    opened = errset(axlOpenDesignForBatch({dra_lit} "wf") nil)
    if(listp(opened) && car(opened) then
        axlSetVariable("padpath" {pad_expr})
        axlSetVariable("psmpath" {psm_expr})
        scale = bfh_toMm()
        inv = 1.0 / scale"#,
            receipt_lit = bridge::to_skill_path_literal(&receipt_path.to_string_lossy()),
            dra_lit = bridge::to_skill_path_literal(&dra_path.to_string_lossy()),
        );

        for edit in &payload.pin_edits {
            let orig_num = bridge::to_skill_literal(&edit.orig_number);
            let new_num = bridge::to_skill_literal(&edit.number);
            let new_ps = bridge::to_skill_literal(&edit.padstack);
            match edit.op.as_str() {
                "delete" => {
                    let _ = writeln!(
                        skill,
                        r#"        let((p)
            p = bfh_matchPin({orig_num} {:.4} {:.4} scale)
            if(p then
                axlDeleteObject(p)
                notes = cons(sprintf(nil "删除 Pin %s" {orig_num}) notes)
            else
                notes = cons(sprintf(nil "未找到待删除 Pin %s" {orig_num}) notes)
            )
        )"#,
                        edit.orig_x_mm, edit.orig_y_mm
                    );
                }
                "add" => {
                    let _ = writeln!(
                        skill,
                        r#"        let((pt np)
            errset(axlLoadPadstack({new_ps}) nil)
            pt = make_axlPinText(?number {new_num} ?offset list(0.0 0.0) ?text make_axlTextOrientation(?textBlock "1" ?rotation 0.0 ?mirrored nil ?justify "center"))
            np = errset(axlDBCreatePin({new_ps} list({:.4} * inv {:.4} * inv) pt {:.4}) nil)
            if(listp(np) && caar(np) then
                notes = cons(sprintf(nil "新增 Pin %s" {new_num}) notes)
            else
                notes = cons(sprintf(nil "新增 Pin %s 失败" {new_num}) notes)
            )
        )"#,
                        edit.x_mm, edit.y_mm, edit.rotation
                    );
                }
                _ => {
                    let _ = writeln!(
                        skill,
                        r#"        let((p nx ny dx dy dRot curPs pt)
            p = bfh_matchPin({orig_num} {:.4} {:.4} scale)
            if(p then
                nx = {:.4} * inv
                ny = {:.4} * inv
                dx = nx - car(p->xy)
                dy = ny - cadr(p->xy)
                when(abs(dx) * scale > 0.001 || abs(dy) * scale > 0.001
                    axlTransformObject(p ?move list(dx dy))
                )
                dRot = {:.4} - or(p->rotation 0.0)
                when(abs(dRot) > 0.01
                    axlTransformObject(p ?angle dRot ?origin p->xy)
                )
                curPs = if(p->definition or(p->definition->name "") "")
                when({new_ps} != "" && lowerCase(curPs) != lowerCase({new_ps})
                    errset(axlLoadPadstack({new_ps}) nil)
                    axlReplacePadstack(p {new_ps})
                    curPs = {new_ps}
                )
                when({new_num} != or(p->number "")
                    let((pxy prot)
                        pxy = p->xy
                        prot = or(p->rotation 0.0)
                        axlDeleteObject(p)
                        pt = make_axlPinText(?number {new_num} ?offset list(0.0 0.0) ?text make_axlTextOrientation(?textBlock "1" ?rotation 0.0 ?mirrored nil ?justify "center"))
                        errset(axlDBCreatePin(curPs pxy pt prot) nil)
                    )
                )
                notes = cons(sprintf(nil "更新 Pin %s→%s" {orig_num} {new_num}) notes)
            else
                notes = cons(sprintf(nil "未找到 Pin %s" {orig_num}) notes)
            )
        )"#,
                        edit.orig_x_mm, edit.orig_y_mm, edit.x_mm, edit.y_mm, edit.rotation
                    );
                }
            }
        }

        for te in &payload.text_edits {
            let layer_lit = bridge::to_skill_literal(&te.layer);
            let orig_lit = bridge::to_skill_literal(&te.orig_text);
            let new_lit = bridge::to_skill_literal(&te.text);
            let just_lit = bridge::to_skill_literal(if te.justify.is_empty() { "left" } else { &te.justify });
            let tb_lit = bridge::to_skill_literal(if te.text_block.is_empty() { "1" } else { &te.text_block });
            let mir = if te.mirrored { "t" } else { "nil" };
            match te.op.as_str() {
                "delete" => {
                    let _ = writeln!(
                        skill,
                        r#"        let((tObj)
            tObj = bfh_matchText({layer_lit} {orig_lit} {:.4} {:.4} scale)
            when(tObj axlDeleteObject(tObj) notes = cons(sprintf(nil "删除文字 %s" {orig_lit}) notes))
        )"#,
                        te.orig_x_mm, te.orig_y_mm
                    );
                }
                "add" => {
                    let _ = writeln!(
                        skill,
                        r#"        let((orient)
            orient = make_axlTextOrientation(?textBlock {tb_lit} ?rotation {:.4} ?mirrored {mir} ?justify lowerCase({just_lit}))
            when(caar(errset(axlDBCreateText({new_lit} list({:.4} * inv {:.4} * inv) orient {layer_lit} nil) nil))
                notes = cons(sprintf(nil "新增文字 %s" {new_lit}) notes)
            )
        )"#,
                        te.rotation, te.x_mm, te.y_mm
                    );
                }
                _ => {
                    let _ = writeln!(
                        skill,
                        r#"        let((tObj)
            tObj = bfh_matchText({layer_lit} {orig_lit} {:.4} {:.4} scale)
            when(tObj
                bfh_replaceTextObj(tObj {new_lit} list({:.4} * inv {:.4} * inv) {:.4} {just_lit} {mir} {tb_lit})
                notes = cons(sprintf(nil "更新文字 %s" {new_lit}) notes)
            )
        )"#,
                        te.orig_x_mm, te.orig_y_mm, te.x_mm, te.y_mm, te.rotation
                    );
                }
            }
        }

        let compile_block = if payload.compile_psm {
            format!(
                r#"            compRes = errset(axlCompileSymbol(?symbol {} ?type or(axlDesignType(t) "PACKAGE") ?silent t ?silentOnOverwrite t) nil)
            if(listp(compRes) && car(compRes) then
                psmOut = car(compRes)
                notes = cons("已重编 .psm" notes)
            else
                notes = cons(".psm 编译失败" notes)
            )"#,
                bridge::to_skill_path_literal(&out_stem.to_string_lossy())
            )
        } else {
            String::new()
        };

        let _ = writeln!(
            skill,
            r#"        axlDBRefreshId(nil)
        saveRes = errset(axlSaveDesign(?design t ?noMru t ?noConfirm t) nil)
        if(listp(saveRes) && car(saveRes) then
{compile_block}
            errset(bfh_exportCurrentDra({out_json_lit}) nil)
            fprintf(rpt "OK\t0\t%s||%s\n" psmOut buildString(reverse(notes) ";;"))
        else
            fprintf(rpt "ERR\t0\taxlSaveDesign 保存失败（请确认文件未被 Allegro 独占锁定）\n")
        )
    else
        fprintf(rpt "ERR\t0\t无法打开 .dra 文件\n")
    )
    when(rpt close(rpt))
)"#,
            out_json_lit = bridge::to_skill_path_literal(&out_json.to_string_lossy())
        );

        fs::write(&il_path, skill).map_err(|e| {
            CommandError::new("SKILL_WRITE_FAILED", "Failed to write edit script.", e.to_string())
        })?;
        write_runner_scr(&scr_path, &il_path)?;

        let run = run_allegro_script_batch(
            &allegro_exe,
            cadence_root.as_deref(),
            &work_dir,
            &scr_path,
            &jrl_path,
            &work_dir,
            payload.config.encrypted_env_mode,
            Duration::from_secs(60),
        )?;

        let receipts = parse_receipt_lines(&receipt_path);
        let (ok, raw_msg) = receipts
            .get(&0)
            .map(|(tag, msg)| (tag == "OK", msg.clone()))
            .unwrap_or_else(|| (false, run.failure_note.clone()));
        if !ok {
            let _ = fs::remove_dir_all(&work_dir);
            return Err(CommandError::new("DRA_EDIT_FAILED", raw_msg, dra_path.display().to_string()));
        }

        let mut sp = raw_msg.splitn(2, "||");
        let psm_raw = sp.next().unwrap_or("").trim();
        let applied_notes: Vec<String> = sp
            .next()
            .unwrap_or("")
            .split(";;")
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        let dra_norm = system::normalize_windows_path(dra_path.to_string_lossy());
        let mut cache = read_cache_index(&cache_dir);
        let detail = if out_json.is_file() {
            ingest_exported_detail(&cache_dir, &mut cache, &dra_norm, "dra", &out_json)
                .ok()
                .map(|(_, d)| d)
        } else {
            None
        };
        write_cache_index(&cache_dir, &cache);
        let _ = fs::remove_dir_all(&work_dir);

        let scan = build_scan_result(&cache_dir, &payload.config, cadence_root.as_deref(), std::time::Instant::now());
        let key = payload.id.to_ascii_lowercase();
        let item = scan
            .items
            .into_iter()
            .find(|i| i.name_key == key)
            .ok_or_else(|| CommandError::new("FOOTPRINT_NOT_FOUND", "保存成功但重新索引未找到该条目。", &payload.id))?;

        Ok(EditDraResult {
            ok: true,
            dra_path: dra_norm,
            psm_path: if psm_raw.is_empty() {
                None
            } else {
                Some(system::normalize_windows_path(psm_raw))
            },
            backup_path,
            applied_notes,
            elapsed_ms: started.elapsed().as_millis() as u64,
            item,
            detail,
        })
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_open_in_allegro(
    app: AppHandle,
    state: State<'_, FootprintHubState>,
    payload: PathPayload,
) -> CommandResult<()> {
    let allegro_lock = state.allegro_lock.clone();
    let hub_state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let target = PathBuf::from(system::normalize_windows_path(&payload.path));
        if !target.is_file() {
            return Err(CommandError::new(
                "PATH_NOT_FOUND",
                "文件不存在。",
                target.display().to_string(),
            ));
        }
        // Shut down any idle headless worker (freeing single-seat license) and wait for any
        // registry UI guard to restore HKCU dock state before spawning interactive Allegro GUI.
        {
            let _hub_guard = allegro_lock.lock().unwrap_or_else(|e| e.into_inner());
            hub_state.shutdown_worker_sync();
            crate::lcsc::allegro_builder::wait_for_allegro_ui_guard();
        }
        emit_engine_status(&app, "stopped", "已关闭后台引擎以打开 Allegro");
        let (allegro_exe, cadence_root, _) = resolve_allegro_binary(&app)?;
        let mut cmd = Command::new(&allegro_exe);
        if let Some(parent) = target.parent() {
            cmd.current_dir(parent);
        }
        if let Some(root) = cadence_root.as_deref() {
            system::apply_cadence_process_env(&mut cmd, root);
        }
        cmd.arg(&target);
        cmd.spawn().map_err(|e| {
            CommandError::new(
                "ALLEGRO_OPEN_FAILED",
                "无法启动 Allegro 打开该封装。",
                e.to_string(),
            )
        })?;
        Ok(())
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_reveal_in_explorer(payload: PathPayload) -> CommandResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = system::normalize_windows_path(&payload.path);
        if target.is_empty() || !Path::new(&target).exists() {
            return Err(CommandError::new("PATH_NOT_FOUND", "目标路径不存在。", target));
        }
        #[cfg(windows)]
        {
            Command::new("explorer.exe")
                .arg(format!("/select,{target}"))
                .spawn()
                .map_err(|e| {
                    CommandError::new("EXPLORER_FAILED", "无法打开资源管理器。", e.to_string())
                })?;
        }
        Ok(())
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[tauri::command]
pub async fn footprint_hub_refresh_in_board(
    app: AppHandle,
    payload: RefreshSymbolPayload,
) -> CommandResult<crate::models::BridgeCommandResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let sym = payload.symbol_name.trim();
        if sym.is_empty() {
            return Err(CommandError::new("INVALID_SYMBOL", "封装名不能为空。", ""));
        }
        let lit = bridge::to_skill_literal(sym);
        let expr = format!(
            "let((r) r = errset(axlRefreshSymbol(\"PACKAGE\" {lit}) t) if(listp(r) && car(r) then sprintf(nil \"OK:%s\" {lit}) else sprintf(nil \"NONE:%s\" {lit})))"
        );
        bridge::execute_allegro_expression(&app, &expr, None, None, false, 20_000)
    })
    .await
    .map_err(|e| CommandError::new("TASK_JOIN_ERROR", "后台任务中断。", e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_skill_parens_balanced(label: &str, code: &str) {
        let mut depth = 0i32;
        let mut in_str = false;
        let mut esc = false;
        for (idx, line) in code.lines().enumerate() {
            for ch in line.chars() {
                if in_str {
                    if esc {
                        esc = false;
                    } else if ch == '\\' {
                        esc = true;
                    } else if ch == '"' {
                        in_str = false;
                    }
                } else if ch == ';' {
                    break;
                } else if ch == '"' {
                    in_str = true;
                } else if ch == '(' {
                    depth += 1;
                } else if ch == ')' {
                    depth -= 1;
                    assert!(depth >= 0, "{label}: negative depth at line {}: {line}", idx + 1);
                }
            }
        }
        assert!(!in_str, "{label}: unclosed string literal");
        assert_eq!(depth, 0, "{label}: unbalanced parens (depth={depth})");
    }

    #[test]
    fn generated_export_skill_scripts_have_balanced_parens() {
        let targets = vec![
            ExportTarget {
                source_path: "E:/Lib/R0603.dra".into(),
                source_kind: "dra".into(),
                psm_fast_path: Some("E:/Lib/PSM/R0603.psm".into()),
                stem: "R0603".into(),
            },
            ExportTarget {
                source_path: "E:/Lib/PSM/C0402.psm".into(),
                source_kind: "psm".into(),
                psm_fast_path: Some("E:/Lib/PSM/C0402.psm".into()),
                stem: "C0402".into(),
            },
            ExportTarget {
                source_path: "E:/Lib/ONLY.dra".into(),
                source_kind: "dra".into(),
                psm_fast_path: None,
                stem: "ONLY".into(),
            },
        ];
        let pad_expr = r#"list("." "E:/Lib/PAD")"#;
        let psm_expr = r#"list("." "E:/Lib/PSM")"#;
        let gui_skill = render_gui_psm_export_skill(
            "abc123def456",
            Path::new("C:/tmp/lib.il"),
            Path::new("C:/tmp/rpt.txt"),
            Path::new("C:/tmp/out"),
            &targets[..2],
            pad_expr,
            psm_expr,
            true,
        );
        assert_skill_parens_balanced("gui_psm_export", &gui_skill);
        let warm_skill = render_export_job_skill(
            Path::new("C:/tmp/rpt.txt"),
            Path::new("C:/tmp/out"),
            &targets,
            pad_expr,
            psm_expr,
            false,
            true,
        );
        assert_skill_parens_balanced("warm_worker_export", &warm_skill);
        let batch_skill = render_export_job_skill(
            Path::new("C:/tmp/rpt.txt"),
            Path::new("C:/tmp/out"),
            &targets,
            pad_expr,
            psm_expr,
            true,
            false,
        );
        assert_skill_parens_balanced("batch_export", &batch_skill);
    }

    #[test]
    fn parses_quoted_and_chained_env_paths() {
        let sample = r#"
            # comment
            set psmpath = "E:/My Libs/PSM" F:/Cadence/PSM # trailing comment
            set padpath = . symbols E:/Lib/PAD
            set padpath = $padpath "E:/Lib/Thru Via"
        "#;
        let mut vars = HashMap::new();
        parse_env_path_vars(sample, &mut vars);
        assert_eq!(
            vars.get("psmpath").unwrap(),
            &vec!["E:/My Libs/PSM".to_string(), "F:/Cadence/PSM".to_string()]
        );
        assert_eq!(
            vars.get("padpath").unwrap(),
            &vec![
                ".".to_string(),
                "symbols".to_string(),
                "E:/Lib/PAD".to_string(),
                "E:/Lib/Thru Via".to_string()
            ]
        );
    }

    #[test]
    fn estimates_qfn_pitch_ignoring_exposed_pad() {
        let mut pins = Vec::new();
        for i in 0..8 {
            pins.push((i as f64 * 0.5, 0.0, 0.25 * 0.7));
            pins.push((i as f64 * 0.5, 4.0, 0.25 * 0.7));
        }
        pins.push((1.75, 2.0, 2.8 * 2.8)); // thermal pad
        assert_eq!(estimate_pitch_mm(&pins), Some(0.5));
    }

    #[test]
    fn detects_segment_aabb_overlap() {
        assert!(segment_intersects_aabb(-1.0, 0.0, 1.0, 0.0, -0.2, -0.2, 0.2, 0.2));
        assert!(!segment_intersects_aabb(-1.0, 0.5, 1.0, 0.5, -0.2, -0.2, 0.2, 0.2));
        assert!(segment_intersects_aabb(0.0, 0.0, 0.1, 0.1, -0.2, -0.2, 0.2, 0.2));
    }
}
