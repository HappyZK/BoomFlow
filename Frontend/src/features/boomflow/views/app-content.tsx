import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle
} from "@/components/ui/item";
import { cn } from "@/lib/utils";
import { SKILL_TOOL_ITEMS } from "@/features/boomflow/constants";
import type { AppView } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { GenericToolView } from "@/features/boomflow/views/generic-tool-view";
import { HomeView } from "@/features/boomflow/views/home-view";
import { SettingsView } from "@/features/boomflow/views/settings-view";
import { SilkToolView } from "@/features/boomflow/views/silk-tool-view";
import { CalculatorView } from "@/features/boomflow/views/calculator-view";
import { ExportSymbolView } from "@/features/boomflow/views/export-symbol-view";
import { AutoViaView } from "@/features/boomflow/views/auto-via-view";
import { AddDynShapeView } from "@/features/boomflow/views/add-dyn-shape-view";
import { CreatePadView } from "@/features/boomflow/views/create-pad-view";
import { CaptureBomView } from "@/features/boomflow/views/capture-bom-view";
import { CaptureOffpageView } from "@/features/boomflow/views/capture-offpage-view";
import { CaptureReannotateView } from "@/features/boomflow/views/capture-reannotate-view";
import { ComponentLibraryView } from "@/features/boomflow/views/component-library-view";
import { LibraryCreatorView } from "@/features/boomflow/views/library-creator/library-creator-view";

interface AppContentProps {
  currentView: AppView;
  selectedToolId: string;
  goHome: () => void;
}

export function AppContent({
  currentView,
  selectedToolId,
  goHome
}: AppContentProps) {
  const { t } = useTranslation(["common", "constants"]);
  const busy = useAppStore((s) => s.busy);

  const selectedTool = SKILL_TOOL_ITEMS.find((tool) => tool.id === selectedToolId) || null;
  const currentTitle =
    currentView === "settings"
      ? t("settings")
      : currentView === "tool"
        ? (selectedTool?.titleKey ? t(selectedTool.titleKey) : selectedTool?.title) || t("toolDetail")
        : t("skillTools");
  const currentDescription =
    currentView === "settings"
      ? t("settingsDesc")
      : currentView === "tool"
        ? (selectedTool?.descriptionKey ? t(selectedTool.descriptionKey) : selectedTool?.description) || t("toolDetailDesc")
        : t("skillToolsDesc");

  const handleBackNavigation = useCallback(() => {
    if (busy) {
      return;
    }
    goHome();
  }, [busy, goHome]);

  const shouldRenderHome = currentView === "home";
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

    if (currentView === "tool" && selectedToolId === "add-dyn-shape") {
      return <AddDynShapeView />;
    }

    if (currentView === "tool" && selectedToolId === "create-pad") {
      return <CreatePadView />;
    }

    if (currentView === "tool" && selectedToolId === "library-creator") {
      return <LibraryCreatorView />;
    }

    if (currentView === "tool" && selectedToolId === "capture-bom") {
      return <CaptureBomView />;
    }

    if (currentView === "tool" && selectedToolId === "component-library") {
      return <ComponentLibraryView />;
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
      {/* Keep home mounted so scroll position is preserved. */}
      <div className={cn("absolute inset-0", !shouldRenderHome && "pointer-events-none")}>
        <ScrollArea className="h-full">
          <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
            <HomeView />
          </div>
        </ScrollArea>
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
            <ScrollArea className="h-full">
              <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
                <Item variant="outline" className="relative z-10">
                  <ItemContent>
                    <ItemTitle className="text-base font-semibold">{currentTitle}</ItemTitle>
                    <ItemDescription>{currentDescription}</ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    <Button variant="outline" type="button" onClick={handleBackNavigation} disabled={busy}>
                      <IconPlaceholder lucide="ChevronLeft" hugeicons="ArrowLeft01Icon" remixicon="RiArrowLeftSLine" />
                      {t("back")}
                    </Button>
                  </ItemActions>
                </Item>
                {renderToolBody()}
              </div>
            </ScrollArea>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
