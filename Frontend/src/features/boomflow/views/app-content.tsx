import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { SKILL_TOOL_ITEMS } from "@/features/boomflow/constants";
import type { AppView } from "@/features/boomflow/types";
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
import { CreatePadView } from "@/features/boomflow/views/create-pad-view";
import { CaptureOffpageView } from "@/features/boomflow/views/capture-offpage-view";
import { CapturePartAnnotationView } from "@/features/boomflow/views/capture-part-annotation-view";
import { CapturePropertyManagerView } from "@/features/boomflow/views/capture-property-manager-view";
import { CaptureReannotateView } from "@/features/boomflow/views/capture-reannotate-view";
import { LibraryCreatorView } from "@/features/boomflow/views/library-creator/library-creator-view";
import { CustomSkillView } from "@/features/boomflow/views/custom-skill-view";
import { FootprintHubView } from "@/features/boomflow/views/footprint-hub/footprint-hub-view";

const FLEX_FILL_TOOL_IDS = new Set([
  "footprint-hub",
  "lib-path",
  "env-shortcut",
  "export-symbol",
  "capture-property-manager"
]);

const FULL_WIDTH_TOOL_IDS = new Set([
  "footprint-hub",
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
  const [homeDormant, setHomeDormant] = useState(false);

  useEffect(() => {
    if (shouldRenderHome) {
      setHomeDormant(false);
      return;
    }
    // Wait for the 250ms tool enter animation to finish before suspending hidden HomeView layout/paint.
    const timer = window.setTimeout(() => setHomeDormant(true), 280);
    return () => window.clearTimeout(timer);
  }, [shouldRenderHome]);

  const isFlexFill = currentView === "tool" && FLEX_FILL_TOOL_IDS.has(selectedToolId);
  const isFullWidth = currentView === "tool" && FULL_WIDTH_TOOL_IDS.has(selectedToolId);
  const pageKey = currentView === "tool" ? `tool-${selectedToolId}` : currentView;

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

    if (currentView === "tool" && selectedToolId === "create-pad") {
      return <CreatePadView />;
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
      {/* Keep home mounted in an isolated stacking context so scroll position is preserved and nothing leaks over tool views. */}
      <div
        style={homeDormant ? { contentVisibility: "hidden", contain: "strict" } : undefined}
        className={cn(
          "absolute inset-0 z-0 isolate",
          !shouldRenderHome && "pointer-events-none"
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
              transition: { duration: 0.2, ease: [0.2, 0.75, 0.5, 1] }
            }}
            className="absolute inset-0 z-10 bg-background"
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
                  "mx-auto w-full p-4",
                  isFullWidth ? "max-w-none" : "max-w-5xl",
                  isFlexFill ? "flex min-h-0 flex-1 flex-col gap-4" : "space-y-4"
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
