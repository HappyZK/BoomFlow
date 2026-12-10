import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Switch } from "@/components/ui/switch";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { SHADCN_ITEM_RADIUS } from "@/features/boomflow/constants";
import { useAppStore } from "@/features/boomflow/store";
import type {
  CaptureInspectSelectedPartsResult,
  CapturePartAnnotationAction,
  CapturePartAnnotationResult
} from "@/features/boomflow/types";
import { cn } from "@/lib/utils";

const PREFS_STORAGE_KEY = "boomflow:capture-nc:prefs:v1";

interface NcPrefs {
  ncPrefix: string;
  greyPart: boolean;
}

const DEFAULT_PREFS: NcPrefs = {
  ncPrefix: "NC/",
  greyPart: true
};

function loadPrefs(): NcPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NcPrefs>;
    return {
      ncPrefix: typeof parsed.ncPrefix === "string" && parsed.ncPrefix.length > 0 ? parsed.ncPrefix : DEFAULT_PREFS.ncPrefix,
      greyPart: typeof parsed.greyPart === "boolean" ? parsed.greyPart : DEFAULT_PREFS.greyPart
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function stripPrefixCaseInsensitive(value: string, prefix: string): string {
  if (!prefix) return value;
  let current = value;
  const lowerPrefix = prefix.toLowerCase();
  let guard = 0;
  while (guard < 8 && current.toLowerCase().startsWith(lowerPrefix)) {
    current = current.slice(prefix.length);
    guard += 1;
  }
  return current;
}

interface ActionItem {
  action: CapturePartAnnotationAction;
  labelKey: string;
  lucide: string;
  hugeicons: string;
  remixicon: string;
}

const PRIMARY_ACTION: ActionItem = {
  action: "mark",
  labelKey: "markAction",
  lucide: "Ban",
  hugeicons: "UnavailableIcon",
  remixicon: "RiProhibitedLine"
};

const SECONDARY_ACTIONS: ActionItem[] = [
  {
    action: "clear",
    labelKey: "clearAction",
    lucide: "Eraser",
    hugeicons: "EraserIcon",
    remixicon: "RiEraserLine"
  },
  {
    action: "toggle",
    labelKey: "toggleAction",
    lucide: "ArrowLeftRight",
    hugeicons: "ArrowLeftRightIcon",
    remixicon: "RiArrowLeftRightLine"
  }
];

export function CapturePartAnnotationView() {
  const { t } = useTranslation("capture-part-annotation");
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [prefs, setPrefs] = useState<NcPrefs>(loadPrefs);
  const [runningAction, setRunningAction] = useState<CapturePartAnnotationAction | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [selectionInfo, setSelectionInfo] = useState<CaptureInspectSelectedPartsResult | null>(null);
  const [lastResult, setLastResult] = useState<CapturePartAnnotationResult | null>(null);
  const inspectingRef = useRef(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  const updatePref = useCallback(<K extends keyof NcPrefs>(key: K, value: NcPrefs[K]) => {
    setPrefs((prev) => ({ ...prev, [key]: value }));
  }, []);

  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;
  const disabled = busy || runningAction !== null || !bridgeReady;
  const effectiveNcPrefix = prefs.ncPrefix || "NC/";
  const isModified = prefs.ncPrefix !== DEFAULT_PREFS.ncPrefix || prefs.greyPart !== DEFAULT_PREFS.greyPart;

  const inspectSelection = useCallback(
    async (silent = false) => {
      if (!bridgeReady || inspectingRef.current) return;
      inspectingRef.current = true;
      setInspecting(true);
      try {
        const result = await boomflowApi.inspectCaptureSelectedParts({
          ncPrefix: effectiveNcPrefix
        });
        setSelectionInfo(result);
        if (!silent) {
          if (result.selectedCount === 0) {
            toast.info(t("toastInspectEmpty"));
          } else {
            toast.success(t("toastInspectSuccess", { count: result.selectedCount }));
          }
        }
      } catch (error) {
        if (!silent) {
          toast.error(t("toastInspectError"), {
            description: error instanceof Error ? error.message : undefined
          });
        }
      } finally {
        inspectingRef.current = false;
        setInspecting(false);
      }
    },
    [bridgeReady, effectiveNcPrefix, t]
  );

  // Auto-inspect on bridge ready and whenever BoomFlow regains focus from Capture
  useEffect(() => {
    if (!bridgeReady) return;
    void inspectSelection(true);
    const handleFocus = () => {
      if (!busy && runningAction === null) {
        void inspectSelection(true);
      }
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener("focus", handleFocus);
    };
  }, [bridgeReady, busy, inspectSelection, runningAction]);

  const runAnnotation = useCallback(
    async (action: CapturePartAnnotationAction) => {
      setRunningAction(action);
      try {
        const result = await boomflowApi.annotateCaptureParts({
          action,
          valuePrefix: effectiveNcPrefix,
          greyPart: prefs.greyPart
        });
        setLastResult(result);

        if (result.failedCount > 0 && result.successCount > 0) {
          toast.warning(result.message || t("toastPartial"));
        } else if (result.failedCount > 0) {
          toast.error(result.message || t("toastFailed"));
        } else if (result.processedCount === 0) {
          toast.info(t("toastInspectEmpty"));
        } else {
          toast.success(result.message || t("toastSuccess"));
        }

        void inspectSelection(true);
      } catch (error) {
        toast.error(t("toastError"), {
          description: error instanceof Error ? error.message : undefined
        });
      } finally {
        setRunningAction(null);
      }
    },
    [effectiveNcPrefix, inspectSelection, prefs.greyPart, t]
  );

  const handleResetDefaults = useCallback(() => {
    setPrefs(DEFAULT_PREFS);
    toast.success(t("toastDefaultsReset"));
  }, [t]);

  const previewSample = useMemo(() => {
    const firstVal = selectionInfo?.items.find((item) => item.value.trim().length > 0)?.value;
    const base = firstVal ? stripPrefixCaseInsensitive(firstVal, effectiveNcPrefix) : "10k";
    return {
      before: base || "10k",
      after: `${effectiveNcPrefix}${base || "10k"}`
    };
  }, [effectiveNcPrefix, selectionInfo]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <CardTitle>{t("title")}</CardTitle>
            {isModified ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetDefaults}
                disabled={busy || runningAction !== null}
                className="h-7 px-2 text-xs text-muted-foreground"
              >
                <IconPlaceholder lucide="RotateCcw" hugeicons="RefreshIcon" remixicon="RiRestartLine" className="mr-1 size-3.5" />
                {t("resetDefaults")}
              </Button>
            ) : null}
          </div>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>{t("bridgeNotConnected")}</AlertDescription>
            </Alert>
          ) : null}

          {/* Step 1: Live Selection Strip */}
          <div className={cn("space-y-2 border bg-muted/20 p-2.5", SHADCN_ITEM_RADIUS)}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                {selectionInfo && selectionInfo.selectedCount > 0
                  ? t("selectedPartsTitle", { count: selectionInfo.selectedCount })
                  : t("noSelection")}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void inspectSelection(false)}
                disabled={disabled || inspecting}
                className="h-6 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <IconPlaceholder
                  lucide="RefreshCw"
                  hugeicons="Refresh01Icon"
                  remixicon="RiRefreshLine"
                  className={cn("mr-1 size-3", inspecting && "animate-spin")}
                />
                {inspecting ? t("inspecting") : t("refreshSelection")}
              </Button>
            </div>

            {selectionInfo && selectionInfo.items.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {selectionInfo.items.slice(0, 16).map((item, idx) => (
                  <div
                    key={`${item.refdes}-${idx}`}
                    className={cn(
                      "inline-flex items-center gap-1.5 border bg-background px-2 py-0.5 text-xs",
                      SHADCN_ITEM_RADIUS
                    )}
                  >
                    <span className="font-mono font-medium">{item.refdes}</span>
                    <span className="max-w-28 truncate font-mono text-muted-foreground">
                      {item.value || t("emptyValuePlaceholder")}
                    </span>
                    {item.isNc ? (
                      <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                        NC
                      </Badge>
                    ) : null}
                  </div>
                ))}
                {selectionInfo.items.length > 16 ? (
                  <Badge variant="outline" className="text-xs">
                    {t("moreParts", { count: selectionInfo.items.length - 16 })}
                  </Badge>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Step 2: Primary & Secondary Actions */}
          <div className="space-y-2">
            <Button
              type="button"
              variant="default"
              className="w-full"
              disabled={disabled}
              onClick={() => void runAnnotation(PRIMARY_ACTION.action)}
            >
              <IconPlaceholder
                lucide={PRIMARY_ACTION.lucide}
                hugeicons={PRIMARY_ACTION.hugeicons}
                remixicon={PRIMARY_ACTION.remixicon}
                className="size-4"
              />
              <span>
                {runningAction === PRIMARY_ACTION.action ? t("running") : t(PRIMARY_ACTION.labelKey)}
              </span>
            </Button>

            <div className="grid grid-cols-2 gap-2">
              {SECONDARY_ACTIONS.map((item) => (
                <Button
                  key={item.action}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full gap-1.5"
                  disabled={disabled}
                  onClick={() => void runAnnotation(item.action)}
                >
                  <IconPlaceholder
                    lucide={item.lucide}
                    hugeicons={item.hugeicons}
                    remixicon={item.remixicon}
                    className="size-3.5"
                  />
                  <span>{runningAction === item.action ? t("running") : t(item.labelKey)}</span>
                </Button>
              ))}
            </div>
          </div>

          {/* Step 3: Compact Settings */}
          <div className={cn("divide-y border", SHADCN_ITEM_RADIUS)}>
            <div className="space-y-2 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="nc-prefix" className="text-xs">
                  {t("valuePrefix")}
                </Label>
                <span className="truncate font-mono text-xs text-muted-foreground">
                  {previewSample.before} → <span className="font-medium text-foreground">{previewSample.after}</span>
                </span>
              </div>
              <Input
                id="nc-prefix"
                value={prefs.ncPrefix}
                onChange={(event) => updatePref("ncPrefix", event.target.value)}
                disabled={disabled}
                placeholder="NC/"
                className="h-8 font-mono text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-3 p-3">
              <div className="space-y-0.5">
                <Label htmlFor="grey-part" className="cursor-pointer text-xs">
                  {t("greyPart")}
                </Label>
                <p className="text-xs text-muted-foreground">{t("greyPartHint")}</p>
              </div>
              <Switch
                id="grey-part"
                checked={prefs.greyPart}
                onCheckedChange={(checked) => updatePref("greyPart", checked)}
                disabled={disabled}
              />
            </div>
          </div>

          <p className="text-xs text-muted-foreground">{t("ncHint")}</p>
        </CardContent>
      </Card>

      {lastResult ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("lastResult")}</CardTitle>
            <CardDescription className="text-xs">{lastResult.message}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-4 gap-2">
              <div className={cn("border bg-muted/20 px-2 py-1.5 text-center", SHADCN_ITEM_RADIUS)}>
                <div className="text-[11px] text-muted-foreground">{t("processed")}</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">{lastResult.processedCount}</div>
              </div>
              <div className={cn("border bg-muted/20 px-2 py-1.5 text-center", SHADCN_ITEM_RADIUS)}>
                <div className="text-[11px] text-muted-foreground">{t("marked")}</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">{lastResult.markedCount}</div>
              </div>
              <div className={cn("border bg-muted/20 px-2 py-1.5 text-center", SHADCN_ITEM_RADIUS)}>
                <div className="text-[11px] text-muted-foreground">{t("cleared")}</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">{lastResult.clearedCount}</div>
              </div>
              <div className={cn("border bg-muted/20 px-2 py-1.5 text-center", SHADCN_ITEM_RADIUS)}>
                <div className="text-[11px] text-muted-foreground">{t("failed")}</div>
                <div className="mt-0.5 text-base font-semibold tabular-nums">{lastResult.failedCount}</div>
              </div>
            </div>

            {lastResult.items && lastResult.items.length > 0 ? (
              <ScrollArea
                className={cn("overflow-hidden border", SHADCN_ITEM_RADIUS)}
                viewportClassName="max-h-48 [&>div]:!block"
              >
                <div className="divide-y">
                {lastResult.items.map((item, idx) => {
                  const valueChanged = item.oldValue !== item.newValue;
                  const badgeText = !item.ok
                    ? t("actionBadgeFailed")
                    : item.action === "clear"
                      ? t("actionBadgeClear")
                      : t("actionBadgeMark");
                  return (
                    <div
                      key={`${item.refdes}-${idx}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="font-mono font-semibold">{item.refdes}</span>
                        <Badge
                          variant={!item.ok ? "destructive" : item.action === "mark" ? "default" : "secondary"}
                          className="h-4.5 px-1.5 text-[10px]"
                        >
                          {badgeText}
                        </Badge>
                      </div>
                      <div className="truncate font-mono text-muted-foreground">
                        {!item.ok && item.error ? (
                          <span className="text-destructive">{item.error}</span>
                        ) : valueChanged ? (
                          <span>
                            {item.oldValue || t("emptyValuePlaceholder")} →{" "}
                            <span className="font-medium text-foreground">
                              {item.newValue || t("emptyValuePlaceholder")}
                            </span>
                          </span>
                        ) : (
                          <span>{item.newValue || t("emptyValuePlaceholder")}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                </div>
              </ScrollArea>
            ) : lastResult.failures && lastResult.failures.length > 0 ? (
              <div className={cn("divide-y border border-destructive/40", SHADCN_ITEM_RADIUS)}>
                {lastResult.failures.map((failure, idx) => (
                  <div key={`${failure.refdes}-${idx}`} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs">
                    <span className="font-mono font-semibold">{failure.refdes}</span>
                    <span className="text-destructive">{failure.error}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
