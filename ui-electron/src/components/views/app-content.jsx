
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent, ItemTitle, ItemDescription } from "@/components/ui/item";
import { SKILL_TOOL_ITEMS } from "@/lib/constants";
import { HomeView } from "@/components/views/home-view";
import { SilkToolView } from "@/components/views/silk-tool-view";
import { SettingsView } from "@/components/views/settings-view";
import { GenericToolView } from "@/components/views/generic-tool-view";

const TOOL_SWITCH_CARD_DURATION_MS = 320;
const BACK_TO_HOME_DURATION_MS = 320;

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
  const contentRootRef = useRef(null);
  const toolOpenTimerRef = useRef(null);
  const [homeHiddenToolId, setHomeHiddenToolId] = useState("");
  const [toolSwitchTransition, setToolSwitchTransition] = useState(null);
  const [isBackToHomeTransition, setIsBackToHomeTransition] = useState(false);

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
    if (busy || toolSwitchTransition || isBackToHomeTransition) {
      return;
    }

    if (currentView !== "tool") {
      goHome();
      return;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      goHome();
      return;
    }

    setIsBackToHomeTransition(true);

    if (toolOpenTimerRef.current !== null) {
      window.clearTimeout(toolOpenTimerRef.current);
    }

    toolOpenTimerRef.current = window.setTimeout(() => {
      goHome();
      setIsBackToHomeTransition(false);
      setHomeHiddenToolId("");
      toolOpenTimerRef.current = null;
    }, BACK_TO_HOME_DURATION_MS);
  }, [busy, currentView, goHome, isBackToHomeTransition, toolSwitchTransition]);

  useEffect(() => {
    return () => {
      if (toolOpenTimerRef.current !== null) {
        window.clearTimeout(toolOpenTimerRef.current);
        toolOpenTimerRef.current = null;
      }
    };
  }, []);

  const shouldRenderHome = currentView === "home" || isBackToHomeTransition;
  const isInteractionLocked = busy || Boolean(toolSwitchTransition) || isBackToHomeTransition;
  const toolBackExitClass = currentView === "tool" && isBackToHomeTransition ? "tool-view-back-exit" : "";
  const homeBackEnterOverlayClass =
    currentView === "tool" && isBackToHomeTransition
      ? "absolute inset-x-0 top-0 z-0 !mt-0 pointer-events-none home-view-back-enter"
      : "";

  return (
    <div ref={contentRootRef} className="relative space-y-4">
      {currentView !== "home" ? (
        <Item
          variant="outline"
          className={`relative z-10 rounded-xl ${
            currentView === "tool" && !isBackToHomeTransition ? "tool-view-reveal tool-view-reveal-header" : ""
          } ${toolBackExitClass}`}
        >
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

      {shouldRenderHome ? (
        <div className={`space-y-3 ${homeBackEnterOverlayClass}`}>
           <HomeView
              openTool={openTool}
              busy={busy}
              toolSwitchTransition={toolSwitchTransition}
              isBackToHomeTransition={isBackToHomeTransition}
              setHomeHiddenToolId={setHomeHiddenToolId}
              setToolSwitchTransition={setToolSwitchTransition}
              homeHiddenToolId={homeHiddenToolId}
              TOOL_SWITCH_CARD_DURATION_MS={TOOL_SWITCH_CARD_DURATION_MS}
           />
        </div>
      ) : null}

      {currentView === "tool" && selectedToolId === "silk" ? (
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
          isBackToHomeTransition={isBackToHomeTransition}
        />
      ) : null}

      {currentView === "tool" && selectedToolId !== "silk" ? (
        <GenericToolView
           title={selectedTool?.title}
           isBackToHomeTransition={isBackToHomeTransition}
        />
      ) : null}

      {currentView === "settings" ? (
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
      ) : null}

      {toolSwitchTransition ? (
        <div
          className="bg-background fixed z-50 rounded-xl border shadow-sm transition-all will-change-[transform,width,height,opacity]"
          style={{
            top: toolSwitchTransition.top,
            left: toolSwitchTransition.left,
            width: toolSwitchTransition.width,
            height: "80px", // Approximate height of the card
            opacity: toolSwitchTransition.moving ? 0 : 1,
            pointerEvents: "none",
            transform: toolSwitchTransition.moving
              ? `translateY(${toolSwitchTransition.deltaY}px) scale(0.98)`
              : "none",
            transitionDuration: `${TOOL_SWITCH_CARD_DURATION_MS}ms`,
            transitionTimingFunction: "cubic-bezier(0.22, 1, 0.36, 1)"
          }}
        >
            {/* Minimal content for the transition clone */}
            <div className="flex h-full flex-col justify-center px-6">
                 <p className="text-base font-semibold">{toolSwitchTransition.title}</p>
                 <p className="text-muted-foreground text-sm line-clamp-2">{toolSwitchTransition.description}</p>
            </div>
        </div>
      ) : null}
    </div>
  );
}
