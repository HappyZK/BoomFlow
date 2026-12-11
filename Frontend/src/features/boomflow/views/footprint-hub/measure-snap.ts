import type { CompiledFootprint, LayerGroupId, LayerVisibility, Point2 } from "./geometry";

export type SnapGroup = "center" | "padEdge" | "geom";

export type SnapKind =
  | "origin"
  | "pad-center"
  | "pad-corner"
  | "pad-edge-mid"
  | "hole-edge"
  | "arc-center"
  | "geom-end"
  | "geom-mid"
  | "perp"
  | "edge-proj"
  | "ortho";

export interface SnapFilter {
  center: boolean;
  padEdge: boolean;
  geom: boolean;
}

export const DEFAULT_SNAP_FILTER: SnapFilter = {
  center: true,
  padEdge: true,
  geom: true
};

export interface SnapPoint {
  x: number;
  y: number;
  kind: Exclude<SnapKind, "perp" | "edge-proj" | "ortho">;
  label: string;
  group: SnapGroup;
  priority: number;
}

export interface SnapSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  label: string;
  group: "padEdge" | "geom";
}

export interface SnapIndex {
  points: SnapPoint[];
  segments: SnapSegment[];
}

export interface SnapResult {
  x: number;
  y: number;
  kind: SnapKind;
  label: string;
  guideFrom?: Point2;
}

export interface MeasurementRecord {
  id: number;
  p1: Point2;
  p2: Point2;
  snap1Label: string;
  snap2Label: string;
  dx: number;
  dy: number;
  dist: number;
  colorIdx: number;
}

const MEASURE_COLORS_DARK = ["#fbbf24", "#22d3ee", "#f472b6", "#34d399", "#c084fc"] as const;
const MEASURE_COLORS_LIGHT = ["#b45309", "#0284c7", "#db2777", "#059669", "#7c3aed"] as const;

export function getMeasureColor(colorIdx: number, isDark: boolean): string {
  const palette = isDark ? MEASURE_COLORS_DARK : MEASURE_COLORS_LIGHT;
  return palette[((colorIdx % palette.length) + palette.length) % palette.length];
}

function layerShortName(group: LayerGroupId): string {
  switch (group) {
    case "silk":
      return "丝印";
    case "assembly":
      return "装配";
    case "placeBound":
      return "占位";
    case "dfaBound":
      return "DFA";
    case "keepout":
      return "禁布";
    case "etchTop":
      return "顶铜";
    case "etchBot":
      return "底铜";
    case "solderMask":
      return "阻焊";
    case "pasteMask":
      return "钢网";
    case "drill":
      return "钻孔";
    default:
      return "图形";
  }
}

function trimClosedPoly(pts: Point2[]): Point2[] {
  if (pts.length < 2) return pts;
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-4) {
    return pts.slice(0, -1);
  }
  return pts;
}

function findOrientedExtrema(pts: Point2[], rotDeg: number): Point2[] {
  if (pts.length === 0) return [];
  const rad = (rotDeg * Math.PI) / 180;
  const ux = Math.cos(rad);
  const uy = Math.sin(rad);
  const vx = -uy;
  const vy = ux;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let pMinU = pts[0];
  let pMaxU = pts[0];
  let pMinV = pts[0];
  let pMaxV = pts[0];
  for (const pt of pts) {
    const du = pt[0] * ux + pt[1] * uy;
    const dv = pt[0] * vx + pt[1] * vy;
    if (du < minU) {
      minU = du;
      pMinU = pt;
    }
    if (du > maxU) {
      maxU = du;
      pMaxU = pt;
    }
    if (dv < minV) {
      minV = dv;
      pMinV = pt;
    }
    if (dv > maxV) {
      maxV = dv;
      pMaxV = pt;
    }
  }
  return [pMinU, pMaxU, pMinV, pMaxV];
}

export function buildSnapIndex(
  footprint: CompiledFootprint | null,
  layerVis: LayerVisibility,
  flipX: boolean
): SnapIndex {
  if (!footprint) return { points: [], segments: [] };

  const ptMap = new Map<string, SnapPoint>();
  const segments: SnapSegment[] = [];

  const addPt = (
    x: number,
    y: number,
    kind: SnapPoint["kind"],
    label: string,
    group: SnapGroup,
    priority: number
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const key = `${group}:${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    const existing = ptMap.get(key);
    if (!existing) {
      ptMap.set(key, { x, y, kind, label, group, priority });
      return;
    }
    // If a pin center sits directly on (0,0), combine into a helpful label
    if (existing.kind === "origin" && kind === "pad-center") {
      ptMap.set(key, { x, y, kind: "pad-center", label: `${label} · 原点`, group, priority });
      return;
    }
    if (priority < existing.priority) {
      ptMap.set(key, { x, y, kind, label, group, priority });
    }
  };

  const addSeg = (ax: number, ay: number, bx: number, by: number, label: string, group: "padEdge" | "geom") => {
    if (Math.hypot(bx - ax, by - ay) < 1e-4) return;
    segments.push({
      ax,
      ay,
      bx,
      by,
      minX: Math.min(ax, bx),
      maxX: Math.max(ax, bx),
      minY: Math.min(ay, by),
      maxY: Math.max(ay, by),
      label,
      group
    });
  };

  const addSubsampledLoop = (pts: Point2[], targetSegs: number, label: string, group: "padEdge" | "geom") => {
    const n = pts.length;
    if (n < 3) return;
    const step = Math.max(1, Math.floor(n / targetSegs));
    const sampled: Point2[] = [];
    for (let i = 0; i < n; i += step) sampled.push(pts[i]);
    for (let i = 0; i < sampled.length; i++) {
      const a = sampled[i];
      const b = sampled[(i + 1) % sampled.length];
      addSeg(a[0], a[1], b[0], b[1], label, group);
    }
  };

  // 1. Footprint origin (0, 0)
  addPt(0, 0, "origin", "原点 (0,0)", "center", 1);

  // 2. Pins: centers, pad corners/edge-mids/segments, drill & slot holes
  for (const pin of footprint.pins) {
    const pinTag = pin.num ? `P${pin.num}` : "MECH";
    addPt(pin.x, pin.y, "pad-center", `${pinTag} 中心`, "center", 1);

    // Offset drill hole center if distinct from pad origin
    if (pin.hole && layerVis.drill && (Math.abs(pin.hole.ox) > 1e-3 || Math.abs(pin.hole.oy) > 1e-3)) {
      const rad = (pin.r * Math.PI) / 180;
      const hx = pin.x + pin.hole.ox * Math.cos(rad) - pin.hole.oy * Math.sin(rad);
      const hy = pin.y + pin.hole.ox * Math.sin(rad) + pin.hole.oy * Math.cos(rad);
      addPt(hx, hy, "pad-center", `${pinTag} 孔心`, "center", 1);
    }

    // Primary visible copper pad (falling back to mask when no copper)
    const primaryGid = flipX
      ? (layerVis.etchBot && pin.eb) ||
        (layerVis.etchTop && pin.et) ||
        (layerVis.solderMask && (pin.smb || pin.smt)) ||
        (layerVis.pasteMask && (pin.pmb || pin.pmt)) ||
        undefined
      : (layerVis.etchTop && pin.et) ||
        (layerVis.etchBot && pin.eb) ||
        (layerVis.solderMask && (pin.smt || pin.smb)) ||
        (layerVis.pasteMask && (pin.pmt || pin.pmb)) ||
        undefined;

    if (primaryGid) {
      const geom = footprint.geoms[primaryGid];
      if (geom) {
        for (const poly of geom.polys) {
          if (poly.length < 3) continue;
          const worldPts = trimClosedPoly(poly.map(([lx, ly]): Point2 => [pin.x + lx, pin.y + ly]));
          const n = worldPts.length;
          if (n < 3) continue;
          if (n <= 16) {
            for (let i = 0; i < n; i++) {
              const a = worldPts[i];
              const b = worldPts[(i + 1) % n];
              addPt(a[0], a[1], "pad-corner", `${pinTag} 焊盘角`, "padEdge", 2);
              if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) {
                addPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "pad-edge-mid", `${pinTag} 边中`, "padEdge", 2);
                addSeg(a[0], a[1], b[0], b[1], `${pinTag} 焊盘边`, "padEdge");
              }
            }
          } else {
            // Circular / oblong / rounded pad: oriented 4 extreme points + perimeter segments
            for (const ext of findOrientedExtrema(worldPts, pin.r)) {
              addPt(ext[0], ext[1], "pad-edge-mid", `${pinTag} 焊盘边`, "padEdge", 2);
            }
            addSubsampledLoop(worldPts, 20, `${pinTag} 焊盘边`, "padEdge");
          }
        }
      }
    }

    // Drill / slot hole geometry (already in world coordinates)
    if (layerVis.drill && pin.holePts && pin.holePts.length >= 3) {
      const hpts = trimClosedPoly(pin.holePts);
      const n = hpts.length;
      if (n >= 3 && n <= 8) {
        for (let i = 0; i < n; i++) {
          const a = hpts[i];
          const b = hpts[(i + 1) % n];
          addPt(a[0], a[1], "hole-edge", `${pinTag} 孔角`, "padEdge", 2);
          addPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "hole-edge", `${pinTag} 孔边`, "padEdge", 2);
          addSeg(a[0], a[1], b[0], b[1], `${pinTag} 孔边`, "padEdge");
        }
      } else if (n > 8) {
        for (const ext of findOrientedExtrema(hpts, pin.r)) {
          addPt(ext[0], ext[1], "hole-edge", `${pinTag} 孔边`, "padEdge", 2);
        }
        addSubsampledLoop(hpts, 16, `${pinTag} 孔边`, "padEdge");
      }
    }
  }

  // 3. Visible graphic paths (silkscreen, assembly, placeBound, keepout, etc.)
  for (const pa of footprint.paths) {
    if (!layerVis[pa.group]) continue;
    const gName = layerShortName(pa.group);
    for (const sg of pa.segs) {
      if (sg.type === "C" && sg.cx !== undefined && sg.cy !== undefined && sg.r !== undefined) {
        const { cx, cy, r } = sg;
        addPt(cx, cy, "arc-center", `${gName}圆心`, "geom", 1);
        if (r > 1e-4) {
          addPt(cx + r, cy, "geom-end", `${gName}圆边`, "geom", 2);
          addPt(cx - r, cy, "geom-end", `${gName}圆边`, "geom", 2);
          addPt(cx, cy + r, "geom-end", `${gName}圆边`, "geom", 2);
          addPt(cx, cy - r, "geom-end", `${gName}圆边`, "geom", 2);
          const steps = 20;
          for (let i = 0; i < steps; i++) {
            const a0 = (Math.PI * 2 * i) / steps;
            const a1 = (Math.PI * 2 * (i + 1)) / steps;
            addSeg(
              cx + r * Math.cos(a0),
              cy + r * Math.sin(a0),
              cx + r * Math.cos(a1),
              cy + r * Math.sin(a1),
              `${gName}圆边`,
              "geom"
            );
          }
        }
      } else if (sg.pts && sg.pts.length >= 2) {
        const pts = sg.pts;
        const first = pts[0];
        const last = pts[pts.length - 1];
        addPt(first[0], first[1], "geom-end", `${gName}端点`, "geom", 2);
        addPt(last[0], last[1], "geom-end", `${gName}端点`, "geom", 2);
        if (sg.type === "A") {
          const mid = pts[Math.floor(pts.length / 2)];
          addPt(mid[0], mid[1], "geom-mid", `${gName}弧中`, "geom", 3);
          const step = Math.max(1, Math.floor((pts.length - 1) / 12));
          for (let i = 0; i < pts.length - 1; i += step) {
            const j = Math.min(pts.length - 1, i + step);
            addSeg(pts[i][0], pts[i][1], pts[j][0], pts[j][1], `${gName}弧边`, "geom");
          }
        } else {
          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            if (i > 0) addPt(a[0], a[1], "geom-end", `${gName}顶点`, "geom", 2);
            if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) {
              addPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "geom-mid", `${gName}中点`, "geom", 3);
              addSeg(a[0], a[1], b[0], b[1], `${gName}边`, "geom");
            }
          }
        }
      }
    }
  }

  // 4. Visible graphic shapes (outer + voids)
  for (const sh of footprint.shapes) {
    if (!layerVis[sh.group] || sh.outer.length < 3) continue;
    const gName = layerShortName(sh.group);
    const loops: Point2[][] = [sh.outer, ...sh.voids.filter((v) => v.length >= 3)];
    for (const rawLoop of loops) {
      const loop = trimClosedPoly(rawLoop);
      const n = loop.length;
      if (n < 3) continue;
      if (n <= 24) {
        for (let i = 0; i < n; i++) {
          const a = loop[i];
          const b = loop[(i + 1) % n];
          addPt(a[0], a[1], "geom-end", `${gName}角点`, "geom", 2);
          if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-3) {
            addPt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, "geom-mid", `${gName}边中`, "geom", 3);
            addSeg(a[0], a[1], b[0], b[1], `${gName}边`, "geom");
          }
        }
      } else {
        for (const ext of findOrientedExtrema(loop, 0)) {
          addPt(ext[0], ext[1], "geom-end", `${gName}边`, "geom", 2);
        }
        addSubsampledLoop(loop, 20, `${gName}边`, "geom");
      }
    }
  }

  return {
    points: Array.from(ptMap.values()),
    segments
  };
}

export function findMeasureSnap(
  index: SnapIndex,
  filter: SnapFilter,
  sx: number,
  sy: number,
  wx: number,
  wy: number,
  scale: number,
  toScreen: (x: number, y: number) => Point2,
  anchorP1: Point2 | null,
  shiftKey: boolean
): SnapResult | null {
  const safeScale = Math.max(scale, 1e-6);
  const ptRadiusPx = 14;
  const ptTolWorld = (ptRadiusPx + 2) / safeScale;

  let bestPt: SnapPoint | null = null;
  let bestPtScore = Infinity;
  let bestPtDist = Infinity;

  for (const pt of index.points) {
    if (!filter[pt.group]) continue;
    if (Math.abs(pt.x - wx) > ptTolWorld || Math.abs(pt.y - wy) > ptTolWorld) continue;
    const [psx, psy] = toScreen(pt.x, pt.y);
    const d = Math.hypot(psx - sx, psy - sy);
    if (d > ptRadiusPx) continue;
    const score = d + (pt.priority - 1) * 3.0;
    if (score < bestPtScore) {
      bestPtScore = score;
      bestPtDist = d;
      bestPt = pt;
    }
  }

  let bestPerp: { x: number; y: number; dist: number; label: string } | null = null;
  let bestEdge: { x: number; y: number; dist: number; label: string } | null = null;

  if (!bestPt || bestPtDist > 9) {
    const segTolWorld = 17 / safeScale;
    for (const seg of index.segments) {
      if (!filter[seg.group]) continue;
      if (
        wx < seg.minX - segTolWorld ||
        wx > seg.maxX + segTolWorld ||
        wy < seg.minY - segTolWorld ||
        wy > seg.maxY + segTolWorld
      ) {
        continue;
      }
      const vx = seg.bx - seg.ax;
      const vy = seg.by - seg.ay;
      const len2 = vx * vx + vy * vy;
      if (len2 < 1e-10) continue;

      const t = Math.max(0, Math.min(1, ((wx - seg.ax) * vx + (wy - seg.ay) * vy) / len2));
      const qx = seg.ax + t * vx;
      const qy = seg.ay + t * vy;
      const [qsx, qsy] = toScreen(qx, qy);
      const dq = Math.hypot(qsx - sx, qsy - sy);
      if (dq <= 10 && (!bestEdge || dq < bestEdge.dist)) {
        bestEdge = { x: qx, y: qy, dist: dq, label: seg.label };
      }

      if (anchorP1) {
        const tPerp = ((anchorP1[0] - seg.ax) * vx + (anchorP1[1] - seg.ay) * vy) / len2;
        if (tPerp >= -1e-3 && tPerp <= 1 + 1e-3) {
          const tp = Math.max(0, Math.min(1, tPerp));
          const fx = seg.ax + tp * vx;
          const fy = seg.ay + tp * vy;
          if (Math.hypot(fx - anchorP1[0], fy - anchorP1[1]) > 1e-4) {
            const [fsx, fsy] = toScreen(fx, fy);
            const df = Math.hypot(fsx - sx, fsy - sy);
            if (df <= 14 && (!bestPerp || df < bestPerp.dist)) {
              bestPerp = { x: fx, y: fy, dist: df, label: `${seg.label} 垂足` };
            }
          }
        }
      }
    }
  }

  let chosen: SnapResult | null = null;
  if (bestPt && bestPtDist <= 9) {
    chosen = { x: bestPt.x, y: bestPt.y, kind: bestPt.kind, label: bestPt.label };
  } else if (bestPerp) {
    chosen = { x: bestPerp.x, y: bestPerp.y, kind: "perp", label: bestPerp.label };
  } else if (bestPt) {
    chosen = { x: bestPt.x, y: bestPt.y, kind: bestPt.kind, label: bestPt.label };
  } else if (bestEdge) {
    chosen = { x: bestEdge.x, y: bestEdge.y, kind: "edge-proj", label: bestEdge.label };
  }

  if (shiftKey && anchorP1) {
    const tx = chosen ? chosen.x : wx;
    const ty = chosen ? chosen.y : wy;
    if (Math.abs(tx - anchorP1[0]) >= Math.abs(ty - anchorP1[1])) {
      return {
        x: tx,
        y: anchorP1[1],
        kind: "ortho",
        label: chosen ? `正交H · ${chosen.label}` : "正交水平",
        guideFrom: chosen ? [chosen.x, chosen.y] : undefined
      };
    }
    return {
      x: anchorP1[0],
      y: ty,
      kind: "ortho",
      label: chosen ? `正交V · ${chosen.label}` : "正交垂直",
      guideFrom: chosen ? [chosen.x, chosen.y] : undefined
    };
  }

  return chosen;
}

export function drawSnapMarker(
  ctx: CanvasRenderingContext2D,
  snap: SnapResult,
  toScreen: (x: number, y: number) => Point2,
  color: string,
  bgColor: string,
  canvasW: number,
  canvasH: number
): void {
  const [sx, sy] = toScreen(snap.x, snap.y);
  ctx.save();

  // Optional dotted projection guide when Shift-ortho projects onto another snap point
  if (snap.guideFrom) {
    const [gx, gy] = toScreen(snap.guideFrom[0], snap.guideFrom[1]);
    if (Math.hypot(gx - sx, gy - sy) > 2) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(gx, gy, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.8;

  switch (snap.kind) {
    case "origin": {
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.moveTo(sx - 9, sy);
      ctx.lineTo(sx + 9, sy);
      ctx.moveTo(sx, sy - 9);
      ctx.lineTo(sx, sy + 9);
      ctx.stroke();
      break;
    }
    case "pad-center": {
      ctx.beginPath();
      ctx.moveTo(sx, sy - 7.5);
      ctx.lineTo(sx + 7.5, sy);
      ctx.lineTo(sx, sy + 7.5);
      ctx.lineTo(sx - 7.5, sy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "pad-corner":
    case "geom-end": {
      ctx.strokeRect(sx - 5.2, sy - 5.2, 10.4, 10.4);
      ctx.beginPath();
      ctx.arc(sx, sy, 1.6, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "pad-edge-mid":
    case "geom-mid": {
      ctx.beginPath();
      ctx.moveTo(sx, sy - 6.8);
      ctx.lineTo(sx + 6.4, sy + 5);
      ctx.lineTo(sx - 6.4, sy + 5);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "hole-edge":
    case "arc-center": {
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.stroke();
      if (snap.kind === "arc-center") {
        ctx.beginPath();
        ctx.moveTo(sx - 3.5, sy);
        ctx.lineTo(sx + 3.5, sy);
        ctx.moveTo(sx, sy - 3.5);
        ctx.lineTo(sx, sy + 3.5);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case "perp": {
      // Right-angle perpendicular symbol ⊥
      ctx.beginPath();
      ctx.moveTo(sx - 7, sy + 5.5);
      ctx.lineTo(sx + 7, sy + 5.5);
      ctx.moveTo(sx, sy + 5.5);
      ctx.lineTo(sx, sy - 7);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(sx, sy + 1);
      ctx.lineTo(sx + 4.5, sy + 1);
      ctx.lineTo(sx + 4.5, sy + 5.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case "edge-proj": {
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy - 5);
      ctx.lineTo(sx + 5, sy + 5);
      ctx.moveTo(sx + 5, sy - 5);
      ctx.lineTo(sx - 5, sy + 5);
      ctx.stroke();
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case "ortho": {
      ctx.beginPath();
      ctx.moveTo(sx - 8, sy);
      ctx.lineTo(sx + 8, sy);
      ctx.moveTo(sx, sy - 8);
      ctx.lineTo(sx, sy + 8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  // Compact snap tag pill near cursor, clamped inside canvas viewport
  ctx.font = "600 10px ui-monospace, SFMono-Regular, Consolas, monospace";
  const padX = 5;
  const h = 16;
  const tw = ctx.measureText(snap.label).width;
  const bw = tw + padX * 2;
  let bx = sx + 12;
  let by = sy - 24;
  if (bx + bw > canvasW - 6) bx = sx - bw - 12;
  if (bx < 6) bx = 6;
  if (by < 6) by = sy + 12;
  if (by + h > canvasH - 6) by = canvasH - h - 6;

  ctx.fillStyle = bgColor;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, h, 3);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(snap.label, bx + padX, by + h / 2);

  ctx.restore();
}
