import { useState, useEffect, useCallback, useMemo, useRef, type DragEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import {
  SHADCN_CONTROL_RADIUS,
  SHADCN_ITEM_RADIUS,
  SHADCN_PANEL_RADIUS
} from "@/features/boomflow/constants";
import { useAppStore } from "@/features/boomflow/store";
import { useCustomSkillStore } from "@/features/boomflow/stores/custom-skill-store";
import {
  SkillFormRenderer,
  type SkillFormDispatchEvent
} from "@/features/boomflow/components/skill-form-renderer";
import { formatResolvedError, resolveError } from "@/features/boomflow/utils";
import type { CustomSkillEntry, CustomSkillSourceView } from "@/features/boomflow/types";

const TOP_LEVEL_ENTRY = "__top_level__";

export function CustomSkillView() {
  const { t } = useTranslation("custom-skill");
  const [searchParams, setSearchParams] = useSearchParams();

  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const bridgeStatus = useAppStore((s) => s.bridgeStatus);
  const appendGlobalLog = useAppStore((s) => s.appendLog);

  const {
    skills,
    loaded,
    runningSkillId,
    activeForms,
    activeFormId,
    previewSchema,
    layoutMode,
    lastElapsedMs,
    lastError,
    sessionLogs,
    refreshSkills,
    selectSkill,
    applyHostResponse,
    setActiveFormId,
    setPreviewSchema,
    setLayoutMode,
    setLastError,
    clearSession,
    appendLog,
    clearLogs
  } = useCustomSkillStore();

  const [working, setWorking] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [formClosedManually, setFormClosedManually] = useState(false);
  const [lastErrorCode, setLastErrorCode] = useState<string | null>(null);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [sourceView, setSourceView] = useState<CustomSkillSourceView | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);

  const autoLaunchTrackerRef = useRef<string | null>(null);
  const allegroOnline = Boolean(bridgeAvailable && bridgeStatus?.bridgeReady);
  const selectedAllegroPort = bridgeStatus?.selectedPort ?? null;
  const isSessionSelectionError =
    lastErrorCode === "SESSION_AMBIGUOUS" || lastErrorCode === "SESSION_NOT_FOUND";
  const isBridgeConnectionError =
    isSessionSelectionError ||
    lastErrorCode === "NO_ACTIVE_ALLEGRO" ||
    lastErrorCode === "SESSION_BRIDGE_OFFLINE";

  useEffect(() => {
    if (!loaded && bridgeAvailable) {
      void refreshSkills();
    }
  }, [loaded, bridgeAvailable, refreshSkills]);

  const querySkillId = searchParams.get("id")?.trim() || null;
  const isRunMode = Boolean(querySkillId);

  const currentSkill: CustomSkillEntry | null = useMemo(
    () => (querySkillId ? skills.find((s) => s.id === querySkillId) ?? null : null),
    [skills, querySkillId]
  );

  const isCurrentSessionReady = Boolean(
    currentSkill &&
      runningSkillId === currentSkill.id &&
      (activeForms.length > 0 || previewSchema !== null)
  );

  const activeForm = useMemo(
    () =>
      activeForms.find((f) => f.formId === activeFormId) ??
      activeForms[activeForms.length - 1] ??
      null,
    [activeForms, activeFormId]
  );

  const uniqueCommands = useMemo(() => {
    if (!currentSkill) return [];
    const list: Array<{ command: string; function: string }> = [];
    const seenFn = new Set<string>();
    for (const cmd of currentSkill.detectedCommands) {
      const key = cmd.function.toLowerCase();
      if (!seenFn.has(key)) {
        seenFn.add(key);
        list.push(cmd);
      }
    }
    return list;
  }, [currentSkill]);

  const entryOptions = useMemo(() => {
    if (!currentSkill) return [];
    const items: Array<{ value: string; label: string }> = [];
    const seen = new Set<string>();
    const callableSet = new Set(
      (currentSkill.callableProcedures ?? []).map((p) => p.toLowerCase())
    );

    for (const cmd of currentSkill.detectedCommands) {
      if (!seen.has(cmd.function.toLowerCase())) {
        seen.add(cmd.function.toLowerCase());
        items.push({
          value: cmd.function,
          label: `${t("entryBadgeCmd")} ${cmd.command}  →  ${cmd.function}()`
        });
      }
    }
    for (const proc of currentSkill.callableProcedures ?? []) {
      if (!seen.has(proc.toLowerCase())) {
        seen.add(proc.toLowerCase());
        items.push({
          value: proc,
          label: `${t("entryBadgeCallable")} ${proc}()`
        });
      }
    }
    for (const proc of currentSkill.detectedProcedures) {
      if (!seen.has(proc.toLowerCase())) {
        seen.add(proc.toLowerCase());
        const tag = callableSet.has(proc.toLowerCase())
          ? t("entryBadgeCallable")
          : t("entryBadgeInternal");
        items.push({
          value: proc,
          label: `${tag} ${proc}()`
        });
      }
    }
    if (
      currentSkill.entryFunction &&
      !seen.has(currentSkill.entryFunction.toLowerCase()) &&
      currentSkill.entryFunction !== TOP_LEVEL_ENTRY
    ) {
      items.push({
        value: currentSkill.entryFunction,
        label: `${currentSkill.entryFunction}()`
      });
    }
    items.push({
      value: TOP_LEVEL_ENTRY,
      label: t("topLevelEntryOption")
    });
    return items;
  }, [currentSkill, t]);

  const runSkillByEntry = useCallback(
    async (skill: CustomSkillEntry, overrideEntry?: string) => {
      if (!bridgeAvailable) return;
      const targetEntry = overrideEntry ?? skill.entryFunction;
      setWorking(true);
      setFormClosedManually(false);
      setLastError(null);
      setLastErrorCode(null);
      appendLog("info", t("logLaunching", { name: skill.name, entry: targetEntry }));

      try {
        if (!allegroOnline) {
          // Offline graceful fallback: try static .form preview silently
          const schema = await boomflowApi.customSkillPreviewStaticForm({ skillId: skill.id });
          clearSession();
          if (schema) {
            setPreviewSchema(schema, skill.id);
            appendLog(
              "info",
              t("logPreviewLoaded", { title: schema.title, count: schema.fields.length })
            );
          } else {
            setLastError(t("allegroOfflineHint"));
          }
          return;
        }

        const resp = await boomflowApi.customSkillLaunch({
          skillId: skill.id,
          entryFunction: targetEntry
        });
        applyHostResponse(resp, skill.id);
        await refreshSkills();

        if (!resp.ok && resp.error) {
          appendGlobalLog(`[custom-skill] ${resp.error}`);
        } else if (resp.forms.some((f) => f.displayed && !f.closed)) {
          appendLog("ok", t("logFormCaptured", { ms: resp.elapsedMs }));
        } else {
          appendLog("ok", t("logExecutedNoForm", { ms: resp.elapsedMs }));
        }
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_LAUNCH_FAILED");
        const formatted = formatResolvedError(resolved);
        setLastErrorCode(resolved.code);
        setLastError(formatted);
        appendLog("error", formatted);
        appendGlobalLog(`[custom-skill][${resolved.code}] ${resolved.message}`);
      } finally {
        setWorking(false);
      }
    },
    [
      bridgeAvailable,
      allegroOnline,
      setLastError,
      appendLog,
      clearSession,
      setPreviewSchema,
      applyHostResponse,
      refreshSkills,
      appendGlobalLog,
      t
    ]
  );

  // Auto-launch when opening a skill directly from HomeView (/tools/custom-skill?id=...)
  useEffect(() => {
    if (!currentSkill || !bridgeAvailable) return;
    selectSkill(currentSkill.id);

    const launchKey = `${currentSkill.id}:${allegroOnline ? "on" : "off"}:${selectedAllegroPort ?? "none"}`;
    if (
      isCurrentSessionReady &&
      (allegroOnline ? activeForms.length > 0 : true) &&
      (autoLaunchTrackerRef.current === null || autoLaunchTrackerRef.current === launchKey)
    ) {
      autoLaunchTrackerRef.current = launchKey;
      return;
    }
    if (autoLaunchTrackerRef.current === launchKey) {
      return;
    }
    autoLaunchTrackerRef.current = launchKey;
    const timer = window.setTimeout(() => {
      void runSkillByEntry(currentSkill);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    currentSkill,
    bridgeAvailable,
    allegroOnline,
    selectedAllegroPort,
    isCurrentSessionReady,
    activeForms.length,
    selectSkill,
    runSkillByEntry
  ]);

  const openSkillRunMode = useCallback(
    (skillId: string) => {
      autoLaunchTrackerRef.current = null;
      setShowAdvanced(false);
      setFormClosedManually(false);
      selectSkill(skillId);
      setSearchParams({ id: skillId });
    },
    [selectSkill, setSearchParams]
  );

  const openManagerMode = useCallback(() => {
    setShowAdvanced(false);
    setSearchParams({});
  }, [setSearchParams]);

  const handleUploadFromPicker = useCallback(async () => {
    if (!bridgeAvailable) {
      toast.error(t("desktopRequired"));
      return;
    }
    const pickedPath = await boomflowApi.pickSkillFile();
    if (!pickedPath) return;

    setWorking(true);
    try {
      const entry = await boomflowApi.customSkillImport({ filePath: pickedPath });
      await refreshSkills();
      appendLog("ok", t("logImported", { name: entry.name, count: entry.rewrittenCallCount }));
      toast.success(t("importSuccess", { name: entry.name }));
      openSkillRunMode(entry.id);
    } catch (error) {
      const resolved = resolveError(error, "CUSTOM_SKILL_IMPORT_FAILED");
      appendLog("error", `${resolved.message}${resolved.detail ? ` — ${resolved.detail}` : ""}`);
      toast.error(t("importFailed"), { description: formatResolvedError(resolved) });
    } finally {
      setWorking(false);
    }
  }, [bridgeAvailable, refreshSkills, appendLog, openSkillRunMode, t]);

  const handleImportDemo = useCallback(async () => {
    if (!bridgeAvailable) {
      toast.error(t("desktopRequired"));
      return;
    }
    setWorking(true);
    try {
      const entry = await boomflowApi.customSkillImportDemo();
      await refreshSkills();
      appendLog("ok", t("logDemoImported", { name: entry.name }));
      toast.success(t("demoImportSuccess"));
      openSkillRunMode(entry.id);
    } catch (error) {
      const resolved = resolveError(error, "CUSTOM_SKILL_DEMO_FAILED");
      toast.error(t("importFailed"), { description: formatResolvedError(resolved) });
    } finally {
      setWorking(false);
    }
  }, [bridgeAvailable, refreshSkills, appendLog, openSkillRunMode, t]);

  const handleDropFile = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setDragOver(false);
      if (!bridgeAvailable) {
        toast.error(t("desktopRequired"));
        return;
      }
      const file = event.dataTransfer?.files?.[0];
      if (!file) return;

      const lowerName = file.name.toLowerCase();
      if (lowerName.endsWith(".ile") || lowerName.endsWith(".eil") || lowerName.endsWith(".cxt")) {
        toast.error(t("encryptedUnsupported"));
        return;
      }

      setWorking(true);
      try {
        const content = await file.text();
        const entry = await boomflowApi.customSkillImport({
          fileName: file.name,
          content
        });
        await refreshSkills();
        appendLog("ok", t("logImported", { name: entry.name, count: entry.rewrittenCallCount }));
        toast.success(t("importSuccess", { name: entry.name }));
        openSkillRunMode(entry.id);
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_DROP_IMPORT_FAILED");
        toast.error(t("importFailed"), { description: formatResolvedError(resolved) });
      } finally {
        setWorking(false);
      }
    },
    [bridgeAvailable, refreshSkills, appendLog, openSkillRunMode, t]
  );

  const handleDeleteSkill = useCallback(
    async (skill: CustomSkillEntry) => {
      setWorking(true);
      try {
        await boomflowApi.customSkillDelete({ skillId: skill.id });
        await refreshSkills();
        if (runningSkillId === skill.id) {
          clearSession();
        }
        if (querySkillId === skill.id) {
          setSearchParams({}, { replace: true });
        }
        toast.success(t("deleteSuccess", { name: skill.name }));
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_DELETE_FAILED");
        toast.error(t("deleteFailed"), { description: formatResolvedError(resolved) });
      } finally {
        setWorking(false);
      }
    },
    [refreshSkills, runningSkillId, clearSession, querySkillId, setSearchParams, t]
  );

  const handleEntryChange = useCallback(
    async (nextEntry: string) => {
      if (!currentSkill) return;
      try {
        const updated = await boomflowApi.customSkillUpdateMeta({
          skillId: currentSkill.id,
          entryFunction: nextEntry
        });
        await refreshSkills();
        void runSkillByEntry(updated, nextEntry);
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_UPDATE_FAILED");
        toast.error(resolved.message);
      }
    },
    [currentSkill, refreshSkills, runSkillByEntry]
  );

  const handleDispatchEvent = useCallback(
    async (evt: SkillFormDispatchEvent) => {
      if (!activeForm) return;
      setWorking(true);
      try {
        const resp = await boomflowApi.customSkillDispatchEvent({
          formId: activeForm.formId,
          curField: evt.curField,
          curValue: evt.curValue,
          curValueInt: evt.curValueInt ?? null,
          doneState: evt.doneState ?? 0,
          allFields: evt.allFields,
          listSelections: evt.listSelections
        });
        applyHostResponse(resp);
        if (!resp.forms.some((f) => f.displayed && !f.closed)) {
          setFormClosedManually(true);
        }
        if (!resp.ok && resp.error) {
          toast.error(t("callbackError"), { description: resp.error });
        }
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_DISPATCH_FAILED");
        appendLog("error", `${resolved.message}${resolved.detail ? ` — ${resolved.detail}` : ""}`);
        toast.error(t("dispatchFailed"), { description: formatResolvedError(resolved) });
      } finally {
        setWorking(false);
      }
    },
    [activeForm, applyHostResponse, appendLog, t]
  );

  const handleCloseForm = useCallback(
    async (allFields: Record<string, unknown>, listSelections: Record<string, string[]>) => {
      if (!activeForm) return;
      setWorking(true);
      try {
        const resp = await boomflowApi.customSkillCloseForm({
          formId: activeForm.formId,
          allFields,
          listSelections
        });
        applyHostResponse(resp);
        setFormClosedManually(true);
        appendLog("info", t("logFormClosed", { formId: activeForm.formId }));
      } catch (error) {
        const resolved = resolveError(error, "CUSTOM_SKILL_CLOSE_FAILED");
        toast.error(resolved.message, { description: resolved.detail });
      } finally {
        setWorking(false);
      }
    },
    [activeForm, applyHostResponse, appendLog, t]
  );

  const handleInspectSource = useCallback(async (skill: CustomSkillEntry) => {
    setSourceModalOpen(true);
    setLoadingSource(true);
    setSourceView(null);
    try {
      const res = await boomflowApi.customSkillReadSource({ skillId: skill.id });
      setSourceView(res);
    } catch (error) {
      const resolved = resolveError(error, "CUSTOM_SKILL_SOURCE_FAILED");
      toast.error(resolved.message, { description: resolved.detail });
    } finally {
      setLoadingSource(false);
    }
  }, []);

  // =========================================================================
  // Mode A: Native-like Auto-Launch Run Mode (?id=<skillId>)
  // =========================================================================
  if (isRunMode) {
    const skillNotFound = loaded && !currentSkill;

    return (
      <div className="min-w-0 w-full space-y-3">
        {/* Compact native-style top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <IconPlaceholder
              lucide="Terminal"
              hugeicons="ComputerTerminal01Icon"
              remixicon="RiTerminalBoxLine"
              className="size-4 shrink-0 text-muted-foreground"
            />
            <h2 className="truncate text-base font-semibold">
              {currentSkill?.name ?? t("title")}
            </h2>
            {working ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
          </div>

          <div className="flex items-center gap-1.5">
            {currentSkill ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={working}
                className="h-8 px-2.5 text-xs"
                onClick={() => void runSkillByEntry(currentSkill)}
                title={t("relaunchSkill")}
              >
                <IconPlaceholder
                  lucide="RefreshCw"
                  hugeicons="Refresh01Icon"
                  remixicon="RiRefreshLine"
                  className="size-3.5"
                />
                {t("relaunchSkill")}
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={() => setLayoutMode(layoutMode === "classic" ? "flow" : "classic")}
              title={t("switchLayoutTitle")}
            >
              <IconPlaceholder
                lucide="Grid3x3"
                hugeicons="GridIcon"
                remixicon="RiGridLine"
                className="size-3.5"
              />
              {layoutMode === "classic" ? t("layoutClassic") : t("layoutFlow")}
            </Button>

            <Button
              type="button"
              size="sm"
              variant={showAdvanced ? "secondary" : "ghost"}
              className="h-8 px-2.5 text-xs"
              onClick={() => setShowAdvanced((v) => !v)}
            >
              <IconPlaceholder
                lucide="CodeIcon"
                hugeicons="CodeIcon"
                remixicon="RiFileTextLine"
                className="size-3.5"
              />
              {t("advancedOptions")}
            </Button>
          </div>
        </div>

        {/* Multi-command quick switcher pills (only shown if a script registers 2+ distinct commands) */}
        {currentSkill && uniqueCommands.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">{t("subCommandsLabel")}</span>
            {uniqueCommands.map((cmd) => {
              const isCurrent =
                cmd.function.toLowerCase() === currentSkill.entryFunction.toLowerCase();
              return (
                <Button
                  key={`${cmd.command}-${cmd.function}`}
                  type="button"
                  size="sm"
                  variant={isCurrent ? "default" : "outline"}
                  disabled={working}
                  className="h-7 px-2.5 font-mono text-xs"
                  onClick={() => void handleEntryChange(cmd.function)}
                >
                  {cmd.command}
                </Button>
              );
            })}
          </div>
        ) : null}

        {/* Collapsible Advanced / Debug Drawer (hidden by default for clean native UX) */}
        {showAdvanced && currentSkill ? (
          <Card>
            <CardContent className="space-y-3 pt-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[220px] flex-1 space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t("entryPointLabel")}</Label>
                  <Select
                    value={currentSkill.entryFunction || TOP_LEVEL_ENTRY}
                    disabled={working}
                    onValueChange={(val) => void handleEntryChange(val)}
                  >
                    <SelectTrigger size="sm" className="h-8 font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {entryOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="font-mono text-xs">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={working}
                    onClick={() => void handleInspectSource(currentSkill)}
                  >
                    {t("viewRewrittenCode")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={openManagerMode}>
                    {t("manageAllSkills")}
                  </Button>
                </div>
              </div>

              {currentSkill.riskWarnings.length > 0 ? (
                <div className={cn("border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300", SHADCN_CONTROL_RADIUS)}>
                  <span className="font-medium">{t("riskWarningTitle")}：</span>
                  {currentSkill.riskWarnings.join(" ")}
                </div>
              ) : null}

              {sessionLogs.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      {t("sessionLogsTitle")}
                      {lastElapsedMs !== null ? ` (${lastElapsedMs} ms)` : ""}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-xs"
                      onClick={clearLogs}
                    >
                      {t("clearLogs")}
                    </Button>
                  </div>
                  <ScrollArea
                    className={cn("overflow-hidden border bg-muted/20", SHADCN_CONTROL_RADIUS)}
                    viewportClassName="max-h-32 [&>div]:!block"
                  >
                    <div className="space-y-1 p-2 font-mono text-[11px]">
                    {sessionLogs.map((log) => (
                      <div
                        key={log.id}
                        className={cn(
                          "flex items-start gap-2",
                          log.level === "error" && "text-destructive",
                          log.level === "warn" && "text-amber-600 dark:text-amber-400",
                          log.level === "ok" && "text-emerald-600 dark:text-emerald-400"
                        )}
                      >
                        <span className="shrink-0 opacity-60">[{log.time}]</span>
                        <span className="break-all">{log.message}</span>
                      </div>
                    ))}
                    </div>
                  </ScrollArea>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {/* Compact inline error / session-selection banner (doesn't obscure form if form still opened) */}
        {lastError && currentSkill ? (
          <div
            className={cn(
              "flex flex-wrap items-center justify-between gap-2 border px-3.5 py-2.5 text-xs",
              SHADCN_PANEL_RADIUS,
              isSessionSelectionError
                ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                : "border-destructive/40 bg-destructive/5 text-destructive"
            )}
          >
            <div className="min-w-0 flex-1 break-words">
              {isSessionSelectionError ? (
                <span>{lastError}</span>
              ) : (
                <>
                  <span className="font-medium">{t("launchFailed")}：</span>
                  {lastError}
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!showAdvanced && !isBridgeConnectionError ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-xs"
                  onClick={() => setShowAdvanced(true)}
                >
                  {t("switchEntryHint")}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={working}
                onClick={() => void runSkillByEntry(currentSkill)}
              >
                {t("retryButton")}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Offline notice bar if showing static preview */}
        {!allegroOnline && previewSchema ? (
          <div className={cn("flex items-center justify-between gap-2 border bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground", SHADCN_PANEL_RADIUS)}>
            <span>{t("offlinePreviewBanner")}</span>
          </div>
        ) : null}

        {/* Multi-form tab switcher when script opens multiple dialogs */}
        {activeForms.length > 1 ? (
          <div className="flex flex-wrap items-center gap-2">
            {activeForms.map((f) => (
              <Button
                key={f.formId}
                type="button"
                size="sm"
                variant={f.formId === activeForm?.formId ? "default" : "outline"}
                className="h-7 text-xs"
                onClick={() => setActiveFormId(f.formId)}
              >
                {f.title}
              </Button>
            ))}
          </div>
        ) : null}

        {/* Main Form Canvas */}
        {skillNotFound ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium">{t("skillNotFound")}</p>
              <Button type="button" size="sm" className="mt-3" onClick={openManagerMode}>
                {t("manageAllSkills")}
              </Button>
            </CardContent>
          </Card>
        ) : activeForm || previewSchema ? (
          <SkillFormRenderer
            form={activeForm}
            previewSchema={previewSchema}
            layoutMode={layoutMode}
            busy={working}
            onDispatch={(evt) => void handleDispatchEvent(evt)}
            onClose={(allFields, listSel) => void handleCloseForm(allFields, listSel)}
          />
        ) : working ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-2 py-14 text-center text-muted-foreground">
              <Spinner className="size-6" />
              <p className="text-xs">{t("autoLaunching", { name: currentSkill?.name ?? "" })}</p>
            </CardContent>
          </Card>
        ) : formClosedManually && currentSkill ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <p className="text-sm font-medium">{t("formClosedState")}</p>
              <Button
                type="button"
                size="sm"
                onClick={() => void runSkillByEntry(currentSkill)}
              >
                {t("reopenForm")}
              </Button>
            </CardContent>
          </Card>
        ) : currentSkill && !lastError ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <p className="text-sm font-medium">{t("executedWithoutFormTitle")}</p>
              <p className="max-w-md text-xs text-muted-foreground">
                {t("executedWithoutFormDesc")}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void runSkillByEntry(currentSkill)}
                >
                  {t("runAgain")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAdvanced(true)}
                >
                  {t("switchEntryHint")}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Source Inspection Dialog */}
        <Dialog open={sourceModalOpen} onOpenChange={setSourceModalOpen}>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>{t("sourceDialogTitle")}</DialogTitle>
              <DialogDescription>
                {sourceView
                  ? t("sourceDialogDesc", { count: sourceView.rewrittenCallCount })
                  : currentSkill?.originalFileName}
              </DialogDescription>
            </DialogHeader>
            {loadingSource ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                {t("loadingSource")}
              </div>
            ) : sourceView ? (
              <Tabs defaultValue="rewritten">
                <TabsList>
                  <TabsTrigger value="rewritten" className="text-xs">
                    {t("tabRewrittenSource")}
                  </TabsTrigger>
                  <TabsTrigger value="original" className="text-xs">
                    {t("tabOriginalSource")}
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="rewritten" className="mt-2">
                  <ScrollArea
                    orientation="both"
                    className={cn("overflow-hidden border bg-muted/30", SHADCN_PANEL_RADIUS)}
                    viewportClassName="max-h-[clamp(320px,58vh,800px)]"
                  >
                    <pre className="p-3 font-mono text-[11px] leading-relaxed">
                      {sourceView.rewrittenSource}
                    </pre>
                  </ScrollArea>
                </TabsContent>
                <TabsContent value="original" className="mt-2">
                  <ScrollArea
                    orientation="both"
                    className={cn("overflow-hidden border bg-muted/30", SHADCN_PANEL_RADIUS)}
                    viewportClassName="max-h-[clamp(320px,58vh,800px)]"
                  >
                    <pre className="p-3 font-mono text-[11px] leading-relaxed">
                      {sourceView.originalSource}
                    </pre>
                  </ScrollArea>
                </TabsContent>
              </Tabs>
            ) : null}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // =========================================================================
  // Mode B: Clean Personal SKILL Library Manager (no ?id)
  // =========================================================================
  return (
    <div
      className="space-y-4"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setDragOver(false);
        }
      }}
      onDrop={(e) => void handleDropFile(e)}
    >
      <Card className={cn(dragOver && "ring-2 ring-primary")}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CardTitle>{t("title")}</CardTitle>
                <Badge variant={allegroOnline ? "default" : "outline"} className="text-[10px]">
                  {allegroOnline ? t("allegroConnected") : t("allegroOffline")}
                </Badge>
              </div>
              <CardDescription>{t("description")}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={working}
                onClick={() => void handleImportDemo()}
              >
                <IconPlaceholder
                  lucide="Zap"
                  hugeicons="ZapIcon"
                  remixicon="RiFlashlightLine"
                  className="size-4"
                />
                {t("importDemoButton")}
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={working}
                onClick={() => void handleUploadFromPicker()}
              >
                <IconPlaceholder
                  lucide="FolderOpen"
                  hugeicons="FolderOpenIcon"
                  remixicon="RiFolderOpenLine"
                  className="size-4"
                />
                {t("uploadSkillButton")}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {skills.length === 0 ? (
            <div className={cn("flex flex-col items-center justify-center border border-dashed bg-muted/20 px-6 py-10 text-center", SHADCN_PANEL_RADIUS)}>
              <IconPlaceholder
                lucide="Terminal"
                hugeicons="ComputerTerminal01Icon"
                remixicon="RiTerminalBoxLine"
                className="mb-2 size-8 text-muted-foreground"
              />
              <p className="text-sm font-medium">{t("emptyTitle")}</p>
              <p className="mt-1 max-w-lg text-xs text-muted-foreground">
                {t("emptyDescription")}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={working}
                  onClick={() => void handleUploadFromPicker()}
                >
                  {t("uploadSkillButton")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={working}
                  onClick={() => void handleImportDemo()}
                >
                  {t("importDemoButton")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Separator />
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {skills.map((skill) => (
                  <div
                    key={skill.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => openSkillRunMode(skill.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openSkillRunMode(skill.id);
                      }
                    }}
                    className={cn("group flex cursor-pointer flex-col justify-between border p-3.5 text-left transition-colors hover:border-primary/60 hover:bg-muted/30", SHADCN_ITEM_RADIUS)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-medium">{skill.name}</span>
                          {skill.isDemo ? (
                            <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                              Demo
                            </Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">
                          {skill.originalFileName}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={working}
                          title={t("viewRewrittenCode")}
                          className="size-6 opacity-60 hover:opacity-100"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleInspectSource(skill);
                          }}
                        >
                          <IconPlaceholder
                            lucide="CodeIcon"
                            hugeicons="CodeIcon"
                            remixicon="RiFileTextLine"
                            className="size-3.5"
                          />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={working}
                          title={t("deleteSkill")}
                          className="size-6 opacity-60 hover:text-destructive hover:opacity-100"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteSkill(skill);
                          }}
                        >
                          <IconPlaceholder
                            lucide="X"
                            hugeicons="Cancel01Icon"
                            remixicon="RiCloseLine"
                            className="size-3.5"
                          />
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate font-mono">{skill.entryFunction}()</span>
                      <span className="shrink-0 font-medium text-primary">
                        {t("clickToRun")} →
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Source Inspection Dialog */}
      <Dialog open={sourceModalOpen} onOpenChange={setSourceModalOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("sourceDialogTitle")}</DialogTitle>
            <DialogDescription>
              {sourceView ? t("sourceDialogDesc", { count: sourceView.rewrittenCallCount }) : ""}
            </DialogDescription>
          </DialogHeader>
          {loadingSource ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              {t("loadingSource")}
            </div>
          ) : sourceView ? (
            <Tabs defaultValue="rewritten">
              <TabsList>
                <TabsTrigger value="rewritten" className="text-xs">
                  {t("tabRewrittenSource")}
                </TabsTrigger>
                <TabsTrigger value="original" className="text-xs">
                  {t("tabOriginalSource")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="rewritten" className="mt-2">
                <ScrollArea
                  orientation="both"
                  className={cn("overflow-hidden border bg-muted/30", SHADCN_PANEL_RADIUS)}
                  viewportClassName="max-h-[clamp(320px,58vh,800px)]"
                >
                  <pre className="p-3 font-mono text-[11px] leading-relaxed">
                    {sourceView.rewrittenSource}
                  </pre>
                </ScrollArea>
              </TabsContent>
              <TabsContent value="original" className="mt-2">
                <ScrollArea
                  orientation="both"
                  className={cn("overflow-hidden border bg-muted/30", SHADCN_PANEL_RADIUS)}
                  viewportClassName="max-h-[clamp(320px,58vh,800px)]"
                >
                  <pre className="p-3 font-mono text-[11px] leading-relaxed">
                    {sourceView.originalSource}
                  </pre>
                </ScrollArea>
              </TabsContent>
            </Tabs>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
