import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { COMPACT_WINDOW_WIDTH, SKILL_TOOL_ITEMS } from "@/features/boomflow/constants";
import { useToolUsageStore } from "@/features/boomflow/stores/tool-usage-store";
import type { AppView } from "@/features/boomflow/types";
import {
  isWindowExpandedByTool,
  loadWideModePref,
  setWindowExpandedByTool
} from "@/features/boomflow/utils";
import { GenericToolView } from "@/features/boomflow/views/generic-tool-view";
import { HomeView } from "@/features/boomflow/views/home-view";
import { SettingsView } from "@/features/boomflow/views/settings-view";
import { SilkToolView } from "@/features/boomflow/views/silk-tool-view";
import { CalculatorView } from "@/features/boomflow/views/calculator-view";
import { ExportSymbolView } from "@/features/boomflow/views/export-symbol-view";
import { AutoViaView } from "@/features/boomflow/views/auto-via-view";
import { DiffViaKeepoutView } from "@/features/boomflow/views/diff-via-keepout-view";
import { PadCornerVoidView } from "@/features/boomflow/views/pad-corner-void-view";
import { ColorPresetView } from "@/features/boomflow/views/color-preset-view";
import { LibPathView } from "@/features/boomflow/views/lib-path-view";
import { EnvShortcutView } from "@/features/boomflow/views/env-shortcut-view";
import { QuickGridsView } from "@/features/boomflow/views/quick-grids-view";
import { QuickExportView } from "@/features/boomflow/views/quick-export-view";
import { AddDynShapeView } from "@/features/boomflow/views/add-dyn-shape-view";
import { CaptureOffpageView } from "@/features/boomflow/views/capture-offpage-view";
import { CapturePartAnnotationView } from "@/features/boomflow/views/capture-part-annotation-view";
import { CapturePropertyManagerView } from "@/features/boomflow/views/capture-property-manager-view";
import { CaptureReannotateView } from "@/features/boomflow/views/capture-reannotate-view";
import { LibraryCreatorView } from "@/features/boomflow/views/library-creator/library-creator-view";
import { CustomSkillView } from "@/features/boomflow/views/custom-skill-view";
import { FootprintHubView } from "@/features/boomflow/views/footprint-hub/footprint-hub-view";
import { IbomView } from "@/features/boomflow/views/ibom/ibom-view";
import { PcbDiffView } from "@/features/boomflow/views/pcb-diff/pcb-diff-view";

const FLEX_FILL_TOOL_IDS = new Set([
  "footprint-hub",
  "ibom",
  "pcb-diff",
  "lib-path",
  "env-shortcut",
  "export-symbol",
  "capture-property-manager"
]);

const FULL_WIDTH_TOOL_IDS = new Set([
  "footprint-hub",
  "ibom",
  "pcb-diff",
  "capture-property-manager"
]);

interface AppContentProps {
  currentView: AppView;
  selectedToolId: string;
}

export function AppContent({
  currentView,
  selectedToolId
}: AppContentProps) {
  const selectedTool = SKILL_TOOL_ITEMS.find((tool) => tool.id === selectedToolId) || null;

  const shouldRenderHome = currentView === "home";
  const isFlexFill = currentView === "tool" && FLEX_FILL_TOOL_IDS.has(selectedToolId);
  const isFullWidth = currentView === "tool" && FULL_WIDTH_TOOL_IDS.has(selectedToolId);
  const pageKey = currentView === "tool" ? `tool-${selectedToolId}` : currentView;

  const [homeDormant, setHomeDormant] = useState(false);
  const [collapsingToCompact, setCollapsingToCompact] = useState(false);
  const [homeJustRevealed, setHomeJustRevealed] = useState(false);
  const collapseSeqRef = useRef(0);
  const revealTimerRef = useRef<number | null>(null);

  // Detect synchronously on the very first render after leaving a wide tool so HomeView never
  // lays out as a 3-column wide grid before the window finishes gliding back to 400px.
  const needsCompactCollapse =
    !isFullWidth &&
    isWindowExpandedByTool() &&
    typeof window !== "undefined" &&
    window.innerWidth > COMPACT_WINDOW_WIDTH + 40;
  const showCompactSkeleton = collapsingToCompact || needsCompactCollapse;

  const shouldRenderHomeRef = useRef(shouldRenderHome);
  shouldRenderHomeRef.current = shouldRenderHome;

  useEffect(() => {
    if (currentView === "tool" && selectedTool) {
      useToolUsageStore.getState().markToolUsed(selectedTool.id);
    }
  }, [currentView, selectedTool]);

  useEffect(() => {
    if (isFullWidth && collapsingToCompact) {
      collapseSeqRef.current += 1;
      setCollapsingToCompact(false);
    }
  }, [isFullWidth, collapsingToCompact]);

  useEffect(() => {
    if (!needsCompactCollapse) return;
    setWindowExpandedByTool(false);
    const seq = ++collapseSeqRef.current;
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    setHomeJustRevealed(false);
    setHomeDormant(true);
    setCollapsingToCompact(true);

    const backgroundHex = document.documentElement.classList.contains("dark") ? "#0a0a0a" : "#ffffff";
    void (async () => {
      await new Promise<void>((resolve) =>
        window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
      );
      if (collapseSeqRef.current !== seq) return;
      try {
        await boomflowApi.setWindowSize({
          width: COMPACT_WINDOW_WIDTH,
          animate: true,
          durationMs: 165,
          backgroundHex
        });
      } catch {
        // Ignore in browser preview
      }
      if (collapseSeqRef.current !== seq) return;
      setCollapsingToCompact(false);
      if (shouldRenderHomeRef.current) {
        setHomeDormant(false);
      }
      setHomeJustRevealed(true);
      revealTimerRef.current = window.setTimeout(() => {
        revealTimerRef.current = null;
        setHomeJustRevealed(false);
      }, 180);
    })();
  }, [needsCompactCollapse, pageKey]);

  useEffect(() => {
    if (showCompactSkeleton) {
      setHomeDormant(true);
      return;
    }
    if (shouldRenderHome) {
      setHomeDormant(false);
      return;
    }
    // If entering a tool that will immediately auto-expand to wide mode, suspend HomeView
    // right away so it does not reflow from 2 columns to 3 columns underneath during expansion.
    if (isFullWidth && loadWideModePref(selectedToolId)) {
      setHomeDormant(true);
      return;
    }
    // Otherwise wait for the 250ms tool enter animation before suspending hidden HomeView.
    const timer = window.setTimeout(() => setHomeDormant(true), 280);
    return () => window.clearTimeout(timer);
  }, [shouldRenderHome, showCompactSkeleton, isFullWidth, selectedToolId]);

  useEffect(() => {
    return () => {
      collapseSeqRef.current += 1;
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
        revealTimerRef.current = null;
      }
    };
  }, []);

  const renderToolBody = () => {
    if (currentView === "tool" && selectedToolId === "silk") {
      return <SilkToolView />;
    }

    if (currentView === "tool" && selectedToolId === "calculator") {
      return <CalculatorView />;
    }

    if (currentView === "tool" && selectedToolId === "export-symbol") {
      return <ExportSymbolView />;
    }

    if (currentView === "tool" && selectedToolId === "auto-via") {
      return <AutoViaView />;
    }

    if (currentView === "tool" && selectedToolId === "diff-via-keepout") {
      return <DiffViaKeepoutView />;
    }

    if (currentView === "tool" && selectedToolId === "pad-corner-void") {
      return <PadCornerVoidView />;
    }

    if (currentView === "tool" && selectedToolId === "color-preset") {
      return <ColorPresetView />;
    }

    if (currentView === "tool" && selectedToolId === "lib-path") {
      return <LibPathView />;
    }

    if (currentView === "tool" && selectedToolId === "env-shortcut") {
      return <EnvShortcutView />;
    }

    if (currentView === "tool" && selectedToolId === "quick-grids") {
      return <QuickGridsView />;
    }

    if (currentView === "tool" && selectedToolId === "quick-export") {
      return <QuickExportView />;
    }

    if (currentView === "tool" && selectedToolId === "add-dyn-shape") {
      return <AddDynShapeView />;
    }

    if (currentView === "tool" && selectedToolId === "library-creator") {
      return <LibraryCreatorView />;
    }

    if (currentView === "tool" && selectedToolId === "custom-skill") {
      return <CustomSkillView />;
    }

    if (currentView === "tool" && selectedToolId === "footprint-hub") {
      return <FootprintHubView />;
    }

    if (currentView === "tool" && selectedToolId === "ibom") {
      return <IbomView />;
    }

    if (currentView === "tool" && selectedToolId === "pcb-diff") {
      return <PcbDiffView />;
    }

    if (currentView === "tool" && selectedToolId === "capture-part-annotation") {
      return <CapturePartAnnotationView />;
    }

    if (currentView === "tool" && selectedToolId === "capture-property-manager") {
      return <CapturePropertyManagerView />;
    }

    if (currentView === "tool" && selectedToolId === "capture-reannotate") {
      return <CaptureReannotateView />;
    }

    if (currentView === "tool" && selectedToolId === "capture-offpage") {
      return <CaptureOffpageView />;
    }

    if (currentView === "tool") {
      return <GenericToolView title={selectedTool?.title} />;
    }

    return <SettingsView />;
  };

  return (
    <div className="relative h-full">
      {/* Ultra-lightweight skeleton while gliding back from a wide tool to 400px so HomeView
          never reflows 3 columns -> 2 columns mid-shrink. */}
      {showCompactSkeleton ? (
        <div
          aria-hidden="true"
          style={{ contain: "strict" }}
          className="absolute inset-0 z-30 flex flex-col gap-3 bg-background p-3"
        >
          <div className="h-9 w-full shrink-0 rounded-md bg-muted/65" />
          <div className="flex shrink-0 items-center justify-between gap-2">
            <div className="h-8 w-44 rounded-md bg-muted/55" />
            <div className="h-7 w-14 rounded-md bg-muted/45" />
          </div>
          <div className="flex flex-1 flex-col gap-2 overflow-hidden">
            <div className="h-14 w-full rounded-lg bg-muted/50" />
            <div className="grid grid-cols-2 gap-2">
              <div className="h-24 rounded-lg bg-muted/45" />
              <div className="h-24 rounded-lg bg-muted/40" />
              <div className="h-24 rounded-lg bg-muted/40" />
              <div className="h-24 rounded-lg bg-muted/35" />
            </div>
            <div className="h-14 w-full rounded-lg bg-muted/30" />
          </div>
        </div>
      ) : null}

      {/* Keep home mounted in an isolated stacking context so scroll position is preserved and nothing leaks over tool views. */}
      <div
        style={homeDormant || showCompactSkeleton ? { contentVisibility: "hidden", contain: "strict" } : undefined}
        className={cn(
          "absolute inset-0 z-0 isolate",
          !shouldRenderHome && "pointer-events-none",
          homeJustRevealed && shouldRenderHome && "animate-in fade-in duration-150"
        )}
        aria-hidden={!shouldRenderHome}
      >
        <HomeView />
      </div>
      {/* Non-home view uses an isolated scroll container with transition animation. */}
      <AnimatePresence initial={false}>
        {!shouldRenderHome && (
          <motion.div
            key={pageKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{
              opacity: 1,
              y: 0,
              transition: { duration: 0.25, ease: [0.2, 0.75, 0.5, 1] }
            }}
            exit={{
              opacity: 0,
              y: 10,
              transition: { duration: showCompactSkeleton ? 0.01 : 0.2, ease: [0.2, 0.75, 0.5, 1] }
            }}
            style={showCompactSkeleton ? { contentVisibility: "hidden", contain: "strict" } : undefined}
            className={cn(
              "absolute inset-0 z-10 bg-background",
              homeJustRevealed && !shouldRenderHome && "animate-in fade-in duration-150"
            )}
          >
            <ScrollArea
              className={cn(
                "h-full",
                isFlexFill
                  ? "[&_[data-slot=scroll-area-viewport]>div]:!flex [&_[data-slot=scroll-area-viewport]>div]:h-full [&_[data-slot=scroll-area-viewport]>div]:flex-col"
                  : "[&_[data-slot=scroll-area-viewport]>div]:!block"
              )}
            >
              <div
                className={cn(
                  "mx-auto w-full p-3",
                  isFullWidth ? "max-w-none" : "max-w-5xl",
                  isFlexFill ? "flex min-h-0 flex-1 flex-col gap-3" : "space-y-3"
                )}
              >
                {renderToolBody()}
              </div>
            </ScrollArea>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
