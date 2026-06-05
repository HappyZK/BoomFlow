import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useToolAction } from "@/features/boomflow/hooks/use-tool-action";
import { useAppStore } from "@/features/boomflow/store";
import type { QuickExportOutlineClass, QuickExportSteps, ResolvedError } from "@/features/boomflow/types";
import { toFiniteNumber } from "@/features/boomflow/utils";

const STEP_KEYS: Array<keyof QuickExportSteps> = [
  "drill",
  "setGerber",
  "gerber",
  "asm",
  "smt",
  "pdf",
  "dxf",
  "ipc"
];

const DEFAULT_STEPS: QuickExportSteps = {
  drill: true,
  setGerber: true,
  gerber: true,
  asm: true,
  smt: true,
  pdf: true,
  dxf: true,
  ipc: true
};

function resolveQuickExportErrorDescription(
  error: ResolvedError,
  t: (key: string, options?: Record<string, string>) => string
): string {
  const detail = String(error.detail || "").trim();
  const fallback = error.message || t("checkAllegroAndLogs");
  if (!detail) return fallback;

  const normalized = detail.toLowerCase();
  if (normalized.includes("no design is open")) return t("errorNoDesign");
  if (normalized.includes("line width must be greater than 0")) return t("errorInvalidValue");
  if (normalized.includes("no export steps selected")) return t("errorNoSteps");
  return fallback;
}

export function QuickExportView() {
  const { t } = useTranslation("quick-export");
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const runToolAction = useToolAction();

  const [outlineClass, setOutlineClass] = useState<QuickExportOutlineClass>("OUTLINE");
  const [lineWidth, setLineWidth] = useState("6");
  const [steps, setSteps] = useState<QuickExportSteps>(DEFAULT_STEPS);

  const isInteractionLocked = busy || !bridgeAvailable;
  const hasSelectedStep = STEP_KEYS.some((key) => steps[key]);

  const toggleStep = useCallback((key: keyof QuickExportSteps, checked: boolean) => {
    setSteps((prev) => ({ ...prev, [key]: checked }));
  }, []);

  const handleRun = useCallback(async () => {
    if (!bridgeAvailable) {
      toast.error(t("bridgeNotAvailable"));
      return;
    }
    const width = toFiniteNumber(lineWidth, 0);
    if (!(width > 0)) {
      toast.error(t("valueMustBeGreaterThanZero"));
      return;
    }
    if (!hasSelectedStep) {
      toast.error(t("selectAtLeastOneStep"));
      return;
    }

    toast.info(t("exporting"));
    const result = await runToolAction(() =>
      boomflowApi.quickExport({ outlineClass, lineWidth: width, steps })
    );
    if (result.ok) {
      toast.success(t("exportFinished"));
      return;
    }
    toast.error(t("quickExportFailed"), {
      description: resolveQuickExportErrorDescription(result.error, t)
    });
  }, [bridgeAvailable, hasSelectedStep, lineWidth, outlineClass, runToolAction, steps, t]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("quickExportConfiguration")}</CardTitle>
          <CardDescription>{t("quickExportConfigurationDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-4 sm:flex-row">
            <div className="flex-1 space-y-2">
              <Label htmlFor="quick-export-outline">{t("outlineClass")}</Label>
              <Select
                value={outlineClass}
                onValueChange={(value) => setOutlineClass(value as QuickExportOutlineClass)}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="quick-export-outline">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="OUTLINE">{t("outlineClassOutline")}</SelectItem>
                    <SelectItem value="DESIGN_OUTLINE">{t("outlineClassDesignOutline")}</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">{t("outlineClassHint")}</p>
            </div>
            <div className="space-y-2 sm:w-40">
              <Label htmlFor="quick-export-width">{t("lineWidth")}</Label>
              <Input
                id="quick-export-width"
                type="number"
                step="0.1"
                min="0"
                placeholder="6"
                value={lineWidth}
                onChange={(e) => setLineWidth(e.target.value)}
                disabled={isInteractionLocked}
              />
              <p className="text-xs text-muted-foreground">{t("lineWidthHint")}</p>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("exportSteps")}</Label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {STEP_KEYS.map((key) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-sm"
                  htmlFor={`quick-export-step-${key}`}
                >
                  <Checkbox
                    id={`quick-export-step-${key}`}
                    checked={steps[key]}
                    onCheckedChange={(checked) => toggleStep(key, checked === true)}
                    disabled={isInteractionLocked}
                  />
                  <span>{t(`steps.${key}`)}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={() => void handleRun()} disabled={isInteractionLocked || !hasSelectedStep}>
              <IconPlaceholder lucide="FileDown" hugeicons="FileExportIcon" remixicon="RiFileDownloadLine" />
              {t("runExport")}
            </Button>
          </div>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">{t("bridgeNotAvailable")}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("usageTips")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <ul className="list-inside list-disc space-y-1">
            <li>{t("tip1")}</li>
            <li>{t("tip2")}</li>
            <li>{t("tip3")}</li>
            <li>{t("tip4")}</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
