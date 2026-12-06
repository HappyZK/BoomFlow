import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import type { LcscFootprintIr, LcscPadIr } from "@/features/boomflow/types";
import { cn } from "@/lib/utils";
import { useSvgPanZoom } from "./use-svg-pan-zoom";

interface LcscFootprintPreviewSvgProps {
  footprint: LcscFootprintIr;
  className?: string;
}

export function LcscFootprintPreviewSvg({
  footprint,
  className,
}: LcscFootprintPreviewSvgProps) {
  const { baseBox, strokeUnit } = useMemo(() => {
    const d = footprint.dimensions;
    const minX = d.bboxMinXMm;
    const maxX = d.bboxMaxXMm;
    const minY = d.bboxMinYMm;
    const maxY = d.bboxMaxYMm;
    const spanX = Math.max(1.5, maxX - minX);
    const spanY = Math.max(1.5, maxY - minY);
    const margin = Math.max(spanX, spanY) * 0.16 + 0.5;
    // Flip Y for SVG (Allegro is Y-up, SVG is Y-down)
    const vbX = minX - margin;
    const vbY = -maxY - margin;
    const vbW = spanX + margin * 2;
    const vbH = spanY + margin * 2;
    const su = Math.max(0.03, Math.max(vbW, vbH) * 0.006);
    return {
      baseBox: { x: vbX, y: vbY, w: vbW, h: vbH },
      strokeUnit: su,
    };
  }, [footprint.dimensions]);

  const { bindSvg, viewBox, isTransformed, reset, handlers } = useSvgPanZoom(baseBox);

  const resolveStrokeWidth = (rawWidthMm: number | undefined, maxFactor = 3.2): number => {
    const minSw = strokeUnit * 0.75;
    const maxSw = Math.max(strokeUnit * maxFactor, 0.22);
    if (typeof rawWidthMm !== "number" || !Number.isFinite(rawWidthMm) || rawWidthMm <= 0) {
      return strokeUnit;
    }
    return Math.min(Math.max(rawWidthMm, minSw), maxSw);
  };

  const renderGraphic = (g: LcscFootprintIr["graphics"][number], idx: number) => {
    if (g.kind === "polygon") {
      const pts = g.points.map(([x, y]) => `${x},${-y}`).join(" ");
      if (g.layer === "placeBoundTop") {
        return (
          <polygon
            key={`g-${idx}`}
            points={pts}
            fill="rgba(168, 85, 247, 0.07)"
            stroke="#a855f7"
            strokeWidth={strokeUnit * 0.65}
            strokeDasharray={`${strokeUnit * 2.5} ${strokeUnit * 1.8}`}
          />
        );
      }
      return (
        <polygon
          key={`g-${idx}`}
          points={pts}
          fill={
            g.filled
              ? g.layer === "silkTop"
                ? "rgba(250, 204, 21, 0.85)"
                : "rgba(148, 163, 184, 0.16)"
              : "none"
          }
          stroke={g.layer === "silkTop" ? "#facc15" : "#64748b"}
          strokeWidth={strokeUnit * 0.7}
          strokeOpacity={g.layer === "silkTop" ? 0.95 : 0.55}
        />
      );
    }
    if (g.kind === "polyline") {
      const pts = g.points.map(([x, y]) => `${x},${-y}`).join(" ");
      const color =
        g.layer === "silkTop"
          ? "#facc15"
          : g.layer === "assemblyTop"
            ? "#94a3b8"
            : "#475569";
      return (
        <polyline
          key={`g-${idx}`}
          points={pts}
          fill="none"
          stroke={color}
          strokeWidth={resolveStrokeWidth(g.widthMm)}
          strokeOpacity={g.layer === "silkTop" ? 0.95 : 0.65}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    }
    if (g.kind === "circle") {
      if (!Number.isFinite(g.cxMm) || !Number.isFinite(g.cyMm) || !Number.isFinite(g.radiusMm)) {
        return null;
      }
      const color = g.layer === "silkTop" ? "#facc15" : "#94a3b8";
      const sw = resolveStrokeWidth(g.widthMm);
      const isPinDot = g.layer === "silkTop" && g.radiusMm <= sw * 1.35;
      return (
        <circle
          key={`g-${idx}`}
          cx={g.cxMm}
          cy={-g.cyMm}
          r={Math.max(g.radiusMm, strokeUnit * 0.9)}
          fill={isPinDot ? color : "none"}
          stroke={color}
          strokeWidth={isPinDot ? strokeUnit * 0.5 : sw}
          strokeOpacity={g.layer === "silkTop" ? 0.95 : 0.65}
        />
      );
    }
    return null;
  };

  return (
    <div className={cn("relative h-full w-full select-none", className)}>
      {isTransformed && (
        <Button
          type="button"
          variant="outline"
          size="icon-xs"
          onClick={reset}
          title="重置视图"
          className="absolute bottom-1.5 right-1.5 z-10 border-white/15 bg-zinc-900/80 text-zinc-200 backdrop-blur hover:bg-zinc-800 hover:text-white"
        >
          <IconPlaceholder
            lucide="RotateCcw"
            hugeicons="ArrowReloadHorizontalIcon"
            remixicon="RiRefreshLine"
            className="size-3.5"
          />
        </Button>
      )}

      <svg
        ref={bindSvg}
        viewBox={viewBox}
        className="h-full w-full cursor-grab bg-[#090d16] active:cursor-grabbing"
        xmlns="http://www.w3.org/2000/svg"
        {...handlers}
      >
        {/* Crosshair at origin (0, 0) */}
        <line
          x1={-strokeUnit * 6}
          y1={0}
          x2={strokeUnit * 6}
          y2={0}
          stroke="#334155"
          strokeWidth={strokeUnit * 0.6}
        />
        <line
          x1={0}
          y1={-strokeUnit * 6}
          x2={0}
          y2={strokeUnit * 6}
          stroke="#334155"
          strokeWidth={strokeUnit * 0.6}
        />

        {/* Underlay: PlaceBound & Assembly graphics */}
        {footprint.graphics.map((g, idx) =>
          g.layer !== "silkTop" ? renderGraphic(g, idx) : null
        )}

        {/* Pads */}
        {footprint.pads.map((pad, idx) => (
          <PadSvgItem
            key={`pad-${pad.number}-${idx}`}
            pad={pad}
            strokeUnit={strokeUnit}
            showLabel={footprint.pads.length <= 48}
          />
        ))}

        {/* NPTH Holes */}
        {footprint.holes.map((hole, idx) => (
          <g key={`hole-${idx}`}>
            <circle
              cx={hole.xMm}
              cy={-hole.yMm}
              r={hole.diameterMm / 2}
              fill="#020617"
              stroke="#38bdf8"
              strokeWidth={strokeUnit * 1.1}
            />
            <line
              x1={hole.xMm - hole.diameterMm * 0.35}
              y1={-hole.yMm}
              x2={hole.xMm + hole.diameterMm * 0.35}
              y2={-hole.yMm}
              stroke="#38bdf8"
              strokeWidth={strokeUnit * 0.6}
            />
            <line
              x1={hole.xMm}
              y1={-hole.yMm - hole.diameterMm * 0.35}
              x2={hole.xMm}
              y2={-hole.yMm + hole.diameterMm * 0.35}
              stroke="#38bdf8"
              strokeWidth={strokeUnit * 0.6}
            />
          </g>
        ))}

        {/* Overlay: Crisp Silkscreen graphics */}
        {footprint.graphics.map((g, idx) =>
          g.layer === "silkTop" ? renderGraphic(g, idx) : null
        )}
      </svg>
    </div>
  );
}

function PadSvgItem({
  pad,
  strokeUnit,
  showLabel,
}: {
  pad: LcscPadIr;
  strokeUnit: number;
  showLabel: boolean;
}) {
  const cx = pad.xMm;
  const cy = -pad.yMm;
  // Allegro CCW rotation becomes CW in SVG Y-down -> negate angle
  const transform =
    pad.rotationDeg !== 0 ? `rotate(${-pad.rotationDeg} ${cx} ${cy})` : undefined;

  const fillColor =
    pad.layer === "multi"
      ? "#f97316"
      : pad.layer === "bottom"
        ? "#3b82f6"
        : "#ef4444";

  const labelFontSize = Math.max(
    0.16,
    Math.min(pad.widthMm, pad.heightMm) * 0.42
  );

  return (
    <g transform={transform}>
      {pad.shape.kind === "circle" && (
        <circle
          cx={cx}
          cy={cy}
          r={Math.max(pad.widthMm, pad.heightMm) / 2}
          fill={fillColor}
          fillOpacity={0.88}
        />
      )}
      {pad.shape.kind === "rect" && (
        <rect
          x={cx - pad.widthMm / 2}
          y={cy - pad.heightMm / 2}
          width={pad.widthMm}
          height={pad.heightMm}
          fill={fillColor}
          fillOpacity={0.88}
        />
      )}
      {pad.shape.kind === "oblong" && (
        <rect
          x={cx - pad.widthMm / 2}
          y={cy - pad.heightMm / 2}
          width={pad.widthMm}
          height={pad.heightMm}
          rx={Math.min(pad.widthMm, pad.heightMm) / 2}
          ry={Math.min(pad.widthMm, pad.heightMm) / 2}
          fill={fillColor}
          fillOpacity={0.88}
        />
      )}
      {pad.shape.kind === "polygon" && (
        <polygon
          points={pad.shape.points.map(([px, py]) => `${cx + px},${cy - py}`).join(" ")}
          fill={fillColor}
          fillOpacity={0.88}
          stroke="#fca5a5"
          strokeWidth={strokeUnit * 0.4}
        />
      )}

      {/* Drill hole or true slot */}
      {pad.drill && pad.drill.kind === "circle" && (
        <circle
          cx={cx}
          cy={cy}
          r={pad.drill.diameterMm / 2}
          fill="#090d16"
          stroke="#fde047"
          strokeWidth={strokeUnit * 0.6}
        />
      )}
      {pad.drill &&
        (pad.drill.kind === "ovalSlot" || pad.drill.kind === "rectSlot") && (() => {
          const vertical =
            Math.abs(pad.drill.slotRotationDeg - 90) < 45 ||
            Math.abs(pad.drill.slotRotationDeg - 270) < 45;
          const sw = vertical ? pad.drill.diameterMm : pad.drill.slotLengthMm;
          const sh = vertical ? pad.drill.slotLengthMm : pad.drill.diameterMm;
          const r = pad.drill.kind === "ovalSlot" ? Math.min(sw, sh) / 2 : 0;
          return (
            <rect
              x={cx - sw / 2}
              y={cy - sh / 2}
              width={sw}
              height={sh}
              rx={r}
              ry={r}
              fill="#090d16"
              stroke="#fde047"
              strokeWidth={strokeUnit * 0.7}
            />
          );
        })()}

      {/* Pin number */}
      {showLabel && pad.number && (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#ffffff"
          fontSize={labelFontSize}
          fontWeight={600}
          className="pointer-events-none select-none"
        >
          {pad.number}
        </text>
      )}
    </g>
  );
}
