import type { FootprintDetailData, FootprintPreview } from "@/features/boomflow/types";

export type LayerGroupId =
  | "etchTop"
  | "etchBot"
  | "solderMask"
  | "pasteMask"
  | "drill"
  | "silk"
  | "assembly"
  | "placeBound"
  | "dfaBound"
  | "keepout"
  | "other"
  | "text";

export interface LayerDef {
  id: LayerGroupId;
  labelKey: string;
  fallbackLabel: string;
  defaultOn: boolean;
}

export const LAYER_DEFS: LayerDef[] = [
  { id: "etchTop", labelKey: "layers.etchTop", fallbackLabel: "Etch Top 铜皮/焊盘", defaultOn: true },
  { id: "etchBot", labelKey: "layers.etchBot", fallbackLabel: "Etch Bottom 底层", defaultOn: true },
  { id: "solderMask", labelKey: "layers.solderMask", fallbackLabel: "Solder Mask 阻焊", defaultOn: true },
  { id: "pasteMask", labelKey: "layers.pasteMask", fallbackLabel: "Paste Mask 钢网", defaultOn: true },
  { id: "drill", labelKey: "layers.drill", fallbackLabel: "Drill / Slot 钻孔槽孔", defaultOn: true },
  { id: "silk", labelKey: "layers.silk", fallbackLabel: "Silkscreen 丝印", defaultOn: true },
  { id: "assembly", labelKey: "layers.assembly", fallbackLabel: "Assembly 装配框", defaultOn: true },
  { id: "placeBound", labelKey: "layers.placeBound", fallbackLabel: "Place Bound 占位体", defaultOn: true },
  { id: "dfaBound", labelKey: "layers.dfaBound", fallbackLabel: "DFA Bound 间距", defaultOn: false },
  { id: "keepout", labelKey: "layers.keepout", fallbackLabel: "Route Keepout 禁布区", defaultOn: true },
  { id: "other", labelKey: "layers.other", fallbackLabel: "Display / Mechanical", defaultOn: true },
  { id: "text", labelKey: "layers.text", fallbackLabel: "Text / RefDes 字符", defaultOn: true }
];

export type LayerVisibility = Record<LayerGroupId, boolean>;

export function defaultLayerVisibility(): LayerVisibility {
  const out = {} as LayerVisibility;
  for (const d of LAYER_DEFS) {
    out[d.id] = d.defaultOn;
  }
  return out;
}

export interface CanvasPalette {
  bg: string;
  gridMinor: string;
  gridMajor: string;
  origin: string;
  etchTop: string;
  etchTopTh: string;
  etchBot: string;
  solderMaskFill: string;
  solderMaskStroke: string;
  pasteMaskFill: string;
  pasteMaskHatch: string;
  pasteMaskStroke: string;
  drillFill: string;
  drillStroke: string;
  silk: string;
  assemblyFill: string;
  assemblyStroke: string;
  placeBoundFill: string;
  placeBoundStroke: string;
  dfaBoundFill: string;
  dfaBoundStroke: string;
  keepoutFill: string;
  keepoutStroke: string;
  other: string;
  textSilk: string;
  textAssy: string;
  pinLabel: string;
  pinLabelHalo: string;
  hoverStroke: string;
  hoverFill: string;
  measure: string;
  measureBg: string;
  diffOnlyA: string;
  diffOnlyB: string;
  diffSame: string;
  diffChanged: string;
}

export const DARK_PALETTE: CanvasPalette = {
  bg: "#0d1117",
  gridMinor: "rgba(148, 163, 184, 0.08)",
  gridMajor: "rgba(148, 163, 184, 0.20)",
  origin: "rgba(148, 163, 184, 0.60)",
  etchTop: "#22c55e",
  etchTopTh: "#eab308",
  etchBot: "#38bdf8",
  solderMaskFill: "rgba(192, 132, 252, 0.20)",
  solderMaskStroke: "rgba(192, 132, 252, 0.68)",
  pasteMaskFill: "rgba(226, 232, 240, 0.09)",
  pasteMaskHatch: "rgba(226, 232, 240, 0.42)",
  pasteMaskStroke: "rgba(226, 232, 240, 0.62)",
  drillFill: "#0b0f14",
  drillStroke: "#7dd3fc",
  silk: "#f1f5f9",
  assemblyFill: "rgba(45, 212, 191, 0.08)",
  assemblyStroke: "rgba(45, 212, 191, 0.78)",
  placeBoundFill: "rgba(59, 130, 246, 0.11)",
  placeBoundStroke: "rgba(96, 165, 250, 0.62)",
  dfaBoundFill: "rgba(168, 85, 247, 0.08)",
  dfaBoundStroke: "rgba(192, 132, 252, 0.55)",
  keepoutFill: "rgba(239, 68, 68, 0.14)",
  keepoutStroke: "rgba(248, 113, 113, 0.82)",
  other: "rgba(251, 191, 36, 0.65)",
  textSilk: "rgba(241, 245, 249, 0.88)",
  textAssy: "rgba(94, 234, 212, 0.74)",
  pinLabel: "#07130d",
  pinLabelHalo: "rgba(255, 255, 255, 0.58)",
  hoverStroke: "#ffffff",
  hoverFill: "rgba(255, 255, 255, 0.24)",
  measure: "#fbbf24",
  measureBg: "rgba(13, 17, 23, 0.92)",
  diffOnlyA: "rgba(248, 113, 113, 0.82)",
  diffOnlyB: "rgba(34, 211, 238, 0.80)",
  diffSame: "rgba(148, 163, 184, 0.30)",
  diffChanged: "rgba(251, 191, 36, 0.92)"
};

export const LIGHT_PALETTE: CanvasPalette = {
  bg: "#f8fafc",
  gridMinor: "rgba(15, 23, 42, 0.06)",
  gridMajor: "rgba(15, 23, 42, 0.15)",
  origin: "rgba(15, 23, 42, 0.48)",
  etchTop: "#16a34a",
  etchTopTh: "#ca8a04",
  etchBot: "#0284c7",
  solderMaskFill: "rgba(147, 51, 234, 0.13)",
  solderMaskStroke: "rgba(126, 34, 206, 0.62)",
  pasteMaskFill: "rgba(51, 65, 85, 0.06)",
  pasteMaskHatch: "rgba(30, 41, 59, 0.34)",
  pasteMaskStroke: "rgba(51, 65, 85, 0.56)",
  drillFill: "#ffffff",
  drillStroke: "#0369a1",
  silk: "#0f172a",
  assemblyFill: "rgba(13, 148, 136, 0.08)",
  assemblyStroke: "rgba(15, 118, 110, 0.78)",
  placeBoundFill: "rgba(37, 99, 235, 0.08)",
  placeBoundStroke: "rgba(37, 99, 235, 0.56)",
  dfaBoundFill: "rgba(126, 34, 206, 0.06)",
  dfaBoundStroke: "rgba(126, 34, 206, 0.48)",
  keepoutFill: "rgba(220, 38, 38, 0.11)",
  keepoutStroke: "rgba(220, 38, 38, 0.78)",
  other: "rgba(180, 83, 9, 0.65)",
  textSilk: "rgba(15, 23, 42, 0.88)",
  textAssy: "rgba(15, 118, 110, 0.80)",
  pinLabel: "#ffffff",
  pinLabelHalo: "rgba(15, 23, 42, 0.50)",
  hoverStroke: "#0f172a",
  hoverFill: "rgba(15, 23, 42, 0.16)",
  measure: "#b45309",
  measureBg: "rgba(255, 255, 255, 0.95)",
  diffOnlyA: "rgba(220, 38, 38, 0.78)",
  diffOnlyB: "rgba(8, 145, 178, 0.78)",
  diffSame: "rgba(100, 116, 139, 0.25)",
  diffChanged: "rgba(217, 119, 6, 0.92)"
};

export const SWATCH_KEY: Record<LayerGroupId, keyof CanvasPalette> = {
  etchTop: "etchTop",
  etchBot: "etchBot",
  solderMask: "solderMaskStroke",
  pasteMask: "pasteMaskStroke",
  drill: "drillStroke",
  silk: "silk",
  assembly: "assemblyStroke",
  placeBound: "placeBoundStroke",
  dfaBound: "dfaBoundStroke",
  keepout: "keepoutStroke",
  other: "other",
  text: "textSilk"
};

export type Point2 = [number, number];

export interface CompiledPadGeom {
  polys: Point2[][];
  bb: [number, number, number, number];
  area: number;
}

export interface CompiledPin {
  idx: number;
  num: string;
  x: number;
  y: number;
  r: number;
  ps: string;
  th: boolean;
  et?: string;
  eb?: string;
  smt?: string;
  smb?: string;
  pmt?: string;
  pmb?: string;
  hole: { t: string; w: number; h: number; ox: number; oy: number } | null;
  holePts: Point2[] | null;
  bb: [number, number, number, number];
  area: number;
}

export interface CompiledShape {
  lyName: string;
  group: LayerGroupId;
  outer: Point2[];
  voids: Point2[][];
}

export interface CompiledPathSeg {
  type: "C" | "L" | "A";
  cx?: number;
  cy?: number;
  r?: number;
  pts?: Point2[];
  w: number;
}

export interface CompiledPath {
  lyName: string;
  group: LayerGroupId;
  segs: CompiledPathSeg[];
}

export interface CompiledText {
  idx: number;
  lyName: string;
  isSilk: boolean;
  text: string;
  x: number;
  y: number;
  r: number;
  j: string;
  m: boolean;
  h: number;
  pw: number;
  tb: string;
  strokes: Point2[][];
}

export interface CompiledFootprint {
  name: string;
  symbolType: string;
  sourceKind: "dra" | "psm";
  units: string;
  heightMax: string | null;
  bb: [number, number, number, number];
  w: number;
  h: number;
  textBlocks: { id: string; h: number; w: number; pw: number }[];
  geoms: Record<string, CompiledPadGeom>;
  pins: CompiledPin[];
  hitOrder: CompiledPin[];
  shapes: CompiledShape[];
  paths: CompiledPath[];
  texts: CompiledText[];
  counts: Record<LayerGroupId, number>;
}

export function classifyLayer(name: string): LayerGroupId {
  const u = (name || "").toUpperCase();
  if (u === "ETCH/TOP") return "etchTop";
  if (u === "ETCH/BOTTOM") return "etchBot";
  if (u.includes("PASTEMASK")) return "pasteMask";
  if (u.includes("SOLDERMASK")) return "solderMask";
  if (u.includes("SILKSCREEN")) return "silk";
  if (u.includes("ASSEMBLY")) return "assembly";
  if (u.includes("PLACE_BOUND")) return "placeBound";
  if (u.includes("DFA_BOUND")) return "dfaBound";
  if (u.includes("KEEPOUT")) return "keepout";
  return "other";
}

export function sampleArc(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  cw: boolean,
  steps = 32
): Point2[] {
  const r = Math.hypot(x1 - cx, y1 - cy);
  if (r < 1e-6) return [[x2, y2]];
  const a0 = Math.atan2(y1 - cy, x1 - cx);
  const a1 = Math.atan2(y2 - cy, x2 - cx);
  let da: number;
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-4) {
    da = cw ? -Math.PI * 2 : Math.PI * 2;
  } else {
    da = a1 - a0;
    if (cw) {
      while (da >= 0) da -= Math.PI * 2;
    } else {
      while (da <= 0) da += Math.PI * 2;
    }
  }
  const n = Math.max(8, Math.ceil((Math.abs(da) / (Math.PI * 2)) * steps));
  const pts: Point2[] = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (da * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function contourToPts(contour: unknown[]): Point2[] {
  if (!contour || contour.length === 0) return [];
  const first = contour[0] as [number, number];
  let px = Number(first[0]) || 0;
  let py = Number(first[1]) || 0;
  const pts: Point2[] = [[px, py]];
  for (let i = 1; i < contour.length; i++) {
    const seg = contour[i] as (string | number)[];
    if (seg[0] === "L") {
      px = Number(seg[1]) || 0;
      py = Number(seg[2]) || 0;
      pts.push([px, py]);
    } else if (seg[0] === "A") {
      const ex = Number(seg[1]) || 0;
      const ey = Number(seg[2]) || 0;
      const cx = Number(seg[3]) || 0;
      const cy = Number(seg[4]) || 0;
      const cw = Number(seg[5]) !== 0;
      for (const pt of sampleArc(px, py, ex, ey, cx, cy, cw)) {
        pts.push(pt);
      }
      px = ex;
      py = ey;
    }
  }
  return pts;
}

function dbSegsToPts(segs: (string | number)[][]): Point2[] {
  const pts: Point2[] = [];
  for (const seg of segs) {
    if (seg[0] === "C") {
      const cx = Number(seg[1]) || 0;
      const cy = Number(seg[2]) || 0;
      const r = Number(seg[3]) || 0;
      const n = 40;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      return pts;
    }
    if (seg[0] === "L") {
      const x1 = Number(seg[1]) || 0;
      const y1 = Number(seg[2]) || 0;
      if (!pts.length) pts.push([x1, y1]);
      pts.push([Number(seg[3]) || 0, Number(seg[4]) || 0]);
    } else if (seg[0] === "A") {
      const x1 = Number(seg[1]) || 0;
      const y1 = Number(seg[2]) || 0;
      if (!pts.length) pts.push([x1, y1]);
      for (const pt of sampleArc(
        x1,
        y1,
        Number(seg[3]) || 0,
        Number(seg[4]) || 0,
        Number(seg[5]) || 0,
        Number(seg[6]) || 0,
        Number(seg[7]) !== 0
      )) {
        pts.push(pt);
      }
    }
  }
  return pts;
}

function slotToPts(
  x: number,
  y: number,
  hole: { t: string; w: number; h: number; ox: number; oy: number },
  rotDeg: number
): Point2[] {
  const rad = (rotDeg * Math.PI) / 180;
  const cr = Math.cos(rad);
  const sr = Math.sin(rad);
  const xf = (lx: number, ly: number): Point2 => {
    const tx = lx + (hole.ox || 0);
    const ty = ly + (hole.oy || 0);
    return [x + tx * cr - ty * sr, y + tx * sr + ty * cr];
  };
  const lt = (hole.t || "").toLowerCase();
  if (lt.includes("rect") || lt.includes("square")) {
    const hw = hole.w / 2;
    const hh = hole.h / 2;
    return [xf(-hw, -hh), xf(hw, -hh), xf(hw, hh), xf(-hw, hh)];
  }
  if (Math.abs(hole.w - hole.h) < 1e-3 || lt.includes("circle")) {
    const r = hole.w / 2;
    const pts: Point2[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (Math.PI * 2 * i) / 32;
      pts.push(xf(r * Math.cos(a), r * Math.sin(a)));
    }
    return pts;
  }
  const pts: Point2[] = [];
  if (hole.h > hole.w) {
    const r = hole.w / 2;
    const cy = (hole.h - hole.w) / 2;
    for (let i = 0; i <= 16; i++) {
      const a = (Math.PI * i) / 16;
      pts.push(xf(r * Math.cos(a), cy + r * Math.sin(a)));
    }
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI + (Math.PI * i) / 16;
      pts.push(xf(r * Math.cos(a), -cy + r * Math.sin(a)));
    }
  } else {
    const r = hole.h / 2;
    const cx = (hole.w - hole.h) / 2;
    for (let i = 0; i <= 16; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 16;
      pts.push(xf(cx + r * Math.cos(a), r * Math.sin(a)));
    }
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / 16;
      pts.push(xf(-cx + r * Math.cos(a), r * Math.sin(a)));
    }
  }
  return pts;
}

function polysBounds(polys: Point2[][]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : [0, 0, 0, 0];
}

export function pointInPoly(px: number, py: number, pts: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0];
    const yi = pts[i][1];
    const xj = pts[j][0];
    const yj = pts[j][1];
    const hit = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function compileFootprintDetail(raw: FootprintDetailData): CompiledFootprint {
  const geoms: Record<string, CompiledPadGeom> = {};
  for (const [k, contours] of Object.entries(raw.padGeoms || {})) {
    const polys = (contours || []).map(contourToPts);
    const bb = polysBounds(polys);
    geoms[k] = { polys, bb, area: Math.max(0, bb[2] - bb[0]) * Math.max(0, bb[3] - bb[1]) };
  }

  const counts = {} as Record<LayerGroupId, number>;
  for (const d of LAYER_DEFS) counts[d.id] = 0;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const expand = (x0: number, y0: number, x1: number, y1: number) => {
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
  };

  const pins: CompiledPin[] = (raw.pins || []).map((p, idx) => {
    const pm = p.p || {};
    if (pm.ET) counts.etchTop++;
    if (pm.EB) counts.etchBot++;
    if (pm.SMT || pm.SMB) counts.solderMask++;
    if (pm.PMT || pm.PMB) counts.pasteMask++;
    if (p.h) counts.drill++;
    const refKey = pm.ET || pm.EB || pm.SMT || pm.SMB;
    const refGeom = refKey ? geoms[refKey] : undefined;
    const bb: [number, number, number, number] = refGeom ? refGeom.bb : [-0.2, -0.2, 0.2, 0.2];
    if (refGeom) {
      expand(p.x + bb[0], p.y + bb[1], p.x + bb[2], p.y + bb[3]);
    } else if (p.h) {
      expand(p.x - p.h.w / 2, p.y - p.h.h / 2, p.x + p.h.w / 2, p.y + p.h.h / 2);
    }
    return {
      idx,
      num: p.n || "",
      x: p.x,
      y: p.y,
      r: p.r || 0,
      ps: p.ps || "",
      th: !!p.th,
      et: pm.ET,
      eb: pm.EB,
      smt: pm.SMT,
      smb: pm.SMB,
      pmt: pm.PMT,
      pmb: pm.PMB,
      hole: p.h || null,
      holePts: p.h ? slotToPts(p.x, p.y, p.h, p.r || 0) : null,
      bb,
      area: refGeom ? refGeom.area : 0.16
    };
  });

  const hitOrder = [...pins].sort((a, b) => a.area - b.area);

  const shapes: CompiledShape[] = (raw.shapes || []).map((sh) => {
    const group = classifyLayer(sh.l);
    counts[group]++;
    const outer = dbSegsToPts(sh.o || []);
    const voids = (sh.v || []).map(dbSegsToPts);
    const sbb = polysBounds([outer]);
    if (outer.length) expand(sbb[0], sbb[1], sbb[2], sbb[3]);
    return { lyName: sh.l, group, outer, voids };
  });

  const paths: CompiledPath[] = (raw.paths || []).map((pa) => {
    const group = classifyLayer(pa.l);
    counts[group]++;
    const segs: CompiledPathSeg[] = (pa.s || []).map((sg) => {
      if (sg[0] === "C") {
        const cx = Number(sg[1]) || 0;
        const cy = Number(sg[2]) || 0;
        const r = Number(sg[3]) || 0;
        const w = Number(sg[4]) || 0;
        const rr = w >= r * 1.9 ? r + w / 2 : r;
        expand(cx - rr, cy - rr, cx + rr, cy + rr);
        return { type: "C", cx, cy, r, w };
      }
      if (sg[0] === "L") {
        const x1 = Number(sg[1]) || 0;
        const y1 = Number(sg[2]) || 0;
        const x2 = Number(sg[3]) || 0;
        const y2 = Number(sg[4]) || 0;
        expand(Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2));
        return { type: "L", pts: [[x1, y1], [x2, y2]], w: Number(sg[5]) || 0 };
      }
      const x1 = Number(sg[1]) || 0;
      const y1 = Number(sg[2]) || 0;
      const pts: Point2[] = [
        [x1, y1],
        ...sampleArc(
          x1,
          y1,
          Number(sg[3]) || 0,
          Number(sg[4]) || 0,
          Number(sg[5]) || 0,
          Number(sg[6]) || 0,
          Number(sg[7]) !== 0
        )
      ];
      const abb = polysBounds([pts]);
      expand(abb[0], abb[1], abb[2], abb[3]);
      return { type: "A", pts, w: Number(sg[8]) || 0 };
    });
    return { lyName: pa.l, group, segs };
  });

  const texts: CompiledText[] = (raw.texts || []).map((t, idx) => {
    counts.text++;
    return {
      idx,
      lyName: t.l,
      isSilk: (t.l || "").toUpperCase().includes("SILK"),
      text: t.t,
      x: t.x,
      y: t.y,
      r: t.r || 0,
      j: (t.j || "LEFT").toUpperCase(),
      m: !!t.m,
      h: t.h || 0.8,
      pw: t.pw || 0.1,
      tb: t.tb || "1",
      strokes: Array.isArray(t.st) ? t.st : []
    };
  });

  const bb: [number, number, number, number] = Number.isFinite(minX)
    ? [minX, minY, maxX, maxY]
    : raw.bBox || [-1, -1, 1, 1];

  return {
    name: raw.name,
    symbolType: raw.symbolType || "PACKAGE",
    sourceKind: raw.sourceKind === "psm" ? "psm" : "dra",
    units: raw.units || "",
    heightMax: raw.heightMax ?? null,
    bb,
    w: Math.max(0, bb[2] - bb[0]),
    h: Math.max(0, bb[3] - bb[1]),
    textBlocks: raw.textBlocks || [],
    geoms,
    pins,
    hitOrder,
    shapes,
    paths,
    texts,
    counts
  };
}

export function drawMiniThumbnail(
  canvas: HTMLCanvasElement,
  preview: FootprintPreview,
  isDark: boolean,
  cssW?: number,
  cssH?: number
): void {
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;
  const w = Math.round(cssW ?? canvas.clientWidth);
  const h = Math.round(cssH ?? canvas.clientHeight);
  if (w < 10 || h < 10) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  ctx.setTransform(pw / w, 0, 0, ph / h, 0, 0);
  const pal = isDark ? DARK_PALETTE : LIGHT_PALETTE;
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, w, h);

  const [x0, y0, x1, y1] = preview.bb;
  const bw = Math.max(x1 - x0, 0.4);
  const bh = Math.max(y1 - y0, 0.4);
  const pad = 10;
  const sc = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  const mcx = (x0 + x1) / 2;
  const mcy = (y0 + y1) / 2;
  const sx = (x: number) => w / 2 + (x - mcx) * sc;
  const sy = (y: number) => h / 2 - (y - mcy) * sc;

  const drawLinesOfKind = (targetKind: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = targetKind === 3 ? 0.9 : 1.05;
    ctx.beginPath();
    let any = false;
    for (const [lx1, ly1, lx2, ly2, kind] of preview.lines) {
      if (kind !== targetKind) continue;
      ctx.moveTo(sx(lx1), sy(ly1));
      ctx.lineTo(sx(lx2), sy(ly2));
      any = true;
    }
    if (any) ctx.stroke();
  };

  // 1. Place-bound outline under pads (matches main canvas draw order)
  drawLinesOfKind(3, pal.placeBoundStroke);

  // 2. Non-pin filled ETCH/TOP copper shapes (antennas, pours)
  if (preview.filledEtch && preview.filledEtch.length > 0) {
    ctx.fillStyle = pal.etchTop;
    for (const ring of preview.filledEtch) {
      if (ring.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(sx(ring[0][0]), sy(ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        ctx.lineTo(sx(ring[i][0]), sy(ring[i][1]));
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  // 3. Pads: exact deduplicated polygons when available, else legacy bbox fallback
  const hasPolyPads =
    Array.isArray(preview.padGeoms) &&
    preview.padGeoms.length > 0 &&
    Array.isArray(preview.padInsts) &&
    preview.padInsts.length > 0;
  const hasRealHoles = Array.isArray(preview.holes) && preview.holes.length > 0;

  if (hasPolyPads) {
    const geoms = preview.padGeoms!;
    for (const [px, py, geomIdx, th] of preview.padInsts!) {
      const rings = geoms[Math.round(geomIdx)];
      if (!rings || rings.length === 0) continue;
      ctx.fillStyle = th >= 0.5 ? pal.etchTopTh : pal.etchTop;
      ctx.beginPath();
      for (const ring of rings) {
        if (ring.length < 3) continue;
        ctx.moveTo(sx(px + ring[0][0]), sy(py + ring[0][1]));
        for (let i = 1; i < ring.length; i++) {
          ctx.lineTo(sx(px + ring[i][0]), sy(py + ring[i][1]));
        }
        ctx.closePath();
      }
      ctx.fill("evenodd");
    }
  } else {
    for (const [px0, py0, px1, py1, th] of preview.pads) {
      const rx = sx(px0);
      const ry = sy(py1);
      const rw = Math.max(1.5, (px1 - px0) * sc);
      const rh = Math.max(1.5, (py1 - py0) * sc);
      ctx.fillStyle = th >= 0.5 ? pal.etchTopTh : pal.etchTop;
      ctx.fillRect(rx, ry, rw, rh);
      if (!hasRealHoles && th >= 0.5 && rw > 4 && rh > 4) {
        ctx.fillStyle = pal.drillFill;
        const dr = Math.min(rw, rh) * 0.28;
        ctx.beginPath();
        ctx.arc(rx + rw / 2, ry + rh / 2, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // 4. Etch traces, assembly & silkscreen outlines on top of copper
  drawLinesOfKind(2, pal.etchTop);
  drawLinesOfKind(1, pal.assemblyStroke);
  drawLinesOfKind(0, pal.silk);

  // 5. Real drill / slot / mounting holes at exact world size & orientation
  if (hasRealHoles) {
    for (const [cx, cy, hw, hh, rotDeg, hkind] of preview.holes!) {
      const hx = sx(cx);
      const hy = sy(cy);
      const wPx = Math.max(1.6, hw * sc);
      const hPx = Math.max(1.6, hh * sc);
      ctx.save();
      ctx.translate(hx, hy);
      if (rotDeg) ctx.rotate((-rotDeg * Math.PI) / 180);
      ctx.beginPath();
      if (hkind >= 1.5) {
        ctx.rect(-wPx / 2, -hPx / 2, wPx, hPx);
      } else if (hkind <= 0.5 || Math.abs(wPx - hPx) < 0.5) {
        ctx.arc(0, 0, Math.max(0.9, Math.min(wPx, hPx) / 2), 0, Math.PI * 2);
      } else {
        ctx.roundRect(-wPx / 2, -hPx / 2, wPx, hPx, Math.min(wPx, hPx) / 2);
      }
      ctx.fillStyle = pal.drillFill;
      ctx.fill();
      if (Math.max(wPx, hPx) >= 3) {
        ctx.strokeStyle = pal.drillStroke;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

export type DiffAlignMode = "origin" | "center" | "pin1";

export interface PinDiffEntry {
  kind: "added" | "removed" | "moved" | "padstack" | "rotated";
  pinNum: string;
  xMm: number;
  yMm: number;
  summary: string;
  distMm?: number;
}

export interface FootprintDiffResult {
  offsetB: Point2;
  samePinIdxA: Set<number>;
  samePinIdxB: Set<number>;
  changedPinIdxA: Set<number>;
  changedPinIdxB: Set<number>;
  onlyPinIdxA: Set<number>;
  onlyPinIdxB: Set<number>;
  entries: PinDiffEntry[];
  deltaWMm: number;
  deltaHMm: number;
  deltaPins: number;
}

function normAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

function findPinOne(fp: CompiledFootprint): CompiledPin | undefined {
  return fp.pins.find((p) => {
    const u = p.num.toUpperCase();
    return u === "1" || u === "A1" || u === "A";
  });
}

export function computeFootprintDiff(
  a: CompiledFootprint,
  b: CompiledFootprint,
  align: DiffAlignMode,
  tolMm: number
): FootprintDiffResult {
  let offsetB: Point2 = [0, 0];
  if (align === "center") {
    const acx = (a.bb[0] + a.bb[2]) / 2;
    const acy = (a.bb[1] + a.bb[3]) / 2;
    const bcx = (b.bb[0] + b.bb[2]) / 2;
    const bcy = (b.bb[1] + b.bb[3]) / 2;
    offsetB = [acx - bcx, acy - bcy];
  } else if (align === "pin1") {
    const p1a = findPinOne(a);
    const p1b = findPinOne(b);
    if (p1a && p1b) {
      offsetB = [p1a.x - p1b.x, p1a.y - p1b.y];
    }
  }

  const samePinIdxA = new Set<number>();
  const samePinIdxB = new Set<number>();
  const changedPinIdxA = new Set<number>();
  const changedPinIdxB = new Set<number>();
  const onlyPinIdxA = new Set<number>();
  const onlyPinIdxB = new Set<number>();
  const entries: PinDiffEntry[] = [];

  const matchedB = new Set<number>();
  const byNumB = new Map<string, CompiledPin[]>();
  for (const pb of b.pins) {
    if (!pb.num) continue;
    const arr = byNumB.get(pb.num) || [];
    arr.push(pb);
    byNumB.set(pb.num, arr);
  }

  for (const pa of a.pins) {
    const candidates = pa.num ? (byNumB.get(pa.num) || []).filter((pb) => !matchedB.has(pb.idx)) : [];
    let best: CompiledPin | undefined;
    let bestD = Infinity;
    for (const pb of candidates) {
      const d = Math.hypot(pb.x + offsetB[0] - pa.x, pb.y + offsetB[1] - pa.y);
      if (d < bestD) {
        bestD = d;
        best = pb;
      }
    }
    if (!best) {
      onlyPinIdxA.add(pa.idx);
      entries.push({
        kind: "removed",
        pinNum: pa.num || `#${pa.idx + 1}`,
        xMm: pa.x,
        yMm: pa.y,
        summary: `仅 A 存在 (${pa.ps || "-"})`
      });
      continue;
    }
    matchedB.add(best.idx);
    const bx = best.x + offsetB[0];
    const by = best.y + offsetB[1];
    const dx = bx - pa.x;
    const dy = by - pa.y;
    const dist = Math.hypot(dx, dy);
    const psDiff = pa.ps.toLowerCase() !== best.ps.toLowerCase();
    const rotDiff = Math.min(Math.abs(normAngle(pa.r) - normAngle(best.r)), 360 - Math.abs(normAngle(pa.r) - normAngle(best.r))) > 0.2;

    if (dist <= tolMm && !psDiff && !rotDiff) {
      samePinIdxA.add(pa.idx);
      samePinIdxB.add(best.idx);
    } else {
      changedPinIdxA.add(pa.idx);
      changedPinIdxB.add(best.idx);
      const parts: string[] = [];
      let kind: PinDiffEntry["kind"] = "moved";
      if (dist > tolMm) {
        parts.push(`偏移 ${dist.toFixed(3)}mm (Δ${dx >= 0 ? "+" : ""}${dx.toFixed(2)}, ${dy >= 0 ? "+" : ""}${dy.toFixed(2)})`);
      }
      if (psDiff) {
        kind = dist > tolMm ? "moved" : "padstack";
        parts.push(`${pa.ps} → ${best.ps}`);
      }
      if (rotDiff) {
        kind = dist > tolMm || psDiff ? kind : "rotated";
        parts.push(`${pa.r}° → ${best.r}°`);
      }
      entries.push({
        kind,
        pinNum: pa.num,
        xMm: (pa.x + bx) / 2,
        yMm: (pa.y + by) / 2,
        summary: parts.join(" · "),
        distMm: dist
      });
    }
  }

  for (const pb of b.pins) {
    if (!matchedB.has(pb.idx)) {
      onlyPinIdxB.add(pb.idx);
      entries.push({
        kind: "added",
        pinNum: pb.num || `#${pb.idx + 1}`,
        xMm: pb.x + offsetB[0],
        yMm: pb.y + offsetB[1],
        summary: `仅 B 存在 (${pb.ps || "-"})`
      });
    }
  }

  return {
    offsetB,
    samePinIdxA,
    samePinIdxB,
    changedPinIdxA,
    changedPinIdxB,
    onlyPinIdxA,
    onlyPinIdxB,
    entries,
    deltaWMm: b.w - a.w,
    deltaHMm: b.h - a.h,
    deltaPins: b.pins.length - a.pins.length
  };
}

export function fmtDim(mm: number, unit: "mm" | "mil", decimalsMm = 3): string {
  if (unit === "mil") {
    return (mm / 0.0254).toFixed(decimalsMm <= 2 ? 1 : 2);
  }
  return mm.toFixed(decimalsMm);
}

export function parseHeightToMm(
  raw: string | null | undefined,
  designUnitsHint: string | undefined,
  fallbackUnit: "mm" | "mil"
): number | null {
  if (!raw) return null;
  const m = raw.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*(mm|millimeters?|mil|mils|in|inch|inches|cm|um)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 0) return null;
  const u = (m[2] || "").toLowerCase();
  if (u === "mm" || u.startsWith("millimeter")) return num;
  if (u === "mil" || u === "mils") return num * 0.0254;
  if (u === "in" || u.startsWith("inch")) return num * 25.4;
  if (u === "cm") return num * 10;
  if (u === "um") return num * 0.001;
  const hint = (designUnitsHint || "").toLowerCase();
  if (hint.includes("mil")) return num * 0.0254;
  if (hint.includes("millimeter") || hint.includes("mm")) return num;
  return fallbackUnit === "mil" ? num * 0.0254 : num;
}

export function fmtHeightDim(
  raw: string | null | undefined,
  designUnitsHint: string | undefined,
  unit: "mm" | "mil",
  decimalsMm = 2
): string {
  if (!raw) return "";
  const mm = parseHeightToMm(raw, designUnitsHint, unit);
  if (mm === null) return raw;
  return `${fmtDim(mm, unit, decimalsMm)} ${unit}`;
}

export function buildPastePattern(
  ctx: CanvasRenderingContext2D,
  pal: CanvasPalette
): CanvasPattern | null {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 8;
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = pal.pasteMaskFill;
  g.fillRect(0, 0, 8, 8);
  g.strokeStyle = pal.pasteMaskHatch;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(-2, 6);
  g.lineTo(6, -2);
  g.moveTo(2, 10);
  g.lineTo(10, 2);
  g.stroke();
  return ctx.createPattern(c, "repeat");
}

export function niceGridStep(raw: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-6))));
  const norm = raw / pow;
  if (norm <= 1) return pow;
  if (norm <= 2) return 2 * pow;
  if (norm <= 5) return 5 * pow;
  return 10 * pow;
}
