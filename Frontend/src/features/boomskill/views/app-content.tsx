import { useCallback } from "react";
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
import { SKILL_TOOL_ITEMS } from "@/features/boomskill/constants";
import type {
  AddDynShapePayload,
  AppFormState,
  AppView,
  AutoViaPayload,
  CreatePadPayload,
  FiniteNumberResolver,
  LogEntry,
  PackageInfo,
  ResourceUpdateStatus,
  SetFormState,
  SetSilkState,
  SetStringState,
  SilkState
} from "@/features/boomskill/types";
import { GenericToolView } from "@/features/boomskill/views/generic-tool-view";
import { HomeView } from "@/features/boomskill/views/home-view";
import { SettingsView } from "@/features/boomskill/views/settings-view";
import { SilkToolView } from "@/features/boomskill/views/silk-tool-view";
import { CalculatorView } from "@/features/boomskill/views/calculator-view";
import { ExportSymbolView } from "@/features/boomskill/views/export-symbol-view";
import { AutoViaView } from "@/features/boomskill/views/auto-via-view";
import { AddDynShapeView } from "@/features/boomskill/views/add-dyn-shape-view";
import { CreatePadView } from "@/features/boomskill/views/create-pad-view";
import { PackageManagerView } from "@/features/boomskill/views/package-manager-view";
import { CaptureBomView } from "@/features/boomskill/views/capture-bom-view";

interface AppContentProps {
  currentView: AppView;
  selectedToolId: string;
  goHome: () => void;
  silk: SilkState;
  setSilk: SetSilkState;
  busy: boolean;
  bridgeAvailable: boolean;
  pickBmp: () => Promise<string | null>;
  pickDirectory: () => Promise<string | null>;
  bmpPreviewSrc: string;
  bmpPreviewHint: string;
  bmpPreviewError: string;
  setBmpPreviewError: SetStringState;
  runPlaceSilk: () => Promise<void>;
  runAutoVia: (params: AutoViaPayload) => Promise<void>;
  runAddDynShape: (params: AddDynShapePayload) => Promise<void>;
  runCreatePad: (params: CreatePadPayload) => Promise<void>;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (symbols: string[], outputDir: string) => Promise<void>;
  getInstalledPackages: () => Promise<PackageInfo[]>;
  installPackage: (packageId: string) => Promise<void>;
  uninstallPackage: (packageId: string) => Promise<void>;
  updatePackage: (packageId: string) => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
  form: AppFormState;
  setForm: SetFormState;
  pickExecutable: () => Promise<void>;
  pickCaptureExecutable: () => Promise<void>;
  autoDetectAllegro: () => Promise<void>;
  autoDetectCapture: () => Promise<void>;
  saveSettings: () => Promise<void>;
  runDiagnose: () => Promise<void>;
  runInstall: () => Promise<void>;
  resourceUpdateStatus: ResourceUpdateStatus | null;
  resourceUpdateBusy: boolean;
  refreshResourceUpdateStatus: () => Promise<void>;
  checkForResourceUpdates: () => Promise<void>;
  downloadResourceUpdate: () => Promise<void>;
  applyResourceUpdate: () => Promise<void>;
  logs: LogEntry[];
  clearLogs: () => void;
  fontFamilyOptions: string[];
  layerClassOptions: string[];
  layerSubclassOptions: string[];
}

export function AppContent({
  currentView,
  selectedToolId,
  goHome,
  silk,
  setSilk,
  busy,
  bridgeAvailable,
  pickBmp,
  pickDirectory,
  bmpPreviewSrc,
  bmpPreviewHint,
  bmpPreviewError,
  setBmpPreviewError,
  runPlaceSilk,
  runAutoVia,
  runAddDynShape,
  runCreatePad,
  getSymbolList,
  exportSymbols,
  getInstalledPackages,
  installPackage,
  uninstallPackage,
  updatePackage,
  toFiniteNumber,
  form,
  setForm,
  pickExecutable,
  pickCaptureExecutable,
  autoDetectAllegro,
  autoDetectCapture,
  saveSettings,
  runDiagnose,
  runInstall,
  resourceUpdateStatus,
  resourceUpdateBusy,
  refreshResourceUpdateStatus,
  checkForResourceUpdates,
  downloadResourceUpdate,
  applyResourceUpdate,
  logs,
  clearLogs,
  fontFamilyOptions,
  layerClassOptions,
  layerSubclassOptions
}: AppContentProps) {
  const selectedTool = SKILL_TOOL_ITEMS.find((tool) => tool.id === selectedToolId) || null;
  const currentTitle =
    currentView === "settings"
      ? "Settings"
      : currentView === "tool"
        ? selectedTool?.title || "Tool Detail"
        : "Skill Tools";
  const currentDescription =
    currentView === "settings"
      ? "Configure runtime options and review process logs."
      : currentView === "tool"
        ? selectedTool?.description || "Tool details."
        : "Select a SKILL tool to open its detail page.";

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
      return (
        <SilkToolView
          silk={silk}
          setSilk={setSilk}
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          bmpPreviewSrc={bmpPreviewSrc}
          bmpPreviewHint={bmpPreviewHint}
          bmpPreviewError={bmpPreviewError}
          setBmpPreviewError={setBmpPreviewError}
          pickBmp={pickBmp}
          runPlaceSilk={runPlaceSilk}
          toFiniteNumber={toFiniteNumber}
          fontFamilyOptions={fontFamilyOptions}
          layerClassOptions={layerClassOptions}
          layerSubclassOptions={layerSubclassOptions}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "calculator") {
      return <CalculatorView busy={busy} />;
    }

    if (currentView === "tool" && selectedToolId === "export-symbol") {
      return (
        <ExportSymbolView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          getSymbolList={getSymbolList}
          exportSymbols={exportSymbols}
          pickDirectory={pickDirectory}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "auto-via") {
      return (
        <AutoViaView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          runAutoVia={runAutoVia}
          toFiniteNumber={toFiniteNumber}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "add-dyn-shape") {
      return (
        <AddDynShapeView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          runAddDynShape={runAddDynShape}
          toFiniteNumber={toFiniteNumber}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "create-pad") {
      return (
        <CreatePadView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          runCreatePad={runCreatePad}
          pickDirectory={pickDirectory}
          toFiniteNumber={toFiniteNumber}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "package-manager") {
      return (
        <PackageManagerView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          getInstalledPackages={getInstalledPackages}
          installPackage={installPackage}
          uninstallPackage={uninstallPackage}
          updatePackage={updatePackage}
        />
      );
    }

    if (currentView === "tool" && selectedToolId === "capture-bom") {
      return (
        <CaptureBomView
          busy={busy}
          pickDirectory={pickDirectory}
        />
      );
    }

    if (currentView === "tool") {
      return <GenericToolView title={selectedTool?.title} />;
    }

    return (
      <SettingsView
        form={form}
        setForm={setForm}
        busy={busy}
        bridgeAvailable={bridgeAvailable}
        autoDetectAllegro={autoDetectAllegro}
        autoDetectCapture={autoDetectCapture}
        pickExecutable={pickExecutable}
        pickCaptureExecutable={pickCaptureExecutable}
        saveSettings={saveSettings}
        runDiagnose={runDiagnose}
        runInstall={runInstall}
        resourceUpdateStatus={resourceUpdateStatus}
        resourceUpdateBusy={resourceUpdateBusy}
        refreshResourceUpdateStatus={refreshResourceUpdateStatus}
        checkForResourceUpdates={checkForResourceUpdates}
        downloadResourceUpdate={downloadResourceUpdate}
        applyResourceUpdate={applyResourceUpdate}
        logs={logs}
        clearLogs={clearLogs}
      />
    );
  };

  return (
    <div className="relative h-full">
      {/* Keep home mounted so scroll position is preserved. */}
      <div className={cn("absolute inset-0", !shouldRenderHome && "pointer-events-none")}>
        <ScrollArea className="h-full">
          <div className="mx-auto w-full max-w-5xl space-y-4 p-4">
            <HomeView busy={busy} />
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
                      Back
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
