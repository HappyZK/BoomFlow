
import { useCallback, useEffect, useRef } from "react";
import { ChevronLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemTitle, ItemDescription } from "@/components/ui/item";
import { SKILL_TOOL_ITEMS } from "@/lib/constants";
import { HomeView } from "@/components/views/home-view";
import { SilkToolView } from "@/components/views/silk-tool-view";
import { SettingsView } from "@/components/views/settings-view";
import { GenericToolView } from "@/components/views/generic-tool-view";

const PAGE_TRANSITION = {
  initial: (direction = 1) => ({
    opacity: 0,
    y: direction > 0 ? 10 : -10
  }),
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5, ease: [0.2, 0.75, 0.5, 1] }
  },
  exit: (direction = 1) => ({
    opacity: 0,
    y: direction > 0 ? -10 : 10,
    transition: { duration: 0.5, ease: [0.2, 0.75, 0.5, 1] }
  })
};

function getViewRank(view) {
  if (view === "home") {
    return 0;
  }
  if (view === "settings") {
    return 1;
  }
  if (view === "tool") {
    return 2;
  }
  return 1;
}

export function AppContent({
  currentView,
  selectedToolId,
  goHome,
  openTool,
  silk,
  setSilk,
  busy,
  pickBmp,
  bmpPreviewSrc,
  bmpPreviewHint,
  bmpPreviewError,
  setBmpPreviewError,
  runPlaceSilk,
  toFiniteNumber,
  form,
  setForm,
  pickExecutable,
  autoDetectAllegro,
  saveSettings,
  runDiagnose,
  runInstall,
  runLoad,
  skillCommand,
  setSkillCommand,
  skillCommandParams,
  setSkillCommandParams,
  skillTimeoutMs,
  setSkillTimeoutMs,
  skillRunnerMode,
  setSkillRunnerMode,
  skillExecMode,
  setSkillExecMode,
  skillScript,
  setSkillScript,
  runSkillCommand,
  runSkillScript,
  lastError,
  diagnostics,
  logs,
  clearLogs,
  fontFamilyOptions,
  layerClassOptions,
  layerSubclassOptions
}) {
  const selectedTool = SKILL_TOOL_ITEMS.find((tool) => tool.id === selectedToolId) || null;
  const currentTitle =
    currentView === "settings"
      ? "Setting"
      : currentView === "tool"
        ? selectedTool?.title || "Tool Detail"
        : "Skill Tools";
  const currentDescription =
    currentView === "settings"
      ? "Configure runtime and SKILL execution options."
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
  const isInteractionLocked = busy;
  const pageKey = currentView === "tool" ? `tool-${selectedToolId}` : currentView;
  const currentViewRank = getViewRank(currentView);
  const previousViewRankRef = useRef(currentViewRank);
  const transitionDirection =
    currentViewRank > previousViewRankRef.current
      ? 1
      : currentViewRank < previousViewRankRef.current
        ? -1
        : 1;

  useEffect(() => {
    previousViewRankRef.current = currentViewRank;
  }, [currentViewRank]);

  const renderPageBody = () => {
    if (shouldRenderHome) {
      return (
        <div className="space-y-3">
          <HomeView
            openTool={openTool}
            busy={busy}
          />
        </div>
      );
    }

    if (currentView === "tool" && selectedToolId === "silk") {
      return (
        <SilkToolView
          silk={silk}
          setSilk={setSilk}
          busy={busy}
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

    if (currentView === "tool") {
      return (
        <GenericToolView
          title={selectedTool?.title}
        />
      );
    }

    return (
      <SettingsView
        form={form}
        setForm={setForm}
        busy={busy}
        autoDetectAllegro={autoDetectAllegro}
        pickExecutable={pickExecutable}
        saveSettings={saveSettings}
        runDiagnose={runDiagnose}
        runInstall={runInstall}
        runLoad={runLoad}
        skillCommand={skillCommand}
        setSkillCommand={setSkillCommand}
        skillCommandParams={skillCommandParams}
        setSkillCommandParams={setSkillCommandParams}
        skillTimeoutMs={skillTimeoutMs}
        setSkillTimeoutMs={setSkillTimeoutMs}
        skillRunnerMode={skillRunnerMode}
        setSkillRunnerMode={setSkillRunnerMode}
        skillExecMode={skillExecMode}
        setSkillExecMode={setSkillExecMode}
        skillScript={skillScript}
        setSkillScript={setSkillScript}
        runSkillCommand={runSkillCommand}
        runSkillScript={runSkillScript}
        lastError={lastError}
        diagnostics={diagnostics}
        logs={logs}
        clearLogs={clearLogs}
        toFiniteNumber={toFiniteNumber}
      />
    );
  };

  return (
    <div className="relative space-y-4">
      <AnimatePresence mode="popLayout" initial={false} custom={transitionDirection}>
        <motion.div
          key={pageKey}
          variants={PAGE_TRANSITION}
          custom={transitionDirection}
          initial="initial"
          animate="animate"
          exit="exit"
          className="space-y-4"
        >
          {currentView !== "home" ? (
            <Item variant="outline" className="relative z-10 rounded-xl">
              <ItemContent>
                <ItemTitle className="text-base font-semibold">{currentTitle}</ItemTitle>
                <ItemDescription>{currentDescription}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button variant="outline" type="button" onClick={handleBackNavigation} disabled={isInteractionLocked}>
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
