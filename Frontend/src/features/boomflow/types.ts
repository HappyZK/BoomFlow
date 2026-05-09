import type { Dispatch, SetStateAction } from "react";

export type AppView = "home" | "settings" | "tool";
export type ThemeMode = "light" | "dark";
export type SilkMode = "text" | "bmp";
export type SilkPlaceMode = "pick" | "xy";
export type FontStyleToggle = "bold" | "italic" | "underline";
export type FontStyleValue = string | FontStyleToggle[] | null | undefined;
export type LogType = "stderr" | "stdout" | "system";
export type StatusDotState = "online" | "offline" | "unknown";
export type AiProvider = "claude" | "openai" | "doubao" | "qwen" | "zhipu" | "custom";

export interface AppFormState {
  cadenceRoot: string;
  allegroExe: string;
  captureExe: string;
  componentLibraryUrl: string;
  aiProvider: AiProvider;
  aiBaseUrl: string;
  aiApiKey: string;
  aiModel: string;
}

export interface SilkState {
  mode: SilkMode;
  text: string;
  bmpPath: string;
  font: string;
  style: string;
  layerClass: string;
  layerSubclass: string;
  picSizeMm: number;
  placeMode: SilkPlaceMode;
  xMm: number;
  yMm: number;
  neg: boolean;
}

export interface BridgeStatus {
  bridgeReady?: boolean;
  allegroRunning?: boolean;
  mode?: string;
  sessions?: AllegroBridgeSession[];
  selectedPort?: number | null;
}

export interface CaptureDesignSession {
  name: string;
  path: string;
  isActive: boolean;
}

export interface CaptureBridgeStatus {
  bridgeReady?: boolean;
  captureRunning?: boolean;
  mode?: string;
  busy?: boolean;
  designs?: CaptureDesignSession[];
  selectedDesign?: string | null;
}

export interface AllegroBridgeSession {
  port: number;
  instanceId: string;
  nodePid?: number;
  designName?: string;
}

export interface WindowState {
  alwaysOnTop: boolean;
}

export type ResourceUpdatePhase =
  | "disabled"
  | "idle"
  | "checking"
  | "available"
  | "not-available"
  | "downloading"
  | "downloaded"
  | "applying"
  | "error";

export interface ResourceUpdateStatus {
  enabled: boolean;
  phase: ResourceUpdatePhase;
  message: string;
  reason?: string;
  feedUrl?: string;
  currentVersion?: string;
  appVersion?: string;
  activeVersion?: string;
  availableVersion?: string;
  pendingVersion?: string;
  manifestUrl?: string;
  downloadPercent?: number;
  transferredBytes?: number;
  totalBytes?: number;
  lastCheckedAt?: number | null;
  lastAppliedAt?: number | null;
  lastError?: string;
  autoCheckOnStart?: boolean;
  autoDownload?: boolean;
  autoApplyOnNextStart?: boolean;
  devMode?: boolean;
  usingPackagedResources?: boolean;
  canCheck?: boolean;
  canDownload?: boolean;
  canApply?: boolean;
}

export interface LogEntry {
  timestamp: number;
  type: LogType;
  message: string;
}

export interface ApiMeta {
  code: string;
  message: string;
  detail: string;
}

export type ApiError = Error & {
  meta?: ApiMeta;
};

export type ResolvedError = ApiMeta;

export type SettingsState = AppFormState;

export interface AutoDetectAllegroOptions {
  preferredPath?: string;
  timeoutMs?: number;
}

export interface AutoDetectAllegroResult {
  found: boolean;
  path?: string;
}

export interface SystemFontFamiliesResult {
  fonts: string[];
}

export interface DiagnoseCheck {
  key: string;
  ok: boolean;
  message: string;
}

export interface DiagnoseResult {
  ok: boolean;
  checks: DiagnoseCheck[];
}

export interface InstallResult {
  status?: string;
  ilinitPath?: string;
  captureAutoloadPath?: string;
  [key: string]: unknown;
}

export interface SaveTempSilkBmpResult {
  path: string;
}

export interface PlaceSilkPayload {
  mode: SilkMode;
  bmpPath: string;
  cleanupBmp: boolean;
  text: string;
  font: string;
  style: string;
  layerClass: string;
  layerSubclass: string;
  picSizeMm: number;
  placeMode: SilkPlaceMode;
  xMm: number;
  yMm: number;
  neg: boolean;
}

export interface AutoViaPayload {
  netName: string;
  viaType: string;
  spacingMils: number;
  gridMils: number;
  layers: string;
}

export interface AddDynShapePayload {
  netName: string;
  layer: string;
  shapeType: string;
  voidSpacingMils: number;
  thermalReliefWidth: number;
  thermalReliefGap: number;
  fillType: string;
  priority: number;
  createKeepout?: boolean;
}

export interface CreatePadPayload {
  padType: "smd" | "hole" | "via";
  padShape: "rectangle" | "circle" | "oblong";
  holeShape?: "circle" | "rectangle" | "oval";
  padName: string;
  outputDir: string;
  unit: "mil" | "mm";
  width: number;
  height: number;
  holeDiameter1?: number;
  holeDiameter2?: number;
  soldermaskExpansion: number;
}

export interface BridgeCommandResult {
  ok?: boolean;
  via?: string;
  status?: string;
  result?: string;
  [key: string]: unknown;
}

export interface CreatePadResult extends BridgeCommandResult {
  filePath?: string;
  alreadyExists?: boolean;
}

export interface BomItem {
  refdes: string;
  value: string;
  footprint: string;
  partName: string;
  quantity: number;
  schematicPage: string;
  properties: Record<string, string>;
}

export interface BomDataResult {
  designName: string;
  totalParts: number;
  items: BomItem[];
  message?: string;
}

export type ColumnCategory = "fixed" | "property";

export interface ColumnMappingEntry {
  id: string;
  columnName: string;
  category: ColumnCategory;
  propertyKey: string;
}

export const BOM_FIXED_FIELDS: { key: keyof BomItem; label: string }[] = [
  { key: "refdes", label: "RefDes" },
  { key: "value", label: "Value" },
  { key: "footprint", label: "Footprint" },
  { key: "partName", label: "Part Name" },
  { key: "quantity", label: "Quantity" },
  { key: "schematicPage", label: "Page" },
];

export interface ReannotateItem {
  refdes: string;
  newRefdes: string;
  value: string;
  schematicPage: string;
  pageIndex: number;
}

export interface ReannotatePreview {
  designName: string;
  pages: { pageIndex: number; pageName: string }[];
  items: ReannotateItem[];
  totalChanged: number;
}

export interface ReannotatePayload {
  items: { refdes: string; newRefdes: string }[];
}

export interface ReannotateResult extends BridgeCommandResult {
  successCount?: number;
  failedCount?: number;
  failures?: { refdes: string; error: string }[];
}

export type CaptureOffpageDirection = "input" | "output" | "bidirectional";
export type CaptureOffpageMode = "offpage" | "wire-net";

export interface CaptureOffpageResult {
  placedCount: number;
  failedCount: number;
  failures: Array<{ netName: string; error: string }>;
  message?: string;
}

export interface CaptureNetAuditIssue {
  netA: string;
  netB: string;
  type: string;
  description: string;
  severity: string;
}

export interface CaptureNetAuditDanglingNet {
  netName: string;
  connectionCount: number;
  note: string;
}

export interface CaptureNetAuditResult {
  ok?: boolean;
  designName: string;
  totalNetCount: number;
  namedNetCount: number;
  autoGeneratedCount: number;
  globalNetCount: number;
  issueCount: number;
  danglingCount: number;
  issues: CaptureNetAuditIssue[];
  danglingNets: CaptureNetAuditDanglingNet[];
  csvPath: string;
  csvText?: string;
  message?: string;
  errorDetail?: string;
}

export type CapturePartAnnotationMarker = "dnp" | "nc";
export type CapturePartAnnotationAction = "mark" | "clear" | "toggle";

export interface CapturePartAnnotationPayload {
  marker: CapturePartAnnotationMarker;
  action: CapturePartAnnotationAction;
  valuePrefix?: string;
  updateValue?: boolean;
  showDisplayProp?: boolean;
  greyPart?: boolean;
}

export interface CapturePartAnnotationResult {
  processedCount: number;
  successCount: number;
  failedCount: number;
  markedCount: number;
  clearedCount: number;
  failures: Array<{ refdes: string; error: string }>;
  message?: string;
}

export type CapturePropertyDisplayScope = "selected" | "page" | "design";
export type CapturePropertyDisplayAction = "show" | "hide";
export type CapturePropertyHideMode = "hide" | "delete";

export interface CapturePropertyDisplayPayload {
  scope: CapturePropertyDisplayScope;
  action: CapturePropertyDisplayAction;
  properties: string[];
  displayType?: number;
  hideMode?: CapturePropertyHideMode;
}

export interface CapturePropertyDisplayResult {
  scope: CapturePropertyDisplayScope;
  action: CapturePropertyDisplayAction;
  processedPartCount: number;
  operationCount: number;
  changedCount: number;
  skippedCount: number;
  failedCount: number;
  properties: string[];
  failures: Array<{ refdes: string; property: string; error: string }>;
  message?: string;
}

export interface PackageInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  installed: boolean;
  updateAvailable?: boolean;
  newVersion?: string;
}

export interface BmpTextRenderInput {
  text: string;
  font: string;
  style: FontStyleValue;
  sizeMm: number;
}

export type ActionResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: ResolvedError };

export type SkillToolTag =
  | "import"
  | "graphics"
  | "automation"
  | "management"
  | "utility"
  | "schematic";

export type SkillToolCategory = "capture" | "allegro";

export interface SkillToolItem {
  id: string;
  title: string;
  titleKey?: string;
  description: string;
  descriptionKey?: string;
  tags: SkillToolTag[];
  category: SkillToolCategory;
  icon: IconNames;
}

export interface HomeToolFilterItem {
  id: Exclude<SkillToolTag, "utility">;
  label: string;
  labelKey?: string;
  icon: IconNames;
}

export interface IconNames {
  lucide: string;
  hugeicons: string;
  remixicon: string;
}

// ── Component Library types ──

export interface LibraryComponent {
  id: number;
  partNumber: string;
  description: string;
  categoryId?: number | null;
  category?: { id: number; name: string } | null;
  manufacturer: string;
  packageType: string;
  value: string;
  datasheetUrl: string;
  status: string;
  files?: LibraryComponentFile[];
  params?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface LibraryComponentFile {
  id: number;
  componentId: number;
  fileType: "olb" | "dra" | "pad" | "psm" | "bsm";
  originalName: string;
  fileSize: number;
  sha256: string;
  uploadedAt: string;
}

export interface LibraryCategory {
  id: number;
  name: string;
  parentId?: number | null;
  sortOrder: number;
}

export interface ComponentSearchParams {
  query?: string;
  categoryId?: number;
  manufacturer?: string;
  status?: string;
  page?: number;
  perPage?: number;
}

export interface ComponentSearchResult {
  items: LibraryComponent[];
  total: number;
  page: number;
  perPage: number;
}

export interface PlaceComponentPayload {
  componentId: number;
  fileId: number;
  partNumber: string;
}

export interface PlaceComponentResult extends BridgeCommandResult {
  localPath?: string;
}

// ── Library Creator types ──

export type PinFunction =
  | "VCC"
  | "GND"
  | "IO"
  | "INPUT"
  | "OUTPUT"
  | "PASSIVE"
  | "NC"
  | "BIDIRECTIONAL"
  | "OPEN_COLLECTOR"
  | "OPEN_EMITTER"
  | "POWER";

export type PinSide = "left" | "right" | "top" | "bottom";

export type PackageFamily = "passive" | "ic";

export type PinArrangement = "dual" | "quad" | "grid" | "single";

export interface PinDefinition {
  pinNumber: string;
  pinName: string;
  pinFunction: PinFunction;
  side: PinSide;
}

export interface PackageTemplate {
  id: string;
  name: string;
  family: PackageFamily;
  pinArrangement: PinArrangement;
  defaultPinCount: number;
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  silkMarginMm: number;
  courtyardMarginMm: number;
  hasExposedPad?: boolean;
  exposedPadLengthMm?: number;
  exposedPadWidthMm?: number;
}

export type LibraryCreatorEntry = "search" | "ai" | "manual";

export type LibraryCreatorStep =
  | "entry"
  | "package-select"
  | "dimensions"
  | "pin-definition"
  | "preview-generate";

export interface CreateFootprintPayload {
  packageType: string;
  pinArrangement: PinArrangement;
  partName: string;
  outputDir: string;
  bodyLengthMm: number;
  bodyWidthMm: number;
  padLengthMm: number;
  padWidthMm: number;
  pitchMm: number;
  padSpacingMm: number;
  pinCount: number;
  soldermaskExpansionMm: number;
  hasExposedPad: boolean;
  exposedPadLengthMm?: number;
  exposedPadWidthMm?: number;
  pins: Array<{ pinNumber: string; pinName: string }>;
}

export interface CreateFootprintResult extends BridgeCommandResult {
  filePath?: string;
  padFilePath?: string;
}

export interface CreateSymbolPayload {
  partName: string;
  outputPath: string;
  packageType: string;
  pinCount: number;
  pins: PinDefinition[];
}

export interface CreateSymbolResult extends BridgeCommandResult {
  filePath?: string;
}

// ── Multi-source Component Search types (Ultra Librarian, SnapEDA, LCSC, SamacSys) ──

export type SearchSource = "ultralibrarian" | "snapeda" | "szlcsc" | "componentsearchengine";

export interface ExternalComponentSearchResult {
  source: SearchSource;
  mpn: string;
  manufacturer: string;
  description: string;
  detailUrl: string;
  datasheetUrl: string;
  hasSymbol: boolean;
  hasFootprint: boolean;
  has3dModel: boolean;
}

export interface ExternalComponentSearchResponse {
  source: SearchSource;
  hits: number;
  results: ExternalComponentSearchResult[];
}

export interface ExternalComponentSearchPayload {
  query: string;
  sources: SearchSource[];
  limit?: number;
}

export interface ExternalSearchSourceSummary {
  source: SearchSource;
  hits: number;
  error?: string;
}

export interface MergedExternalSearchResponse {
  hits: number;
  results: ExternalComponentSearchResult[];
  sources: ExternalSearchSourceSummary[];
}

// ── AI Recognition types ──

export interface AiRecognitionImage {
  base64: string;
  mimeType: string;
}

export interface AiRecognitionPayload {
  provider: AiProvider;
  /** New multi-image format */
  images?: AiRecognitionImage[];
  /** Legacy single image */
  imageBase64?: string;
  mimeType?: string;
}

export interface AiRecognitionDimensions {
  bodyLengthMm: number | null;
  bodyWidthMm: number | null;
  padLengthMm: number | null;
  padWidthMm: number | null;
  pitchMm: number | null;
}

export interface AiRecognitionResult {
  partName: string | null;
  packageType: string | null;
  pinCount: number;
  dimensions: AiRecognitionDimensions;
  pins: PinDefinition[];
}

// ── Utility aliases ──

export type SetFormState = Dispatch<SetStateAction<AppFormState>>;
export type SetSilkState = Dispatch<SetStateAction<SilkState>>;
export type SetStringState = Dispatch<SetStateAction<string>>;
export type FiniteNumberResolver = (value: unknown, fallback?: number) => number;
