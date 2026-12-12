import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type {
  AddDynShapePayload,
  AutoViaPayload,
  DiffViaKeepoutBatchPayload,
  DiffViaKeepoutBatchResult,
  DiffViaKeepoutContext,
  DiffViaKeepoutPickPayload,
  DiffViaKeepoutPickResult,
  PadCornerVoidApplyResult,
  PadCornerVoidContext,
  PadCornerVoidPayload,
  PadCornerVoidPickResult,
  ColorPresetApplyCustomPayload,
  ColorPresetApplyCustomResult,
  ColorPresetApplyPayload,
  ColorPresetApplyResult,
  ColorPresetCaptureResult,
  ColorPresetContext,
  ColorPresetRestoreResult,
  LibPathAddToVarsPayload,
  LibPathSetVarPayload,
  LibPathSnapshot,
  EnvRawContent,
  EnvShortcutApplyTemplatePayload,
  EnvShortcutDeleteEntryPayload,
  EnvShortcutSaveEntryPayload,
  EnvShortcutSaveRawPayload,
  EnvShortcutSnapshot,
  EnvShortcutToggleEntryPayload,
  BomDataResult,
  BridgeCommandResult,
  CaptureBridgeStatus,
  CaptureOffpageApplyMissingPayload,
  CaptureOffpageAuditResult,
  CaptureOffpageAuditScope,
  CaptureOffpageCreatePayload,
  CaptureOffpageRealignResult,
  CaptureOffpageResult,
  CaptureOffpageSelectByNetPayload,
  CaptureOffpageSelectByNetResult,
  CaptureOffpageSelectionResult,
  CaptureInspectSelectedPartsPayload,
  CaptureInspectSelectedPartsResult,
  CapturePartAnnotationPayload,
  CapturePartAnnotationResult,
  CapturePropertyManagerScope,
  CapturePropertyManagerDataResult,
  CaptureLocatePartPayload,
  CaptureLocatePartResult,
  CaptureUpdatePartPropertiesPayload,
  CaptureUpdatePartPropertiesResult,
  CaptureDeletePartPropertyPayload,
  CaptureDeletePartPropertyResult,
  CaptureBatchApplyPropertyEditsPayload,
  CaptureBatchApplyPropertyEditsResult,
  SetWindowSizePayload,
  ApiError,
  ApiMeta,
  AutoDetectAllegroOptions,
  AutoDetectAllegroResult,
  BridgeStatus,
  DiagnoseResult,
  InstallResult,
  PackageInfo,
  QuickExportPayload,
  QuickGridsPayload,
  ReannotatePayload,
  ReannotateResult,
  ResourceUpdateStatus,
  SaveTempSilkBmpResult,
  SettingsState,
  SilkAllegroLayer,
  SilkFontDto,
  SilkLoadBytesRequest,
  SilkLoadFileRequest,
  SilkLogoDto,
  SilkPasteRequest,
  SilkPlaceVectorRequest,
  SilkPlaceVectorResult,
  SilkRebuildImageRequest,
  SilkRenderOutputRequest,
  SilkSelectLogoRequest,
  SilkTextRequest,
  CreateFootprintPayload,
  CreateFootprintResult,
  BatchActionResult,
  BatchNormalizePayload,
  CompilePsmPayload,
  EditDraPayload,
  EditDraResult,
  PadstackSpec,
  ReadPadPayload,
  SavePadPayload,
  SavePadResult,
  FootprintDetailResult,
  FootprintEngineStatus,
  FootprintHubConfig,
  FootprintHubEnvDetect,
  FootprintScanResult,
  IndexBatchPayload,
  IndexBatchResult,
  CreateSymbolPayload,
  CreateSymbolResult,
  ExternalComponentSearchPayload,
  MergedExternalSearchResponse,
  AiRecognitionImage,
  AiRecognitionResult,
  LcscBatchFetchResult,
  LcscCadenceEnv,
  LcscComponentIr,
  LcscGeneratePayload,
  LcscGenerateResult,
  LcscModel3dMesh,
  LcscPlaceInCaptureResult,
  SystemFontFamiliesResult,
  WindowState,
  CustomSkillEntry,
  CustomSkillImportPayload,
  CustomSkillUpdateMetaPayload,
  CustomSkillLaunchPayload,
  CustomSkillDispatchPayload,
  CustomSkillCloseFormPayload,
  CustomSkillSourceView,
  VirtualFormSchema,
  SkillHostResponse,
  IbomContextResult,
  IbomScanPayload,
  IbomScanResult,
  IbomExportBridgedPayload,
  IbomExportFilePayload,
  IbomExportResult,
  IbomLocatePayload,
  IbomLocateResult
} from "@/features/boomflow/types";

type ApiMethod = (...args: unknown[]) => unknown;
type NativeApi = Record<string, ApiMethod>;

type TauriFallback<T> = (...args: unknown[]) => Promise<T>;

type CallApiOptions<T> = {
  fallbackValue?: T;
  useFallback?: boolean;
  tauriFallback?: TauriFallback<T>;
};

export interface BoomFlowApi {
  getSettings: () => Promise<SettingsState>;
  saveSettings: (value: Partial<SettingsState>) => Promise<void>;
  getCadenceEnv: () => Promise<LcscCadenceEnv>;
  switchCadenceVersion: (value: { root: string }) => Promise<LcscCadenceEnv>;
  autoDetectAllegro: (
    value: AutoDetectAllegroOptions
  ) => Promise<AutoDetectAllegroResult>;
  autoDetectCapture: (
    value: AutoDetectAllegroOptions
  ) => Promise<AutoDetectAllegroResult>;
  getSystemFontFamilies: () => Promise<SystemFontFamiliesResult>;
  pickExecutable: () => Promise<string | null>;
  pickBmp: () => Promise<string | null>;
  pickSilkImage: () => Promise<string | null>;
  pickDirectory: () => Promise<string | null>;
  pickOlbFile: () => Promise<string | null>;
  pickSkillFile: () => Promise<string | null>;
  pickEnvFile: () => Promise<string | null>;
  pickPcbFile: () => Promise<string | null>;
  pickSaveHtmlPath: (defaultPath?: string) => Promise<string | null>;
  pickSaveJsonPath: (defaultPath?: string) => Promise<string | null>;
  writeTextFile: (value: { path: string; content: string }) => Promise<void>;
  getWindowState: () => Promise<WindowState>;
  setAlwaysOnTop: (value: boolean) => Promise<WindowState>;
  minimizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  setWindowSize: (value: SetWindowSizePayload) => Promise<void>;
  setWindowZoom: (value: number) => Promise<void>;
  getResourceUpdateStatus: () => Promise<ResourceUpdateStatus>;
  checkForResourceUpdates: () => Promise<ResourceUpdateStatus>;
  downloadResourceUpdate: () => Promise<ResourceUpdateStatus>;
  applyResourceUpdate: () => Promise<ResourceUpdateStatus>;
  saveTempSilkBmp: (value: { bytes: number[] }) => Promise<SaveTempSilkBmpResult>;
  diagnose: () => Promise<DiagnoseResult>;
  getBridgeStatus: () => Promise<BridgeStatus>;
  setAllegroBridgeTargetPort: (value: { port?: number | null }) => Promise<BridgeStatus>;
  getCaptureBridgeStatus: () => Promise<CaptureBridgeStatus>;
  setCaptureActiveDesign: (value: { path?: string | null }) => Promise<CaptureBridgeStatus>;
  runInstall: () => Promise<InstallResult>;
  capturePing: () => Promise<BridgeCommandResult>;
  getCaptureBomData: (value?: Record<string, unknown>) => Promise<BomDataResult>;
  annotateCaptureParts: (value: CapturePartAnnotationPayload) => Promise<CapturePartAnnotationResult>;
  inspectCaptureSelectedParts: (value?: CaptureInspectSelectedPartsPayload) => Promise<CaptureInspectSelectedPartsResult>;
  captureReannotate: (value: ReannotatePayload) => Promise<ReannotateResult>;
  createCaptureOffpage: (value: CaptureOffpageCreatePayload) => Promise<CaptureOffpageResult>;
  inspectCaptureOffpageSelection: () => Promise<CaptureOffpageSelectionResult>;
  flipCaptureOffpageDirection: () => Promise<CaptureOffpageResult>;
  realignCaptureOffpageNames: (value?: { scope?: "selection" | "page"; fallbackToPage?: boolean }) => Promise<CaptureOffpageRealignResult>;
  auditCaptureOffpage: (value?: { scope?: CaptureOffpageAuditScope }) => Promise<CaptureOffpageAuditResult>;
  applyCaptureOffpageMissing: (value: CaptureOffpageApplyMissingPayload) => Promise<CaptureOffpageResult>;
  selectCaptureOffpageByNet: (value: CaptureOffpageSelectByNetPayload) => Promise<CaptureOffpageSelectByNetResult>;
  getCapturePropertyManagerData: (value?: { scope?: CapturePropertyManagerScope }) => Promise<CapturePropertyManagerDataResult>;
  locateCapturePart: (value: CaptureLocatePartPayload) => Promise<CaptureLocatePartResult>;
  updateCapturePartProperties: (value: CaptureUpdatePartPropertiesPayload) => Promise<CaptureUpdatePartPropertiesResult>;
  deleteCapturePartProperty: (value: CaptureDeletePartPropertyPayload) => Promise<CaptureDeletePartPropertyResult>;
  batchApplyCapturePropertyEdits: (value: CaptureBatchApplyPropertyEditsPayload) => Promise<CaptureBatchApplyPropertyEditsResult>;
  silkGetFonts: () => Promise<SilkFontDto[]>;
  silkGetLogos: () => Promise<SilkLogoDto[]>;
  silkBuildText: (value: SilkTextRequest) => Promise<ArrayBuffer>;
  silkLoadImageFile: (value: SilkLoadFileRequest) => Promise<ArrayBuffer>;
  silkLoadImageBytes: (value: SilkLoadBytesRequest) => Promise<ArrayBuffer>;
  silkPasteClipboardImage: (value: SilkPasteRequest) => Promise<ArrayBuffer>;
  silkSelectLogo: (value: SilkSelectLogoRequest) => Promise<ArrayBuffer>;
  silkRebuildImage: (value: SilkRebuildImageRequest) => Promise<ArrayBuffer>;
  silkRenderOutput: (value: SilkRenderOutputRequest) => Promise<ArrayBuffer>;
  silkPlaceVector: (value: SilkPlaceVectorRequest) => Promise<SilkPlaceVectorResult>;
  silkUndoLast: () => Promise<string>;
  silkGetAllegroLayers: () => Promise<SilkAllegroLayer[]>;
  autoVia: (value: AutoViaPayload) => Promise<BridgeCommandResult>;
  diffViaKeepoutGetContext: () => Promise<DiffViaKeepoutContext>;
  diffViaKeepoutStartPick: (value: DiffViaKeepoutPickPayload) => Promise<DiffViaKeepoutPickResult>;
  diffViaKeepoutBatch: (value: DiffViaKeepoutBatchPayload) => Promise<DiffViaKeepoutBatchResult>;
  padCornerVoidGetContext: () => Promise<PadCornerVoidContext>;
  padCornerVoidStartPick: (value: PadCornerVoidPayload) => Promise<PadCornerVoidPickResult>;
  padCornerVoidApplySelected: (value: PadCornerVoidPayload) => Promise<PadCornerVoidApplyResult>;
  colorPresetGetContext: () => Promise<ColorPresetContext>;
  colorPresetApply: (value: ColorPresetApplyPayload) => Promise<ColorPresetApplyResult>;
  colorPresetRestoreBackup: () => Promise<ColorPresetRestoreResult>;
  colorPresetCaptureBoard: () => Promise<ColorPresetCaptureResult>;
  colorPresetApplyCustom: (value: ColorPresetApplyCustomPayload) => Promise<ColorPresetApplyCustomResult>;
  libPathGetAll: () => Promise<LibPathSnapshot>;
  libPathSetVar: (value: LibPathSetVarPayload) => Promise<LibPathSnapshot>;
  libPathAddToVars: (value: LibPathAddToVarsPayload) => Promise<LibPathSnapshot>;
  libPathRestoreBackup: (value: { persistEnv: boolean }) => Promise<LibPathSnapshot>;
  envShortcutLoad: (value?: { filePath?: string }) => Promise<EnvShortcutSnapshot>;
  envShortcutSaveEntry: (value: EnvShortcutSaveEntryPayload) => Promise<EnvShortcutSnapshot>;
  envShortcutToggleEntry: (value: EnvShortcutToggleEntryPayload) => Promise<EnvShortcutSnapshot>;
  envShortcutDeleteEntry: (value: EnvShortcutDeleteEntryPayload) => Promise<EnvShortcutSnapshot>;
  envShortcutSyncAllLive: (value?: { filePath?: string }) => Promise<EnvShortcutSnapshot>;
  envShortcutFixSourceTelenv: (value?: { filePath?: string }) => Promise<EnvShortcutSnapshot>;
  envShortcutApplyTemplate: (value: EnvShortcutApplyTemplatePayload) => Promise<EnvShortcutSnapshot>;
  envShortcutUndo: (value?: { filePath?: string }) => Promise<EnvShortcutSnapshot>;
  envShortcutReadRaw: (value?: { filePath?: string }) => Promise<EnvRawContent>;
  envShortcutSaveRaw: (value: EnvShortcutSaveRawPayload) => Promise<EnvShortcutSnapshot>;
  quickGrids: (value: QuickGridsPayload) => Promise<BridgeCommandResult>;
  quickExport: (value: QuickExportPayload) => Promise<BridgeCommandResult>;
  addDynShape: (value: AddDynShapePayload) => Promise<BridgeCommandResult>;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (value: { symbols: string[]; outputDir: string }) => Promise<void>;
  getInstalledPackages: () => Promise<PackageInfo[]>;
  installPackage: (value: { packageId: string }) => Promise<void>;
  uninstallPackage: (value: { packageId: string }) => Promise<void>;
  updatePackage: (value: { packageId: string }) => Promise<void>;
  createFootprint: (value: CreateFootprintPayload) => Promise<CreateFootprintResult>;
  createSymbol: (value: CreateSymbolPayload) => Promise<CreateSymbolResult>;
  searchExternal: (value: ExternalComponentSearchPayload) => Promise<MergedExternalSearchResponse>;
  aiRecognize: (value: { images?: AiRecognitionImage[]; imageBase64?: string; mimeType?: string }) => Promise<AiRecognitionResult>;
  lcscFetchComponent: (value: { lcscCode: string; forceRefresh?: boolean }) => Promise<LcscComponentIr>;
  lcscBatchFetch: (value: { lcscCodes: string[]; forceRefresh?: boolean }) => Promise<LcscBatchFetchResult>;
  lcscFetch3dMesh: (value: { lcscCode: string; modelUuid: string }) => Promise<LcscModel3dMesh>;
  lcscGenerateCadenceLib: (value: LcscGeneratePayload) => Promise<LcscGenerateResult>;
  lcscOpenDatasheet: (value: {
    lcscCode: string;
    symbolName?: string;
    datasheetUrl: string;
    targetDir: string;
  }) => Promise<{ lcscCode: string; localPath: string }>;
  lcscPlaceInCapture: (value: { olbPath: string; symbolName: string }) => Promise<LcscPlaceInCaptureResult>;
  lcscGetCadenceEnv: () => Promise<LcscCadenceEnv>;
  openLocalPath: (value: { path: string }) => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  customSkillList: () => Promise<CustomSkillEntry[]>;
  customSkillImport: (value: CustomSkillImportPayload) => Promise<CustomSkillEntry>;
  customSkillImportDemo: () => Promise<CustomSkillEntry>;
  customSkillDelete: (value: { skillId: string }) => Promise<void>;
  customSkillUpdateMeta: (value: CustomSkillUpdateMetaPayload) => Promise<CustomSkillEntry>;
  customSkillReadSource: (value: { skillId: string }) => Promise<CustomSkillSourceView>;
  customSkillPreviewStaticForm: (value: { skillId: string }) => Promise<VirtualFormSchema | null>;
  customSkillLaunch: (value: CustomSkillLaunchPayload) => Promise<SkillHostResponse>;
  customSkillDispatchEvent: (value: CustomSkillDispatchPayload) => Promise<SkillHostResponse>;
  customSkillCloseForm: (value: CustomSkillCloseFormPayload) => Promise<SkillHostResponse>;
  footprintHubWarmupWorker: (value: FootprintHubConfig) => Promise<FootprintEngineStatus>;
  footprintHubShutdownWorker: () => Promise<void>;
  footprintHubDetectDirs: () => Promise<FootprintHubEnvDetect>;
  footprintHubScan: (value: FootprintHubConfig) => Promise<FootprintScanResult>;
  footprintHubClearCache: () => Promise<void>;
  footprintHubCancelIndex: () => Promise<void>;
  footprintHubIndexBatch: (value: IndexBatchPayload) => Promise<IndexBatchResult>;
  footprintHubGetDetail: (value: { config: FootprintHubConfig; id: string; sourcePath?: string; force?: boolean }) => Promise<FootprintDetailResult>;
  footprintHubCompilePsm: (value: CompilePsmPayload) => Promise<BatchActionResult>;
  footprintHubBatchNormalize: (value: BatchNormalizePayload) => Promise<BatchActionResult>;
  footprintHubEditDra: (value: EditDraPayload) => Promise<EditDraResult>;
  footprintHubReadPad: (value: ReadPadPayload) => Promise<PadstackSpec>;
  footprintHubSavePad: (value: SavePadPayload) => Promise<SavePadResult>;
  footprintHubOpenInAllegro: (value: { path: string }) => Promise<void>;
  footprintHubRevealInExplorer: (value: { path: string }) => Promise<void>;
  footprintHubRefreshInBoard: (value: { symbolName: string }) => Promise<BridgeCommandResult>;
  ibomGetContext: () => Promise<IbomContextResult>;
  ibomScanDirs: (value: IbomScanPayload) => Promise<IbomScanResult>;
  ibomExportBridged: (value: IbomExportBridgedPayload) => Promise<IbomExportResult>;
  ibomExportFile: (value: IbomExportFilePayload) => Promise<IbomExportResult>;
  ibomLocateInAllegro: (value: IbomLocatePayload) => Promise<IbomLocateResult>;
  ibomClearCache: () => Promise<void>;
  ibomRevealInExplorer: (value: { path: string }) => Promise<void>;
  onLog: (handler: (entry: unknown) => void) => () => void;
  onResourceUpdateStatus: (handler: (entry: unknown) => void) => () => void;
  onLcscProgress: (handler: (entry: unknown) => void) => () => void;
  onFootprintHubProgress: (handler: (entry: unknown) => void) => () => void;
  onFootprintHubEngine: (handler: (entry: unknown) => void) => () => void;
}

const TAURI_COMMANDS: Record<string, string> = {
  getSettings: "get_settings",
  saveSettings: "save_settings",
  getCadenceEnv: "get_cadence_env",
  switchCadenceVersion: "switch_cadence_version",
  autoDetectAllegro: "auto_detect_allegro",
  autoDetectCapture: "auto_detect_capture",
  getSystemFontFamilies: "get_system_font_families",
  getResourceUpdateStatus: "get_resource_update_status",
  checkForResourceUpdates: "check_for_resource_updates",
  downloadResourceUpdate: "download_resource_update",
  applyResourceUpdate: "apply_resource_update",
  saveTempSilkBmp: "save_temp_silk_bmp",
  diagnose: "diagnose",
  getWindowState: "get_window_state",
  setAlwaysOnTop: "set_always_on_top",
  minimizeWindow: "minimize_window",
  closeWindow: "close_window",
  setWindowSize: "set_window_size",
  setWindowZoom: "set_window_zoom",
  getBridgeStatus: "get_bridge_status",
  setAllegroBridgeTargetPort: "set_allegro_bridge_target_port",
  getCaptureBridgeStatus: "get_capture_bridge_status",
  setCaptureActiveDesign: "set_capture_active_design",
  runInstall: "run_install",
  capturePing: "capture_ping",
  getCaptureBomData: "get_capture_bom_data",
  annotateCaptureParts: "annotate_capture_parts",
  inspectCaptureSelectedParts: "inspect_capture_selected_parts",
  captureReannotate: "capture_reannotate",
  createCaptureOffpage: "create_capture_offpage",
  inspectCaptureOffpageSelection: "inspect_capture_offpage_selection",
  flipCaptureOffpageDirection: "flip_capture_offpage_direction",
  realignCaptureOffpageNames: "realign_capture_offpage_names",
  auditCaptureOffpage: "audit_capture_offpage",
  applyCaptureOffpageMissing: "apply_capture_offpage_missing",
  selectCaptureOffpageByNet: "select_capture_offpage_by_net",
  getCapturePropertyManagerData: "get_capture_property_manager_data",
  locateCapturePart: "locate_capture_part",
  updateCapturePartProperties: "update_capture_part_properties",
  deleteCapturePartProperty: "delete_capture_part_property",
  batchApplyCapturePropertyEdits: "batch_apply_capture_property_edits",
  silkGetFonts: "silk_get_fonts",
  silkGetLogos: "silk_get_logos",
  silkBuildText: "silk_build_text",
  silkLoadImageFile: "silk_load_image_file",
  silkLoadImageBytes: "silk_load_image_bytes",
  silkPasteClipboardImage: "silk_paste_clipboard_image",
  silkSelectLogo: "silk_select_logo",
  silkRebuildImage: "silk_rebuild_image",
  silkRenderOutput: "silk_render_output",
  silkPlaceVector: "silk_place_vector",
  silkUndoLast: "silk_undo_last",
  silkGetAllegroLayers: "silk_get_allegro_layers",
  autoVia: "auto_via",
  diffViaKeepoutGetContext: "diff_via_keepout_get_context",
  diffViaKeepoutStartPick: "diff_via_keepout_start_pick",
  diffViaKeepoutBatch: "diff_via_keepout_batch",
  padCornerVoidGetContext: "pad_corner_void_get_context",
  padCornerVoidStartPick: "pad_corner_void_start_pick",
  padCornerVoidApplySelected: "pad_corner_void_apply_selected",
  colorPresetGetContext: "color_preset_get_context",
  colorPresetApply: "color_preset_apply",
  colorPresetRestoreBackup: "color_preset_restore_backup",
  colorPresetCaptureBoard: "color_preset_capture_board",
  colorPresetApplyCustom: "color_preset_apply_custom",
  libPathGetAll: "lib_path_get_all",
  libPathSetVar: "lib_path_set_var",
  libPathAddToVars: "lib_path_add_to_vars",
  libPathRestoreBackup: "lib_path_restore_backup",
  envShortcutLoad: "env_shortcut_load",
  envShortcutSaveEntry: "env_shortcut_save_entry",
  envShortcutToggleEntry: "env_shortcut_toggle_entry",
  envShortcutDeleteEntry: "env_shortcut_delete_entry",
  envShortcutSyncAllLive: "env_shortcut_sync_all_live",
  envShortcutFixSourceTelenv: "env_shortcut_fix_source_telenv",
  envShortcutApplyTemplate: "env_shortcut_apply_template",
  envShortcutUndo: "env_shortcut_undo",
  envShortcutReadRaw: "env_shortcut_read_raw",
  envShortcutSaveRaw: "env_shortcut_save_raw",
  quickGrids: "quick_grids",
  quickExport: "quick_export",
  addDynShape: "add_dyn_shape",
  getSymbolList: "get_symbol_list",
  exportSymbols: "export_symbols",
  getInstalledPackages: "get_installed_packages",
  installPackage: "install_package",
  uninstallPackage: "uninstall_package",
  updatePackage: "update_package",
  createFootprint: "create_footprint",
  createSymbol: "create_symbol",
  searchExternal: "search_external",
  aiRecognize: "ai_recognize",
  lcscFetchComponent: "lcsc_fetch_component",
  lcscBatchFetch: "lcsc_batch_fetch",
  lcscFetch3dMesh: "lcsc_fetch_3d_mesh",
  lcscGenerateCadenceLib: "lcsc_generate_cadence_lib",
  lcscOpenDatasheet: "lcsc_open_datasheet",
  lcscPlaceInCapture: "lcsc_place_in_capture",
  lcscGetCadenceEnv: "lcsc_get_cadence_env",
  openLocalPath: "open_local_path",
  customSkillList: "custom_skill_list",
  customSkillImport: "custom_skill_import",
  customSkillImportDemo: "custom_skill_import_demo",
  customSkillDelete: "custom_skill_delete",
  customSkillUpdateMeta: "custom_skill_update_meta",
  customSkillReadSource: "custom_skill_read_source",
  customSkillPreviewStaticForm: "custom_skill_preview_static_form",
  customSkillLaunch: "custom_skill_launch",
  customSkillDispatchEvent: "custom_skill_dispatch_event",
  customSkillCloseForm: "custom_skill_close_form",
  footprintHubWarmupWorker: "footprint_hub_warmup_worker",
  footprintHubShutdownWorker: "footprint_hub_shutdown_worker",
  footprintHubDetectDirs: "footprint_hub_detect_dirs",
  footprintHubScan: "footprint_hub_scan",
  footprintHubClearCache: "footprint_hub_clear_cache",
  footprintHubCancelIndex: "footprint_hub_cancel_index",
  footprintHubIndexBatch: "footprint_hub_index_batch",
  footprintHubGetDetail: "footprint_hub_get_detail",
  footprintHubCompilePsm: "footprint_hub_compile_psm",
  footprintHubBatchNormalize: "footprint_hub_batch_normalize",
  footprintHubEditDra: "footprint_hub_edit_dra",
  footprintHubReadPad: "footprint_hub_read_pad",
  footprintHubSavePad: "footprint_hub_save_pad",
  footprintHubOpenInAllegro: "footprint_hub_open_in_allegro",
  footprintHubRevealInExplorer: "footprint_hub_reveal_in_explorer",
  footprintHubRefreshInBoard: "footprint_hub_refresh_in_board",
  ibomGetContext: "ibom_get_context",
  ibomScanDirs: "ibom_scan_dirs",
  ibomExportBridged: "ibom_export_bridged",
  ibomExportFile: "ibom_export_file",
  ibomLocateInAllegro: "ibom_locate_in_allegro",
  ibomClearCache: "ibom_clear_cache",
  ibomRevealInExplorer: "ibom_reveal_in_explorer"
};

const TAURI_ARGUMENT_KEYS: Partial<Record<keyof BoomFlowApi, string>> = {
  saveSettings: "patch",
  switchCadenceVersion: "payload",
  autoDetectAllegro: "payload",
  autoDetectCapture: "payload",
  setAlwaysOnTop: "value",
  setWindowSize: "payload",
  setWindowZoom: "value",
  setAllegroBridgeTargetPort: "payload",
  setCaptureActiveDesign: "payload",
  saveTempSilkBmp: "payload",
  getCaptureBomData: "payload",
  annotateCaptureParts: "payload",
  inspectCaptureSelectedParts: "payload",
  captureReannotate: "payload",
  createCaptureOffpage: "payload",
  realignCaptureOffpageNames: "payload",
  auditCaptureOffpage: "payload",
  applyCaptureOffpageMissing: "payload",
  selectCaptureOffpageByNet: "payload",
  getCapturePropertyManagerData: "payload",
  locateCapturePart: "payload",
  updateCapturePartProperties: "payload",
  deleteCapturePartProperty: "payload",
  batchApplyCapturePropertyEdits: "payload",
  silkBuildText: "payload",
  silkLoadImageFile: "payload",
  silkLoadImageBytes: "payload",
  silkPasteClipboardImage: "payload",
  silkSelectLogo: "payload",
  silkRebuildImage: "payload",
  silkRenderOutput: "payload",
  silkPlaceVector: "payload",
  autoVia: "payload",
  diffViaKeepoutStartPick: "payload",
  diffViaKeepoutBatch: "payload",
  padCornerVoidStartPick: "payload",
  padCornerVoidApplySelected: "payload",
  colorPresetApply: "payload",
  colorPresetApplyCustom: "payload",
  libPathSetVar: "payload",
  libPathAddToVars: "payload",
  libPathRestoreBackup: "payload",
  envShortcutLoad: "payload",
  envShortcutSaveEntry: "payload",
  envShortcutToggleEntry: "payload",
  envShortcutDeleteEntry: "payload",
  envShortcutSyncAllLive: "payload",
  envShortcutFixSourceTelenv: "payload",
  envShortcutApplyTemplate: "payload",
  envShortcutUndo: "payload",
  envShortcutReadRaw: "payload",
  envShortcutSaveRaw: "payload",
  quickGrids: "payload",
  quickExport: "payload",
  addDynShape: "payload",
  exportSymbols: "payload",
  installPackage: "payload",
  uninstallPackage: "payload",
  updatePackage: "payload",
  createFootprint: "payload",
  createSymbol: "payload",
  searchExternal: "payload",
  aiRecognize: "payload",
  lcscFetchComponent: "payload",
  lcscBatchFetch: "payload",
  lcscFetch3dMesh: "payload",
  lcscGenerateCadenceLib: "payload",
  lcscOpenDatasheet: "payload",
  lcscPlaceInCapture: "payload",
  openLocalPath: "payload",
  customSkillImport: "payload",
  customSkillDelete: "payload",
  customSkillUpdateMeta: "payload",
  customSkillReadSource: "payload",
  customSkillPreviewStaticForm: "payload",
  customSkillLaunch: "payload",
  customSkillDispatchEvent: "payload",
  customSkillCloseForm: "payload",
  footprintHubWarmupWorker: "payload",
  footprintHubScan: "payload",
  footprintHubIndexBatch: "payload",
  footprintHubGetDetail: "payload",
  footprintHubCompilePsm: "payload",
  footprintHubBatchNormalize: "payload",
  footprintHubEditDra: "payload",
  footprintHubReadPad: "payload",
  footprintHubSavePad: "payload",
  footprintHubOpenInAllegro: "payload",
  footprintHubRevealInExplorer: "payload",
  footprintHubRefreshInBoard: "payload",
  ibomScanDirs: "payload",
  ibomExportBridged: "payload",
  ibomExportFile: "payload",
  ibomLocateInAllegro: "payload",
  ibomRevealInExplorer: "payload"
};

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && (isTauri() || "__TAURI__" in window || "__TAURI_IPC__" in window);
}

function getTauriCommand(methodName: string): string | undefined {
  if (!isTauriRuntime()) {
    return undefined;
  }
  return TAURI_COMMANDS[methodName];
}

function callTauriCommand<T>(methodName: keyof BoomFlowApi, command: string, args: unknown[]): Promise<T> {
  const argumentKey = TAURI_ARGUMENT_KEYS[methodName];
  if (!argumentKey) {
    return invoke<T>(command);
  }
  return invoke<T>(command, { [argumentKey]: args[0] ?? {} });
}

function normalizeApiError(error: unknown, fallbackCode: string): ApiError {
  if ((error as ApiError | null | undefined)?.meta?.code) {
    return error as ApiError;
  }

  let meta: ApiMeta | null = null;
  if (error && typeof error === "object") {
    const row = error as Partial<ApiMeta> & { message?: string };
    if (typeof row.code === "string" || typeof row.message === "string") {
      meta = {
        code: row.code ?? fallbackCode,
        message: row.message ?? "Unexpected error",
        detail: row.detail ?? ""
      };
    }
  } else if (typeof error === "string") {
    try {
      const parsed = JSON.parse(error) as Partial<ApiMeta>;
      if (parsed && (typeof parsed.code === "string" || typeof parsed.message === "string")) {
        meta = {
          code: parsed.code ?? fallbackCode,
          message: parsed.message ?? "Unexpected error",
          detail: parsed.detail ?? ""
        };
      }
    } catch {
      meta = {
        code: fallbackCode,
        message: error,
        detail: ""
      };
    }
  }

  if (!meta) {
    meta = {
      code: fallbackCode,
      message: (error as Error | null | undefined)?.message ?? "Unexpected error",
      detail: ""
    };
  }

  const nextError = new Error(meta.message) as ApiError;
  nextError.meta = meta;
  return nextError;
}

function createUnsupportedTauriError(methodName: string): ApiError {
  const nextError = new Error("This capability is not available in the current Tauri version.") as ApiError;
  nextError.meta = {
    code: "TAURI_NOT_IMPLEMENTED",
    message: "This capability is not available in the current Tauri version.",
    detail: `Method: ${methodName}`
  };
  return nextError;
}

function createApiUnavailableError(methodName: string): ApiError {
  const message =
    "BoomFlow native desktop API is unavailable. Run this UI inside the BoomFlow desktop app.";
  const error = new Error(message) as ApiError;
  const meta: ApiMeta = {
    code: "ELECTRON_API_UNAVAILABLE",
    message,
    detail: `Missing API method: ${methodName}`
  };
  error.meta = meta;
  return error;
}

function getNativeApi(): NativeApi | null {
  if (typeof window === "undefined") {
    return null;
  }
  const api = window.boomflowApi;
  return api && typeof api === "object" ? api : null;
}

export function isNativeBridgeAvailable(): boolean {
  return getNativeApi() !== null || isTauriRuntime();
}

export function isApiUnavailableError(error: unknown): error is ApiError {
  const meta = (error as ApiError | null | undefined)?.meta;
  return meta?.code === "ELECTRON_API_UNAVAILABLE" || meta?.code === "TAURI_NOT_IMPLEMENTED";
}

function callApi<T>(
  methodName: string,
  args: unknown[] = [],
  { fallbackValue, useFallback = false, tauriFallback }: CallApiOptions<T> = {}
): Promise<T> {
  const api = getNativeApi();
  const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
  if (target) {
    try {
      return Promise.resolve(target(...args) as T).catch((error) =>
        Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"))
      );
    } catch (error) {
      return Promise.reject(normalizeApiError(error, "NATIVE_API_CALL_FAILED"));
    }
  }

  if (isTauriRuntime()) {
    const command = getTauriCommand(methodName);
    if (command) {
      return callTauriCommand<T>(methodName as keyof BoomFlowApi, command, args).catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_COMMAND_FAILED"))
      );
    }
    if (typeof tauriFallback === "function") {
      return tauriFallback(...args).catch((error) =>
        Promise.reject(normalizeApiError(error, "TAURI_API_CALL_FAILED"))
      );
    }
    return Promise.reject(createUnsupportedTauriError(methodName));
  }

  if (useFallback) {
    return Promise.resolve(fallbackValue as T);
  }
  return Promise.reject(createApiUnavailableError(methodName));
}

function bindApiMethod<Args extends unknown[], Return>(
  methodName: string,
  options: CallApiOptions<Return> = {}
) {
  return (...args: Args): Promise<Return> => callApi<Return>(methodName, args, options);
}

async function getTauriWindowState(): Promise<WindowState> {
  const alwaysOnTop = await getCurrentWindow().isAlwaysOnTop();
  return { alwaysOnTop };
}

async function setTauriAlwaysOnTop(value: boolean): Promise<WindowState> {
  const currentWindow = getCurrentWindow();
  await currentWindow.setAlwaysOnTop(value);
  return { alwaysOnTop: await currentWindow.isAlwaysOnTop() };
}

async function minimizeTauriWindow(): Promise<void> {
  await getCurrentWindow().minimize();
}

async function closeTauriWindow(): Promise<void> {
  await getCurrentWindow().close();
}

async function pickExecutableTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "Executable", extensions: ["exe"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickBmpTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "BMP Image", extensions: ["bmp"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickSilkImageTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      {
        name: "Image / SVG",
        extensions: ["svg", "png", "jpg", "jpeg", "bmp", "gif", "webp", "ico", "tif", "tiff"]
      },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickDirectoryTauri(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false
  });
  return typeof selected === "string" ? selected : null;
}

async function pickOlbFileTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "OrCAD Library", extensions: ["olb"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickSkillFileTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "Allegro SKILL Script", extensions: ["il"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickEnvFileTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Allegro env / All Files", extensions: ["*"] }]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickPcbFileTauri(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    filters: [
      { name: "Allegro PCB / iBOM JSON", extensions: ["brd", "mcm", "sip", "json"] },
      { name: "Allegro PCB (.brd)", extensions: ["brd", "mcm", "sip"] },
      { name: "iBOM JSON (.json)", extensions: ["json"] },
      { name: "All Files", extensions: ["*"] }
    ]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickSaveHtmlPathTauri(defaultPath?: unknown): Promise<string | null> {
  const selected = await save({
    defaultPath: typeof defaultPath === "string" && defaultPath.trim() ? defaultPath : "ibom.html",
    filters: [{ name: "Interactive HTML BOM", extensions: ["html", "htm"] }]
  });
  return typeof selected === "string" ? selected : null;
}

async function pickSaveJsonPathTauri(defaultPath?: unknown): Promise<string | null> {
  const selected = await save({
    defaultPath: typeof defaultPath === "string" && defaultPath.trim() ? defaultPath : "ibom.json",
    filters: [{ name: "iBOM JSON", extensions: ["json"] }]
  });
  return typeof selected === "string" ? selected : null;
}

async function writeTextFileTauri(payload?: unknown): Promise<void> {
  const p = payload as { path: string; content: string };
  await invoke<void>("write_text_file", { path: p.path, content: p.content });
}

const DEFAULT_GITHUB_RELEASES_URL = "https://github.com/boooomkoko/BoomFlow/releases";

async function openExternalUrlDirect(url: string): Promise<void> {
  const trimmed = String(url || "").trim();
  if (!trimmed) {
    return;
  }
  if (isTauri()) {
    await openUrl(trimmed);
    return;
  }
  window.open(trimmed, "_blank", "noopener,noreferrer");
}

function bindSubscriptionMethod(methodName: string, tauriEventName?: string) {
  return (handler: (entry: unknown) => void): (() => void) => {
    const api = getNativeApi();
    const target = api && typeof api[methodName] === "function" ? api[methodName] : null;
    if (target) {
      try {
        const dispose = target(handler);
        return typeof dispose === "function" ? (dispose as () => void) : () => {};
      } catch {
        return () => {};
      }
    }

    if (tauriEventName && isTauriRuntime()) {
      let unlisten: UnlistenFn | undefined;
      let disposed = false;
      listen<unknown>(tauriEventName, (event) => handler(event.payload))
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {});
      return () => {
        disposed = true;
        unlisten?.();
      };
    }

    return () => {};
  };
}

export const boomflowApi: BoomFlowApi = {
  getSettings: bindApiMethod<[], SettingsState>("getSettings", {
    useFallback: true,
    fallbackValue: { cadenceRoot: "", allegroExe: "", captureExe: "", aiProvider: "claude" as const, aiBaseUrl: "", aiApiKey: "", aiModel: "" }
  }),
  saveSettings: bindApiMethod<[Partial<SettingsState>], void>("saveSettings"),
  getCadenceEnv: bindApiMethod<[], LcscCadenceEnv>("getCadenceEnv", {
    useFallback: true,
    fallbackValue: {
      detected: false,
      version: "",
      root: "",
      allegroExe: "",
      captureExe: "",
      hasOlbTcl: false,
      hasAllegro: false,
      hasCapture: false,
      activeRoot: "",
      systemDefaultRoot: "",
      installations: []
    }
  }),
  switchCadenceVersion: bindApiMethod<[{ root: string }], LcscCadenceEnv>("switchCadenceVersion"),
  autoDetectAllegro: bindApiMethod<[AutoDetectAllegroOptions], AutoDetectAllegroResult>(
    "autoDetectAllegro"
  ),
  autoDetectCapture: bindApiMethod<[AutoDetectAllegroOptions], AutoDetectAllegroResult>(
    "autoDetectCapture"
  ),
  getSystemFontFamilies: bindApiMethod<[], SystemFontFamiliesResult>(
    "getSystemFontFamilies",
    {
      useFallback: true,
      fallbackValue: { fonts: [] }
    }
  ),
  pickExecutable: bindApiMethod<[], string | null>("pickExecutable", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickExecutableTauri
  }),
  pickBmp: bindApiMethod<[], string | null>("pickBmp", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickBmpTauri
  }),
  pickSilkImage: bindApiMethod<[], string | null>("pickSilkImage", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickSilkImageTauri
  }),
  pickDirectory: bindApiMethod<[], string | null>("pickDirectory", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickDirectoryTauri
  }),
  pickOlbFile: bindApiMethod<[], string | null>("pickOlbFile", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickOlbFileTauri
  }),
  pickSkillFile: bindApiMethod<[], string | null>("pickSkillFile", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickSkillFileTauri
  }),
  pickEnvFile: bindApiMethod<[], string | null>("pickEnvFile", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickEnvFileTauri
  }),
  pickPcbFile: bindApiMethod<[], string | null>("pickPcbFile", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickPcbFileTauri
  }),
  pickSaveHtmlPath: bindApiMethod<[string?], string | null>("pickSaveHtmlPath", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickSaveHtmlPathTauri
  }),
  pickSaveJsonPath: bindApiMethod<[string?], string | null>("pickSaveJsonPath", {
    useFallback: true,
    fallbackValue: null,
    tauriFallback: pickSaveJsonPathTauri
  }),
  writeTextFile: bindApiMethod<[{ path: string; content: string }], void>("writeTextFile", {
    tauriFallback: writeTextFileTauri
  }),
  getWindowState: bindApiMethod<[], WindowState>("getWindowState", {
    useFallback: true,
    fallbackValue: { alwaysOnTop: false },
    tauriFallback: getTauriWindowState
  }),
  setAlwaysOnTop: bindApiMethod<[boolean], WindowState>("setAlwaysOnTop", {
    tauriFallback: (...args) => setTauriAlwaysOnTop(Boolean(args[0]))
  }),
  minimizeWindow: bindApiMethod<[], void>("minimizeWindow", {
    tauriFallback: () => minimizeTauriWindow()
  }),
  closeWindow: bindApiMethod<[], void>("closeWindow", {
    tauriFallback: () => closeTauriWindow()
  }),
  setWindowSize: bindApiMethod<[SetWindowSizePayload], void>("setWindowSize", {
    useFallback: true,
    fallbackValue: undefined
  }),
  setWindowZoom: bindApiMethod<[number], void>("setWindowZoom", {
    useFallback: true,
    fallbackValue: undefined
  }),
  getResourceUpdateStatus: bindApiMethod<[], ResourceUpdateStatus>("getResourceUpdateStatus", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      currentVersion: import.meta.env.PACKAGE_VERSION,
      releaseUrl: DEFAULT_GITHUB_RELEASES_URL,
      currentReleaseUrl: DEFAULT_GITHUB_RELEASES_URL,
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  checkForResourceUpdates: bindApiMethod<[], ResourceUpdateStatus>("checkForResourceUpdates", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  downloadResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("downloadResourceUpdate", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  applyResourceUpdate: bindApiMethod<[], ResourceUpdateStatus>("applyResourceUpdate", {
    useFallback: true,
    fallbackValue: {
      enabled: false,
      phase: "disabled",
      message: "App updater is unavailable in browser preview mode.",
      reason: "browser-preview",
      canCheck: false,
      canDownload: false,
      canApply: false
    }
  }),
  saveTempSilkBmp: bindApiMethod<[{ bytes: number[] }], SaveTempSilkBmpResult>(
    "saveTempSilkBmp"
  ),
  diagnose: bindApiMethod<[], DiagnoseResult>("diagnose"),
  getBridgeStatus: bindApiMethod<[], BridgeStatus>("getBridgeStatus"),
  setAllegroBridgeTargetPort: bindApiMethod<[{ port?: number | null }], BridgeStatus>(
    "setAllegroBridgeTargetPort"
  ),
  getCaptureBridgeStatus: bindApiMethod<[], CaptureBridgeStatus>("getCaptureBridgeStatus"),
  setCaptureActiveDesign: bindApiMethod<[{ path?: string | null }], CaptureBridgeStatus>(
    "setCaptureActiveDesign"
  ),
  runInstall: bindApiMethod<[], InstallResult>("runInstall"),
  capturePing: bindApiMethod<[], BridgeCommandResult>("capturePing"),
  getCaptureBomData: bindApiMethod<[Record<string, unknown>?], BomDataResult>("getCaptureBomData"),
  annotateCaptureParts: bindApiMethod<[CapturePartAnnotationPayload], CapturePartAnnotationResult>("annotateCaptureParts"),
  inspectCaptureSelectedParts: bindApiMethod<[CaptureInspectSelectedPartsPayload?], CaptureInspectSelectedPartsResult>(
    "inspectCaptureSelectedParts"
  ),
  captureReannotate: bindApiMethod<[ReannotatePayload], ReannotateResult>("captureReannotate"),
  createCaptureOffpage: bindApiMethod<[CaptureOffpageCreatePayload], CaptureOffpageResult>("createCaptureOffpage"),
  inspectCaptureOffpageSelection: bindApiMethod<[], CaptureOffpageSelectionResult>("inspectCaptureOffpageSelection"),
  flipCaptureOffpageDirection: bindApiMethod<[], CaptureOffpageResult>("flipCaptureOffpageDirection"),
  realignCaptureOffpageNames: bindApiMethod<[{ scope?: "selection" | "page"; fallbackToPage?: boolean }?], CaptureOffpageRealignResult>("realignCaptureOffpageNames"),
  auditCaptureOffpage: bindApiMethod<[{ scope?: CaptureOffpageAuditScope }?], CaptureOffpageAuditResult>("auditCaptureOffpage"),
  applyCaptureOffpageMissing: bindApiMethod<[CaptureOffpageApplyMissingPayload], CaptureOffpageResult>("applyCaptureOffpageMissing"),
  selectCaptureOffpageByNet: bindApiMethod<[CaptureOffpageSelectByNetPayload], CaptureOffpageSelectByNetResult>("selectCaptureOffpageByNet"),
  getCapturePropertyManagerData: bindApiMethod<[{ scope?: CapturePropertyManagerScope }?], CapturePropertyManagerDataResult>("getCapturePropertyManagerData"),
  locateCapturePart: bindApiMethod<[CaptureLocatePartPayload], CaptureLocatePartResult>("locateCapturePart"),
  updateCapturePartProperties: bindApiMethod<[CaptureUpdatePartPropertiesPayload], CaptureUpdatePartPropertiesResult>("updateCapturePartProperties"),
  deleteCapturePartProperty: bindApiMethod<[CaptureDeletePartPropertyPayload], CaptureDeletePartPropertyResult>("deleteCapturePartProperty"),
  batchApplyCapturePropertyEdits: bindApiMethod<[CaptureBatchApplyPropertyEditsPayload], CaptureBatchApplyPropertyEditsResult>("batchApplyCapturePropertyEdits"),
  silkGetFonts: bindApiMethod<[], SilkFontDto[]>("silkGetFonts", {
    useFallback: true,
    fallbackValue: []
  }),
  silkGetLogos: bindApiMethod<[], SilkLogoDto[]>("silkGetLogos", {
    useFallback: true,
    fallbackValue: []
  }),
  silkBuildText: bindApiMethod<[SilkTextRequest], ArrayBuffer>("silkBuildText"),
  silkLoadImageFile: bindApiMethod<[SilkLoadFileRequest], ArrayBuffer>("silkLoadImageFile"),
  silkLoadImageBytes: bindApiMethod<[SilkLoadBytesRequest], ArrayBuffer>("silkLoadImageBytes"),
  silkPasteClipboardImage: bindApiMethod<[SilkPasteRequest], ArrayBuffer>("silkPasteClipboardImage"),
  silkSelectLogo: bindApiMethod<[SilkSelectLogoRequest], ArrayBuffer>("silkSelectLogo"),
  silkRebuildImage: bindApiMethod<[SilkRebuildImageRequest], ArrayBuffer>("silkRebuildImage"),
  silkRenderOutput: bindApiMethod<[SilkRenderOutputRequest], ArrayBuffer>("silkRenderOutput"),
  silkPlaceVector: bindApiMethod<[SilkPlaceVectorRequest], SilkPlaceVectorResult>("silkPlaceVector"),
  silkUndoLast: bindApiMethod<[], string>("silkUndoLast"),
  silkGetAllegroLayers: bindApiMethod<[], SilkAllegroLayer[]>("silkGetAllegroLayers", {
    useFallback: true,
    fallbackValue: []
  }),
  autoVia: bindApiMethod<[AutoViaPayload], BridgeCommandResult>("autoVia"),
  diffViaKeepoutGetContext: bindApiMethod<[], DiffViaKeepoutContext>("diffViaKeepoutGetContext"),
  diffViaKeepoutStartPick: bindApiMethod<[DiffViaKeepoutPickPayload], DiffViaKeepoutPickResult>(
    "diffViaKeepoutStartPick"
  ),
  diffViaKeepoutBatch: bindApiMethod<[DiffViaKeepoutBatchPayload], DiffViaKeepoutBatchResult>(
    "diffViaKeepoutBatch"
  ),
  padCornerVoidGetContext: bindApiMethod<[], PadCornerVoidContext>("padCornerVoidGetContext"),
  padCornerVoidStartPick: bindApiMethod<[PadCornerVoidPayload], PadCornerVoidPickResult>(
    "padCornerVoidStartPick"
  ),
  padCornerVoidApplySelected: bindApiMethod<[PadCornerVoidPayload], PadCornerVoidApplyResult>(
    "padCornerVoidApplySelected"
  ),
  colorPresetGetContext: bindApiMethod<[], ColorPresetContext>("colorPresetGetContext"),
  colorPresetApply: bindApiMethod<[ColorPresetApplyPayload], ColorPresetApplyResult>(
    "colorPresetApply"
  ),
  colorPresetRestoreBackup: bindApiMethod<[], ColorPresetRestoreResult>("colorPresetRestoreBackup"),
  colorPresetCaptureBoard: bindApiMethod<[], ColorPresetCaptureResult>("colorPresetCaptureBoard"),
  colorPresetApplyCustom: bindApiMethod<
    [ColorPresetApplyCustomPayload],
    ColorPresetApplyCustomResult
  >("colorPresetApplyCustom"),
  libPathGetAll: bindApiMethod<[], LibPathSnapshot>("libPathGetAll"),
  libPathSetVar: bindApiMethod<[LibPathSetVarPayload], LibPathSnapshot>("libPathSetVar"),
  libPathAddToVars: bindApiMethod<[LibPathAddToVarsPayload], LibPathSnapshot>("libPathAddToVars"),
  libPathRestoreBackup: bindApiMethod<[{ persistEnv: boolean }], LibPathSnapshot>(
    "libPathRestoreBackup"
  ),
  envShortcutLoad: bindApiMethod<[{ filePath?: string }?], EnvShortcutSnapshot>("envShortcutLoad"),
  envShortcutSaveEntry: bindApiMethod<[EnvShortcutSaveEntryPayload], EnvShortcutSnapshot>(
    "envShortcutSaveEntry"
  ),
  envShortcutToggleEntry: bindApiMethod<[EnvShortcutToggleEntryPayload], EnvShortcutSnapshot>(
    "envShortcutToggleEntry"
  ),
  envShortcutDeleteEntry: bindApiMethod<[EnvShortcutDeleteEntryPayload], EnvShortcutSnapshot>(
    "envShortcutDeleteEntry"
  ),
  envShortcutSyncAllLive: bindApiMethod<[{ filePath?: string }?], EnvShortcutSnapshot>(
    "envShortcutSyncAllLive"
  ),
  envShortcutFixSourceTelenv: bindApiMethod<[{ filePath?: string }?], EnvShortcutSnapshot>(
    "envShortcutFixSourceTelenv"
  ),
  envShortcutApplyTemplate: bindApiMethod<[EnvShortcutApplyTemplatePayload], EnvShortcutSnapshot>(
    "envShortcutApplyTemplate"
  ),
  envShortcutUndo: bindApiMethod<[{ filePath?: string }?], EnvShortcutSnapshot>("envShortcutUndo"),
  envShortcutReadRaw: bindApiMethod<[{ filePath?: string }?], EnvRawContent>("envShortcutReadRaw"),
  envShortcutSaveRaw: bindApiMethod<[EnvShortcutSaveRawPayload], EnvShortcutSnapshot>(
    "envShortcutSaveRaw"
  ),
  quickGrids: bindApiMethod<[QuickGridsPayload], BridgeCommandResult>("quickGrids"),
  quickExport: bindApiMethod<[QuickExportPayload], BridgeCommandResult>("quickExport"),
  addDynShape: bindApiMethod<[AddDynShapePayload], BridgeCommandResult>("addDynShape"),
  getSymbolList: bindApiMethod<[], string[]>("getSymbolList", {
    useFallback: true,
    fallbackValue: []
  }),
  exportSymbols: bindApiMethod<[{ symbols: string[]; outputDir: string }], void>("exportSymbols"),
  getInstalledPackages: bindApiMethod<[], PackageInfo[]>("getInstalledPackages", {
    useFallback: true,
    fallbackValue: []
  }),
  installPackage: bindApiMethod<[{ packageId: string }], void>("installPackage"),
  uninstallPackage: bindApiMethod<[{ packageId: string }], void>("uninstallPackage"),
  updatePackage: bindApiMethod<[{ packageId: string }], void>("updatePackage"),
  createFootprint: bindApiMethod<[CreateFootprintPayload], CreateFootprintResult>("createFootprint"),
  createSymbol: bindApiMethod<[CreateSymbolPayload], CreateSymbolResult>("createSymbol"),
  searchExternal: bindApiMethod<[ExternalComponentSearchPayload], MergedExternalSearchResponse>("searchExternal"),
  aiRecognize: bindApiMethod<[{ images?: AiRecognitionImage[]; imageBase64?: string; mimeType?: string }], AiRecognitionResult>("aiRecognize"),
  lcscFetchComponent: bindApiMethod<[{ lcscCode: string; forceRefresh?: boolean }], LcscComponentIr>("lcscFetchComponent"),
  lcscBatchFetch: bindApiMethod<[{ lcscCodes: string[]; forceRefresh?: boolean }], LcscBatchFetchResult>("lcscBatchFetch"),
  lcscFetch3dMesh: bindApiMethod<[{ lcscCode: string; modelUuid: string }], LcscModel3dMesh>("lcscFetch3dMesh"),
  lcscGenerateCadenceLib: bindApiMethod<[LcscGeneratePayload], LcscGenerateResult>("lcscGenerateCadenceLib"),
  lcscOpenDatasheet: bindApiMethod<
    [
      {
        lcscCode: string;
        symbolName?: string;
        datasheetUrl: string;
        targetDir: string;
      },
    ],
    { lcscCode: string; localPath: string }
  >("lcscOpenDatasheet"),
  lcscPlaceInCapture: bindApiMethod<[{ olbPath: string; symbolName: string }], LcscPlaceInCaptureResult>("lcscPlaceInCapture"),
  lcscGetCadenceEnv: bindApiMethod<[], LcscCadenceEnv>("lcscGetCadenceEnv", {
    useFallback: true,
    fallbackValue: {
      detected: false,
      version: "",
      root: "",
      allegroExe: "",
      captureExe: "",
      hasOlbTcl: false,
      hasAllegro: false,
      hasCapture: false,
      activeRoot: "",
      systemDefaultRoot: "",
      installations: []
    }
  }),
  openLocalPath: bindApiMethod<[{ path: string }], void>("openLocalPath"),
  openExternalUrl: openExternalUrlDirect,
  customSkillList: bindApiMethod<[], CustomSkillEntry[]>("customSkillList", {
    useFallback: true,
    fallbackValue: []
  }),
  customSkillImport: bindApiMethod<[CustomSkillImportPayload], CustomSkillEntry>("customSkillImport"),
  customSkillImportDemo: bindApiMethod<[], CustomSkillEntry>("customSkillImportDemo"),
  customSkillDelete: bindApiMethod<[{ skillId: string }], void>("customSkillDelete"),
  customSkillUpdateMeta: bindApiMethod<[CustomSkillUpdateMetaPayload], CustomSkillEntry>(
    "customSkillUpdateMeta"
  ),
  customSkillReadSource: bindApiMethod<[{ skillId: string }], CustomSkillSourceView>(
    "customSkillReadSource"
  ),
  customSkillPreviewStaticForm: bindApiMethod<[{ skillId: string }], VirtualFormSchema | null>(
    "customSkillPreviewStaticForm",
    {
      useFallback: true,
      fallbackValue: null
    }
  ),
  customSkillLaunch: bindApiMethod<[CustomSkillLaunchPayload], SkillHostResponse>(
    "customSkillLaunch"
  ),
  customSkillDispatchEvent: bindApiMethod<[CustomSkillDispatchPayload], SkillHostResponse>(
    "customSkillDispatchEvent"
  ),
  customSkillCloseForm: bindApiMethod<[CustomSkillCloseFormPayload], SkillHostResponse>(
    "customSkillCloseForm"
  ),
  footprintHubWarmupWorker: bindApiMethod<[FootprintHubConfig], FootprintEngineStatus>(
    "footprintHubWarmupWorker",
    {
      useFallback: true,
      fallbackValue: { mode: "on_demand", detail: "" }
    }
  ),
  footprintHubShutdownWorker: bindApiMethod<[], void>("footprintHubShutdownWorker", {
    useFallback: true,
    fallbackValue: undefined
  }),
  footprintHubDetectDirs: bindApiMethod<[], FootprintHubEnvDetect>("footprintHubDetectDirs", {
    useFallback: true,
    fallbackValue: {
      allegroDetected: false,
      cadenceVersion: "",
      cadenceRoot: "",
      allegroExe: "",
      envFilesRead: [],
      draDirs: [],
      psmDirs: [],
      padDirs: [],
      defaultPsmOutputDir: "",
      padCount: 0
    }
  }),
  footprintHubScan: bindApiMethod<[FootprintHubConfig], FootprintScanResult>("footprintHubScan"),
  footprintHubClearCache: bindApiMethod<[], void>("footprintHubClearCache"),
  footprintHubCancelIndex: bindApiMethod<[], void>("footprintHubCancelIndex"),
  footprintHubIndexBatch: bindApiMethod<[IndexBatchPayload], IndexBatchResult>("footprintHubIndexBatch"),
  footprintHubGetDetail: bindApiMethod<
    [{ config: FootprintHubConfig; id: string; sourcePath?: string; force?: boolean }],
    FootprintDetailResult
  >("footprintHubGetDetail"),
  footprintHubCompilePsm: bindApiMethod<[CompilePsmPayload], BatchActionResult>("footprintHubCompilePsm"),
  footprintHubBatchNormalize: bindApiMethod<[BatchNormalizePayload], BatchActionResult>(
    "footprintHubBatchNormalize"
  ),
  footprintHubEditDra: bindApiMethod<[EditDraPayload], EditDraResult>("footprintHubEditDra"),
  footprintHubReadPad: bindApiMethod<[ReadPadPayload], PadstackSpec>("footprintHubReadPad"),
  footprintHubSavePad: bindApiMethod<[SavePadPayload], SavePadResult>("footprintHubSavePad"),
  footprintHubOpenInAllegro: bindApiMethod<[{ path: string }], void>("footprintHubOpenInAllegro"),
  footprintHubRevealInExplorer: bindApiMethod<[{ path: string }], void>("footprintHubRevealInExplorer"),
  footprintHubRefreshInBoard: bindApiMethod<[{ symbolName: string }], BridgeCommandResult>(
    "footprintHubRefreshInBoard"
  ),
  ibomGetContext: bindApiMethod<[], IbomContextResult>("ibomGetContext", {
    useFallback: true,
    fallbackValue: {
      allegroDetected: false,
      cadenceVersion: "",
      allegroExe: "",
      bridgeReady: false,
      allegroRunning: false,
      selectedPort: null,
      sessions: [],
      cacheDir: "",
      cachedCount: 0
    }
  }),
  ibomScanDirs: bindApiMethod<[IbomScanPayload], IbomScanResult>("ibomScanDirs"),
  ibomExportBridged: bindApiMethod<[IbomExportBridgedPayload], IbomExportResult>("ibomExportBridged"),
  ibomExportFile: bindApiMethod<[IbomExportFilePayload], IbomExportResult>("ibomExportFile"),
  ibomLocateInAllegro: bindApiMethod<[IbomLocatePayload], IbomLocateResult>("ibomLocateInAllegro"),
  ibomClearCache: bindApiMethod<[], void>("ibomClearCache"),
  ibomRevealInExplorer: bindApiMethod<[{ path: string }], void>("ibomRevealInExplorer"),
  onLog: bindSubscriptionMethod("onLog", "allegro:log"),
  onResourceUpdateStatus: bindSubscriptionMethod("onResourceUpdateStatus", "resource-update:status"),
  onLcscProgress: bindSubscriptionMethod("onLcscProgress", "lcsc-job-progress"),
  onFootprintHubProgress: bindSubscriptionMethod("onFootprintHubProgress", "footprint-hub:progress"),
  onFootprintHubEngine: bindSubscriptionMethod("onFootprintHubEngine", "footprint-hub:engine")
};
