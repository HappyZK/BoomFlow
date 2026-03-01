import { useCallback } from "react";
import { ChevronLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle
} from "@/components/ui/item";
import { SKILL_TOOL_ITEMS } from "@/features/boomskill/constants";
import type {
  AppFormState,
  AppView,
  FiniteNumberResolver,
  LogEntry,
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
import { LogoImportView } from "@/features/boomskill/views/logo-import-view";
import { ExportSymbolView } from "@/features/boomskill/views/export-symbol-view";
import { AutoViaView } from "@/features/boomskill/views/auto-via-view";
import { AddDynShapeView } from "@/features/boomskill/views/add-dyn-shape-view";
import { CreatePadView } from "@/features/boomskill/views/create-pad-view";
import { PackageManagerView } from "@/features/boomskill/views/package-manager-view";

interface AppContentProps {
  currentView: AppView;
  selectedToolId: string;
  goHome: () => void;
  openTool: (toolId: string) => void;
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
  runPlaceLogo: (params: any) => Promise<void>;
  runAutoVia: (params: any) => Promise<void>;
  runAddDynShape: (params: any) => Promise<void>;
  runCreatePad: (params: any) => Promise<void>;
  getSymbolList: () => Promise<string[]>;
  exportSymbols: (symbols: string[], outputDir: string) => Promise<void>;
  getInstalledPackages: () => Promise<any[]>;
  installPackage: (packageId: string) => Promise<void>;
  uninstallPackage: (packageId: string) => Promise<void>;
  updatePackage: (packageId: string) => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
  form: AppFormState;
  setForm: SetFormState;
  pickExecutable: () => Promise<void>;
  autoDetectAllegro: () => Promise<void>;
  saveSettings: () => Promise<void>;
  runDiagnose: () => Promise<void>;
  runInstall: () => Promise<void>;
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
  openTool,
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
  runPlaceLogo,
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
  autoDetectAllegro,
  saveSettings,
  runDiagnose,
  runInstall,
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
  const transitionDirection = 1;

  const renderPageBody = () => {
    if (shouldRenderHome) {
      return (
        <div className="space-y-3">
          <HomeView openTool={openTool} busy={busy} />
        </div>
      );
    }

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

    if (currentView === "tool" && selectedToolId === "logo-import") {
      return (
        <LogoImportView
          busy={busy}
          bridgeAvailable={bridgeAvailable}
          pickBmp={pickBmp}
          runPlaceLogo={runPlaceLogo}
          toFiniteNumber={toFiniteNumber}
          fontFamilyOptions={fontFamilyOptions}
          layerClassOptions={layerClassOptions}
          layerSubclassOptions={layerSubclassOptions}
        />
      );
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

    if (currentView === "tool" && selectedToolId === "autovia") {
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
        pickExecutable={pickExecutable}
        saveSettings={saveSettings}
        runDiagnose={runDiagnose}
        runInstall={runInstall}
        logs={logs}
        clearLogs={clearLogs}
      />
    );
  };

  return (
    <div className="relative space-y-4">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div
          key={pageKey}
          initial={{
            opacity: 0,
            y: transitionDirection > 0 ? 10 : -10
          }}
          animate={{
            opacity: 1,
            y: 0,
            transition: { duration: 0.25, ease: [0.2, 0.75, 0.5, 1] }
          }}
          exit={{
            opacity: 0,
            y: transitionDirection > 0 ? -10 : 10,
            transition: { duration: 0.25, ease: [0.2, 0.75, 0.5, 1] }
          }}
          className="space-y-4"
        >
          {currentView !== "home" ? (
            <Item variant="outline" className="relative z-10 rounded-xl">
              <ItemContent>
                <ItemTitle className="text-base font-semibold">{currentTitle}</ItemTitle>
                <ItemDescription>{currentDescription}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button variant="outline" type="button" onClick={handleBackNavigation} disabled={busy}>
                  <ChevronLeft className="h-4 w-4" />
                  Back
                </Button>
              </ItemActions>
            </Item>
          ) : null}
          {renderPageBody()}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
