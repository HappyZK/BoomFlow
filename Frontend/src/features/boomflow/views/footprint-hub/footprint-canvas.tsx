import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState
} from "react";

import { Button } from "@/components/ui/button";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { cn } from "@/lib/utils";

import {
  buildPastePattern,
  DARK_PALETTE,
  fmtDim,
  LIGHT_PALETTE,
  niceGridStep,
  pointInPoly,
  type CompiledFootprint,
  type CompiledPin,
  type CompiledText,
  type FootprintDiffResult,
  type LayerGroupId,
  type LayerVisibility,
  type Point2
} from "./geometry";

export type WorkbenchCanvasMode = "inspect" | "overlay" | "diff";

export interface OverlayState {
  image: HTMLImageElement;
  fileName: string;
  centerX: number;
  centerY: number;
  mmPerPx: number;
  rotDeg: number;
  flipH: boolean;
  flipV: boolean;
  opacity: number;
  onTop: boolean;
}

export interface DiffDisplayOptions {
  showSame: boolean;
  showOnlyA: boolean;
  showOnlyB: boolean;
  showGraphics: boolean;
}

export type CalibrationStage = "idle" | "img1" | "img2" | "fp1" | "fp2";

export interface CalibrationState {
  stage: CalibrationStage;
  imgPts: Point2[]; // stored in Y-up pixel offset from image center
  fpPts: Point2[];
}

export interface FootprintCanvasHandle {
  fitView: () => void;
  zoomBy: (factor: number) => void;
  focusPoint: (xMm: number, yMm: number, targetSpanMm?: number) => void;
}

interface FootprintCanvasProps {
  mode: WorkbenchCanvasMode;
  footprint: CompiledFootprint | null;
  compareFootprint: CompiledFootprint | null;
  diffResult: FootprintDiffResult | null;
  diffOptions: DiffDisplayOptions;
  loading: boolean;
  loadingLabel?: string;
  errorText: string | null;
  unit: "mm" | "mil";
  isDark: boolean;
  flipX: boolean;
  layerVis: LayerVisibility;
  showPinNum: boolean;
  showGrid: boolean;
  showOrigin: boolean;
  measureMode: boolean;
  onMeasureModeChange: (on: boolean) => void;
  selectedPinIdx: number | null;
  onSelectPin: (pin: CompiledPin | null) => void;
  onHoverPin: (pin: CompiledPin | null) => void;
  overlay: OverlayState | null;
  moveOverlayActive: boolean;
  onOverlayChange: (updater: (prev: OverlayState | null) => OverlayState | null) => void;
  onDropOverlayFile: (file: File) => void;
  calibration: CalibrationState;
  onCalibrationChange: (next: CalibrationState) => void;
  onCompletePinCalibration: (imgPts: [Point2, Point2], fpPts: [Point2, Point2]) => void;
}

function imageLocalToWorld(ov: OverlayState, local: Point2): Point2 {
  const mx = ov.flipH ? -local[0] : local[0];
  const my = ov.flipV ? -local[1] : local[1];
  const rad = (ov.rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [
    ov.centerX + ov.mmPerPx * (mx * c - my * s),
    ov.centerY + ov.mmPerPx * (mx * s + my * c)
  ];
}

function worldToImageLocal(ov: OverlayState, wx: number, wy: number): Point2 {
  const dx = (wx - ov.centerX) / Math.max(ov.mmPerPx, 1e-6);
  const dy = (wy - ov.centerY) / Math.max(ov.mmPerPx, 1e-6);
  const rad = (ov.rotDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const mx = dx * c + dy * s;
  const my = -dx * s + dy * c;
  return [ov.flipH ? -mx : mx, ov.flipV ? -my : my];
}

export const FootprintCanvas = forwardRef<FootprintCanvasHandle, FootprintCanvasProps>(
  function FootprintCanvas(props, ref) {
    const {
      mode,
      footprint,
      compareFootprint,
      diffResult,
      diffOptions,
      loading,
      loadingLabel,
      errorText,
      unit,
      isDark,
      flipX,
      layerVis,
      showPinNum,
      showGrid,
      showOrigin,
      measureMode,
      onMeasureModeChange,
      selectedPinIdx,
      onSelectPin,
      onHoverPin,
      overlay,
      moveOverlayActive,
      onOverlayChange,
      onDropOverlayFile,
      calibration,
      onCalibrationChange,
      onCompletePinCalibration
    } = props;

    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const wrapRef = useRef<HTMLDivElement | null>(null);
    const viewRef = useRef({ cx: 240, cy: 200, scale: 32 });
    const pastePatternRef = useRef<CanvasPattern | null>(null);
    const lastFitKeyRef = useRef<string>("");
    const hoverWorldRef = useRef<{ x: number; y: number; inside: boolean }>({ x: 0, y: 0, inside: false });
    const hoverPinRef = useRef<CompiledPin | null>(null);
    const snapPinRef = useRef<CompiledPin | null>(null);
    const measurePtsRef = useRef<Point2[]>([]);
    const dragRef = useRef<{
      active: boolean;
      moved: boolean;
      kind: "pan" | "overlay";
      startX: number;
      startY: number;
      origCx: number;
      origCy: number;
    }>({ active: false, moved: false, kind: "pan", startX: 0, startY: 0, origCx: 0, origCy: 0 });
    const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchRef = useRef({ dist0: 0, scale0: 1 });

    const [coordText, setCoordText] = useState("X: 0.000  Y: 0.000 mm");
    const [scaleInfo, setScaleInfo] = useState({ px: 64, label: "1 mm", zoomPct: 100 });
    const [measureLabel, setMeasureLabel] = useState("");
    const [hoverBadge, setHoverBadge] = useState<CompiledPin | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);

    const drawRef = useRef<() => void>(() => {});
    const fitViewRef = useRef<() => void>(() => {});
    const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
    const userInteractedRef = useRef(false);
    const resizeRafRef = useRef<number | null>(null);

    const toScreen = useCallback(
      (wx: number, wy: number): Point2 => {
        const v = viewRef.current;
        return [v.cx + (flipX ? -wx : wx) * v.scale, v.cy - wy * v.scale];
      },
      [flipX]
    );

    const toWorld = useCallback(
      (sx: number, sy: number): Point2 => {
        const v = viewRef.current;
        return [((flipX ? -1 : 1) * (sx - v.cx)) / v.scale, (v.cy - sy) / v.scale];
      },
      [flipX]
    );

    const fitView = useCallback(() => {
      const wrap = wrapRef.current;
      if (!wrap || !footprint) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(rect.width, 80);
      const h = Math.max(rect.height, 80);
      let [x0, y0, x1, y1] = footprint.bb;
      if (mode === "diff" && compareFootprint && diffResult) {
        const [ox, oy] = diffResult.offsetB;
        x0 = Math.min(x0, compareFootprint.bb[0] + ox);
        y0 = Math.min(y0, compareFootprint.bb[1] + oy);
        x1 = Math.max(x1, compareFootprint.bb[2] + ox);
        y1 = Math.max(y1, compareFootprint.bb[3] + oy);
      }
      const bw = Math.max(x1 - x0, 0.5);
      const bh = Math.max(y1 - y0, 0.5);
      const pad = Math.min(w, h) * 0.14;
      const sc = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
      const mcx = (x0 + x1) / 2;
      const mcy = (y0 + y1) / 2;
      viewRef.current = {
        scale: Math.max(1, Math.min(2000, sc)),
        cx: w / 2 - (flipX ? -mcx : mcx) * sc,
        cy: h / 2 + mcy * sc
      };
      userInteractedRef.current = false;
      lastSizeRef.current = { w, h };
      drawRef.current();
    }, [footprint, compareFootprint, diffResult, mode, flipX]);

    const zoomBy = useCallback((factor: number) => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const rect = wrap.getBoundingClientRect();
      const mx = rect.width / 2;
      const my = rect.height / 2;
      const v = viewRef.current;
      const next = Math.max(1.5, Math.min(2400, v.scale * factor));
      const ratio = next / v.scale;
      viewRef.current = {
        scale: next,
        cx: mx - (mx - v.cx) * ratio,
        cy: my - (my - v.cy) * ratio
      };
      userInteractedRef.current = true;
      drawRef.current();
    }, []);

    const focusPoint = useCallback(
      (xMm: number, yMm: number, targetSpanMm = 2.8) => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        const rect = wrap.getBoundingClientRect();
        const sc = Math.max(viewRef.current.scale, Math.min(rect.width, rect.height) / Math.max(targetSpanMm, 0.4));
        const clamped = Math.max(10, Math.min(1800, sc));
        viewRef.current = {
          scale: clamped,
          cx: rect.width / 2 - (flipX ? -xMm : xMm) * clamped,
          cy: rect.height / 2 + yMm * clamped
        };
        userInteractedRef.current = true;
        drawRef.current();
      },
      [flipX]
    );

    useImperativeHandle(ref, () => ({ fitView, zoomBy, focusPoint }), [fitView, zoomBy, focusPoint]);

    const draw = useCallback(() => {
      const canvas = canvasRef.current;
      const wrap = wrapRef.current;
      if (!canvas || !wrap) return;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      const rect = wrap.getBoundingClientRect();
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      const pal = isDark ? DARK_PALETTE : LIGHT_PALETTE;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);

      const v = viewRef.current;
      if (!pastePatternRef.current) {
        pastePatternRef.current = buildPastePattern(ctx, pal);
      }

      const tracePoly = (pts: Point2[], ox = 0, oy = 0) => {
        if (pts.length < 2) return;
        const [sx0, sy0] = toScreen(pts[0][0] + ox, pts[0][1] + oy);
        ctx.moveTo(sx0, sy0);
        for (let i = 1; i < pts.length; i++) {
          const [sx, sy] = toScreen(pts[i][0] + ox, pts[i][1] + oy);
          ctx.lineTo(sx, sy);
        }
        ctx.closePath();
      };

      // Grid
      if (showGrid) {
        const uf = unit === "mil" ? 0.0254 : 1;
        const stepUnits = niceGridStep(18 / (v.scale * uf));
        const stepMm = stepUnits * uf;
        const [wx1, wy1] = toWorld(0, h);
        const [wx2, wy2] = toWorld(w, 0);
        const ix0 = Math.floor(Math.min(wx1, wx2) / stepMm);
        const ix1 = Math.ceil(Math.max(wx1, wx2) / stepMm);
        const iy0 = Math.floor(Math.min(wy1, wy2) / stepMm);
        const iy1 = Math.ceil(Math.max(wy1, wy2) / stepMm);
        if (ix1 - ix0 <= 360 && iy1 - iy0 <= 360) {
          ctx.lineWidth = 1;
          for (const major of [false, true]) {
            ctx.beginPath();
            ctx.strokeStyle = major ? pal.gridMajor : pal.gridMinor;
            for (let i = ix0; i <= ix1; i++) {
              if ((i % 5 === 0) !== major) continue;
              const sx = Math.round(toScreen(i * stepMm, 0)[0]) + 0.5;
              ctx.moveTo(sx, 0);
              ctx.lineTo(sx, h);
            }
            for (let j = iy0; j <= iy1; j++) {
              if ((j % 5 === 0) !== major) continue;
              const sy = Math.round(toScreen(0, j * stepMm)[1]) + 0.5;
              ctx.moveTo(0, sy);
              ctx.lineTo(w, sy);
            }
            ctx.stroke();
          }
        }
      }

      const drawOverlayImage = () => {
        if (mode !== "overlay" || !overlay) return;
        const [scx, scy] = toScreen(overlay.centerX, overlay.centerY);
        ctx.save();
        ctx.translate(scx, scy);
        if (flipX) ctx.scale(-1, 1);
        ctx.rotate((-overlay.rotDeg * Math.PI) / 180);
        ctx.scale(
          (overlay.flipH ? -1 : 1) * overlay.mmPerPx * v.scale,
          (overlay.flipV ? -1 : 1) * overlay.mmPerPx * v.scale
        );
        ctx.globalAlpha = overlay.opacity;
        ctx.drawImage(overlay.image, -overlay.image.width / 2, -overlay.image.height / 2);
        ctx.restore();
      };

      if (mode === "overlay" && overlay && !overlay.onTop) {
        drawOverlayImage();
      }

      if (showOrigin) {
        const [ox, oy] = toScreen(0, 0);
        ctx.strokeStyle = pal.origin;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(ox - 13, oy);
        ctx.lineTo(ox + 13, oy);
        ctx.moveTo(ox, oy - 13);
        ctx.lineTo(ox, oy + 13);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ox, oy, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (footprint && mode === "diff" && compareFootprint && diffResult) {
        const [obx, oby] = diffResult.offsetB;
        const drawFpOutline = (fp: CompiledFootprint, ox: number, oy: number, color: string) => {
          ctx.strokeStyle = color;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          for (const pa of fp.paths) {
            if (pa.group !== "silk" && pa.group !== "assembly" && pa.group !== "etchTop") continue;
            for (const sg of pa.segs) {
              const lw = Math.max(1, sg.w * v.scale);
              if (sg.type === "C" && sg.cx !== undefined && sg.cy !== undefined && sg.r !== undefined) {
                const [cx, cy] = toScreen(sg.cx + ox, sg.cy + oy);
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(1, sg.r * v.scale), 0, Math.PI * 2);
                ctx.lineWidth = lw;
                ctx.stroke();
              } else if (sg.pts && sg.pts.length >= 2) {
                ctx.beginPath();
                const [x0, y0] = toScreen(sg.pts[0][0] + ox, sg.pts[0][1] + oy);
                ctx.moveTo(x0, y0);
                for (let i = 1; i < sg.pts.length; i++) {
                  const [x1, y1] = toScreen(sg.pts[i][0] + ox, sg.pts[i][1] + oy);
                  ctx.lineTo(x1, y1);
                }
                ctx.lineWidth = lw;
                ctx.stroke();
              }
            }
          }
          for (const sh of fp.shapes) {
            if (sh.group !== "placeBound" && sh.group !== "etchTop" && sh.group !== "silk") continue;
            if (sh.outer.length < 3) continue;
            ctx.beginPath();
            tracePoly(sh.outer, ox, oy);
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        };

        if (diffOptions.showGraphics) {
          if (diffOptions.showOnlyA) drawFpOutline(footprint, 0, 0, "rgba(248, 113, 113, 0.55)");
          if (diffOptions.showOnlyB) drawFpOutline(compareFootprint, obx, oby, "rgba(34, 211, 238, 0.55)");
        }

        const drawDiffPins = (
          fp: CompiledFootprint,
          ox: number,
          oy: number,
          sameSet: Set<number>,
          changedSet: Set<number>,
          onlySet: Set<number>,
          onlyColor: string,
          showSide: boolean
        ) => {
          for (const pin of fp.pins) {
            const isSame = sameSet.has(pin.idx);
            const isChanged = changedSet.has(pin.idx);
            const isOnly = onlySet.has(pin.idx);
            if (isSame && !diffOptions.showSame) continue;
            if ((isChanged || isOnly) && !showSide) continue;
            const gid = pin.et || pin.eb || pin.smt || pin.smb;
            if (!gid) continue;
            const geom = fp.geoms[gid];
            if (!geom) continue;
            ctx.beginPath();
            for (const poly of geom.polys) tracePoly(poly, pin.x + ox, pin.y + oy);
            ctx.fillStyle = isSame ? pal.diffSame : onlyColor;
            ctx.fill("evenodd");
            if (isChanged) {
              ctx.strokeStyle = pal.diffChanged;
              ctx.lineWidth = 1.6;
              ctx.stroke();
            }
          }
        };

        drawDiffPins(
          footprint,
          0,
          0,
          diffResult.samePinIdxA,
          diffResult.changedPinIdxA,
          diffResult.onlyPinIdxA,
          pal.diffOnlyA,
          diffOptions.showOnlyA
        );
        drawDiffPins(
          compareFootprint,
          obx,
          oby,
          new Set(),
          diffResult.changedPinIdxB,
          diffResult.onlyPinIdxB,
          pal.diffOnlyB,
          diffOptions.showOnlyB
        );

        // Diff labels for pins that changed/added/removed when zoomed in enough
        if (showPinNum) {
          ctx.font = "700 10px ui-monospace, SFMono-Regular, Consolas, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          for (const e of diffResult.entries) {
            if (e.kind === "removed" && !diffOptions.showOnlyA) continue;
            if (e.kind === "added" && !diffOptions.showOnlyB) continue;
            const [sx, sy] = toScreen(e.xMm, e.yMm);
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = pal.bg;
            ctx.strokeText(e.pinNum, sx, sy);
            ctx.fillStyle =
              e.kind === "removed" ? pal.diffOnlyA : e.kind === "added" ? pal.diffOnlyB : pal.diffChanged;
            ctx.fillText(e.pinNum, sx, sy);
          }
        }
      } else if (footprint) {
        const drawShapes = (group: LayerGroupId, fill: string | CanvasPattern | null, stroke: string | null, lw = 1.1) => {
          if (!layerVis[group]) return;
          for (const sh of footprint.shapes) {
            if (sh.group !== group || sh.outer.length < 3) continue;
            ctx.beginPath();
            tracePoly(sh.outer);
            for (const voidPoly of sh.voids) {
              if (voidPoly.length >= 3) tracePoly(voidPoly);
            }
            if (fill) {
              ctx.fillStyle = fill;
              ctx.fill("evenodd");
            }
            if (stroke) {
              ctx.strokeStyle = stroke;
              ctx.lineWidth = lw;
              ctx.stroke();
            }
          }
        };

        const drawPaths = (group: LayerGroupId, color: string) => {
          if (!layerVis[group]) return;
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          for (const pa of footprint.paths) {
            if (pa.group !== group) continue;
            for (const sg of pa.segs) {
              const lw = Math.max(1.15, sg.w * v.scale);
              if (sg.type === "C" && sg.cx !== undefined && sg.cy !== undefined && sg.r !== undefined) {
                const [cx, cy] = toScreen(sg.cx, sg.cy);
                ctx.beginPath();
                if (sg.w >= sg.r * 1.9) {
                  ctx.arc(cx, cy, Math.max(1.5, (sg.r + sg.w / 2) * v.scale), 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  ctx.arc(cx, cy, Math.max(1, sg.r * v.scale), 0, Math.PI * 2);
                  ctx.lineWidth = lw;
                  ctx.stroke();
                }
              } else if (sg.pts && sg.pts.length >= 2) {
                ctx.beginPath();
                const [x0, y0] = toScreen(sg.pts[0][0], sg.pts[0][1]);
                ctx.moveTo(x0, y0);
                for (let i = 1; i < sg.pts.length; i++) {
                  const [x1, y1] = toScreen(sg.pts[i][0], sg.pts[i][1]);
                  ctx.lineTo(x1, y1);
                }
                ctx.lineWidth = lw;
                ctx.stroke();
              }
            }
          }
        };

        const drawPads = (
          field: "et" | "eb" | "smt" | "smb" | "pmt" | "pmb",
          fill: string | CanvasPattern | ((p: CompiledPin) => string) | null,
          stroke: string | null,
          lw = 1
        ) => {
          for (const pin of footprint.pins) {
            const gid = pin[field];
            if (!gid) continue;
            const geom = footprint.geoms[gid];
            if (!geom) continue;
            ctx.beginPath();
            for (const poly of geom.polys) {
              if (poly.length >= 3) tracePoly(poly, pin.x, pin.y);
            }
            if (fill) {
              ctx.fillStyle = typeof fill === "function" ? fill(pin) : fill;
              ctx.fill("evenodd");
            }
            if (stroke) {
              ctx.strokeStyle = stroke;
              ctx.lineWidth = lw;
              ctx.stroke();
            }
          }
        };

        drawShapes("dfaBound", pal.dfaBoundFill, pal.dfaBoundStroke, 1);
        drawShapes("placeBound", pal.placeBoundFill, pal.placeBoundStroke, 1.2);
        drawShapes("keepout", pal.keepoutFill, pal.keepoutStroke, 1.2);
        drawShapes("assembly", pal.assemblyFill, pal.assemblyStroke, 1.05);
        drawShapes("other", null, pal.other, 1);

        if (layerVis.solderMask) {
          drawPads(flipX ? "smb" : "smt", pal.solderMaskFill, pal.solderMaskStroke, 1);
          drawShapes("solderMask", pal.solderMaskFill, pal.solderMaskStroke, 1);
        }

        const drawBot = () => {
          if (!layerVis.etchBot) return;
          drawShapes("etchBot", pal.etchBot, null);
          drawPaths("etchBot", pal.etchBot);
          drawPads("eb", pal.etchBot, null);
        };
        const drawTop = () => {
          if (!layerVis.etchTop) return;
          drawShapes("etchTop", pal.etchTop, null);
          drawPaths("etchTop", pal.etchTop);
          drawPads("et", (p) => (p.th ? pal.etchTopTh : pal.etchTop), null);
        };
        if (!flipX) {
          drawBot();
          drawTop();
        } else {
          drawTop();
          drawBot();
        }

        if (layerVis.pasteMask) {
          drawPads(flipX ? "pmb" : "pmt", pastePatternRef.current, pal.pasteMaskStroke, 0.85);
          drawShapes("pasteMask", pastePatternRef.current, pal.pasteMaskStroke, 1);
        }

        drawPaths("dfaBound", pal.dfaBoundStroke);
        drawPaths("placeBound", pal.placeBoundStroke);
        drawPaths("keepout", pal.keepoutStroke);
        drawPaths("other", pal.other);
        drawPaths("assembly", pal.assemblyStroke);
        drawShapes("silk", pal.silk, null);
        drawPaths("silk", pal.silk);

        if (layerVis.drill) {
          for (const pin of footprint.pins) {
            if (!pin.holePts || !pin.hole) continue;
            ctx.beginPath();
            tracePoly(pin.holePts);
            ctx.fillStyle = pal.drillFill;
            ctx.fill();
            ctx.strokeStyle = pal.drillStroke;
            ctx.lineWidth = 1.35;
            ctx.stroke();
            const dPx = Math.min(pin.hole.w, pin.hole.h) * v.scale;
            if (dPx >= 18) {
              const [sx, sy] = toScreen(pin.x, pin.y);
              const arm = Math.min(6, dPx * 0.22);
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(sx - arm, sy);
              ctx.lineTo(sx + arm, sy);
              ctx.moveTo(sx, sy - arm);
              ctx.lineTo(sx, sy + arm);
              ctx.stroke();
            }
          }
        }

        // Authentic Allegro vector strokes via axlText2Lines when present, else monospace fallback
        if (layerVis.text) {
          const drawText = (tx: CompiledText) => {
            const color = tx.isSilk ? pal.textSilk : pal.textAssy;
            if (tx.strokes.length > 0) {
              ctx.strokeStyle = color;
              ctx.lineWidth = Math.max(0.9, tx.pw * v.scale);
              ctx.lineCap = "round";
              ctx.lineJoin = "round";
              ctx.beginPath();
              for (const line of tx.strokes) {
                if (line.length < 2) continue;
                const [x0, y0] = toScreen(line[0][0], line[0][1]);
                ctx.moveTo(x0, y0);
                for (let i = 1; i < line.length; i++) {
                  const [x1, y1] = toScreen(line[i][0], line[i][1]);
                  ctx.lineTo(x1, y1);
                }
              }
              ctx.stroke();
              return;
            }
            const pxH = tx.h * v.scale;
            if (pxH < 7) return;
            const [sx, sy] = toScreen(tx.x, tx.y);
            ctx.save();
            ctx.translate(sx, sy);
            if (flipX) ctx.scale(-1, 1);
            ctx.rotate((-tx.r * Math.PI) / 180);
            if (tx.m) ctx.scale(-1, 1);
            ctx.font = `600 ${Math.min(48, pxH)}px ui-monospace, SFMono-Regular, Consolas, monospace`;
            ctx.textAlign = tx.j.startsWith("C") ? "center" : tx.j.startsWith("R") ? "right" : "left";
            ctx.textBaseline = "bottom";
            ctx.fillStyle = color;
            ctx.fillText(tx.text, 0, 0);
            ctx.restore();
          };
          for (const tx of footprint.texts) drawText(tx);
        }

        if (showPinNum) {
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          for (const pin of footprint.pins) {
            if (!pin.num) continue;
            const bw = (pin.bb[2] - pin.bb[0]) * v.scale;
            const bh = (pin.bb[3] - pin.bb[1]) * v.scale;
            const minD = Math.min(bw, bh);
            const maxD = Math.max(bw, bh);
            if (minD < 11 || maxD < 14) continue;
            const fs = Math.max(9, Math.min(13, minD * 0.66, (maxD * 0.85) / Math.max(1, pin.num.length * 0.62)));
            const [sx, sy] = toScreen(pin.x, pin.y);
            ctx.font = `700 ${fs.toFixed(1)}px ui-monospace, SFMono-Regular, Consolas, monospace`;
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = pal.pinLabelHalo;
            ctx.strokeText(pin.num, sx, sy);
            ctx.fillStyle = pal.pinLabel;
            ctx.fillText(pin.num, sx, sy);
          }
        }

        const highlightPin = (pin: CompiledPin | null, dashed: boolean) => {
          if (!pin) return;
          const gid = pin.et || pin.eb || pin.smt || pin.smb;
          if (!gid) return;
          const geom = footprint.geoms[gid];
          if (!geom) return;
          ctx.save();
          ctx.beginPath();
          for (const poly of geom.polys) tracePoly(poly, pin.x, pin.y);
          ctx.fillStyle = pal.hoverFill;
          ctx.fill("evenodd");
          ctx.strokeStyle = pal.hoverStroke;
          ctx.lineWidth = 2;
          if (dashed) ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.restore();
        };
        const lockedPin = selectedPinIdx !== null ? footprint.pins[selectedPinIdx] || null : null;
        highlightPin(lockedPin, false);
        if (hoverPinRef.current && hoverPinRef.current !== lockedPin) {
          highlightPin(hoverPinRef.current, true);
        }
      }

      if (mode === "overlay" && overlay && overlay.onTop) {
        drawOverlayImage();
      }

      // Calibration markers (Overlay 2-point align)
      if (mode === "overlay" && overlay && calibration.stage !== "idle") {
        const drawMarker = (wx: number, wy: number, label: string, color: string) => {
          const [sx, sy] = toScreen(wx, wy);
          ctx.save();
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(sx - 10, sy);
          ctx.lineTo(sx + 10, sy);
          ctx.moveTo(sx, sy - 10);
          ctx.lineTo(sx, sy + 10);
          ctx.stroke();
          ctx.font = "700 11px ui-monospace, Consolas, monospace";
          ctx.fillText(label, sx + 9, sy - 8);
          ctx.restore();
        };
        calibration.imgPts.forEach((pt, idx) => {
          const [wx, wy] = imageLocalToWorld(overlay, pt);
          drawMarker(wx, wy, `图${idx + 1}`, "#f43f5e");
        });
        if (calibration.imgPts.length === 2) {
          const a = toScreen(...imageLocalToWorld(overlay, calibration.imgPts[0]));
          const b = toScreen(...imageLocalToWorld(overlay, calibration.imgPts[1]));
          ctx.save();
          ctx.strokeStyle = "#f43f5e";
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(a[0], a[1]);
          ctx.lineTo(b[0], b[1]);
          ctx.stroke();
          ctx.restore();
        }
        calibration.fpPts.forEach((pt, idx) => {
          drawMarker(pt[0], pt[1], `盘${idx + 1}`, "#22d3ee");
        });
        if ((calibration.stage === "fp1" || calibration.stage === "fp2") && snapPinRef.current) {
          const [sx, sy] = toScreen(snapPinRef.current.x, snapPinRef.current.y);
          ctx.save();
          ctx.strokeStyle = "#22d3ee";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(sx, sy - 8);
          ctx.lineTo(sx + 8, sy);
          ctx.lineTo(sx, sy + 8);
          ctx.lineTo(sx - 8, sy);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
      }

      // Snap-to-pin measure ruler
      if (measureMode) {
        if (snapPinRef.current) {
          const [sx, sy] = toScreen(snapPinRef.current.x, snapPinRef.current.y);
          ctx.save();
          ctx.strokeStyle = pal.measure;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(sx, sy - 7);
          ctx.lineTo(sx + 7, sy);
          ctx.lineTo(sx, sy + 7);
          ctx.lineTo(sx - 7, sy);
          ctx.closePath();
          ctx.stroke();
          ctx.restore();
        }
        const p1 = measurePtsRef.current[0];
        const p2: Point2 | null =
          measurePtsRef.current[1] ||
          (p1 && hoverWorldRef.current.inside
            ? snapPinRef.current
              ? [snapPinRef.current.x, snapPinRef.current.y]
              : [hoverWorldRef.current.x, hoverWorldRef.current.y]
            : null);
        if (p1 && p2) {
          const [x1, y1] = toScreen(p1[0], p1[1]);
          const [x2, y2] = toScreen(p2[0], p2[1]);
          const dx = Math.abs(p2[0] - p1[0]);
          const dy = Math.abs(p2[1] - p1[1]);
          const dist = Math.hypot(dx, dy);
          ctx.save();
          ctx.strokeStyle = pal.measure;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          for (const [px, py] of [[x1, y1], [x2, y2]]) {
            ctx.fillStyle = pal.measure;
            ctx.beginPath();
            ctx.arc(px, py, 3.5, 0, Math.PI * 2);
            ctx.fill();
          }
          const lbl = `D=${fmtDim(dist, unit)} ${unit} (ΔX ${fmtDim(dx, unit)}, ΔY ${fmtDim(dy, unit)})`;
          setMeasureLabel(lbl);
          ctx.font = "600 11px ui-monospace, SFMono-Regular, Consolas, monospace";
          const tw = ctx.measureText(lbl).width;
          const mx = (x1 + x2) / 2;
          const my = (y1 + y2) / 2 - 14;
          ctx.fillStyle = pal.measureBg;
          ctx.strokeStyle = pal.measure;
          ctx.lineWidth = 1;
          ctx.fillRect(mx - tw / 2 - 6, my - 9, tw + 12, 18);
          ctx.strokeRect(mx - tw / 2 - 6, my - 9, tw + 12, 18);
          ctx.fillStyle = pal.measure;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, mx, my);
          ctx.restore();
        }
      }

      // Scale bar state update
      const uf = unit === "mil" ? 0.0254 : 1;
      const stepUnits = niceGridStep(78 / (v.scale * uf));
      const barPx = Math.max(18, Math.min(150, Math.round(stepUnits * uf * v.scale)));
      const numLabel =
        stepUnits >= 1 ? String(Math.round(stepUnits * 100) / 100) : stepUnits.toFixed(2).replace(/0+$/, "");
      const zoomPct = Math.round((v.scale / 3.78) * 100);
      setScaleInfo((prev) =>
        prev.px === barPx && prev.label === `${numLabel} ${unit}` && prev.zoomPct === zoomPct
          ? prev
          : { px: barPx, label: `${numLabel} ${unit}`, zoomPct }
      );
    }, [
      isDark,
      showGrid,
      showOrigin,
      unit,
      toScreen,
      toWorld,
      mode,
      overlay,
      flipX,
      footprint,
      compareFootprint,
      diffResult,
      diffOptions,
      layerVis,
      showPinNum,
      selectedPinIdx,
      calibration,
      measureMode
    ]);

    drawRef.current = draw;
    fitViewRef.current = fitView;

    useLayoutEffect(() => {
      pastePatternRef.current = null;
      draw();
    }, [isDark, draw]);

    useEffect(() => {
      const key = footprint ? `${footprint.name}:${footprint.sourceKind}:${mode === "diff" ? compareFootprint?.name || "" : ""}` : "";
      if (key && key !== lastFitKeyRef.current) {
        lastFitKeyRef.current = key;
        fitView();
      } else {
        draw();
      }
    }, [footprint, compareFootprint, mode, fitView, draw]);

    useEffect(() => {
      const wrap = wrapRef.current;
      if (!wrap) return;
      const obs = new ResizeObserver(() => {
        if (resizeRafRef.current !== null) {
          window.cancelAnimationFrame(resizeRafRef.current);
        }
        resizeRafRef.current = window.requestAnimationFrame(() => {
          resizeRafRef.current = null;
          const rect = wrap.getBoundingClientRect();
          const w = rect.width;
          const h = rect.height;
          if (w < 20 || h < 20) return;
          const prev = lastSizeRef.current;
          if (prev.w > 0 && prev.h > 0) {
            const dw = w - prev.w;
            const dh = h - prev.h;
            if (!userInteractedRef.current && (Math.abs(dw) > 2 || Math.abs(dh) > 2)) {
              fitViewRef.current();
              return;
            }
            if (Math.abs(dw) > 0.5 || Math.abs(dh) > 0.5) {
              viewRef.current = {
                ...viewRef.current,
                cx: viewRef.current.cx + dw / 2,
                cy: viewRef.current.cy + dh / 2
              };
            }
          }
          lastSizeRef.current = { w, h };
          drawRef.current();
        });
      });
      obs.observe(wrap);
      return () => {
        obs.disconnect();
        if (resizeRafRef.current !== null) {
          window.cancelAnimationFrame(resizeRafRef.current);
          resizeRafRef.current = null;
        }
      };
    }, []);

    useEffect(() => {
      if (!measureMode) {
        measurePtsRef.current = [];
        snapPinRef.current = null;
        setMeasureLabel("");
        draw();
      }
    }, [measureMode, draw]);

    const findPinAt = (wx: number, wy: number): CompiledPin | null => {
      if (!footprint) return null;
      const tol = 3 / viewRef.current.scale;
      for (const pin of footprint.hitOrder) {
        const lx = wx - pin.x;
        const ly = wy - pin.y;
        if (lx < pin.bb[0] - tol || lx > pin.bb[2] + tol || ly < pin.bb[1] - tol || ly > pin.bb[3] + tol) continue;
        const gid = pin.et || pin.eb || pin.smt || pin.smb;
        if (!gid) continue;
        const geom = footprint.geoms[gid];
        if (!geom) continue;
        for (const poly of geom.polys) {
          if (pointInPoly(lx, ly, poly)) return pin;
        }
      }
      return null;
    };

    const findSnapPin = (sx: number, sy: number): CompiledPin | null => {
      if (!footprint) return null;
      let best: CompiledPin | null = null;
      let bestD = 15;
      for (const pin of footprint.pins) {
        const [px, py] = toScreen(pin.x, pin.y);
        const d = Math.hypot(px - sx, py - sy);
        if (d < bestD) {
          bestD = d;
          best = pin;
        }
      }
      return best;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.setPointerCapture(e.pointerId);
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointersRef.current.size === 2) {
        dragRef.current.active = false;
        const [a, b] = [...pointersRef.current.values()];
        pinchRef.current = { dist0: Math.hypot(b.x - a.x, b.y - a.y), scale0: viewRef.current.scale };
        return;
      }
      if (e.button === 2 && measureMode) {
        measurePtsRef.current = [];
        setMeasureLabel("");
        draw();
        return;
      }
      if (e.button === 0 || e.button === 1) {
        const moveOv =
          mode === "overlay" &&
          overlay &&
          calibration.stage === "idle" &&
          e.button === 0 &&
          (moveOverlayActive || e.shiftKey);
        dragRef.current = {
          active: true,
          moved: false,
          kind: moveOv ? "overlay" : "pan",
          startX: e.clientX,
          startY: e.clientY,
          origCx: moveOv && overlay ? overlay.centerX : viewRef.current.cx,
          origCy: moveOv && overlay ? overlay.centerY : viewRef.current.cy
        };
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (pointersRef.current.has(e.pointerId)) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (pointersRef.current.size === 2 && pinchRef.current.dist0 > 0) {
        const [a, b] = [...pointersRef.current.values()];
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const mx = (a.x + b.x) / 2 - rect.left;
        const my = (a.y + b.y) / 2 - rect.top;
        const v = viewRef.current;
        const next = Math.max(1.5, Math.min(2400, pinchRef.current.scale0 * (d / pinchRef.current.dist0)));
        const ratio = next / v.scale;
        viewRef.current = { scale: next, cx: mx - (mx - v.cx) * ratio, cy: my - (my - v.cy) * ratio };
        userInteractedRef.current = true;
        draw();
        return;
      }

      const [wx, wy] = toWorld(sx, sy);
      hoverWorldRef.current = { x: wx, y: wy, inside: true };
      setCoordText(`X: ${fmtDim(wx, unit)}  Y: ${fmtDim(wy, unit)} ${unit}`);

      if (dragRef.current.active) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        if (Math.hypot(dx, dy) > 3) dragRef.current.moved = true;
        if (dragRef.current.moved) {
          if (dragRef.current.kind === "overlay") {
            const sc = viewRef.current.scale;
            const dWx = ((flipX ? -1 : 1) * dx) / sc;
            const dWy = -dy / sc;
            const nextCx = dragRef.current.origCx + dWx;
            const nextCy = dragRef.current.origCy + dWy;
            onOverlayChange((prev) => (prev ? { ...prev, centerX: nextCx, centerY: nextCy } : null));
          } else {
            viewRef.current.cx = dragRef.current.origCx + dx;
            viewRef.current.cy = dragRef.current.origCy + dy;
            userInteractedRef.current = true;
            draw();
          }
          return;
        }
      }

      const wantsSnap = measureMode || (mode === "overlay" && (calibration.stage === "fp1" || calibration.stage === "fp2"));
      if (wantsSnap) {
        snapPinRef.current = findSnapPin(sx, sy);
        draw();
      } else if (mode !== "diff") {
        const hit = findPinAt(wx, wy);
        if (hit !== hoverPinRef.current) {
          hoverPinRef.current = hit;
          setHoverBadge(hit);
          onHoverPin(hit);
          draw();
        }
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
      pointersRef.current.delete(e.pointerId);
      const wasClick = dragRef.current.active && !dragRef.current.moved && e.button === 0;
      dragRef.current.active = false;
      if (!wasClick) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wy] = toWorld(sx, sy);

      if (mode === "overlay" && overlay && calibration.stage !== "idle") {
        if (calibration.stage === "img1") {
          onCalibrationChange({ stage: "img2", imgPts: [worldToImageLocal(overlay, wx, wy)], fpPts: [] });
          return;
        }
        if (calibration.stage === "img2" && calibration.imgPts.length === 1) {
          onCalibrationChange({
            stage: "fp1",
            imgPts: [calibration.imgPts[0], worldToImageLocal(overlay, wx, wy)],
            fpPts: []
          });
          return;
        }
        const sp = findSnapPin(sx, sy);
        const pt: Point2 = sp ? [sp.x, sp.y] : [wx, wy];
        if (calibration.stage === "fp1" && calibration.imgPts.length === 2) {
          onCalibrationChange({ stage: "fp2", imgPts: calibration.imgPts, fpPts: [pt] });
          return;
        }
        if (calibration.stage === "fp2" && calibration.imgPts.length === 2 && calibration.fpPts.length === 1) {
          onCompletePinCalibration(
            [calibration.imgPts[0], calibration.imgPts[1]],
            [calibration.fpPts[0], pt]
          );
          return;
        }
      }

      if (measureMode) {
        const sp = findSnapPin(sx, sy);
        const pt: Point2 = sp ? [sp.x, sp.y] : [wx, wy];
        if (measurePtsRef.current.length >= 2) {
          measurePtsRef.current = [pt];
          setMeasureLabel("");
        } else {
          measurePtsRef.current = [...measurePtsRef.current, pt];
        }
        draw();
        return;
      }

      if (mode !== "diff") {
        const hit = findPinAt(wx, wy);
        onSelectPin(hit);
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const v = viewRef.current;
      const next = Math.max(1.5, Math.min(2400, v.scale * factor));
      const ratio = next / v.scale;
      viewRef.current = { scale: next, cx: mx - (mx - v.cx) * ratio, cy: my - (my - v.cy) * ratio };
      userInteractedRef.current = true;
      draw();
    };

    const calibPrompt =
      calibration.stage === "img1"
        ? "校准 1/4：点击规格书截图上的第 1 个参考点"
        : calibration.stage === "img2"
          ? "校准 2/4：点击规格书截图上的第 2 个参考点"
          : calibration.stage === "fp1"
            ? "校准 3/4：点击封装上对应的第 1 个焊盘中心（或在右侧直接输入距离标定）"
            : calibration.stage === "fp2"
              ? "校准 4/4：点击封装上对应的第 2 个焊盘中心完成对齐"
              : "";

    const cursorClass =
      calibration.stage !== "idle" || measureMode
        ? "cursor-crosshair"
        : mode === "overlay" && overlay && moveOverlayActive
          ? "cursor-move"
          : "cursor-grab active:cursor-grabbing";

    return (
      <div
        ref={wrapRef}
        className={cn(
          "relative h-full w-full min-h-[260px] overflow-hidden",
          isDragOver && "ring-2 ring-primary ring-inset"
        )}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) {
            e.preventDefault();
            setIsDragOver(true);
          }
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith("image/"));
          if (file) onDropOverlayFile(file);
        }}
      >
        <canvas
          ref={canvasRef}
          className={cn("block h-full w-full touch-none", cursorClass)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            hoverWorldRef.current.inside = false;
            if (hoverPinRef.current) {
              hoverPinRef.current = null;
              setHoverBadge(null);
              onHoverPin(null);
              draw();
            }
          }}
          onWheel={handleWheel}
          onContextMenu={(e) => {
            if (measureMode) e.preventDefault();
          }}
        />

        {/* Loading overlay */}
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/75">
            <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs shadow-sm">
              <IconPlaceholder lucide="Loader2" hugeicons="Loading03Icon" remixicon="RiLoader4Line" className="size-4 animate-spin text-primary" />
              <span>{loadingLabel || "正在通过 Allegro 无头引擎读取几何..."}</span>
            </div>
          </div>
        )}

        {/* Empty / Error state */}
        {!loading && !footprint && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
            <IconPlaceholder
              lucide={errorText ? "AlertTriangle" : "CircuitBoard"}
              hugeicons={errorText ? "Alert02Icon" : "ChipIcon"}
              remixicon={errorText ? "RiAlertLine" : "RiCpuLine"}
              className={cn("size-8", errorText ? "text-destructive" : "opacity-40")}
            />
            <div className="max-w-sm break-words">
              {errorText || "从左侧选择任意封装查看 2D 几何（支持滚轮缩放、拖拽平移、测距、Datasheet 叠图与 Visual Diff）"}
            </div>
          </div>
        )}

        {/* Calibration HUD */}
        {calibPrompt && (
          <div className="absolute top-2.5 left-1/2 flex max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-md border border-primary/50 bg-card/95 px-3 py-1.5 text-xs shadow-sm">
            <span className="truncate font-medium text-foreground">{calibPrompt}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 text-[11px]"
              onClick={() => onCalibrationChange({ stage: "idle", imgPts: [], fpPts: [] })}
            >
              取消
            </Button>
          </div>
        )}

        {/* Measure HUD */}
        {!calibPrompt && measureMode && (
          <div className="absolute top-2.5 left-1/2 flex max-w-[92%] -translate-x-1/2 items-center gap-2 rounded-md border border-border bg-card/95 px-3 py-1 font-mono text-xs tabular-nums shadow-sm">
            <span className="truncate">{measureLabel || "点击起点（自动吸附焊盘中心，右键清除）"}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 font-sans text-[11px]"
              onClick={() => {
                measurePtsRef.current = [];
                setMeasureLabel("");
                draw();
              }}
            >
              清除
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-5 px-1.5 font-sans text-[11px]"
              onClick={() => onMeasureModeChange(false)}
            >
              退出
            </Button>
          </div>
        )}

        {/* Hover Pin Tooltip */}
        {hoverBadge && !measureMode && calibration.stage === "idle" && mode !== "diff" && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 rounded-md border border-border bg-card/92 px-2.5 py-1.5 font-mono text-[11px] tabular-nums shadow-sm">
            <div className="font-semibold text-foreground">
              Pin {hoverBadge.num || "MECH"}{" "}
              <span className="font-normal text-muted-foreground">
                {hoverBadge.th ? "PTH" : "SMD"}
                {hoverBadge.hole
                  ? ` · 孔 ${fmtDim(hoverBadge.hole.w, unit, 2)}×${fmtDim(hoverBadge.hole.h, unit, 2)}`
                  : ""}
              </span>
            </div>
            <div className="text-muted-foreground">{hoverBadge.ps}</div>
          </div>
        )}

        {/* Diff legend */}
        {mode === "diff" && footprint && compareFootprint && (
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex flex-wrap items-center gap-2.5 rounded-md border border-border bg-card/92 px-2.5 py-1 text-[11px] shadow-sm">
            <span className="flex items-center gap-1 font-mono">
              <span className="size-2.5 rounded-xs bg-red-400" />A: {footprint.name}
            </span>
            <span className="flex items-center gap-1 font-mono">
              <span className="size-2.5 rounded-xs bg-cyan-400" />B: {compareFootprint.name}
            </span>
            <span className="flex items-center gap-1">
              <span className="size-2.5 rounded-xs border border-amber-400 bg-transparent" />位移/变更
            </span>
          </div>
        )}

        {/* Bottom-left Scale Bar */}
        <div className="pointer-events-none absolute bottom-2.5 left-2.5 flex items-center gap-2 rounded border border-border/80 bg-card/90 px-2 py-0.5 font-mono text-[11px] tabular-nums">
          <span
            className="inline-block h-1.5 border-x-2 border-b-2 border-foreground"
            style={{ width: `${scaleInfo.px}px` }}
          />
          <span>{scaleInfo.label}</span>
        </div>

        {/* Bottom-right Coordinate Readout */}
        <div className="pointer-events-none absolute right-2.5 bottom-2.5 flex items-center gap-2.5 rounded border border-border/80 bg-card/90 px-2 py-0.5 font-mono text-[11px] tabular-nums">
          <span>{coordText}</span>
          <span className="hidden sm:inline text-muted-foreground">{scaleInfo.zoomPct}%</span>
        </div>
      </div>
    );
  }
);
