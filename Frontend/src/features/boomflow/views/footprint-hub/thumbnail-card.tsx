import { memo, useLayoutEffect, useRef } from "react";

import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { SHADCN_ITEM_RADIUS } from "@/features/boomflow/constants";
import type { FootprintCatalogItem } from "@/features/boomflow/types";
import { cn } from "@/lib/utils";

import { drawMiniThumbnail, fmtDim } from "./geometry";

// Stagger resize-triggered thumbnail canvas redraws across animation frames (max 4 per frame)
// so revealing a virtualized grid after wide/narrow switching never stalls the landing frame.
const THUMB_REDRAW_QUEUE = new Map<HTMLCanvasElement, () => void>();
let thumbRedrawRaf: number | null = null;

function flushThumbRedrawQueue() {
  thumbRedrawRaf = null;
  let budget = 4;
  for (const [canvas, run] of THUMB_REDRAW_QUEUE) {
    THUMB_REDRAW_QUEUE.delete(canvas);
    run();
    budget -= 1;
    if (budget <= 0) break;
  }
  if (THUMB_REDRAW_QUEUE.size > 0) {
    thumbRedrawRaf = window.requestAnimationFrame(flushThumbRedrawQueue);
  }
}

function scheduleThumbRedraw(canvas: HTMLCanvasElement, run: () => void) {
  THUMB_REDRAW_QUEUE.set(canvas, run);
  if (thumbRedrawRaf === null) {
    thumbRedrawRaf = window.requestAnimationFrame(flushThumbRedrawQueue);
  }
}

function cancelThumbRedraw(canvas: HTMLCanvasElement) {
  THUMB_REDRAW_QUEUE.delete(canvas);
}

interface ThumbnailCardProps {
  item: FootprintCatalogItem;
  selected: boolean;
  checked: boolean;
  unit: "mm" | "mil";
  isDark: boolean;
  compact?: boolean;
  onSelect: (id: string) => void;
  onToggleCheck: (id: string, checked: boolean) => void;
}

export const ThumbnailCard = memo(function ThumbnailCard({
  item,
  selected,
  checked,
  unit,
  isDark,
  compact = false,
  onSelect,
  onToggleCheck
}: ThumbnailCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const errCount = item.issues.filter((i) => i.severity === "error").length;
  const warnCount = item.issues.filter((i) => i.severity === "warn").length;

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (compact || !canvas || !item.preview) return;
    const preview = item.preview;
    let lastW = Math.round(canvas.clientWidth);
    let lastH = Math.round(canvas.clientHeight);
    if (lastW >= 10 && lastH >= 10) {
      drawMiniThumbnail(canvas, preview, isDark, lastW, lastH);
    }
    if (typeof ResizeObserver === "undefined") return;
    const obs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const w = Math.round(rect ? rect.width : canvas.clientWidth);
      const h = Math.round(rect ? rect.height : canvas.clientHeight);
      if (w < 10 || h < 10 || (w === lastW && h === lastH)) return;
      lastW = w;
      lastH = h;
      scheduleThumbRedraw(canvas, () => {
        drawMiniThumbnail(canvas, preview, isDark, lastW, lastH);
      });
    });
    obs.observe(canvas);
    return () => {
      obs.disconnect();
      cancelThumbRedraw(canvas);
    };
  }, [compact, item.preview, isDark]);

  const sourceBadge =
    item.sourceKind === "both"
      ? item.psmOutdated
        ? { text: "过期", cls: "border-amber-500/40 text-amber-600 dark:text-amber-400" }
        : { text: "DRA+PSM", cls: "border-emerald-500/35 text-emerald-600 dark:text-emerald-400" }
      : item.sourceKind === "dra_only"
        ? { text: "仅 DRA", cls: "border-sky-500/40 text-sky-600 dark:text-sky-400" }
        : { text: "仅 PSM", cls: "border-border text-muted-foreground" };

  if (compact) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(item.id);
          }
        }}
        className={cn(
          "group flex h-[46px] items-center gap-2 border px-2 py-1.5 text-xs transition-colors cursor-pointer",
          SHADCN_ITEM_RADIUS,
          selected
            ? "border-primary bg-primary/10 text-foreground"
            : "border-transparent hover:border-border hover:bg-muted/50 text-foreground"
        )}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="flex shrink-0 items-center"
        >
          <Checkbox
            checked={checked}
            disabled={!item.draPath}
            onCheckedChange={(v) => onToggleCheck(item.id, v === true)}
            aria-label={item.name}
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate font-mono font-medium" title={item.name}>
              {item.name}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {errCount > 0 && (
                <span className="size-2 rounded-full bg-destructive" title={`${errCount} 错误`} />
              )}
              {errCount === 0 && warnCount > 0 && (
                <span className="size-2 rounded-full bg-amber-500" title={`${warnCount} 警告`} />
              )}
            </div>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            <span>
              {item.indexed
                ? `${item.pinCount}P · ${item.mountType}${item.estimatedPitchMm ? ` · P${fmtDim(item.estimatedPitchMm, unit, 2)}` : ""}`
                : sourceBadge.text}
            </span>
            <span>
              {item.indexed && !item.loadError
                ? `${fmtDim(item.widthMm, unit, 1)}×${fmtDim(item.heightMm, unit, 1)}`
                : "未索引"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(item.id);
        }
      }}
      className={cn(
        "group relative flex h-[152px] flex-col overflow-hidden border bg-card transition-colors cursor-pointer",
        SHADCN_ITEM_RADIUS,
        selected
          ? "border-primary ring-1 ring-primary/40"
          : "border-border/80 hover:border-foreground/30"
      )}
    >
      <div className="relative h-24 w-full shrink-0 overflow-hidden border-b border-border/60 bg-muted/30">
        {item.preview ? (
          <canvas ref={canvasRef} className="block h-full w-full" />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground">
            <IconPlaceholder
              lucide={item.loadError ? "AlertTriangle" : "CircuitBoard"}
              hugeicons={item.loadError ? "Alert02Icon" : "ChipIcon"}
              remixicon={item.loadError ? "RiAlertLine" : "RiCpuLine"}
              className={cn("size-4", item.loadError ? "text-destructive" : "opacity-50")}
            />
            <span>{item.loadError ? "加载失败" : "点击预览"}</span>
          </div>
        )}
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className={cn(
            "absolute top-1.5 left-1.5 flex items-center justify-center rounded bg-background/90 p-0.5 transition-opacity",
            checked ? "opacity-100" : "opacity-0 group-hover:opacity-100",
            !item.draPath && "hidden"
          )}
        >
          <Checkbox
            checked={checked}
            onCheckedChange={(v) => onToggleCheck(item.id, v === true)}
            aria-label={item.name}
          />
        </div>
        {(errCount > 0 || warnCount > 0) && (
          <span
            className={cn(
              "absolute top-1.5 right-1.5 rounded px-1 py-0.5 font-mono text-[10px] font-medium leading-none",
              errCount > 0
                ? "bg-destructive/90 text-destructive-foreground"
                : "bg-amber-500/90 text-zinc-950"
            )}
          >
            {errCount > 0 ? `!${errCount}` : `⚠${warnCount}`}
          </span>
        )}
      </div>
      <div className="space-y-1 p-2">
        <div className="truncate font-mono text-xs font-medium" title={item.name}>
          {item.name}
        </div>
        <div className="flex items-center justify-between gap-1 text-[11px]">
          <Badge variant="outline" className={cn("h-4 px-1 font-mono text-[10px] font-normal", sourceBadge.cls)}>
            {sourceBadge.text}
          </Badge>
          <span className="truncate font-mono tabular-nums text-muted-foreground">
            {item.indexed && !item.loadError
              ? `${item.pinCount}P · ${fmtDim(item.widthMm, unit, 1)}×${fmtDim(item.heightMm, unit, 1)}`
              : item.draSize > 0
                ? `${Math.round(item.draSize / 1024)}K`
                : `${Math.round(item.psmSize / 1024)}K`}
          </span>
        </div>
      </div>
    </div>
  );
});
