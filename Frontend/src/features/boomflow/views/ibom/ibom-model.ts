export type IbomSide = "F" | "B";
export type IbomViewSide = "F" | "FB" | "B";
export type IbomBoardTheme = "auto" | "classic-dark" | "green-pcb";

export interface IbomMetadata {
  title: string;
  revision: string;
  company: string;
  date: string;
  units: string;
}

export interface IbomBbox {
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
}

export interface IbomDrawingItem {
  type?: "segment" | "circle" | "arc" | "rect" | "polygon" | "curve";
  start?: [number, number];
  end?: [number, number];
  radius?: number;
  startangle?: number;
  endangle?: number;
  width?: number;
  filled?: number | boolean;
  fillrule?: "evenodd" | "nonzero" | string;
  polygons?: Array<Array<[number, number]>>;
  svgpath?: string;
  // Text properties
  pos?: [number, number];
  text?: string;
  height?: number;
  justify?: [number, number];
  thickness?: number;
  attr?: string[];
  angle?: number;
  ref?: number | boolean;
  val?: number | boolean;
}

export interface IbomPad {
  layers: IbomSide[];
  pos: [number, number];
  size: [number, number];
  angle?: number;
  shape: string; // "circle" | "rect" | "oval" | "roundrect" | "chamfrect" | "custom" | "polygon"
  radius?: number;
  chamfpos?: number;
  chamfratio?: number;
  svgpath?: string;
  polygons?: Array<Array<[number, number]>>;
  net?: string;
  type: "smd" | "th" | string;
  pin1?: number | boolean;
  pin?: string;
  drillshape?: "circle" | "oblong" | "rect" | string;
  drillsize?: [number, number];
  offset?: [number, number];
}

export interface IbomFootprintBbox {
  pos: [number, number];
  angle: number;
  relpos: [number, number];
  size: [number, number];
}

export interface IbomFootprint {
  ref: string;
  center: [number, number];
  bbox: IbomFootprintBbox;
  pads: IbomPad[];
  drawings: IbomDrawingItem[];
  layer: IbomSide;
}

export interface IbomTrack {
  net?: string;
  start?: [number, number];
  end?: [number, number];
  center?: [number, number];
  radius?: number;
  startangle?: number;
  endangle?: number;
  width: number;
  drillsize?: number;
  sm?: number | boolean;
}

export interface IbomZone {
  svgpath?: string;
  polygons?: Array<Array<[number, number]>>;
  fillrule?: "evenodd" | "nonzero" | string;
  net?: string;
}

export interface IbomComponent {
  attr: string;
  footprint: string;
  layer: IbomSide;
  ref: string;
  val: string;
  extra_fields: Record<string, string>;
}

export interface IbomStackupLayer {
  name: string;
  kind: string;
}

export interface IbomInnerLayer {
  name: string;
  kind?: string;
  tracks: IbomTrack[];
  zones: IbomZone[];
}

export interface IbomPcbData {
  metadata: IbomMetadata;
  edges_bbox: IbomBbox;
  edges: IbomDrawingItem[];
  drawings: {
    silkscreen: { F: IbomDrawingItem[]; B: IbomDrawingItem[] };
    fabrication: { F: IbomDrawingItem[]; B: IbomDrawingItem[] };
    soldermask?: { F: IbomDrawingItem[]; B: IbomDrawingItem[] };
  };
  footprints: IbomFootprint[];
  tracks: { F: IbomTrack[]; B: IbomTrack[] };
  zones: { F: IbomZone[]; B: IbomZone[] };
  stackup?: IbomStackupLayer[];
  inner_layers?: IbomInnerLayer[];
  nets: string[];
}

export interface IbomRawDocument {
  spec_version: number;
  pcbdata: IbomPcbData;
  components: IbomComponent[];
}

// =============================================================================
// Compiled Runtime Model (with Path2D caches, BOM grouping & Net index)
// =============================================================================

export interface CompiledPad extends IbomPad {
  path2d: Path2D | null;
  hitRadius: number;
}

export interface CompiledFootprint extends Omit<IbomFootprint, "pads"> {
  pads: CompiledPad[];
  /** World axis-aligned bounding box [minX, minY, maxX, maxY] in mm (Y-down) */
  worldBb: [number, number, number, number];
  nets: string[];
}

export interface CompiledDrawing extends IbomDrawingItem {
  path2d: Path2D | null;
  isText: boolean;
  isRef: boolean;
  isVal: boolean;
}

export interface CompiledZone extends IbomZone {
  path2d: Path2D | null;
}

export interface BatchedTrackBucket {
  width: number;
  path: Path2D;
}

export interface BatchedTrackLayer {
  widthBuckets: BatchedTrackBucket[];
  tentedViaPads: Path2D | null;
  untentedViaPads: Path2D | null;
  allViaPads: Path2D | null;
  viaDrills: Path2D | null;
  byNet: Map<string, IbomTrack[]>;
}

export interface CompiledInnerLayer {
  name: string;
  kind: string;
  tracks: IbomTrack[];
  batchedTracks: BatchedTrackLayer;
  zones: CompiledZone[];
}

export interface CompiledComponent extends IbomComponent {
  isDnp: boolean;
  footprintObj: CompiledFootprint | null;
  pinCount: number;
  nets: string[];
}

export interface BomGroupRow {
  key: string;
  val: string;
  footprint: string;
  refs: string[];
  layers: IbomSide[];
  layerLabel: "F" | "B" | "F+B";
  isDnp: boolean;
  extraSample: Record<string, string>;
}

export interface NetPinRef {
  ref: string;
  pin: string;
  layer: IbomSide;
  x: number;
  y: number;
}

export interface CompiledNetInfo {
  name: string;
  pins: NetPinRef[];
  refs: string[];
  trackCount: number;
  zoneCount: number;
}

export interface IbomLayerCounts {
  edges: number;
  padsF: number;
  padsB: number;
  tracksF: number;
  tracksB: number;
  zonesF: number;
  zonesB: number;
  silkF: number;
  silkB: number;
  fabF: number;
  fabB: number;
  smF: number;
  smB: number;
  refTexts: number;
  valTexts: number;
}

export interface CompiledIbomBoard {
  raw: IbomRawDocument;
  metadata: IbomMetadata;
  bbox: IbomBbox;
  boardWidthMm: number;
  boardHeightMm: number;
  edges: CompiledDrawing[];
  boardOutlinePath: Path2D | null;
  drawings: {
    silkscreen: { F: CompiledDrawing[]; B: CompiledDrawing[] };
    fabrication: { F: CompiledDrawing[]; B: CompiledDrawing[] };
    soldermask: { F: CompiledDrawing[]; B: CompiledDrawing[] };
  };
  footprints: CompiledFootprint[];
  fpByRef: Map<string, CompiledFootprint>;
  tracks: { F: IbomTrack[]; B: IbomTrack[] };
  batchedTracks: { F: BatchedTrackLayer; B: BatchedTrackLayer };
  zones: { F: CompiledZone[]; B: CompiledZone[] };
  stackup: IbomStackupLayer[];
  innerLayers: CompiledInnerLayer[];
  components: CompiledComponent[];
  compByRef: Map<string, CompiledComponent>;
  bomGroups: BomGroupRow[];
  netMap: Map<string, CompiledNetInfo>;
  netNames: string[];
  counts: IbomLayerCounts;
  stats: {
    totalComponents: number;
    topComponents: number;
    bottomComponents: number;
    dnpComponents: number;
    uniqueBomRows: number;
    netCount: number;
  };
  storageKey: string;
}

export interface IbomLayerVisibility {
  edges: boolean;
  pads: boolean;
  tracks: boolean;
  zones: boolean;
  soldermask: boolean;
  silkscreen: boolean;
  fabrication: boolean;
  refDes: boolean;
  values: boolean;
  highlightPin1: boolean;
  showBbox: boolean;
  dimOthers: boolean;
}

export function defaultIbomLayerVisibility(): IbomLayerVisibility {
  return {
    edges: true,
    pads: true,
    tracks: true,
    zones: true,
    soldermask: true,
    silkscreen: true,
    fabrication: true,
    refDes: true,
    values: false,
    highlightPin1: true,
    showBbox: true,
    dimOthers: true
  };
}

export interface IbomPalette {
  canvasBg: string;
  boardFill: string;
  grid: string;
  edge: string;
  padSmd: string;
  padTh: string;
  padPin1Stroke: string;
  drill: string;
  track: string;
  zone: string;
  maskOpeningBg: string;
  exposedCopper: string;
  silk: string;
  fab: string;
  bboxDefault: string;
  highlightFill: string;
  highlightStroke: string;
  highlightPad: string;
  netHighlight: string;
  netHighlightZone: string;
  hoverStroke: string;
  badgeBg: string;
  badgeText: string;
  placedTint: string;
}

export const IBOM_PALETTES: Record<"dark" | "light" | "classic-dark" | "green-pcb", IbomPalette> = {
  dark: {
    canvasBg: "#0b0f16",
    boardFill: "#111827",
    grid: "rgba(148, 163, 184, 0.08)",
    edge: "#eab308",
    padSmd: "#94a3b8",
    padTh: "#cbd5e1",
    padPin1Stroke: "#f97316",
    drill: "#090d14",
    track: "rgba(56, 189, 248, 0.44)",
    zone: "rgba(34, 197, 94, 0.16)",
    maskOpeningBg: "rgba(245, 158, 11, 0.12)",
    exposedCopper: "#c88332",
    silk: "#e2e8f0",
    fab: "rgba(94, 234, 212, 0.46)",
    bboxDefault: "rgba(148, 163, 184, 0.28)",
    highlightFill: "rgba(239, 68, 68, 0.24)",
    highlightStroke: "#f87171",
    highlightPad: "#ef4444",
    netHighlight: "#38bdf8",
    netHighlightZone: "rgba(56, 189, 248, 0.34)",
    hoverStroke: "#facc15",
    badgeBg: "rgba(15, 23, 42, 0.92)",
    badgeText: "#f8fafc",
    placedTint: "rgba(34, 197, 94, 0.28)"
  },
  light: {
    canvasBg: "#f1f5f9",
    boardFill: "#ffffff",
    grid: "rgba(15, 23, 42, 0.06)",
    edge: "#b45309",
    padSmd: "#64748b",
    padTh: "#475569",
    padPin1Stroke: "#ea580c",
    drill: "#f8fafc",
    track: "rgba(2, 132, 199, 0.38)",
    zone: "rgba(22, 163, 74, 0.13)",
    maskOpeningBg: "rgba(217, 119, 6, 0.10)",
    exposedCopper: "#c27829",
    silk: "#0f172a",
    fab: "rgba(13, 148, 136, 0.46)",
    bboxDefault: "rgba(100, 116, 139, 0.26)",
    highlightFill: "rgba(220, 38, 38, 0.18)",
    highlightStroke: "#dc2626",
    highlightPad: "#dc2626",
    netHighlight: "#0284c7",
    netHighlightZone: "rgba(2, 132, 199, 0.26)",
    hoverStroke: "#d97706",
    badgeBg: "rgba(15, 23, 42, 0.9)",
    badgeText: "#ffffff",
    placedTint: "rgba(22, 163, 74, 0.22)"
  },
  "classic-dark": {
    canvasBg: "#1a1a1d",
    boardFill: "#252c30",
    grid: "rgba(255, 255, 255, 0.05)",
    edge: "#d4b24c",
    padSmd: "#878787",
    padTh: "#b5b5b5",
    padPin1Stroke: "#ff6b35",
    drill: "#1c2023",
    track: "rgba(130, 170, 200, 0.42)",
    zone: "rgba(80, 145, 115, 0.20)",
    maskOpeningBg: "rgba(212, 178, 76, 0.14)",
    exposedCopper: "#b8893c",
    silk: "#e2ebe4",
    fab: "rgba(128, 180, 180, 0.42)",
    bboxDefault: "rgba(180, 195, 205, 0.22)",
    highlightFill: "rgba(214, 65, 97, 0.28)",
    highlightStroke: "#ff5c7c",
    highlightPad: "#ff3b6b",
    netHighlight: "#4ce0b3",
    netHighlightZone: "rgba(76, 224, 179, 0.32)",
    hoverStroke: "#ffd166",
    badgeBg: "rgba(20, 24, 28, 0.94)",
    badgeText: "#f4f6f8",
    placedTint: "rgba(74, 222, 128, 0.26)"
  },
  "green-pcb": {
    canvasBg: "#07110b",
    boardFill: "#0b331d",
    grid: "rgba(255, 255, 255, 0.045)",
    edge: "#d8a848",
    padSmd: "#d4a63e",
    padTh: "#e2ba56",
    padPin1Stroke: "#ff5722",
    drill: "#07110b",
    track: "rgba(48, 168, 96, 0.72)",
    zone: "rgba(28, 114, 62, 0.72)",
    maskOpeningBg: "rgba(138, 118, 66, 0.36)",
    exposedCopper: "#b97631",
    silk: "#f8fafc",
    fab: "rgba(147, 197, 253, 0.36)",
    bboxDefault: "rgba(255, 255, 255, 0.22)",
    highlightFill: "rgba(255, 71, 87, 0.30)",
    highlightStroke: "#ff4757",
    highlightPad: "#ff2e43",
    netHighlight: "#38bdf8",
    netHighlightZone: "rgba(56, 189, 248, 0.36)",
    hoverStroke: "#fde047",
    badgeBg: "rgba(7, 17, 11, 0.94)",
    badgeText: "#f8fafc",
    placedTint: "rgba(52, 211, 153, 0.28)"
  }
};

export function resolveIbomPalette(theme: IbomBoardTheme, isDark: boolean): IbomPalette {
  if (theme === "classic-dark") return IBOM_PALETTES["classic-dark"];
  if (theme === "green-pcb") return IBOM_PALETTES["green-pcb"];
  return isDark ? IBOM_PALETTES.dark : IBOM_PALETTES.light;
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base"
});

export function compareRefdes(a: string, b: string): number {
  return NATURAL_COLLATOR.compare(a, b);
}

export function fmtIbomDim(mm: number, unit: "mm" | "mil", digits = 2): string {
  if (!Number.isFinite(mm)) return "0";
  if (unit === "mil") {
    return (mm / 0.0254).toFixed(digits === 2 ? 1 : digits);
  }
  return mm.toFixed(digits);
}

function safePath2D(svgPath?: string): Path2D | null {
  if (!svgPath || typeof Path2D === "undefined") return null;
  try {
    return new Path2D(svgPath);
  } catch {
    return null;
  }
}

function buildBatchedTrackLayer(tracks: IbomTrack[]): BatchedTrackLayer {
  const byNet = new Map<string, IbomTrack[]>();
  for (const t of tracks) {
    const net = (t.net || "").trim();
    if (net) {
      let arr = byNet.get(net);
      if (!arr) {
        arr = [];
        byNet.set(net, arr);
      }
      arr.push(t);
    }
  }

  if (typeof Path2D === "undefined") {
    return {
      widthBuckets: [],
      tentedViaPads: null,
      untentedViaPads: null,
      allViaPads: null,
      viaDrills: null,
      byNet
    };
  }

  const DEG = Math.PI / 180;
  const bucketMap = new Map<number, Path2D>();
  const tentedViaPads = new Path2D();
  const untentedViaPads = new Path2D();
  const allViaPads = new Path2D();
  const viaDrills = new Path2D();
  let hasTented = false;
  let hasUntented = false;
  let hasAnyVia = false;
  let hasDrill = false;

  const getBucket = (rawW: number): Path2D => {
    const q = Math.max(0.05, Math.round((rawW || 0.15) * 100) / 100);
    let p = bucketMap.get(q);
    if (!p) {
      p = new Path2D();
      bucketMap.set(q, p);
    }
    return p;
  };

  for (const t of tracks) {
    if (t.center && t.radius) {
      const p = getBucket(t.width);
      const sa = (t.startangle ?? 0) * DEG;
      const ea = (t.endangle ?? 360) * DEG;
      p.moveTo(t.center[0] + t.radius * Math.cos(sa), t.center[1] + t.radius * Math.sin(sa));
      p.arc(t.center[0], t.center[1], t.radius, sa, ea, false);
      continue;
    }
    if (!t.start || !t.end) continue;
    const isVia =
      Math.abs(t.start[0] - t.end[0]) < 1e-4 && Math.abs(t.start[1] - t.end[1]) < 1e-4;
    if (isVia) {
      const x = t.start[0];
      const y = t.start[1];
      const r = Math.max(0.05, (t.width || 0.15) * 0.5);
      allViaPads.moveTo(x + r, y);
      allViaPads.arc(x, y, r, 0, Math.PI * 2);
      hasAnyVia = true;
      if (t.sm) {
        untentedViaPads.moveTo(x + r, y);
        untentedViaPads.arc(x, y, r, 0, Math.PI * 2);
        hasUntented = true;
      } else {
        tentedViaPads.moveTo(x + r, y);
        tentedViaPads.arc(x, y, r, 0, Math.PI * 2);
        hasTented = true;
      }
      if (t.drillsize && t.drillsize > 0.001) {
        const dr = t.drillsize * 0.5;
        viaDrills.moveTo(x + dr, y);
        viaDrills.arc(x, y, dr, 0, Math.PI * 2);
        hasDrill = true;
      }
      continue;
    }
    const p = getBucket(t.width);
    p.moveTo(t.start[0], t.start[1]);
    p.lineTo(t.end[0], t.end[1]);
  }

  const widthBuckets: BatchedTrackBucket[] = Array.from(bucketMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([width, path]) => ({ width, path }));

  return {
    widthBuckets,
    tentedViaPads: hasTented ? tentedViaPads : null,
    untentedViaPads: hasUntented ? untentedViaPads : null,
    allViaPads: hasAnyVia ? allViaPads : null,
    viaDrills: hasDrill ? viaDrills : null,
    byNet
  };
}

/**
 * Chains board outline & cutout edge primitives (segments, arcs, circles) into closed Path2D
 * contours so the PCB substrate fills the exact rounded-corner / cutout silhouette (evenodd).
 */
function buildBoardOutlinePath(edges: CompiledDrawing[]): Path2D | null {
  if (typeof Path2D === "undefined" || edges.length === 0) return null;
  const DEG = Math.PI / 180;
  interface Prim {
    kind: "seg" | "arc";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    cx?: number;
    cy?: number;
    r?: number;
    sa?: number;
    ea?: number;
    used: boolean;
  }

  const path = new Path2D();
  let closedLoops = 0;
  const prims: Prim[] = [];

  for (const e of edges) {
    if (e.type === "circle" && e.start && e.radius && e.radius > 0.01) {
      path.moveTo(e.start[0] + e.radius, e.start[1]);
      path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2);
      path.closePath();
      closedLoops++;
    } else if (e.type === "segment" && e.start && e.end) {
      if (Math.hypot(e.end[0] - e.start[0], e.end[1] - e.start[1]) > 1e-4) {
        prims.push({
          kind: "seg",
          x1: e.start[0],
          y1: e.start[1],
          x2: e.end[0],
          y2: e.end[1],
          used: false
        });
      }
    } else if (e.type === "arc" && e.start && e.radius && e.radius > 1e-4) {
      const sa = (e.startangle ?? 0) * DEG;
      const ea = (e.endangle ?? 360) * DEG;
      if (Math.abs((e.endangle ?? 360) - (e.startangle ?? 0)) >= 359.5) {
        path.moveTo(e.start[0] + e.radius, e.start[1]);
        path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2);
        path.closePath();
        closedLoops++;
      } else {
        prims.push({
          kind: "arc",
          x1: e.start[0] + e.radius * Math.cos(sa),
          y1: e.start[1] + e.radius * Math.sin(sa),
          x2: e.start[0] + e.radius * Math.cos(ea),
          y2: e.start[1] + e.radius * Math.sin(ea),
          cx: e.start[0],
          cy: e.start[1],
          r: e.radius,
          sa,
          ea,
          used: false
        });
      }
    }
  }

  const TOL = 0.08;
  for (let i = 0; i < prims.length; i++) {
    if (prims[i].used) continue;
    const p0 = prims[i];
    p0.used = true;
    const loop = new Path2D();
    loop.moveTo(p0.x1, p0.y1);
    if (p0.kind === "seg") {
      loop.lineTo(p0.x2, p0.y2);
    } else {
      loop.arc(p0.cx!, p0.cy!, p0.r!, p0.sa!, p0.ea!, false);
    }
    let curX = p0.x2;
    let curY = p0.y2;
    let steps = 1;

    while (steps <= prims.length) {
      if (Math.hypot(curX - p0.x1, curY - p0.y1) <= TOL && steps >= 2) {
        loop.closePath();
        path.addPath(loop);
        closedLoops++;
        break;
      }
      let bestIdx = -1;
      let bestRev = false;
      let bestDist = TOL;
      for (let j = 0; j < prims.length; j++) {
        if (prims[j].used) continue;
        const pj = prims[j];
        const d1 = Math.hypot(curX - pj.x1, curY - pj.y1);
        if (d1 < bestDist) {
          bestDist = d1;
          bestIdx = j;
          bestRev = false;
        }
        const d2 = Math.hypot(curX - pj.x2, curY - pj.y2);
        if (d2 < bestDist) {
          bestDist = d2;
          bestIdx = j;
          bestRev = true;
        }
      }
      if (bestIdx < 0) break;
      const nxt = prims[bestIdx];
      nxt.used = true;
      steps++;
      if (nxt.kind === "seg") {
        const tx = bestRev ? nxt.x1 : nxt.x2;
        const ty = bestRev ? nxt.y1 : nxt.y2;
        loop.lineTo(tx, ty);
        curX = tx;
        curY = ty;
      } else {
        if (!bestRev) {
          loop.arc(nxt.cx!, nxt.cy!, nxt.r!, nxt.sa!, nxt.ea!, false);
          curX = nxt.x2;
          curY = nxt.y2;
        } else {
          loop.arc(nxt.cx!, nxt.cy!, nxt.r!, nxt.ea!, nxt.sa!, true);
          curX = nxt.x1;
          curY = nxt.y1;
        }
      }
    }
  }

  return closedLoops > 0 ? path : null;
}

function asNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeLayer(raw: unknown): IbomSide {
  const s = String(raw || "F").trim().toUpperCase();
  return s === "B" || s === "BOTTOM" ? "B" : "F";
}

function normalizeDrawingList(raw: unknown): CompiledDrawing[] {
  if (!Array.isArray(raw)) return [];
  const out: CompiledDrawing[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const d = item as IbomDrawingItem;
    const isRef = Boolean(d.ref);
    const isVal = Boolean(d.val);
    const isText = typeof d.text === "string" || (Boolean(d.svgpath) && typeof d.thickness === "number");
    out.push({
      ...d,
      path2d: safePath2D(d.svgpath),
      isText,
      isRef,
      isVal
    });
  }
  return out;
}

function computeFootprintWorldBb(fp: IbomFootprint, pads: CompiledPad[]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const pushPt = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  if (fp.bbox && Array.isArray(fp.bbox.pos) && Array.isArray(fp.bbox.size)) {
    const [px, py] = fp.bbox.pos;
    const [rx, ry] = fp.bbox.relpos || [0, 0];
    const [sw, sh] = fp.bbox.size;
    if (sw > 0.001 || sh > 0.001) {
      const rad = -((fp.bbox.angle || 0) * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      const corners: Array<[number, number]> = [
        [rx, ry],
        [rx + sw, ry],
        [rx + sw, ry + sh],
        [rx, ry + sh]
      ];
      for (const [lx, ly] of corners) {
        pushPt(px + lx * c - ly * s, py + lx * s + ly * c);
      }
    }
  }

  for (const pad of pads) {
    const r = pad.hitRadius;
    pushPt(pad.pos[0] - r, pad.pos[1] - r);
    pushPt(pad.pos[0] + r, pad.pos[1] + r);
  }

  if (!Number.isFinite(minX)) {
    const cx = fp.center?.[0] ?? 0;
    const cy = fp.center?.[1] ?? 0;
    return [cx - 0.5, cy - 0.5, cx + 0.5, cy + 0.5];
  }
  return [minX, minY, maxX, maxY];
}

function isDnpComponent(comp: IbomComponent): boolean {
  const attrUp = (comp.attr || "").toUpperCase();
  if (attrUp.includes("DNP") || attrUp.includes("NO_STUFF") || attrUp.includes("DO_NOT_POPULATE")) {
    return true;
  }
  const valTrim = (comp.val || "").trim();
  if (/^(nc|dnp)(\/|\s|$)/i.test(valTrim)) {
    return true;
  }
  for (const [k, v] of Object.entries(comp.extra_fields || {})) {
    const ku = k.trim().toUpperCase();
    const vu = String(v ?? "").trim().toUpperCase();
    if ((ku === "DNP" || ku === "DO_NOT_POPULATE" || ku === "NO_STUFF" || ku === "BOM_IGNORE") &&
      (vu === "1" || vu === "TRUE" || vu === "YES" || vu === "DNP" || vu === "Y")) {
      return true;
    }
  }
  return false;
}

function simpleHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function compileIbomDocument(input: unknown, fallbackTitle = "PCB"): CompiledIbomBoard {
  const doc = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const pcbRaw = (doc.pcbdata && typeof doc.pcbdata === "object"
    ? doc.pcbdata
    : {}) as Record<string, unknown>;

  const metaRaw = (pcbRaw.metadata && typeof pcbRaw.metadata === "object"
    ? pcbRaw.metadata
    : {}) as Record<string, unknown>;
  const metadata: IbomMetadata = {
    title: String(metaRaw.title || fallbackTitle || "PCB").trim(),
    revision: String(metaRaw.revision || "").trim(),
    company: String(metaRaw.company || "").trim(),
    date: String(metaRaw.date || "").trim(),
    units: String(metaRaw.units || "mm").trim()
  };

  const edges = normalizeDrawingList(pcbRaw.edges);
  const drawingsRaw = (pcbRaw.drawings && typeof pcbRaw.drawings === "object"
    ? pcbRaw.drawings
    : {}) as Record<string, unknown>;
  const silkRaw = (drawingsRaw.silkscreen && typeof drawingsRaw.silkscreen === "object"
    ? drawingsRaw.silkscreen
    : {}) as Record<string, unknown>;
  const fabRaw = (drawingsRaw.fabrication && typeof drawingsRaw.fabrication === "object"
    ? drawingsRaw.fabrication
    : {}) as Record<string, unknown>;
  const smRaw = (drawingsRaw.soldermask && typeof drawingsRaw.soldermask === "object"
    ? drawingsRaw.soldermask
    : {}) as Record<string, unknown>;

  const silkF = normalizeDrawingList(silkRaw.F);
  const silkB = normalizeDrawingList(silkRaw.B);
  const fabF = normalizeDrawingList(fabRaw.F);
  const fabB = normalizeDrawingList(fabRaw.B);
  const smF = normalizeDrawingList(smRaw.F);
  const smB = normalizeDrawingList(smRaw.B);

  const rawFootprints = Array.isArray(pcbRaw.footprints)
    ? pcbRaw.footprints
    : Array.isArray(pcbRaw.modules)
      ? pcbRaw.modules
      : [];

  const footprints: CompiledFootprint[] = [];
  const fpByRef = new Map<string, CompiledFootprint>();
  const netMap = new Map<string, CompiledNetInfo>();

  const ensureNet = (name: string): CompiledNetInfo => {
    let info = netMap.get(name);
    if (!info) {
      info = { name, pins: [], refs: [], trackCount: 0, zoneCount: 0 };
      netMap.set(name, info);
    }
    return info;
  };

  let padsF = 0;
  let padsB = 0;

  for (const fpRaw of rawFootprints) {
    if (!fpRaw || typeof fpRaw !== "object") continue;
    const f = fpRaw as Record<string, unknown>;
    const ref = String(f.ref || "").trim();
    if (!ref) continue;
    const layer = normalizeLayer(f.layer);
    const centerRaw = Array.isArray(f.center) ? f.center : [0, 0];
    const center: [number, number] = [asNum(centerRaw[0]), asNum(centerRaw[1])];
    const bboxRaw = (f.bbox && typeof f.bbox === "object" ? f.bbox : {}) as Record<string, unknown>;
    const bbPos = Array.isArray(bboxRaw.pos) ? bboxRaw.pos : center;
    const bbRel = Array.isArray(bboxRaw.relpos) ? bboxRaw.relpos : [0, 0];
    const bbSize = Array.isArray(bboxRaw.size) ? bboxRaw.size : [1, 1];
    const bbox: IbomFootprintBbox = {
      pos: [asNum(bbPos[0]), asNum(bbPos[1])],
      angle: asNum(bboxRaw.angle, 0),
      relpos: [asNum(bbRel[0]), asNum(bbRel[1])],
      size: [Math.abs(asNum(bbSize[0], 0)), Math.abs(asNum(bbSize[1], 0))]
    };

    const rawPads = Array.isArray(f.pads) ? f.pads : [];
    const compiledPads: CompiledPad[] = [];
    const fpNetSet = new Set<string>();

    for (const pRaw of rawPads) {
      if (!pRaw || typeof pRaw !== "object") continue;
      const p = pRaw as Record<string, unknown>;
      const layers: IbomSide[] = Array.isArray(p.layers)
        ? p.layers.map(normalizeLayer)
        : [layer];
      if (layers.includes("F")) padsF++;
      if (layers.includes("B")) padsB++;

      const posArr = Array.isArray(p.pos) ? p.pos : center;
      const sizeArr = Array.isArray(p.size) ? p.size : [0.5, 0.5];
      const sx = Math.abs(asNum(sizeArr[0], 0));
      const sy = Math.abs(asNum(sizeArr[1], 0));
      const drillArr = Array.isArray(p.drillsize) ? p.drillsize : undefined;
      const drillsize: [number, number] | undefined = drillArr
        ? [Math.abs(asNum(drillArr[0], 0)), Math.abs(asNum(drillArr[1], 0))]
        : undefined;
      const offsetArr = Array.isArray(p.offset) ? p.offset : undefined;
      const offset: [number, number] | undefined = offsetArr
        ? [asNum(offsetArr[0], 0), asNum(offsetArr[1], 0)]
        : undefined;

      const net = String(p.net || "").trim();
      const pinName = String(p.pin || "").trim();
      const svgpath = typeof p.svgpath === "string" ? p.svgpath : undefined;
      const hitRadius = Math.max(
        0.15,
        Math.max(sx, sy, drillsize ? Math.max(drillsize[0], drillsize[1]) : 0) * 0.5
      );

      const cp: CompiledPad = {
        layers,
        pos: [asNum(posArr[0]), asNum(posArr[1])],
        size: [sx, sy],
        angle: asNum(p.angle, 0),
        shape: String(p.shape || "rect"),
        radius: p.radius !== undefined ? asNum(p.radius) : undefined,
        chamfpos: p.chamfpos !== undefined ? asNum(p.chamfpos) : undefined,
        chamfratio: p.chamfratio !== undefined ? asNum(p.chamfratio) : undefined,
        svgpath,
        polygons: Array.isArray(p.polygons) ? (p.polygons as Array<Array<[number, number]>>) : undefined,
        net,
        type: String(p.type || "smd"),
        pin1: Boolean(p.pin1),
        pin: pinName || undefined,
        drillshape: typeof p.drillshape === "string" ? p.drillshape : undefined,
        drillsize,
        offset,
        path2d: safePath2D(svgpath),
        hitRadius
      };
      compiledPads.push(cp);

      if (net) {
        fpNetSet.add(net);
        const info = ensureNet(net);
        info.pins.push({
          ref,
          pin: pinName || (cp.pin1 ? "1" : ""),
          layer: layers[0] || layer,
          x: cp.pos[0],
          y: cp.pos[1]
        });
      }
    }

    const fpObj: CompiledFootprint = {
      ref,
      center,
      bbox,
      pads: compiledPads,
      drawings: Array.isArray(f.drawings) ? (f.drawings as IbomDrawingItem[]) : [],
      layer,
      worldBb: [0, 0, 0, 0],
      nets: Array.from(fpNetSet).sort((a, b) => a.localeCompare(b))
    };
    fpObj.worldBb = computeFootprintWorldBb(
      { ...fpObj, pads: compiledPads },
      compiledPads
    );
    footprints.push(fpObj);
    fpByRef.set(ref, fpObj);
  }

  // Tracks & Zones
  const tracksRaw = (pcbRaw.tracks && typeof pcbRaw.tracks === "object"
    ? pcbRaw.tracks
    : {}) as Record<string, unknown>;
  const tracksF: IbomTrack[] = Array.isArray(tracksRaw.F) ? (tracksRaw.F as IbomTrack[]) : [];
  const tracksB: IbomTrack[] = Array.isArray(tracksRaw.B) ? (tracksRaw.B as IbomTrack[]) : [];
  const batchedTracksF = buildBatchedTrackLayer(tracksF);
  const batchedTracksB = buildBatchedTrackLayer(tracksB);

  for (const t of tracksF) {
    const net = (t.net || "").trim();
    if (net) ensureNet(net).trackCount++;
  }
  for (const t of tracksB) {
    const net = (t.net || "").trim();
    if (net) ensureNet(net).trackCount++;
  }

  const zonesRaw = (pcbRaw.zones && typeof pcbRaw.zones === "object"
    ? pcbRaw.zones
    : {}) as Record<string, unknown>;
  const compileZones = (arr: unknown): CompiledZone[] => {
    if (!Array.isArray(arr)) return [];
    const out: CompiledZone[] = [];
    for (const zRaw of arr) {
      if (!zRaw || typeof zRaw !== "object") continue;
      const z = zRaw as IbomZone;
      const net = (z.net || "").trim();
      if (net) ensureNet(net).zoneCount++;
      out.push({ ...z, path2d: safePath2D(z.svgpath) });
    }
    return out;
  };
  const zonesF = compileZones(zonesRaw.F);
  const zonesB = compileZones(zonesRaw.B);

  // Optional full-stackup & inner conductor layers (for PCB Diff)
  const rawStackup = Array.isArray(pcbRaw.stackup) ? pcbRaw.stackup : [];
  const stackup: IbomStackupLayer[] = rawStackup
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
    .map((s) => ({
      name: String(s.name || "").trim(),
      kind: String(s.kind || "CONDUCTOR").trim().toUpperCase()
    }))
    .filter((s) => s.name.length > 0);

  const rawInner = Array.isArray(pcbRaw.inner_layers) ? pcbRaw.inner_layers : [];
  const innerLayers: CompiledInnerLayer[] = [];
  const normalizedInnerRaw: IbomInnerLayer[] = [];
  for (const item of rawInner) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name || "").trim();
    if (!name) continue;
    const kind = String(obj.kind || "CONDUCTOR").trim().toUpperCase();
    const lTracks: IbomTrack[] = Array.isArray(obj.tracks) ? (obj.tracks as IbomTrack[]) : [];
    const lZones = compileZones(obj.zones);
    for (const t of lTracks) {
      const net = (t.net || "").trim();
      if (net) ensureNet(net).trackCount++;
    }
    innerLayers.push({
      name,
      kind,
      tracks: lTracks,
      batchedTracks: buildBatchedTrackLayer(lTracks),
      zones: lZones
    });
    normalizedInnerRaw.push({
      name,
      kind,
      tracks: lTracks,
      zones: Array.isArray(obj.zones) ? (obj.zones as IbomZone[]) : []
    });
  }

  // Include declared nets
  if (Array.isArray(pcbRaw.nets)) {
    for (const n of pcbRaw.nets) {
      const name = String(n || "").trim();
      if (name) ensureNet(name);
    }
  }

  for (const info of netMap.values()) {
    const refSet = new Set<string>();
    for (const p of info.pins) refSet.add(p.ref);
    info.refs = Array.from(refSet).sort(compareRefdes);
  }

  // Normalize edges_bbox (fixes legacy exportJson.il miny > maxy inversion!)
  const rawBb = (pcbRaw.edges_bbox && typeof pcbRaw.edges_bbox === "object"
    ? pcbRaw.edges_bbox
    : null) as Record<string, unknown> | null;
  let minx = rawBb ? asNum(rawBb.minx, Infinity) : Infinity;
  let maxx = rawBb ? asNum(rawBb.maxx, -Infinity) : -Infinity;
  let miny = rawBb ? asNum(rawBb.miny, Infinity) : Infinity;
  let maxy = rawBb ? asNum(rawBb.maxy, -Infinity) : -Infinity;

  if (Number.isFinite(minx) && Number.isFinite(maxx) && minx > maxx) {
    [minx, maxx] = [maxx, minx];
  }
  if (Number.isFinite(miny) && Number.isFinite(maxy) && miny > maxy) {
    [miny, maxy] = [maxy, miny];
  }

  if (!Number.isFinite(minx) || !Number.isFinite(maxx) || Math.abs(maxx - minx) < 1e-3) {
    minx = Infinity;
    miny = Infinity;
    maxx = -Infinity;
    maxy = -Infinity;
    for (const fp of footprints) {
      minx = Math.min(minx, fp.worldBb[0]);
      miny = Math.min(miny, fp.worldBb[1]);
      maxx = Math.max(maxx, fp.worldBb[2]);
      maxy = Math.max(maxy, fp.worldBb[3]);
    }
    if (!Number.isFinite(minx)) {
      minx = 0;
      miny = 0;
      maxx = 100;
      maxy = 80;
    }
  }

  const bbox: IbomBbox = { minx, miny, maxx, maxy };
  const boardWidthMm = Math.max(0.1, maxx - minx);
  const boardHeightMm = Math.max(0.1, maxy - miny);

  // Components (from top-level `components`, or synthesized from `footprints`)
  const rawComponents = Array.isArray(doc.components) ? doc.components : [];
  const components: CompiledComponent[] = [];
  const compByRef = new Map<string, CompiledComponent>();

  if (rawComponents.length > 0) {
    for (const cRaw of rawComponents) {
      if (!cRaw || typeof cRaw !== "object") continue;
      const c = cRaw as Record<string, unknown>;
      const ref = String(c.ref || "").trim();
      if (!ref) continue;
      const fpObj = fpByRef.get(ref) || null;
      const extraRaw = (c.extra_fields && typeof c.extra_fields === "object"
        ? c.extra_fields
        : {}) as Record<string, unknown>;
      const extra_fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(extraRaw)) {
        extra_fields[k] = String(v ?? "");
      }
      const base: IbomComponent = {
        attr: String(c.attr || ""),
        footprint: String(c.footprint || ""),
        layer: normalizeLayer(c.layer || fpObj?.layer || "F"),
        ref,
        val: String(c.val ?? ""),
        extra_fields
      };
      // Deduplicate unique pin numbers for pinCount
      const pinNums = new Set<string>();
      if (fpObj) {
        fpObj.pads.forEach((p, idx) => {
          pinNums.add(p.pin || `${p.pos[0].toFixed(3)},${p.pos[1].toFixed(3)},${idx}`);
        });
      }
      const comp: CompiledComponent = {
        ...base,
        isDnp: isDnpComponent(base),
        footprintObj: fpObj,
        pinCount: pinNums.size,
        nets: fpObj ? fpObj.nets : []
      };
      components.push(comp);
      compByRef.set(ref, comp);
    }
  } else {
    for (const fp of footprints) {
      const comp: CompiledComponent = {
        attr: "",
        footprint: "",
        layer: fp.layer,
        ref: fp.ref,
        val: "",
        extra_fields: {},
        isDnp: false,
        footprintObj: fp,
        pinCount: fp.pads.length,
        nets: fp.nets
      };
      components.push(comp);
      compByRef.set(fp.ref, comp);
    }
  }

  components.sort((a, b) => compareRefdes(a.ref, b.ref));

  // Build grouped BOM rows (grouped by Value + Footprint + DNP flag)
  const groupMap = new Map<
    string,
    {
      val: string;
      footprint: string;
      refs: string[];
      layers: Set<IbomSide>;
      isDnp: boolean;
      extraSample: Record<string, string>;
    }
  >();

  for (const c of components) {
    const gk = `${c.val.trim().toLowerCase()}\u0000${c.footprint.trim().toLowerCase()}\u0000${c.isDnp ? "1" : "0"}`;
    let grp = groupMap.get(gk);
    if (!grp) {
      grp = {
        val: c.val,
        footprint: c.footprint,
        refs: [],
        layers: new Set<IbomSide>(),
        isDnp: c.isDnp,
        extraSample: c.extra_fields
      };
      groupMap.set(gk, grp);
    }
    grp.refs.push(c.ref);
    grp.layers.add(c.layer);
  }

  const bomGroups: BomGroupRow[] = Array.from(groupMap.entries()).map(([key, g]) => {
    g.refs.sort(compareRefdes);
    const layers = Array.from(g.layers).sort() as IbomSide[];
    const layerLabel: "F" | "B" | "F+B" =
      layers.length > 1 ? "F+B" : layers[0] === "B" ? "B" : "F";
    return {
      key,
      val: g.val,
      footprint: g.footprint,
      refs: g.refs,
      layers,
      layerLabel,
      isDnp: g.isDnp,
      extraSample: g.extraSample
    };
  });
  bomGroups.sort((a, b) => compareRefdes(a.refs[0] || "", b.refs[0] || ""));

  // Counts
  const allDrawings = [...silkF, ...silkB, ...fabF, ...fabB];
  const counts: IbomLayerCounts = {
    edges: edges.length,
    padsF,
    padsB,
    tracksF: tracksF.length,
    tracksB: tracksB.length,
    zonesF: zonesF.length,
    zonesB: zonesB.length,
    silkF: silkF.length,
    silkB: silkB.length,
    fabF: fabF.length,
    fabB: fabB.length,
    smF: smF.length,
    smB: smB.length,
    refTexts: allDrawings.filter((d) => d.isRef).length,
    valTexts: allDrawings.filter((d) => d.isVal).length
  };

  let topComponents = 0;
  let bottomComponents = 0;
  let dnpComponents = 0;
  for (const c of components) {
    if (c.layer === "F") topComponents++;
    else bottomComponents++;
    if (c.isDnp) dnpComponents++;
  }

  // Normalized clean raw doc (guaranteed valid edges_bbox & components for HTML/JSON export)
  const normalizedRaw: IbomRawDocument = {
    spec_version: 1,
    pcbdata: {
      metadata,
      edges_bbox: bbox,
      edges: (pcbRaw.edges as IbomDrawingItem[]) || [],
      drawings: {
        silkscreen: {
          F: (silkRaw.F as IbomDrawingItem[]) || [],
          B: (silkRaw.B as IbomDrawingItem[]) || []
        },
        fabrication: {
          F: (fabRaw.F as IbomDrawingItem[]) || [],
          B: (fabRaw.B as IbomDrawingItem[]) || []
        },
        soldermask: {
          F: (smRaw.F as IbomDrawingItem[]) || [],
          B: (smRaw.B as IbomDrawingItem[]) || []
        }
      },
      footprints: rawFootprints as IbomFootprint[],
      tracks: { F: tracksF, B: tracksB },
      zones: {
        F: Array.isArray(zonesRaw.F) ? (zonesRaw.F as IbomZone[]) : [],
        B: Array.isArray(zonesRaw.B) ? (zonesRaw.B as IbomZone[]) : []
      },
      ...(stackup.length > 0 ? { stackup } : {}),
      ...(normalizedInnerRaw.length > 0 ? { inner_layers: normalizedInnerRaw } : {}),
      nets: Array.from(netMap.keys()).sort((a, b) => a.localeCompare(b))
    },
    components: components.map((c) => ({
      attr: c.attr,
      footprint: c.footprint,
      layer: c.layer,
      ref: c.ref,
      val: c.val,
      extra_fields: c.extra_fields
    }))
  };

  const storageSig = `${metadata.title}:${components.length}:${Math.round(boardWidthMm)}x${Math.round(boardHeightMm)}`;

  const boardOutlinePath = buildBoardOutlinePath(edges);

  return {
    raw: normalizedRaw,
    metadata,
    bbox,
    boardWidthMm,
    boardHeightMm,
    edges,
    boardOutlinePath,
    drawings: {
      silkscreen: { F: silkF, B: silkB },
      fabrication: { F: fabF, B: fabB },
      soldermask: { F: smF, B: smB }
    },
    footprints,
    fpByRef,
    tracks: { F: tracksF, B: tracksB },
    batchedTracks: { F: batchedTracksF, B: batchedTracksB },
    zones: { F: zonesF, B: zonesB },
    stackup,
    innerLayers,
    components,
    compByRef,
    bomGroups,
    netMap,
    netNames: Array.from(netMap.keys()).sort((a, b) => a.localeCompare(b)),
    counts,
    stats: {
      totalComponents: components.length,
      topComponents,
      bottomComponents,
      dnpComponents,
      uniqueBomRows: bomGroups.length,
      netCount: netMap.size
    },
    storageKey: `boomflow.ibom.checklist.v1.${simpleHash(storageSig)}`
  };
}
