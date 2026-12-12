import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";

import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { SHADCN_CONTROL_RADIUS, SHADCN_PANEL_RADIUS } from "@/features/boomflow/constants";
import { cn } from "@/lib/utils";

import {
  fmtIbomDim,
  type BatchedTrackLayer,
  type CompiledDrawing,
  type CompiledIbomBoard,
  type CompiledInnerLayer,
  type CompiledPad,
  type CompiledZone,
  type IbomSide,
  type IbomTrack
} from "../ibom/ibom-model";
import type {
  ComponentDiffItem,
  DiffLayerId,
  NetDiffItem,
  PcbDiffResult,
  PcbDiffViewMode
} from "./pcb-diff-engine";

export interface PcbDiffCanvasHandle {
  fitView: () => void;
  zoomBy: (factor: number) => void;
  focusBbox: (bb: [number, number, number, number]) => void;
}

interface PcbDiffCanvasProps {
  boardA: CompiledIbomBoard | null;
  boardB: CompiledIbomBoard | null;
  diff: PcbDiffResult | null;
  activeLayer: DiffLayerId;
  viewMode: PcbDiffViewMode;
  showUnchanged: boolean;
  showMoveVectors: boolean;
  mirrorBack: boolean;
  rotationDeg: number;
  unit: "mm" | "mil";
  isDark: boolean;
  blinkPlaying: boolean;
  blinkIntervalMs: number;
  blinkForceSide: "A" | "B" | null;
  selectedRef: string | null;
  selectedNet: string | null;
  loadingLabel: string | null;
  onSelectRef?: (ref: string | null) => void;
}

interface CameraState {
  cx: number;
  cy: number;
  scale: number;
}

const DEG2RAD = Math.PI / 180;

// Reusable offscreen compositing buffers (module-scoped to avoid per-frame allocations)
let bufA: HTMLCanvasElement | null = null;
let bufB: HTMLCanvasElement | null = null;
let bufTmp: HTMLCanvasElement | null = null;
let bufSmCopper: HTMLCanvasElement | null = null;
let bufSmMask: HTMLCanvasElement | null = null;

function ensureBuffers(w: number, h: number) {
  if (typeof document === "undefined" || w <= 0 || h <= 0) return null;
  const resize = (el: HTMLCanvasElement | null): HTMLCanvasElement => {
    const c = el ?? document.createElement("canvas");
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  };
  bufA = resize(bufA);
  bufB = resize(bufB);
  bufTmp = resize(bufTmp);
  bufSmCopper = resize(bufSmCopper);
  bufSmMask = resize(bufSmMask);
  const ctxA = bufA.getContext("2d");
  const ctxB = bufB.getContext("2d");
  const ctxTmp = bufTmp.getContext("2d");
  const ctxSmC = bufSmCopper.getContext("2d");
  const ctxSmM = bufSmMask.getContext("2d");
  if (!ctxA || !ctxB || !ctxTmp || !ctxSmC || !ctxSmM) return null;
  return { bufA, bufB, bufTmp, bufSmCopper, bufSmMask, ctxA, ctxB, ctxTmp, ctxSmC, ctxSmM };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawDrawing(
  ctx: CanvasRenderingContext2D,
  d: CompiledDrawing,
  color: string,
  minW: number
) {
  if (d.path2d) {
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (d.filled) {
      ctx.fill(d.path2d, d.fillrule === "nonzero" ? "nonzero" : "evenodd");
    } else {
      ctx.lineWidth = Math.max(minW, d.thickness ?? d.width ?? 0.12);
      ctx.stroke(d.path2d);
    }
    return;
  }
  if (d.text && d.pos) {
    const h = Math.max(0.25, d.height || 0.9);
    ctx.save();
    ctx.translate(d.pos[0], d.pos[1]);
    ctx.rotate(-(d.angle || 0) * DEG2RAD);
    if (d.attr?.includes("mirrored")) ctx.scale(-1, 1);
    ctx.fillStyle = color;
    ctx.font = `600 ${h.toFixed(3)}px ui-monospace, SFMono-Regular, Consolas, monospace`;
    const jx = d.justify?.[0] ?? 0;
    ctx.textAlign = jx < 0 ? "left" : jx > 0 ? "right" : "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(d.text, 0, 0);
    ctx.restore();
    return;
  }
  const lw = Math.max(minW, d.width || 0.12);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (d.type === "segment" && d.start && d.end) {
    ctx.beginPath();
    ctx.moveTo(d.start[0], d.start[1]);
    ctx.lineTo(d.end[0], d.end[1]);
    ctx.stroke();
  } else if (d.type === "circle" && d.start && d.radius) {
    ctx.beginPath();
    ctx.arc(d.start[0], d.start[1], d.radius, 0, Math.PI * 2);
    if (d.filled) ctx.fill();
    else ctx.stroke();
  } else if (d.type === "arc" && d.start && d.radius) {
    ctx.beginPath();
    ctx.arc(
      d.start[0],
      d.start[1],
      d.radius,
      (d.startangle ?? 0) * DEG2RAD,
      (d.endangle ?? 360) * DEG2RAD,
      false
    );
    ctx.stroke();
  } else if (d.type === "rect" && d.start && d.end) {
    const x = Math.min(d.start[0], d.end[0]);
    const y = Math.min(d.start[1], d.end[1]);
    const w = Math.abs(d.end[0] - d.start[0]);
    const h = Math.abs(d.end[1] - d.start[1]);
    if (d.filled) ctx.fillRect(x, y, w, h);
    else ctx.strokeRect(x, y, w, h);
  }
}

function drawZones(ctx: CanvasRenderingContext2D, zones: CompiledZone[], color: string) {
  ctx.fillStyle = color;
  for (const z of zones) {
    if (z.path2d) {
      ctx.fill(z.path2d, z.fillrule === "nonzero" ? "nonzero" : "evenodd");
    } else if (z.polygons && z.polygons.length > 0) {
      ctx.beginPath();
      for (const poly of z.polygons) {
        if (poly.length < 2) continue;
        ctx.moveTo(poly[0][0], poly[0][1]);
        for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]);
        ctx.closePath();
      }
      ctx.fill(z.fillrule === "nonzero" ? "nonzero" : "evenodd");
    }
  }
}

function drawBatchedTracks(
  ctx: CanvasRenderingContext2D,
  batched: BatchedTrackLayer,
  color: string,
  drillColor: string | null,
  minW: number
) {
  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const b of batched.widthBuckets) {
    ctx.lineWidth = Math.max(minW, b.width);
    ctx.stroke(b.path);
  }
  if (batched.allViaPads) {
    ctx.fillStyle = color;
    ctx.fill(batched.allViaPads);
  }
  if (batched.viaDrills && drillColor) {
    if (drillColor === "ERASE") {
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "#000000";
      ctx.fill(batched.viaDrills);
      ctx.restore();
    } else {
      ctx.fillStyle = drillColor;
      ctx.fill(batched.viaDrills);
    }
  }
}

function drawSingleTrack(
  ctx: CanvasRenderingContext2D,
  t: IbomTrack,
  color: string,
  minW: number
) {
  const lw = Math.max(minW, t.width || 0.15);
  if (t.center && t.radius) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(
      t.center[0],
      t.center[1],
      t.radius,
      (t.startangle ?? 0) * DEG2RAD,
      (t.endangle ?? 360) * DEG2RAD,
      false
    );
    ctx.stroke();
    return;
  }
  if (!t.start || !t.end) return;
  if (Math.hypot(t.start[0] - t.end[0], t.start[1] - t.end[1]) < 1e-4) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(t.start[0], t.start[1], Math.max(minW, lw * 0.5), 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(t.start[0], t.start[1]);
  ctx.lineTo(t.end[0], t.end[1]);
  ctx.stroke();
}

function drawPadShape(ctx: CanvasRenderingContext2D, pad: CompiledPad) {
  if (pad.path2d) {
    ctx.fill(pad.path2d, "evenodd");
    return;
  }
  const [w, h] = pad.size;
  const shape = (pad.shape || "rect").toLowerCase();
  if (shape === "circle") {
    const r = Math.max(w, h) * 0.5;
    if (r > 0.001) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  if (shape === "oval" || shape === "roundrect") {
    const r = shape === "oval" ? Math.min(w, h) * 0.5 : (pad.radius ?? Math.min(w, h) * 0.25);
    drawRoundedRectPath(ctx, -w / 2, -h / 2, w, h, r);
    ctx.fill();
    return;
  }
  if (w > 0.001 && h > 0.001) {
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
}

function drawPadsForSide(
  ctx: CanvasRenderingContext2D,
  board: CompiledIbomBoard,
  side: IbomSide | "TH_ONLY",
  padColor: string,
  drillColor: string | null
) {
  for (const fp of board.footprints) {
    for (const p of fp.pads) {
      if (side === "TH_ONLY") {
        if (p.type !== "th" && !p.drillsize) continue;
      } else if (!p.layers.includes(side)) {
        continue;
      }
      ctx.save();
      ctx.translate(p.pos[0], p.pos[1]);
      ctx.rotate(-(p.angle || 0) * DEG2RAD);
      ctx.fillStyle = padColor;
      drawPadShape(ctx, p);
      if (p.drillsize && (p.drillsize[0] > 0.001 || p.drillsize[1] > 0.001) && drillColor) {
        const ox = p.offset?.[0] ?? 0;
        const oy = p.offset?.[1] ?? 0;
        const [dw, dh] = p.drillsize;
        if (drillColor === "ERASE") {
          ctx.globalCompositeOperation = "destination-out";
          ctx.fillStyle = "#000000";
        } else {
          ctx.fillStyle = drillColor;
        }
        if (p.drillshape === "oblong" && dw > 0.001 && dh > 0.001) {
          drawRoundedRectPath(ctx, ox - dw / 2, oy - dh / 2, dw, dh, Math.min(dw, dh) / 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(ox, oy, Math.max(dw, dh) * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
}

function findInnerLayer(board: CompiledIbomBoard, name: string): CompiledInnerLayer | null {
  const up = name.toUpperCase();
  for (const ly of board.innerLayers) {
    if (ly.name.toUpperCase() === up) return ly;
  }
  return null;
}

function isLayerFlippedBack(activeLayer: DiffLayerId, mirrorBack: boolean): boolean {
  if (!mirrorBack) return false;
  return (
    activeLayer === "BOTTOM_ALL" ||
    activeLayer === "ETCH_BOTTOM" ||
    activeLayer === "PADS_B" ||
    activeLayer === "SILK_B" ||
    activeLayer === "SM_B" ||
    activeLayer === "FAB_B"
  );
}

/**
 * Draws a single monochrome silhouette of a layer sub-channel (for exact XOR overlay diff).
 */
function drawLayerMask(
  ctx: CanvasRenderingContext2D,
  board: CompiledIbomBoard,
  channel: DiffLayerId,
  minW: number
) {
  const SOLID = "#ffffff";
  if (channel === "ETCH_TOP") {
    drawZones(ctx, board.zones.F, SOLID);
    drawBatchedTracks(ctx, board.batchedTracks.F, SOLID, "ERASE", minW);
    return;
  }
  if (channel === "ETCH_BOTTOM") {
    drawZones(ctx, board.zones.B, SOLID);
    drawBatchedTracks(ctx, board.batchedTracks.B, SOLID, "ERASE", minW);
    return;
  }
  if (channel.startsWith("INNER:")) {
    const inner = findInnerLayer(board, channel.slice(6));
    if (!inner) return;
    drawZones(ctx, inner.zones, SOLID);
    drawBatchedTracks(ctx, inner.batchedTracks, SOLID, "ERASE", minW);
    drawPadsForSide(ctx, board, "TH_ONLY", SOLID, "ERASE");
    return;
  }
  if (channel === "PADS_F") {
    drawPadsForSide(ctx, board, "F", SOLID, "ERASE");
    return;
  }
  if (channel === "PADS_B") {
    drawPadsForSide(ctx, board, "B", SOLID, "ERASE");
    return;
  }
  if (channel === "SILK_F") {
    for (const d of board.drawings.silkscreen.F) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "SILK_B") {
    for (const d of board.drawings.silkscreen.B) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "SM_F") {
    for (const d of board.drawings.soldermask.F) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "SM_B") {
    for (const d of board.drawings.soldermask.B) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "FAB_F") {
    for (const d of board.drawings.fabrication.F) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "FAB_B") {
    for (const d of board.drawings.fabrication.B) drawDrawing(ctx, d, SOLID, minW);
    return;
  }
  if (channel === "OUTLINE") {
    for (const e of board.edges) drawDrawing(ctx, e, SOLID, Math.max(minW * 1.5, 0.14));
  }
}

/**
 * Renders a full-color realistic single board layer (used in Swipe, Blink, and Side-by-Side modes).
 */
function drawRealisticBoardLayer(
  ctx: CanvasRenderingContext2D,
  board: CompiledIbomBoard,
  activeLayer: DiffLayerId,
  minW: number,
  isDark: boolean,
  dpr: number,
  pxW: number,
  pxH: number,
  applyWorld: (target: CanvasRenderingContext2D) => void,
  smScratch: {
    bufSmCopper: HTMLCanvasElement;
    bufSmMask: HTMLCanvasElement;
    ctxSmC: CanvasRenderingContext2D;
    ctxSmM: CanvasRenderingContext2D;
  } | null
) {
  const drillColor = isDark ? "#07110b" : "#f4f4f5";
  const edgeColor = isDark ? "#d8a848" : "#b45309";

  // Substrate silhouette
  ctx.save();
  ctx.fillStyle =
    activeLayer === "TOP_ALL" || activeLayer === "BOTTOM_ALL"
      ? "#0b331d"
      : isDark
        ? "#11161f"
        : "#ffffff";
  if (board.boardOutlinePath) {
    ctx.fill(board.boardOutlinePath, "evenodd");
  } else {
    ctx.fillRect(
      board.bbox.minx,
      board.bbox.miny,
      board.bbox.maxx - board.bbox.minx,
      board.bbox.maxy - board.bbox.miny
    );
  }
  ctx.restore();

  if (activeLayer === "TOP_ALL" || activeLayer === "BOTTOM_ALL") {
    const side: IbomSide = activeLayer === "TOP_ALL" ? "F" : "B";
    drawZones(ctx, board.zones[side], "rgba(28, 114, 62, 0.72)");
    drawBatchedTracks(ctx, board.batchedTracks[side], "rgba(48, 168, 96, 0.74)", "#07110b", minW);

    // Solder mask exposed copper compositing
    const smDrawings = board.drawings.soldermask[side];
    if (smDrawings.length > 0 && smScratch) {
      for (const d of smDrawings) drawDrawing(ctx, d, "rgba(138, 118, 66, 0.36)", minW);
      const { bufSmCopper: cCan, bufSmMask: mCan, ctxSmC, ctxSmM } = smScratch;
      ctxSmM.save();
      ctxSmM.setTransform(1, 0, 0, 1, 0, 0);
      ctxSmM.globalCompositeOperation = "source-over";
      ctxSmM.clearRect(0, 0, pxW, pxH);
      applyWorld(ctxSmM);
      for (const d of smDrawings) drawDrawing(ctxSmM, d, "#ffffff", minW);
      ctxSmM.restore();

      ctxSmC.save();
      ctxSmC.setTransform(1, 0, 0, 1, 0, 0);
      ctxSmC.globalCompositeOperation = "source-over";
      ctxSmC.clearRect(0, 0, pxW, pxH);
      applyWorld(ctxSmC);
      drawZones(ctxSmC, board.zones[side], "#b97631");
      drawBatchedTracks(ctxSmC, board.batchedTracks[side], "#b97631", "#07110b", minW);
      ctxSmC.setTransform(1, 0, 0, 1, 0, 0);
      ctxSmC.globalCompositeOperation = "destination-in";
      ctxSmC.drawImage(mCan, 0, 0);
      ctxSmC.restore();

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(cCan, 0, 0);
      ctx.restore();
    }

    for (const d of board.drawings.silkscreen[side]) drawDrawing(ctx, d, "#f8fafc", minW);
    drawPadsForSide(ctx, board, side, "#d4a63e", "#07110b");
    for (const e of board.edges) drawDrawing(ctx, e, "#d8a848", Math.max(minW * 1.4, 0.12));
    return;
  }

  if (activeLayer === "ETCH_TOP") {
    drawZones(ctx, board.zones.F, isDark ? "rgba(239, 68, 68, 0.28)" : "rgba(220, 38, 38, 0.22)");
    drawBatchedTracks(ctx, board.batchedTracks.F, isDark ? "#f87171" : "#dc2626", drillColor, minW);
    drawPadsForSide(ctx, board, "F", isDark ? "#fca5a5" : "#b91c1c", drillColor);
  } else if (activeLayer === "ETCH_BOTTOM") {
    drawZones(ctx, board.zones.B, isDark ? "rgba(56, 189, 248, 0.28)" : "rgba(2, 132, 199, 0.22)");
    drawBatchedTracks(ctx, board.batchedTracks.B, isDark ? "#38bdf8" : "#0284c7", drillColor, minW);
    drawPadsForSide(ctx, board, "B", isDark ? "#7dd3fc" : "#0369a1", drillColor);
  } else if (activeLayer.startsWith("INNER:")) {
    const inner = findInnerLayer(board, activeLayer.slice(6));
    if (inner) {
      const zoneCol =
        inner.kind === "PLANE"
          ? isDark
            ? "rgba(245, 158, 11, 0.30)"
            : "rgba(217, 119, 6, 0.24)"
          : isDark
            ? "rgba(168, 85, 247, 0.30)"
            : "rgba(147, 51, 234, 0.22)";
      const trkCol =
        inner.kind === "PLANE"
          ? isDark
            ? "#fbbf24"
            : "#d97706"
          : isDark
            ? "#c084fc"
            : "#7e22ce";
      drawZones(ctx, inner.zones, zoneCol);
      drawBatchedTracks(ctx, inner.batchedTracks, trkCol, drillColor, minW);
      drawPadsForSide(ctx, board, "TH_ONLY", trkCol, drillColor);
    }
  } else if (activeLayer === "PADS_F" || activeLayer === "PADS_B") {
    const side: IbomSide = activeLayer === "PADS_F" ? "F" : "B";
    drawPadsForSide(ctx, board, side, isDark ? "#eab308" : "#ca8a04", drillColor);
  } else if (activeLayer === "SILK_F" || activeLayer === "SILK_B") {
    const side: IbomSide = activeLayer === "SILK_F" ? "F" : "B";
    for (const d of board.drawings.silkscreen[side]) {
      drawDrawing(ctx, d, isDark ? "#f8fafc" : "#0f172a", minW);
    }
  } else if (activeLayer === "SM_F" || activeLayer === "SM_B") {
    const side: IbomSide = activeLayer === "SM_F" ? "F" : "B";
    for (const d of board.drawings.soldermask[side]) {
      drawDrawing(ctx, d, isDark ? "rgba(234, 179, 8, 0.72)" : "rgba(180, 83, 9, 0.65)", minW);
    }
  } else if (activeLayer === "FAB_F" || activeLayer === "FAB_B") {
    const side: IbomSide = activeLayer === "FAB_F" ? "F" : "B";
    for (const d of board.drawings.fabrication[side]) {
      drawDrawing(ctx, d, isDark ? "#5eead4" : "#0f766e", minW);
    }
  }

  // Always show crisp board outline for spatial reference
  for (const e of board.edges) {
    drawDrawing(
      ctx,
      e,
      activeLayer === "OUTLINE" ? (isDark ? "#fbbf24" : "#b45309") : edgeColor,
      Math.max(minW * (activeLayer === "OUTLINE" ? 2.0 : 1.2), 0.12)
    );
  }
  void dpr;
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cam: CameraState,
  unit: "mm" | "mil",
  isDark: boolean
) {
  const unitMm = unit === "mil" ? 0.0254 : 1;
  const rawStep = 48 / (cam.scale * unitMm);
  const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
  const norm = rawStep / mag;
  const nice = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const stepMm = nice * mag * unitMm;
  const stepPx = stepMm * cam.scale;
  if (stepPx < 14 || !Number.isFinite(stepPx)) return;

  const lMinX = cam.cx - w / (2 * cam.scale);
  const lMaxX = cam.cx + w / (2 * cam.scale);
  const lMinY = cam.cy - h / (2 * cam.scale);
  const lMaxY = cam.cy + h / (2 * cam.scale);

  ctx.strokeStyle = isDark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.055)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = Math.floor(lMinX / stepMm) * stepMm; x <= lMaxX; x += stepMm) {
    const sx = Math.round(w / 2 + (x - cam.cx) * cam.scale) + 0.5;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
  }
  for (let y = Math.floor(lMinY / stepMm) * stepMm; y <= lMaxY; y += stepMm) {
    const sy = Math.round(h / 2 + (y - cam.cy) * cam.scale) + 0.5;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
  }
  ctx.stroke();
}

function drawDiffAnnotations(
  ctx: CanvasRenderingContext2D,
  viewW: number,
  viewH: number,
  boardA: CompiledIbomBoard,
  boardB: CompiledIbomBoard,
  diff: PcbDiffResult,
  activeLayer: DiffLayerId,
  selectedComp: ComponentDiffItem | null,
  selectedNet: NetDiffItem | null,
  showMoveVectors: boolean,
  worldToScreen: (wx: number, wy: number) => [number, number],
  minW: number,
  applyWorldA: (target: CanvasRenderingContext2D) => void,
  applyWorldB: (target: CanvasRenderingContext2D) => void
) {
  const [ox, oy] = diff.offsetB;

  // Highlight selected net tracks on active layer
  if (selectedNet) {
    const drawNetForBoard = (
      board: CompiledIbomBoard,
      color: string,
      applyW: (target: CanvasRenderingContext2D) => void
    ) => {
      ctx.save();
      applyW(ctx);
      let trks: IbomTrack[] | undefined;
      if (activeLayer === "TOP_ALL" || activeLayer === "ETCH_TOP") {
        trks = board.batchedTracks.F.byNet.get(selectedNet.name);
      } else if (activeLayer === "BOTTOM_ALL" || activeLayer === "ETCH_BOTTOM") {
        trks = board.batchedTracks.B.byNet.get(selectedNet.name);
      } else if (activeLayer.startsWith("INNER:")) {
        const inner = findInnerLayer(board, activeLayer.slice(6));
        trks = inner?.batchedTracks.byNet.get(selectedNet.name);
      }
      if (trks) {
        for (const t of trks) drawSingleTrack(ctx, t, color, minW * 1.6);
      }
      // Also highlight pads of this net
      const side: IbomSide | null =
        activeLayer === "BOTTOM_ALL" || activeLayer === "ETCH_BOTTOM" || activeLayer === "PADS_B"
          ? "B"
          : activeLayer === "TOP_ALL" || activeLayer === "ETCH_TOP" || activeLayer === "PADS_F"
            ? "F"
            : null;
      const info = board.netMap.get(selectedNet.name);
      if (info) {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(minW * 2.2, 0.18);
        for (const p of info.pins) {
          if (side && p.layer !== side) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, Math.max(minW * 5, 0.45), 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();
    };
    drawNetForBoard(boardA, "rgba(239, 68, 68, 0.92)", applyWorldA);
    drawNetForBoard(boardB, "rgba(34, 197, 94, 0.92)", applyWorldB);
  }

  // Optional board-wide move vectors for moved components
  if (showMoveVectors) {
    ctx.save();
    for (const c of diff.components) {
      if (c.status !== "modified" || c.distMm <= 0.05 || !c.posA || !c.posB) continue;
      const isSel = selectedComp?.ref === c.ref;
      const [sx1, sy1] = worldToScreen(c.posA[0], c.posA[1]);
      const [sx2, sy2] = worldToScreen(c.posB[0], c.posB[1]);
      if (Math.hypot(sx2 - sx1, sy2 - sy1) < 3 && !isSel) continue;
      ctx.strokeStyle = isSel ? "#f59e0b" : "rgba(245, 158, 11, 0.72)";
      ctx.lineWidth = isSel ? 2.2 : 1.3;
      ctx.beginPath();
      ctx.moveTo(sx1, sy1);
      ctx.lineTo(sx2, sy2);
      ctx.stroke();
      const ang = Math.atan2(sy2 - sy1, sx2 - sx1);
      const hl = isSel ? 8 : 5;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.moveTo(sx2, sy2);
      ctx.lineTo(sx2 - hl * Math.cos(ang - 0.45), sy2 - hl * Math.sin(ang - 0.45));
      ctx.lineTo(sx2 - hl * Math.cos(ang + 0.45), sy2 - hl * Math.sin(ang + 0.45));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Spotlight bounding boxes + upright badge for selected component diff
  if (selectedComp) {
    const drawFpBox = (
      fp: ComponentDiffItem["fpA"],
      shiftX: number,
      shiftY: number,
      stroke: string,
      fill: string,
      dashed: boolean
    ) => {
      if (!fp) return;
      ctx.save();
      applyWorldA(ctx);
      ctx.translate(fp.bbox.pos[0] + shiftX, fp.bbox.pos[1] + shiftY);
      ctx.rotate(-(fp.bbox.angle || 0) * DEG2RAD);
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = Math.max(minW * 2.4, 0.16);
      if (dashed) ctx.setLineDash([minW * 4, minW * 2.5]);
      ctx.fillRect(fp.bbox.relpos[0], fp.bbox.relpos[1], fp.bbox.size[0], fp.bbox.size[1]);
      ctx.strokeRect(fp.bbox.relpos[0], fp.bbox.relpos[1], fp.bbox.size[0], fp.bbox.size[1]);
      ctx.restore();
    };

    drawFpBox(selectedComp.fpA, 0, 0, "#ef4444", "rgba(239, 68, 68, 0.18)", true);
    drawFpBox(selectedComp.fpB, ox, oy, "#22c55e", "rgba(34, 197, 94, 0.18)", false);

    // Upright callout badge
    const cx = (selectedComp.focusBb[0] + selectedComp.focusBb[2]) * 0.5;
    const cy = (selectedComp.focusBb[1] + selectedComp.focusBb[3]) * 0.5;
    const [sx, sy] = worldToScreen(cx, cy);
    if (sx >= -40 && sy >= -30 && sx <= viewW + 40 && sy <= viewH + 30) {
      const tag =
        selectedComp.status === "added"
          ? `+ ${selectedComp.ref}`
          : selectedComp.status === "removed"
            ? `- ${selectedComp.ref}`
            : selectedComp.distMm > 0.025
              ? `${selectedComp.ref} Δ${selectedComp.distMm.toFixed(2)}mm`
              : `~ ${selectedComp.ref}`;
      ctx.save();
      ctx.font = "700 11px ui-monospace, SFMono-Regular, Consolas, monospace";
      const tw = ctx.measureText(tag).width;
      const bw = tw + 12;
      const bh = 20;
      const bx = Math.max(6, Math.min(viewW - bw - 6, sx - bw / 2));
      const by = Math.max(36, sy - bh - 12);
      const borderCol =
        selectedComp.status === "added"
          ? "#22c55e"
          : selectedComp.status === "removed"
            ? "#ef4444"
            : "#f59e0b";
      drawRoundedRectPath(ctx, bx, by, bw, bh, 5);
      ctx.fillStyle = "rgba(9, 9, 11, 0.92)";
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = "#fafafa";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.restore();
    }
  }
}

export const PcbDiffCanvas = memo(
  forwardRef<PcbDiffCanvasHandle, PcbDiffCanvasProps>(function PcbDiffCanvas(
    {
      boardA,
      boardB,
      diff,
      activeLayer,
      viewMode,
      showUnchanged,
      showMoveVectors,
      mirrorBack,
      rotationDeg,
      unit,
      isDark,
      blinkPlaying,
      blinkIntervalMs,
      blinkForceSide,
      selectedRef,
      selectedNet,
      loadingLabel,
      onSelectRef
    },
    ref
  ) {
    const mainHostRef = useRef<HTMLDivElement | null>(null);
    const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const sideHostARef = useRef<HTMLDivElement | null>(null);
    const sideCanvasARef = useRef<HTMLCanvasElement | null>(null);
    const sideHostBRef = useRef<HTMLDivElement | null>(null);
    const sideCanvasBRef = useRef<HTMLCanvasElement | null>(null);

    const camRef = useRef<CameraState>({ cx: 0, cy: 0, scale: 8 });
    const sizeRef = useRef<{ w: number; h: number }>({ w: 600, h: 420 });
    const swipeRatioRef = useRef(0.5);
    const [swipeRatioUi, setSwipeRatioUi] = useState(0.5);
    const [blinkShowB, setBlinkShowB] = useState(false);
    const [zoomPct, setZoomPct] = useState(100);
    const [cursorWorld, setCursorWorld] = useState<[number, number] | null>(null);
    const cursorWorldRef = useRef<[number, number] | null>(null);

    const dragRef = useRef<{
      kind: "pan" | "swipe";
      startX: number;
      startY: number;
      startCx: number;
      startCy: number;
      moved: boolean;
    } | null>(null);

    const rafRef = useRef<number | null>(null);
    const drawNowRef = useRef<() => void>(() => {});

    const effectiveBlinkB = blinkForceSide ? blinkForceSide === "B" : blinkShowB;
    const flipSign = isLayerFlippedBack(activeLayer, mirrorBack) ? -1 : 1;

    // Blink interval timer
    useEffect(() => {
      if (viewMode !== "blink" || !blinkPlaying || blinkForceSide) return;
      const id = window.setInterval(() => {
        setBlinkShowB((prev) => !prev);
      }, Math.max(120, blinkIntervalMs));
      return () => window.clearInterval(id);
    }, [viewMode, blinkPlaying, blinkIntervalMs, blinkForceSide]);

    const getUnionBbox = useCallback(() => {
      if (diff) return diff.unionBbox;
      if (boardA) return boardA.bbox;
      if (boardB) return boardB.bbox;
      return { minx: 0, miny: 0, maxx: 100, maxy: 80 };
    }, [diff, boardA, boardB]);

    const getActiveHostSize = useCallback(() => {
      const host = viewMode === "side-by-side" ? sideHostARef.current : mainHostRef.current;
      if (host && host.clientWidth > 4 && host.clientHeight > 4) {
        sizeRef.current = { w: host.clientWidth, h: host.clientHeight };
      }
      return sizeRef.current;
    }, [viewMode]);

    const computeFitCamera = useCallback((): CameraState => {
      const bb = getUnionBbox();
      const { w, h } = getActiveHostSize();
      const bcx = (bb.minx + bb.maxx) * 0.5;
      const bcy = (bb.miny + bb.maxy) * 0.5;
      const rad = rotationDeg * DEG2RAD;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [wx, wy] of [
        [bb.minx, bb.miny],
        [bb.maxx, bb.miny],
        [bb.maxx, bb.maxy],
        [bb.minx, bb.maxy]
      ]) {
        const dx = (wx - bcx) * flipSign;
        const dy = wy - bcy;
        const lx = dx * cosR - dy * sinR;
        const ly = dx * sinR + dy * cosR;
        if (lx < minX) minX = lx;
        if (lx > maxX) maxX = lx;
        if (ly < minY) minY = ly;
        if (ly > maxY) maxY = ly;
      }
      const scale = Math.min(
        (Math.max(80, w) * 0.86) / Math.max(1, maxX - minX),
        (Math.max(80, h) * 0.86) / Math.max(1, maxY - minY)
      );
      return {
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5,
        scale: Math.max(0.2, Math.min(240, scale))
      };
    }, [getUnionBbox, getActiveHostSize, rotationDeg, flipSign]);

    const drawNow = useCallback(() => {
      if (!boardA && !boardB) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const bb = getUnionBbox();
      const bcx = (bb.minx + bb.maxx) * 0.5;
      const bcy = (bb.miny + bb.maxy) * 0.5;
      const [ox, oy] = diff ? diff.offsetB : [0, 0];
      const rad = rotationDeg * DEG2RAD;
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const cam = camRef.current;
      const minW = 0.8 / Math.max(0.5, cam.scale);

      const selectedComp = selectedRef && diff ? diff.compMap.get(selectedRef) ?? null : null;
      const selectedNetObj = selectedNet && diff ? diff.netMap.get(selectedNet) ?? null : null;

      const makeWorldToScreen = (w: number, h: number) => (wx: number, wy: number): [number, number] => {
        const dx = (wx - bcx) * flipSign;
        const dy = wy - bcy;
        const lx = dx * cosR - dy * sinR;
        const ly = dx * sinR + dy * cosR;
        return [w * 0.5 + (lx - cam.cx) * cam.scale, h * 0.5 + (ly - cam.cy) * cam.scale];
      };

      const makeApplyWorld = (w: number, h: number, shiftX: number, shiftY: number) => (
        target: CanvasRenderingContext2D
      ) => {
        target.setTransform(dpr, 0, 0, dpr, 0, 0);
        target.translate(w * 0.5 - cam.cx * cam.scale, h * 0.5 - cam.cy * cam.scale);
        target.scale(cam.scale, cam.scale);
        target.rotate(rad);
        target.scale(flipSign, 1);
        target.translate(-bcx + shiftX, -bcy + shiftY);
      };

      const canvasBg = isDark ? "#09090b" : "#f4f4f5";

      // Side-by-side synchronized rendering
      if (viewMode === "side-by-side") {
        const panes: Array<{
          host: HTMLDivElement | null;
          canvas: HTMLCanvasElement | null;
          isBoardB: boolean;
        }> = [
          { host: sideHostARef.current, canvas: sideCanvasARef.current, isBoardB: false },
          { host: sideHostBRef.current, canvas: sideCanvasBRef.current, isBoardB: true }
        ];
        for (const { host, canvas, isBoardB } of panes) {
          if (!host || !canvas) continue;
          const board = isBoardB ? boardB : boardA;
          const w = host.clientWidth;
          const h = host.clientHeight;
          if (w <= 4 || h <= 4) continue;
          const pxW = Math.round(w * dpr);
          const pxH = Math.round(h * dpr);
          if (canvas.width !== pxW || canvas.height !== pxH) {
            canvas.width = pxW;
            canvas.height = pxH;
          }
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          const buffers = ensureBuffers(pxW, pxH);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.fillStyle = canvasBg;
          ctx.fillRect(0, 0, w, h);
          drawGrid(ctx, w, h, cam, unit, isDark);

          const applyA = makeApplyWorld(w, h, 0, 0);
          const applyB = makeApplyWorld(w, h, ox, oy);
          const applySelf = isBoardB ? applyB : applyA;

          if (board) {
            ctx.save();
            applySelf(ctx);
            drawRealisticBoardLayer(
              ctx,
              board,
              activeLayer,
              minW,
              isDark,
              dpr,
              pxW,
              pxH,
              applySelf,
              buffers
            );
            ctx.restore();
          }

          if (boardA && boardB && diff) {
            drawDiffAnnotations(
              ctx,
              w,
              h,
              boardA,
              boardB,
              diff,
              activeLayer,
              selectedComp,
              selectedNetObj,
              showMoveVectors,
              makeWorldToScreen(w, h),
              minW,
              applyA,
              applyB
            );
          }

          // Synchronized crosshair cursor mirrored across A and B panes
          if (cursorWorldRef.current) {
            const [cxS, cyS] = makeWorldToScreen(w, h)(
              cursorWorldRef.current[0],
              cursorWorldRef.current[1]
            );
            if (cxS >= 0 && cyS >= 0 && cxS <= w && cyS <= h) {
              ctx.save();
              ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
              ctx.strokeStyle = isDark ? "rgba(56, 189, 248, 0.55)" : "rgba(2, 132, 199, 0.55)";
              ctx.lineWidth = 1;
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.moveTo(cxS + 0.5, 0);
              ctx.lineTo(cxS + 0.5, h);
              ctx.moveTo(0, cyS + 0.5);
              ctx.lineTo(w, cyS + 0.5);
              ctx.stroke();
              ctx.restore();
            }
          }
        }
        return;
      }

      // Single main canvas (Overlay XOR, Swipe, Blink)
      const host = mainHostRef.current;
      const canvas = mainCanvasRef.current;
      if (!host || !canvas) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w <= 4 || h <= 4) return;
      sizeRef.current = { w, h };
      const pxW = Math.round(w * dpr);
      const pxH = Math.round(h * dpr);
      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const buffers = ensureBuffers(pxW, pxH);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = canvasBg;
      ctx.fillRect(0, 0, w, h);
      drawGrid(ctx, w, h, cam, unit, isDark);

      const applyA = makeApplyWorld(w, h, 0, 0);
      const applyB = makeApplyWorld(w, h, ox, oy);

      // Single-board fallback preview if only A or only B is loaded
      if (!boardA || !boardB || !diff) {
        const onlyBoard = boardA || boardB;
        if (onlyBoard) {
          ctx.save();
          applyA(ctx);
          drawRealisticBoardLayer(
            ctx,
            onlyBoard,
            activeLayer,
            minW,
            isDark,
            dpr,
            pxW,
            pxH,
            applyA,
            buffers
          );
          ctx.restore();
        }
        return;
      }

      if (viewMode === "blink") {
        const activeBoard = effectiveBlinkB ? boardB : boardA;
        const activeApply = effectiveBlinkB ? applyB : applyA;
        ctx.save();
        activeApply(ctx);
        drawRealisticBoardLayer(
          ctx,
          activeBoard,
          activeLayer,
          minW,
          isDark,
          dpr,
          pxW,
          pxH,
          activeApply,
          buffers
        );
        ctx.restore();
      } else if (viewMode === "swipe") {
        const splitPx = Math.round(w * swipeRatioRef.current);
        // Left: Board A
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.beginPath();
        ctx.rect(0, 0, splitPx, h);
        ctx.clip();
        applyA(ctx);
        drawRealisticBoardLayer(ctx, boardA, activeLayer, minW, isDark, dpr, pxW, pxH, applyA, buffers);
        ctx.restore();

        // Right: Board B
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.beginPath();
        ctx.rect(splitPx, 0, w - splitPx, h);
        ctx.clip();
        applyB(ctx);
        drawRealisticBoardLayer(ctx, boardB, activeLayer, minW, isDark, dpr, pxW, pxH, applyB, buffers);
        ctx.restore();
      } else if (viewMode === "overlay" && buffers) {
        // Subtle substrate backdrop
        ctx.save();
        applyA(ctx);
        ctx.fillStyle = isDark ? "#11141c" : "#ffffff";
        if (boardA.boardOutlinePath) ctx.fill(boardA.boardOutlinePath, "evenodd");
        else {
          ctx.fillRect(
            boardA.bbox.minx,
            boardA.bbox.miny,
            boardA.bbox.maxx - boardA.bbox.minx,
            boardA.bbox.maxy - boardA.bbox.miny
          );
        }
        ctx.restore();

        // Determine sub-layer channels for pixel-exact boolean XOR diff
        const channels: Array<{ id: DiffLayerId; sameColor: string; delColor: string; addColor: string }> =
          activeLayer === "TOP_ALL"
            ? [
                {
                  id: "ETCH_TOP",
                  sameColor: isDark ? "rgba(148,163,184,0.22)" : "rgba(100,116,139,0.20)",
                  delColor: "rgba(239,68,68,0.88)",
                  addColor: "rgba(34,197,94,0.88)"
                },
                {
                  id: "SM_F",
                  sameColor: isDark ? "rgba(217,119,6,0.14)" : "rgba(217,119,6,0.12)",
                  delColor: "rgba(248,113,113,0.68)",
                  addColor: "rgba(74,222,128,0.68)"
                },
                {
                  id: "PADS_F",
                  sameColor: isDark ? "rgba(203,213,225,0.34)" : "rgba(71,85,105,0.28)",
                  delColor: "#ef4444",
                  addColor: "#22c55e"
                },
                {
                  id: "SILK_F",
                  sameColor: isDark ? "rgba(226,232,240,0.32)" : "rgba(30,41,59,0.28)",
                  delColor: "#ff4d6d",
                  addColor: "#22e584"
                },
                {
                  id: "OUTLINE",
                  sameColor: isDark ? "rgba(234,179,8,0.45)" : "rgba(180,83,9,0.45)",
                  delColor: "#ef4444",
                  addColor: "#22c55e"
                }
              ]
            : activeLayer === "BOTTOM_ALL"
              ? [
                  {
                    id: "ETCH_BOTTOM",
                    sameColor: isDark ? "rgba(148,163,184,0.22)" : "rgba(100,116,139,0.20)",
                    delColor: "rgba(239,68,68,0.88)",
                    addColor: "rgba(34,197,94,0.88)"
                  },
                  {
                    id: "SM_B",
                    sameColor: isDark ? "rgba(217,119,6,0.14)" : "rgba(217,119,6,0.12)",
                    delColor: "rgba(248,113,113,0.68)",
                    addColor: "rgba(74,222,128,0.68)"
                  },
                  {
                    id: "PADS_B",
                    sameColor: isDark ? "rgba(203,213,225,0.34)" : "rgba(71,85,105,0.28)",
                    delColor: "#ef4444",
                    addColor: "#22c55e"
                  },
                  {
                    id: "SILK_B",
                    sameColor: isDark ? "rgba(226,232,240,0.32)" : "rgba(30,41,59,0.28)",
                    delColor: "#ff4d6d",
                    addColor: "#22e584"
                  },
                  {
                    id: "OUTLINE",
                    sameColor: isDark ? "rgba(234,179,8,0.45)" : "rgba(180,83,9,0.45)",
                    delColor: "#ef4444",
                    addColor: "#22c55e"
                  }
                ]
              : [
                  {
                    id: activeLayer,
                    sameColor: isDark ? "rgba(148,163,184,0.34)" : "rgba(100,116,139,0.28)",
                    delColor: "#ef4444",
                    addColor: "#22c55e"
                  }
                ];

        const { bufA: cA, bufB: cB, bufTmp: cT, ctxA, ctxB, ctxTmp } = buffers;

        for (const ch of channels) {
          // Rasterize Board A channel mask
          ctxA.save();
          ctxA.setTransform(1, 0, 0, 1, 0, 0);
          ctxA.globalCompositeOperation = "source-over";
          ctxA.clearRect(0, 0, pxW, pxH);
          applyA(ctxA);
          drawLayerMask(ctxA, boardA, ch.id, minW);
          ctxA.restore();

          // Rasterize Board B channel mask
          ctxB.save();
          ctxB.setTransform(1, 0, 0, 1, 0, 0);
          ctxB.globalCompositeOperation = "source-over";
          ctxB.clearRect(0, 0, pxW, pxH);
          applyB(ctxB);
          drawLayerMask(ctxB, boardB, ch.id, minW);
          ctxB.restore();

          // 1) Common / Unchanged pixels (A ∩ B)
          if (showUnchanged) {
            ctxTmp.save();
            ctxTmp.setTransform(1, 0, 0, 1, 0, 0);
            ctxTmp.globalCompositeOperation = "source-over";
            ctxTmp.clearRect(0, 0, pxW, pxH);
            ctxTmp.drawImage(cA, 0, 0);
            ctxTmp.globalCompositeOperation = "destination-in";
            ctxTmp.drawImage(cB, 0, 0);
            ctxTmp.globalCompositeOperation = "source-in";
            ctxTmp.fillStyle = ch.sameColor;
            ctxTmp.fillRect(0, 0, pxW, pxH);
            ctxTmp.restore();

            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(cT, 0, 0);
            ctx.restore();
          }

          // 2) Only in A / Removed (A \ B) -> RED
          ctxTmp.save();
          ctxTmp.setTransform(1, 0, 0, 1, 0, 0);
          ctxTmp.globalCompositeOperation = "source-over";
          ctxTmp.clearRect(0, 0, pxW, pxH);
          ctxTmp.drawImage(cA, 0, 0);
          ctxTmp.globalCompositeOperation = "destination-out";
          ctxTmp.drawImage(cB, 0, 0);
          ctxTmp.globalCompositeOperation = "source-in";
          ctxTmp.fillStyle = ch.delColor;
          ctxTmp.fillRect(0, 0, pxW, pxH);
          ctxTmp.restore();

          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(cT, 0, 0);
          ctx.restore();

          // 3) Only in B / Added (B \ A) -> GREEN
          ctxTmp.save();
          ctxTmp.setTransform(1, 0, 0, 1, 0, 0);
          ctxTmp.globalCompositeOperation = "source-over";
          ctxTmp.clearRect(0, 0, pxW, pxH);
          ctxTmp.drawImage(cB, 0, 0);
          ctxTmp.globalCompositeOperation = "destination-out";
          ctxTmp.drawImage(cA, 0, 0);
          ctxTmp.globalCompositeOperation = "source-in";
          ctxTmp.fillStyle = ch.addColor;
          ctxTmp.fillRect(0, 0, pxW, pxH);
          ctxTmp.restore();

          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.drawImage(cT, 0, 0);
          ctx.restore();
        }

        // Subtle outline guide when viewing single inner/silk/mask layer
        if (activeLayer !== "TOP_ALL" && activeLayer !== "BOTTOM_ALL" && activeLayer !== "OUTLINE") {
          ctx.save();
          applyA(ctx);
          for (const e of boardA.edges) {
            drawDrawing(
              ctx,
              e,
              isDark ? "rgba(234,179,8,0.30)" : "rgba(180,83,9,0.28)",
              Math.max(minW, 0.1)
            );
          }
          ctx.restore();
        }
      }

      drawDiffAnnotations(
        ctx,
        w,
        h,
        boardA,
        boardB,
        diff,
        activeLayer,
        selectedComp,
        selectedNetObj,
        showMoveVectors,
        makeWorldToScreen(w, h),
        minW,
        applyA,
        applyB
      );
    }, [
      boardA,
      boardB,
      diff,
      activeLayer,
      viewMode,
      showUnchanged,
      showMoveVectors,
      rotationDeg,
      unit,
      isDark,
      effectiveBlinkB,
      selectedRef,
      selectedNet,
      flipSign,
      getUnionBbox
    ]);

    useEffect(() => {
      drawNowRef.current = drawNow;
    }, [drawNow]);

    const scheduleDraw = useCallback(() => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        drawNowRef.current();
      });
    }, []);

    const fitView = useCallback(() => {
      const next = computeFitCamera();
      camRef.current = next;
      setZoomPct(Math.round((next.scale / 5) * 100));
      scheduleDraw();
    }, [computeFitCamera, scheduleDraw]);

    useImperativeHandle(
      ref,
      () => ({
        fitView,
        zoomBy: (factor: number) => {
          camRef.current.scale = Math.max(0.2, Math.min(240, camRef.current.scale * factor));
          setZoomPct(Math.round((camRef.current.scale / 5) * 100));
          scheduleDraw();
        },
        focusBbox: (focusBb: [number, number, number, number]) => {
          const unionBb = getUnionBbox();
          const bcx = (unionBb.minx + unionBb.maxx) * 0.5;
          const bcy = (unionBb.miny + unionBb.maxy) * 0.5;
          const rad = rotationDeg * DEG2RAD;
          const cosR = Math.cos(rad);
          const sinR = Math.sin(rad);
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (const [wx, wy] of [
            [focusBb[0], focusBb[1]],
            [focusBb[2], focusBb[1]],
            [focusBb[2], focusBb[3]],
            [focusBb[0], focusBb[3]]
          ]) {
            const dx = (wx - bcx) * flipSign;
            const dy = wy - bcy;
            const lx = dx * cosR - dy * sinR;
            const ly = dx * sinR + dy * cosR;
            if (lx < minX) minX = lx;
            if (lx > maxX) maxX = lx;
            if (ly < minY) minY = ly;
            if (ly > maxY) maxY = ly;
          }
          const { w, h } = getActiveHostSize();
          const spanX = Math.max(6, (maxX - minX) * 2.6);
          const spanY = Math.max(6, (maxY - minY) * 2.6);
          const fitScale = computeFitCamera().scale;
          camRef.current = {
            cx: (minX + maxX) * 0.5,
            cy: (minY + maxY) * 0.5,
            scale: Math.max(fitScale, Math.min(48, Math.min(w / spanX, h / spanY)))
          };
          setZoomPct(Math.round((camRef.current.scale / 5) * 100));
          scheduleDraw();
        }
      }),
      [fitView, getUnionBbox, rotationDeg, flipSign, getActiveHostSize, computeFitCamera, scheduleDraw]
    );

    // ResizeObserver for active hosts
    useEffect(() => {
      const hosts =
        viewMode === "side-by-side"
          ? [sideHostARef.current, sideHostBRef.current]
          : [mainHostRef.current];
      const observers: ResizeObserver[] = [];
      for (const el of hosts) {
        if (!el) continue;
        let lastW = 0;
        let lastH = 0;
        const obs = new ResizeObserver(() => {
          const w = el.clientWidth;
          const h = el.clientHeight;
          if (w > 4 && h > 4 && (w !== lastW || h !== lastH)) {
            const wasFirst = lastW === 0;
            lastW = w;
            lastH = h;
            if (wasFirst) camRef.current = computeFitCamera();
            scheduleDraw();
          }
        });
        obs.observe(el);
        observers.push(obs);
      }
      return () => {
        for (const obs of observers) obs.disconnect();
      };
    }, [viewMode, computeFitCamera, scheduleDraw]);

    // Auto-fit when boards, view mode, or rotation changes
    useEffect(() => {
      if (!boardA && !boardB) return;
      const id = window.requestAnimationFrame(() => fitView());
      return () => window.cancelAnimationFrame(id);
    }, [boardA, boardB, viewMode, rotationDeg, mirrorBack, fitView]);

    // Repaint on visual state changes
    useEffect(() => {
      drawNowRef.current = drawNow;
      scheduleDraw();
    }, [drawNow, scheduleDraw]);

    // Cleanup pending rAF on unmount (React StrictMode safe)
    useEffect(() => {
      return () => {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
      };
    }, []);

    const screenToWorld = useCallback(
      (sx: number, sy: number, hostW: number, hostH: number): [number, number] => {
        const bb = getUnionBbox();
        const bcx = (bb.minx + bb.maxx) * 0.5;
        const bcy = (bb.miny + bb.maxy) * 0.5;
        const cam = camRef.current;
        const lx = cam.cx + (sx - hostW * 0.5) / cam.scale;
        const ly = cam.cy + (sy - hostH * 0.5) / cam.scale;
        const rad = rotationDeg * DEG2RAD;
        const cosR = Math.cos(rad);
        const sinR = Math.sin(rad);
        const dx = lx * cosR + ly * sinR;
        const dy = -lx * sinR + ly * cosR;
        return [bcx + dx * flipSign, bcy + dy];
      },
      [getUnionBbox, rotationDeg, flipSign]
    );

    const handleWheel = useCallback(
      (e: React.WheelEvent<HTMLCanvasElement>) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const w = rect.width || 400;
        const h = rect.height || 300;
        const cam = camRef.current;
        const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
        const nextScale = Math.max(0.2, Math.min(240, cam.scale * factor));
        const lx = cam.cx + (sx - w * 0.5) / cam.scale;
        const ly = cam.cy + (sy - h * 0.5) / cam.scale;
        cam.cx = lx - (sx - w * 0.5) / nextScale;
        cam.cy = ly - (sy - h * 0.5) / nextScale;
        cam.scale = nextScale;
        setZoomPct(Math.round((nextScale / 5) * 100));
        scheduleDraw();
      },
      [scheduleDraw]
    );

    const handlePointerDown = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (e.button !== 0 && e.button !== 1) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        if (viewMode === "swipe") {
          const splitPx = rect.width * swipeRatioRef.current;
          if (Math.abs(sx - splitPx) <= 14) {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
              kind: "swipe",
              startX: e.clientX,
              startY: e.clientY,
              startCx: camRef.current.cx,
              startCy: camRef.current.cy,
              moved: true
            };
            return;
          }
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: "pan",
          startX: e.clientX,
          startY: e.clientY,
          startCx: camRef.current.cx,
          startCy: camRef.current.cy,
          moved: false
        };
      },
      [viewMode]
    );

    const handlePointerMove = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const drag = dragRef.current;
        if (drag) {
          if (drag.kind === "swipe") {
            const next = Math.max(0.04, Math.min(0.96, sx / Math.max(1, rect.width)));
            swipeRatioRef.current = next;
            setSwipeRatioUi(next);
            scheduleDraw();
            return;
          }
          const dx = e.clientX - drag.startX;
          const dy = e.clientY - drag.startY;
          if (Math.hypot(dx, dy) > 3) drag.moved = true;
          if (drag.moved) {
            camRef.current.cx = drag.startCx - dx / camRef.current.scale;
            camRef.current.cy = drag.startCy - dy / camRef.current.scale;
            scheduleDraw();
            return;
          }
        }
        const pt = screenToWorld(sx, sy, rect.width || 400, rect.height || 300);
        cursorWorldRef.current = pt;
        setCursorWorld(pt);
        if (viewMode === "side-by-side") {
          scheduleDraw();
        }
      },
      [screenToWorld, scheduleDraw, viewMode]
    );

    const handlePointerUp = useCallback(
      (e: React.PointerEvent<HTMLCanvasElement>) => {
        const drag = dragRef.current;
        dragRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
        if (drag && drag.moved) return;
        if (!diff || !onSelectRef) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const [wx, wy] = screenToWorld(
          e.clientX - rect.left,
          e.clientY - rect.top,
          rect.width || 400,
          rect.height || 300
        );
        const tol = Math.max(0.25, 6 / Math.max(0.5, camRef.current.scale));
        let best: ComponentDiffItem | null = null;
        let bestArea = Infinity;
        for (const c of diff.components) {
          const [x0, y0, x1, y1] = c.focusBb;
          if (wx >= x0 - tol && wx <= x1 + tol && wy >= y0 - tol && wy <= y1 + tol) {
            const area = Math.max(0.01, (x1 - x0) * (y1 - y0));
            // Prefer changed components when overlapping
            const score = c.status === "unchanged" ? area * 4 : area;
            if (score < bestArea) {
              bestArea = score;
              best = c;
            }
          }
        }
        onSelectRef(best ? best.ref : null);
      },
      [diff, onSelectRef, screenToWorld]
    );

    const handlePointerLeave = useCallback(() => {
      cursorWorldRef.current = null;
      setCursorWorld(null);
      if (viewMode === "side-by-side") scheduleDraw();
    }, [viewMode, scheduleDraw]);

    const hasBoth = Boolean(boardA && boardB && diff);

    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/20">
        <div className="relative flex min-h-0 flex-1">
          {viewMode === "side-by-side" ? (
            <>
              <div ref={sideHostARef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
                <canvas
                  ref={sideCanvasARef}
                  onWheel={handleWheel}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerLeave}
                  onDoubleClick={fitView}
                  className="block h-full w-full cursor-grab active:cursor-grabbing"
                />
                <div
                  className={cn(
                    "pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 border border-rose-500/40 bg-card/92 px-2 py-0.5 font-mono text-[10px] font-semibold text-foreground shadow-xs",
                    SHADCN_CONTROL_RADIUS
                  )}
                >
                  <span className="size-1.5 rounded-full bg-rose-500" />
                  <span>A 基准</span>
                  {boardA && (
                    <span className="max-w-36 truncate font-normal text-muted-foreground">
                      {boardA.metadata.title}
                    </span>
                  )}
                </div>
              </div>
              <div
                ref={sideHostBRef}
                className="relative min-h-0 min-w-0 flex-1 overflow-hidden border-l border-border"
              >
                <canvas
                  ref={sideCanvasBRef}
                  onWheel={handleWheel}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerLeave}
                  onDoubleClick={fitView}
                  className="block h-full w-full cursor-grab active:cursor-grabbing"
                />
                <div
                  className={cn(
                    "pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 border border-emerald-500/40 bg-card/92 px-2 py-0.5 font-mono text-[10px] font-semibold text-foreground shadow-xs",
                    SHADCN_CONTROL_RADIUS
                  )}
                >
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  <span>B 新版</span>
                  {boardB && (
                    <span className="max-w-36 truncate font-normal text-muted-foreground">
                      {boardB.metadata.title}
                    </span>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div ref={mainHostRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
              <canvas
                ref={mainCanvasRef}
                onWheel={handleWheel}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerLeave={handlePointerLeave}
                onDoubleClick={fitView}
                className="block h-full w-full cursor-grab active:cursor-grabbing"
              />

              {/* Mode-specific Legend / Indicator Badges */}
              {hasBoth && viewMode === "overlay" && (
                <div
                  className={cn(
                    "pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-2.5 border border-border bg-card/92 px-2.5 py-1 font-mono text-[10px] shadow-xs",
                    SHADCN_CONTROL_RADIUS
                  )}
                >
                  <span className="inline-flex items-center gap-1 text-rose-500">
                    <span className="size-2 rounded-xs bg-rose-500 style-lyra:rounded-none" />
                    旧版删除 (A)
                  </span>
                  <span className="inline-flex items-center gap-1 text-emerald-500">
                    <span className="size-2 rounded-xs bg-emerald-500 style-lyra:rounded-none" />
                    新版新增 (B)
                  </span>
                  {showUnchanged && (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <span className="size-2 rounded-xs bg-muted-foreground/50 style-lyra:rounded-none" />
                      一致
                    </span>
                  )}
                </div>
              )}

              {hasBoth && viewMode === "blink" && (
                <div
                  className={cn(
                    "pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-xs",
                    effectiveBlinkB
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-400",
                    SHADCN_CONTROL_RADIUS
                  )}
                >
                  <span
                    className={cn(
                      "size-2 rounded-full",
                      effectiveBlinkB ? "bg-emerald-500" : "bg-rose-500"
                    )}
                  />
                  <span>
                    {effectiveBlinkB
                      ? `B 新版 · ${boardB?.metadata.title || ""}`
                      : `A 基准 · ${boardA?.metadata.title || ""}`}
                  </span>
                </div>
              )}

              {hasBoth && viewMode === "swipe" && (
                <>
                  <div
                    className={cn(
                      "pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1 border border-rose-500/40 bg-card/90 px-2 py-0.5 font-mono text-[10px] font-semibold",
                      SHADCN_CONTROL_RADIUS
                    )}
                  >
                    <span className="size-1.5 rounded-full bg-rose-500" />
                    A 基准
                  </div>
                  <div
                    className={cn(
                      "pointer-events-none absolute top-2.5 right-2.5 inline-flex items-center gap-1 border border-emerald-500/40 bg-card/90 px-2 py-0.5 font-mono text-[10px] font-semibold",
                      SHADCN_CONTROL_RADIUS
                    )}
                  >
                    <span className="size-1.5 rounded-full bg-emerald-500" />
                    B 新版
                  </div>
                  {/* Draggable Swipe Divider Line & Handle */}
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 -translate-x-1/2 bg-sky-500/90 shadow-sm"
                    style={{ left: `${swipeRatioUi * 100}%` }}
                  >
                    <div className="absolute top-1/2 left-1/2 flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-sky-500 bg-card text-sky-500 shadow-md">
                      <IconPlaceholder
                        lucide="MoveHorizontal"
                        hugeicons="ArrowLeftRightIcon"
                        remixicon="RiArrowLeftRightLine"
                        className="size-3.5"
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Empty state when neither board is loaded */}
          {!boardA && !boardB && !loadingLabel && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div
                className={cn(
                  "max-w-sm space-y-2 border border-dashed border-border bg-card/90 p-5 text-center shadow-xs",
                  SHADCN_PANEL_RADIUS
                )}
              >
                <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground style-lyra:rounded-none">
                  <IconPlaceholder
                    lucide="GitCompareArrows"
                    hugeicons="GitCompareIcon"
                    remixicon="RiGitBranchLine"
                    className="size-5"
                  />
                </div>
                <div className="text-sm font-semibold">载入两份 PCB 开始全层对比</div>
                <div className="text-xs leading-relaxed text-muted-foreground">
                  在顶部选择 <b>A (旧版基准)</b> 与 <b>B (新版目标)</b>，支持当前桥接 Allegro 工程、本地{" "}
                  <code className="font-mono">.brd/.mcm/.sip</code> 及 JSON 快照，自动对比全部内外铜层、丝印、阻焊、器件与网络变更。
                </div>
              </div>
            </div>
          )}

          {/* Loading overlay */}
          {loadingLabel && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/65 backdrop-blur-[2px]">
              <div
                className={cn(
                  "flex items-center gap-2.5 border border-border bg-card px-4 py-2.5 text-xs shadow-md",
                  SHADCN_PANEL_RADIUS
                )}
              >
                <IconPlaceholder
                  lucide="Loader2"
                  hugeicons="Loading03Icon"
                  remixicon="RiLoader4Line"
                  className="size-4 animate-spin text-primary"
                />
                <span>{loadingLabel}</span>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Status HUD (strict single-line nowrap, never wraps) */}
        <div className="flex h-6 shrink-0 items-center justify-between gap-2 overflow-hidden border-t border-border bg-card/95 px-2.5 font-mono text-[10px] whitespace-nowrap text-muted-foreground tabular-nums">
          <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
            {cursorWorld ? (
              <span className="shrink-0">
                X {fmtIbomDim(cursorWorld[0], unit)} · Y {fmtIbomDim(-cursorWorld[1], unit)} {unit}
              </span>
            ) : diff ? (
              <span className="truncate">
                A {fmtIbomDim(diff.boardMeta.widthA, unit, 1)}×{fmtIbomDim(diff.boardMeta.heightA, unit, 1)} · B{" "}
                {fmtIbomDim(diff.boardMeta.widthB, unit, 1)}×{fmtIbomDim(diff.boardMeta.heightB, unit, 1)} {unit}
              </span>
            ) : (
              <span className="shrink-0">就绪</span>
            )}
            {diff && (Math.abs(diff.offsetB[0]) > 1e-3 || Math.abs(diff.offsetB[1]) > 1e-3) && (
              <span className="truncate text-sky-500">
                偏移 {fmtIbomDim(diff.offsetB[0], unit)},{fmtIbomDim(-diff.offsetB[1], unit)} {unit}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden xl:inline">F 适配 · R 旋转 · Space 闪烁</span>
            <span className="text-foreground">{rotationDeg}°</span>
            <span>{zoomPct}%</span>
          </div>
        </div>
      </div>
    );
  })
);
