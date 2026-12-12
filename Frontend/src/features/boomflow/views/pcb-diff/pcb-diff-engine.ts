import {
  compareRefdes,
  type CompiledComponent,
  type CompiledDrawing,
  type CompiledFootprint,
  type CompiledIbomBoard,
  type CompiledInnerLayer,
  type CompiledZone,
  type IbomSide,
  type IbomTrack
} from "../ibom/ibom-model";

export type PcbDiffAlignMode = "origin" | "bbox-center" | "bbox-tl";
export type PcbDiffViewMode = "overlay" | "swipe" | "blink" | "side-by-side";
export type DiffStatus = "added" | "removed" | "modified" | "unchanged";
export type ComponentChangeKind =
  | "moved"
  | "rotated"
  | "flipped"
  | "value"
  | "footprint"
  | "dnp"
  | "pins";

export type DiffLayerId =
  | "TOP_ALL"
  | "BOTTOM_ALL"
  | "ETCH_TOP"
  | "ETCH_BOTTOM"
  | "PADS_F"
  | "PADS_B"
  | "SILK_F"
  | "SILK_B"
  | "SM_F"
  | "SM_B"
  | "FAB_F"
  | "FAB_B"
  | "OUTLINE"
  | `INNER:${string}`;

export interface DiffLayerSummary {
  id: DiffLayerId;
  label: string;
  shortLabel: string;
  group: "composite" | "copper" | "mask-silk" | "mechanical";
  sideHint: IbomSide | "INNER" | "BOTH";
  innerName?: string;
  innerKind?: string;
  onlyIn: "A" | "B" | null;
  countA: number;
  countB: number;
  addedCount: number;
  removedCount: number;
  changed: boolean;
}

export interface PinNetChange {
  pin: string;
  netA: string;
  netB: string;
}

export interface ComponentDiffItem {
  ref: string;
  status: DiffStatus;
  changeKinds: ComponentChangeKind[];
  compA: CompiledComponent | null;
  compB: CompiledComponent | null;
  fpA: CompiledFootprint | null;
  fpB: CompiledFootprint | null;
  layerA: IbomSide | null;
  layerB: IbomSide | null;
  posA: [number, number] | null;
  /** Board B position already translated into Board A coordinate space (+offsetB) */
  posB: [number, number] | null;
  dx: number;
  dy: number;
  distMm: number;
  angleA: number | null;
  angleB: number | null;
  dAngle: number;
  pinNetChanges: PinNetChange[];
  /** Unified focus bounding box [minX, minY, maxX, maxY] in Board A coordinate space */
  focusBb: [number, number, number, number];
}

export interface NetDiffItem {
  name: string;
  status: DiffStatus;
  pinCountA: number;
  pinCountB: number;
  addedPins: string[];
  removedPins: string[];
  trackCountA: number;
  trackCountB: number;
  zoneCountA: number;
  zoneCountB: number;
  refs: string[];
  focusBb: [number, number, number, number] | null;
}

export interface PcbDiffResult {
  alignMode: PcbDiffAlignMode;
  autoOffsetB: [number, number];
  manualOffsetB: [number, number];
  /** Total offset added to Board B world coordinates to align onto Board A */
  offsetB: [number, number];
  /** Unified world bbox enclosing Board A and aligned Board B */
  unionBbox: { minx: number; miny: number; maxx: number; maxy: number };
  boardMeta: {
    widthA: number;
    heightA: number;
    widthB: number;
    heightB: number;
    sizeChanged: boolean;
    outlineChanged: boolean;
    stackupA: string[];
    stackupB: string[];
    stackupChanged: boolean;
  };
  layers: DiffLayerSummary[];
  layerMap: Map<DiffLayerId, DiffLayerSummary>;
  components: ComponentDiffItem[];
  compMap: Map<string, ComponentDiffItem>;
  nets: NetDiffItem[];
  netMap: Map<string, NetDiffItem>;
  counts: {
    compAdded: number;
    compRemoved: number;
    compModified: number;
    compUnchanged: number;
    netAdded: number;
    netRemoved: number;
    netModified: number;
    netUnchanged: number;
    layersChanged: number;
    layersTotal: number;
  };
}

// =============================================================================
// Quantized Geometry Signature Helpers (for instant per-layer change detection)
// =============================================================================

const POS_TOL_MM = 0.025;
const ANGLE_TOL_DEG = 0.5;

function q(v: number, step = 0.02): number {
  return Math.round(v / step);
}

function normAngleDelta(a: number, b: number): number {
  let d = (((b - a) % 360) + 540) % 360 - 180;
  if (Math.abs(d + 180) < 1e-4) d = 180;
  return d;
}

function trackKey(t: IbomTrack, ox: number, oy: number): string {
  const w = q(t.width || 0.15, 0.01);
  if (t.center && t.radius) {
    return `A:${q(t.center[0] + ox)}:${q(t.center[1] + oy)}:${q(t.radius)}:${q(t.startangle ?? 0, 0.5)}:${q(t.endangle ?? 360, 0.5)}:${w}`;
  }
  if (!t.start || !t.end) return "";
  const x1 = q(t.start[0] + ox);
  const y1 = q(t.start[1] + oy);
  const x2 = q(t.end[0] + ox);
  const y2 = q(t.end[1] + oy);
  if (x1 === x2 && y1 === y2) {
    return `V:${x1}:${y1}:${w}:${q(t.drillsize || 0, 0.01)}:${t.sm ? 1 : 0}`;
  }
  // Canonical undirected segment key so reversed segments match identically
  if (x1 < x2 || (x1 === x2 && y1 <= y2)) {
    return `L:${x1}:${y1}:${x2}:${y2}:${w}`;
  }
  return `L:${x2}:${y2}:${x1}:${y1}:${w}`;
}

function hashString32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function shiftedSvgSignature(svg: string, ox: number, oy: number): string {
  if (Math.abs(ox) < 1e-4 && Math.abs(oy) < 1e-4) {
    return `${svg.length}:${hashString32(svg)}`;
  }
  // Normalize numeric tokens shifted by (ox, oy) approximately via sampling
  const nums = svg.match(/-?\d+(?:\.\d+)?/g);
  if (!nums || nums.length < 2) return `${svg.length}:${hashString32(svg)}`;
  const step = Math.max(2, Math.floor(nums.length / 40) * 2);
  let h = 2166136261;
  for (let i = 0; i + 1 < nums.length; i += step) {
    const x = q(Number(nums[i]) + ox, 0.05);
    const y = q(Number(nums[i + 1]) + oy, 0.05);
    h ^= x;
    h = Math.imul(h, 16777619);
    h ^= y;
    h = Math.imul(h, 16777619);
  }
  return `${nums.length}:${h >>> 0}`;
}

function zoneKey(z: CompiledZone, ox: number, oy: number): string {
  const net = (z.net || "").trim();
  if (z.svgpath) return `Z:${net}:${shiftedSvgSignature(z.svgpath, ox, oy)}`;
  if (z.polygons && z.polygons.length > 0) {
    const p0 = z.polygons[0][0];
    return `ZP:${net}:${z.polygons.length}:${p0 ? `${q(p0[0] + ox)}:${q(p0[1] + oy)}` : ""}`;
  }
  return `ZE:${net}`;
}

function drawingKey(d: CompiledDrawing, ox: number, oy: number): string {
  if (d.svgpath) {
    return `DS:${d.filled ? 1 : 0}:${d.ref ? 1 : 0}:${d.val ? 1 : 0}:${shiftedSvgSignature(d.svgpath, ox, oy)}`;
  }
  if (d.text && d.pos) {
    return `DT:${d.text}:${q(d.pos[0] + ox)}:${q(d.pos[1] + oy)}:${q(d.angle || 0, 1)}`;
  }
  if (d.type === "segment" && d.start && d.end) {
    const x1 = q(d.start[0] + ox);
    const y1 = q(d.start[1] + oy);
    const x2 = q(d.end[0] + ox);
    const y2 = q(d.end[1] + oy);
    const w = q(d.width || 0.12, 0.02);
    return x1 < x2 || (x1 === x2 && y1 <= y2)
      ? `DL:${x1}:${y1}:${x2}:${y2}:${w}`
      : `DL:${x2}:${y2}:${x1}:${y1}:${w}`;
  }
  if (d.type === "circle" && d.start && d.radius) {
    return `DC:${q(d.start[0] + ox)}:${q(d.start[1] + oy)}:${q(d.radius)}:${d.filled ? 1 : 0}`;
  }
  if (d.type === "arc" && d.start && d.radius) {
    return `DA:${q(d.start[0] + ox)}:${q(d.start[1] + oy)}:${q(d.radius)}:${q(d.startangle ?? 0, 1)}:${q(d.endangle ?? 360, 1)}`;
  }
  return `DO:${d.type || "?"}`;
}

function padKeysForSide(board: CompiledIbomBoard, side: IbomSide, ox: number, oy: number): string[] {
  const out: string[] = [];
  for (const fp of board.footprints) {
    for (const p of fp.pads) {
      if (!p.layers.includes(side)) continue;
      const sx = q(p.size[0], 0.02);
      const sy = q(p.size[1], 0.02);
      const dr = p.drillsize ? `${q(p.drillsize[0], 0.02)}x${q(p.drillsize[1], 0.02)}` : "0";
      out.push(
        `P:${q(p.pos[0] + ox)}:${q(p.pos[1] + oy)}:${sx}x${sy}:${q(p.angle || 0, 1)}:${p.shape}:${dr}:${p.net || ""}`
      );
    }
  }
  return out;
}

function diffMultiset(keysA: string[], keysB: string[]): { added: number; removed: number } {
  const mapA = new Map<string, number>();
  for (const k of keysA) {
    if (!k) continue;
    mapA.set(k, (mapA.get(k) || 0) + 1);
  }
  let added = 0;
  for (const k of keysB) {
    if (!k) continue;
    const prev = mapA.get(k) || 0;
    if (prev > 0) {
      if (prev === 1) mapA.delete(k);
      else mapA.set(k, prev - 1);
    } else {
      added++;
    }
  }
  let removed = 0;
  for (const cnt of mapA.values()) removed += cnt;
  return { added, removed };
}

export function computeAutoOffset(
  boardA: CompiledIbomBoard,
  boardB: CompiledIbomBoard,
  alignMode: PcbDiffAlignMode
): [number, number] {
  if (alignMode === "origin") return [0, 0];
  if (alignMode === "bbox-tl") {
    return [boardA.bbox.minx - boardB.bbox.minx, boardA.bbox.miny - boardB.bbox.miny];
  }
  const cxA = (boardA.bbox.minx + boardA.bbox.maxx) * 0.5;
  const cyA = (boardA.bbox.miny + boardA.bbox.maxy) * 0.5;
  const cxB = (boardB.bbox.minx + boardB.bbox.maxx) * 0.5;
  const cyB = (boardB.bbox.miny + boardB.bbox.maxy) * 0.5;
  return [cxA - cxB, cyA - cyB];
}

function getFootprintAngle(fp: CompiledFootprint | null): number | null {
  if (!fp) return null;
  if (Number.isFinite(fp.bbox?.angle)) return fp.bbox.angle;
  return 0;
}

function mergeBbox(
  a: [number, number, number, number] | null,
  b: [number, number, number, number] | null
): [number, number, number, number] | null {
  if (!a) return b;
  if (!b) return a;
  return [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[2], b[2]),
    Math.max(a[3], b[3])
  ];
}

function shiftBbox(
  bb: [number, number, number, number],
  ox: number,
  oy: number
): [number, number, number, number] {
  return [bb[0] + ox, bb[1] + oy, bb[2] + ox, bb[3] + oy];
}

function buildPinNetMap(fp: CompiledFootprint | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!fp) return map;
  fp.pads.forEach((p, idx) => {
    const key = p.pin || `#${idx + 1}`;
    const net = (p.net || "").trim();
    if (!map.has(key) || (net && !map.get(key))) {
      map.set(key, net);
    }
  });
  return map;
}

function getInnerLayerMap(board: CompiledIbomBoard): Map<string, CompiledInnerLayer> {
  const m = new Map<string, CompiledInnerLayer>();
  for (const ly of board.innerLayers) {
    m.set(ly.name.toUpperCase(), ly);
  }
  return m;
}

// =============================================================================
// Main PCB Diff Computation
// =============================================================================

export function computePcbDiff(
  boardA: CompiledIbomBoard,
  boardB: CompiledIbomBoard,
  alignMode: PcbDiffAlignMode = "origin",
  manualOffsetB: [number, number] = [0, 0]
): PcbDiffResult {
  const autoOffsetB = computeAutoOffset(boardA, boardB, alignMode);
  const ox = autoOffsetB[0] + manualOffsetB[0];
  const oy = autoOffsetB[1] + manualOffsetB[1];
  const offsetB: [number, number] = [ox, oy];

  const unionBbox = {
    minx: Math.min(boardA.bbox.minx, boardB.bbox.minx + ox),
    miny: Math.min(boardA.bbox.miny, boardB.bbox.miny + oy),
    maxx: Math.max(boardA.bbox.maxx, boardB.bbox.maxx + ox),
    maxy: Math.max(boardA.bbox.maxy, boardB.bbox.maxy + oy)
  };

  // 1. Per-layer geometry diffs
  const layers: DiffLayerSummary[] = [];
  const layerMap = new Map<DiffLayerId, DiffLayerSummary>();
  const pushLayer = (entry: DiffLayerSummary) => {
    layers.push(entry);
    layerMap.set(entry.id, entry);
  };

  const makeCopperDiff = (
    id: DiffLayerId,
    label: string,
    shortLabel: string,
    sideHint: IbomSide | "INNER",
    tracksA: IbomTrack[],
    tracksB: IbomTrack[],
    zonesA: CompiledZone[],
    zonesB: CompiledZone[],
    extra?: { innerName?: string; innerKind?: string; onlyIn?: "A" | "B" | null }
  ) => {
    const kA = [...tracksA.map((t) => trackKey(t, 0, 0)), ...zonesA.map((z) => zoneKey(z, 0, 0))];
    const kB = [...tracksB.map((t) => trackKey(t, ox, oy)), ...zonesB.map((z) => zoneKey(z, ox, oy))];
    const d = diffMultiset(kA, kB);
    const onlyIn = extra?.onlyIn ?? null;
    pushLayer({
      id,
      label,
      shortLabel,
      group: "copper",
      sideHint,
      innerName: extra?.innerName,
      innerKind: extra?.innerKind,
      onlyIn,
      countA: tracksA.length + zonesA.length,
      countB: tracksB.length + zonesB.length,
      addedCount: d.added,
      removedCount: d.removed,
      changed: Boolean(onlyIn) || d.added > 0 || d.removed > 0
    });
  };

  const makeDrawingDiff = (
    id: DiffLayerId,
    label: string,
    shortLabel: string,
    group: "mask-silk" | "mechanical",
    sideHint: IbomSide | "BOTH",
    listA: CompiledDrawing[],
    listB: CompiledDrawing[]
  ) => {
    const kA = listA.map((d) => drawingKey(d, 0, 0));
    const kB = listB.map((d) => drawingKey(d, ox, oy));
    const d = diffMultiset(kA, kB);
    pushLayer({
      id,
      label,
      shortLabel,
      group,
      sideHint,
      onlyIn: null,
      countA: listA.length,
      countB: listB.length,
      addedCount: d.added,
      removedCount: d.removed,
      changed: d.added > 0 || d.removed > 0
    });
  };

  const makePadsDiff = (id: DiffLayerId, label: string, shortLabel: string, side: IbomSide) => {
    const kA = padKeysForSide(boardA, side, 0, 0);
    const kB = padKeysForSide(boardB, side, ox, oy);
    const d = diffMultiset(kA, kB);
    pushLayer({
      id,
      label,
      shortLabel,
      group: "copper",
      sideHint: side,
      onlyIn: null,
      countA: kA.length,
      countB: kB.length,
      addedCount: d.added,
      removedCount: d.removed,
      changed: d.added > 0 || d.removed > 0
    });
  };

  // Reserve indices for TOP_ALL and BOTTOM_ALL (we'll populate them right after constituent layers)
  // Build constituent layers first in logical stackup order
  makeCopperDiff(
    "ETCH_TOP",
    "顶层铜皮走线 (TOP)",
    "TOP 走线",
    "F",
    boardA.tracks.F,
    boardB.tracks.F,
    boardA.zones.F,
    boardB.zones.F
  );

  // Unified ordered inner layers (preserve A's stackup order, append any newly added layers from B)
  const innerMapA = getInnerLayerMap(boardA);
  const innerMapB = getInnerLayerMap(boardB);
  const orderedInnerKeys: Array<{ key: string; name: string; kind: string }> = [];
  const seenInner = new Set<string>();
  for (const ly of boardA.innerLayers) {
    const k = ly.name.toUpperCase();
    if (!seenInner.has(k)) {
      seenInner.add(k);
      orderedInnerKeys.push({ key: k, name: ly.name, kind: ly.kind });
    }
  }
  for (const ly of boardB.innerLayers) {
    const k = ly.name.toUpperCase();
    if (!seenInner.has(k)) {
      seenInner.add(k);
      orderedInnerKeys.push({ key: k, name: ly.name, kind: ly.kind });
    }
  }

  for (const entry of orderedInnerKeys) {
    const lyA = innerMapA.get(entry.key) || null;
    const lyB = innerMapB.get(entry.key) || null;
    const onlyIn = lyA && !lyB ? "A" : !lyA && lyB ? "B" : null;
    makeCopperDiff(
      `INNER:${entry.name}`,
      `内层 ${entry.name}${entry.kind === "PLANE" ? " (Plane)" : ""}`,
      entry.name,
      "INNER",
      lyA?.tracks ?? [],
      lyB?.tracks ?? [],
      lyA?.zones ?? [],
      lyB?.zones ?? [],
      { innerName: entry.name, innerKind: entry.kind, onlyIn }
    );
  }

  makeCopperDiff(
    "ETCH_BOTTOM",
    "底层铜皮走线 (BOTTOM)",
    "BOTTOM 走线",
    "B",
    boardA.tracks.B,
    boardB.tracks.B,
    boardA.zones.B,
    boardB.zones.B
  );

  makePadsDiff("PADS_F", "顶层焊盘 (Pads F)", "顶焊盘", "F");
  makePadsDiff("PADS_B", "底层焊盘 (Pads B)", "底焊盘", "B");
  makeDrawingDiff(
    "SILK_F",
    "顶层丝印 (Silkscreen F)",
    "顶丝印",
    "mask-silk",
    "F",
    boardA.drawings.silkscreen.F,
    boardB.drawings.silkscreen.F
  );
  makeDrawingDiff(
    "SILK_B",
    "底层丝印 (Silkscreen B)",
    "底丝印",
    "mask-silk",
    "B",
    boardA.drawings.silkscreen.B,
    boardB.drawings.silkscreen.B
  );
  makeDrawingDiff(
    "SM_F",
    "顶层阻焊开窗 (Solder Mask F)",
    "顶阻焊",
    "mask-silk",
    "F",
    boardA.drawings.soldermask.F,
    boardB.drawings.soldermask.F
  );
  makeDrawingDiff(
    "SM_B",
    "底层阻焊开窗 (Solder Mask B)",
    "底阻焊",
    "mask-silk",
    "B",
    boardA.drawings.soldermask.B,
    boardB.drawings.soldermask.B
  );
  makeDrawingDiff(
    "FAB_F",
    "顶层装配层 (Assembly F)",
    "顶装配",
    "mask-silk",
    "F",
    boardA.drawings.fabrication.F,
    boardB.drawings.fabrication.F
  );
  makeDrawingDiff(
    "FAB_B",
    "底层装配层 (Assembly B)",
    "底装配",
    "mask-silk",
    "B",
    boardA.drawings.fabrication.B,
    boardB.drawings.fabrication.B
  );
  makeDrawingDiff(
    "OUTLINE",
    "板框与挖槽 (Outline)",
    "板框",
    "mechanical",
    "BOTH",
    boardA.edges,
    boardB.edges
  );

  // Build composite TOP_ALL and BOTTOM_ALL summaries at front of list
  const agg = (ids: DiffLayerId[]) => {
    let countA = 0;
    let countB = 0;
    let addedCount = 0;
    let removedCount = 0;
    let changed = false;
    for (const id of ids) {
      const s = layerMap.get(id);
      if (!s) continue;
      countA += s.countA;
      countB += s.countB;
      addedCount += s.addedCount;
      removedCount += s.removedCount;
      if (s.changed) changed = true;
    }
    return { countA, countB, addedCount, removedCount, changed };
  };

  const topAgg = agg(["ETCH_TOP", "PADS_F", "SILK_F", "SM_F", "OUTLINE"]);
  const botAgg = agg(["ETCH_BOTTOM", "PADS_B", "SILK_B", "SM_B", "OUTLINE"]);

  const topSummary: DiffLayerSummary = {
    id: "TOP_ALL",
    label: "顶层综合视图 (TOP)",
    shortLabel: "顶层综合",
    group: "composite",
    sideHint: "F",
    onlyIn: null,
    ...topAgg
  };
  const botSummary: DiffLayerSummary = {
    id: "BOTTOM_ALL",
    label: "底层综合视图 (BOTTOM)",
    shortLabel: "底层综合",
    group: "composite",
    sideHint: "B",
    onlyIn: null,
    ...botAgg
  };
  layers.unshift(topSummary, botSummary);
  layerMap.set("TOP_ALL", topSummary);
  layerMap.set("BOTTOM_ALL", botSummary);

  // 2. Structured Component Diff
  const allRefs = new Set<string>();
  for (const c of boardA.components) allRefs.add(c.ref);
  for (const c of boardB.components) allRefs.add(c.ref);

  const components: ComponentDiffItem[] = [];
  const compMap = new Map<string, ComponentDiffItem>();
  let compAdded = 0;
  let compRemoved = 0;
  let compModified = 0;
  let compUnchanged = 0;

  for (const ref of Array.from(allRefs).sort(compareRefdes)) {
    const compA = boardA.compByRef.get(ref) || null;
    const compB = boardB.compByRef.get(ref) || null;
    const fpA = boardA.fpByRef.get(ref) || null;
    const fpB = boardB.fpByRef.get(ref) || null;

    const posA: [number, number] | null = fpA ? [fpA.center[0], fpA.center[1]] : null;
    const posB: [number, number] | null = fpB ? [fpB.center[0] + ox, fpB.center[1] + oy] : null;
    const bbA = fpA ? fpA.worldBb : null;
    const bbB = fpB ? shiftBbox(fpB.worldBb, ox, oy) : null;
    const focusBb =
      mergeBbox(bbA, bbB) ||
      (posA
        ? [posA[0] - 1, posA[1] - 1, posA[0] + 1, posA[1] + 1]
        : posB
          ? [posB[0] - 1, posB[1] - 1, posB[0] + 1, posB[1] + 1]
          : [unionBbox.minx, unionBbox.miny, unionBbox.maxx, unionBbox.maxy]);

    const angleA = getFootprintAngle(fpA);
    const angleB = getFootprintAngle(fpB);

    if (!compA && compB) {
      compAdded++;
      const item: ComponentDiffItem = {
        ref,
        status: "added",
        changeKinds: [],
        compA: null,
        compB,
        fpA: null,
        fpB,
        layerA: null,
        layerB: compB.layer,
        posA: null,
        posB,
        dx: 0,
        dy: 0,
        distMm: 0,
        angleA: null,
        angleB,
        dAngle: 0,
        pinNetChanges: [],
        focusBb
      };
      components.push(item);
      compMap.set(ref, item);
      continue;
    }

    if (compA && !compB) {
      compRemoved++;
      const item: ComponentDiffItem = {
        ref,
        status: "removed",
        changeKinds: [],
        compA,
        compB: null,
        fpA,
        fpB: null,
        layerA: compA.layer,
        layerB: null,
        posA,
        posB: null,
        dx: 0,
        dy: 0,
        distMm: 0,
        angleA,
        angleB: null,
        dAngle: 0,
        pinNetChanges: [],
        focusBb
      };
      components.push(item);
      compMap.set(ref, item);
      continue;
    }

    if (!compA || !compB) continue;

    const changeKinds: ComponentChangeKind[] = [];
    const dx = posA && posB ? posB[0] - posA[0] : 0;
    const dy = posA && posB ? posB[1] - posA[1] : 0;
    const distMm = Math.hypot(dx, dy);
    if (distMm > POS_TOL_MM) changeKinds.push("moved");

    const dAngle = angleA !== null && angleB !== null ? normAngleDelta(angleA, angleB) : 0;
    if (Math.abs(dAngle) > ANGLE_TOL_DEG) changeKinds.push("rotated");

    if (compA.layer !== compB.layer) changeKinds.push("flipped");
    if (compA.val.trim() !== compB.val.trim()) changeKinds.push("value");
    if (compA.footprint.trim() !== compB.footprint.trim()) changeKinds.push("footprint");
    if (compA.isDnp !== compB.isDnp) changeKinds.push("dnp");

    const pinsA = buildPinNetMap(fpA);
    const pinsB = buildPinNetMap(fpB);
    const allPins = new Set<string>([...pinsA.keys(), ...pinsB.keys()]);
    const pinNetChanges: PinNetChange[] = [];
    for (const pin of Array.from(allPins).sort(compareRefdes)) {
      const nA = pinsA.get(pin) ?? "";
      const nB = pinsB.get(pin) ?? "";
      if (nA !== nB) {
        pinNetChanges.push({ pin, netA: nA, netB: nB });
      }
    }
    if (pinNetChanges.length > 0 || (fpA?.pads.length ?? 0) !== (fpB?.pads.length ?? 0)) {
      changeKinds.push("pins");
    }

    const status: DiffStatus = changeKinds.length > 0 ? "modified" : "unchanged";
    if (status === "modified") compModified++;
    else compUnchanged++;

    const item: ComponentDiffItem = {
      ref,
      status,
      changeKinds,
      compA,
      compB,
      fpA,
      fpB,
      layerA: compA.layer,
      layerB: compB.layer,
      posA,
      posB,
      dx,
      dy,
      distMm,
      angleA,
      angleB,
      dAngle,
      pinNetChanges,
      focusBb
    };
    components.push(item);
    compMap.set(ref, item);
  }

  // 3. Structured Net & Pin Connectivity Diff
  const allNets = new Set<string>([...boardA.netMap.keys(), ...boardB.netMap.keys()]);
  const nets: NetDiffItem[] = [];
  const netMap = new Map<string, NetDiffItem>();
  let netAdded = 0;
  let netRemoved = 0;
  let netModified = 0;
  let netUnchanged = 0;

  for (const name of Array.from(allNets).sort((a, b) => a.localeCompare(b))) {
    const infoA = boardA.netMap.get(name) || null;
    const infoB = boardB.netMap.get(name) || null;
    const pinSetA = new Map<string, [number, number]>();
    const pinSetB = new Map<string, [number, number]>();
    if (infoA) {
      for (const p of infoA.pins) {
        pinSetA.set(`${p.ref}${p.pin ? `.${p.pin}` : ""}`, [p.x, p.y]);
      }
    }
    if (infoB) {
      for (const p of infoB.pins) {
        pinSetB.set(`${p.ref}${p.pin ? `.${p.pin}` : ""}`, [p.x + ox, p.y + oy]);
      }
    }

    const addedPins: string[] = [];
    const removedPins: string[] = [];
    let focusBb: [number, number, number, number] | null = null;
    const extendPt = (pt: [number, number]) => {
      const b: [number, number, number, number] = [pt[0] - 1.2, pt[1] - 1.2, pt[0] + 1.2, pt[1] + 1.2];
      focusBb = mergeBbox(focusBb, b);
    };

    for (const [k, pt] of pinSetB.entries()) {
      if (!pinSetA.has(k)) {
        addedPins.push(k);
        extendPt(pt);
      }
    }
    for (const [k, pt] of pinSetA.entries()) {
      if (!pinSetB.has(k)) {
        removedPins.push(k);
        extendPt(pt);
      }
    }
    addedPins.sort(compareRefdes);
    removedPins.sort(compareRefdes);

    // Fallback focusBb to all pins of this net if only track/zone count changed
    if (!focusBb) {
      for (const pt of pinSetB.values()) extendPt(pt);
      for (const pt of pinSetA.values()) extendPt(pt);
    }

    const trackCountA = infoA?.trackCount ?? 0;
    const trackCountB = infoB?.trackCount ?? 0;
    const zoneCountA = infoA?.zoneCount ?? 0;
    const zoneCountB = infoB?.zoneCount ?? 0;
    const refSet = new Set<string>([...(infoA?.refs ?? []), ...(infoB?.refs ?? [])]);

    let status: DiffStatus = "unchanged";
    if (!infoA && infoB) {
      status = "added";
      netAdded++;
    } else if (infoA && !infoB) {
      status = "removed";
      netRemoved++;
    } else if (
      addedPins.length > 0 ||
      removedPins.length > 0 ||
      trackCountA !== trackCountB ||
      zoneCountA !== zoneCountB
    ) {
      status = "modified";
      netModified++;
    } else {
      netUnchanged++;
    }

    const item: NetDiffItem = {
      name,
      status,
      pinCountA: pinSetA.size,
      pinCountB: pinSetB.size,
      addedPins,
      removedPins,
      trackCountA,
      trackCountB,
      zoneCountA,
      zoneCountB,
      refs: Array.from(refSet).sort(compareRefdes),
      focusBb
    };
    nets.push(item);
    netMap.set(name, item);
  }

  // Board / stackup metadata comparison
  const stackupA =
    boardA.stackup.length > 0
      ? boardA.stackup.map((s) => s.name)
      : ["TOP", ...boardA.innerLayers.map((l) => l.name), "BOTTOM"];
  const stackupB =
    boardB.stackup.length > 0
      ? boardB.stackup.map((s) => s.name)
      : ["TOP", ...boardB.innerLayers.map((l) => l.name), "BOTTOM"];
  const stackupChanged =
    stackupA.length !== stackupB.length ||
    stackupA.some((n, i) => n.toUpperCase() !== (stackupB[i] || "").toUpperCase());

  const sizeChanged =
    Math.abs(boardA.boardWidthMm - boardB.boardWidthMm) > 0.05 ||
    Math.abs(boardA.boardHeightMm - boardB.boardHeightMm) > 0.05;
  const outlineChanged = Boolean(layerMap.get("OUTLINE")?.changed) || sizeChanged;

  const nonCompositeLayers = layers.filter((l) => l.group !== "composite");
  const layersChanged = nonCompositeLayers.filter((l) => l.changed).length;

  return {
    alignMode,
    autoOffsetB,
    manualOffsetB,
    offsetB,
    unionBbox,
    boardMeta: {
      widthA: boardA.boardWidthMm,
      heightA: boardA.boardHeightMm,
      widthB: boardB.boardWidthMm,
      heightB: boardB.boardHeightMm,
      sizeChanged,
      outlineChanged,
      stackupA,
      stackupB,
      stackupChanged
    },
    layers,
    layerMap,
    components,
    compMap,
    nets,
    netMap,
    counts: {
      compAdded,
      compRemoved,
      compModified,
      compUnchanged,
      netAdded,
      netRemoved,
      netModified,
      netUnchanged,
      layersChanged,
      layersTotal: nonCompositeLayers.length
    }
  };
}
