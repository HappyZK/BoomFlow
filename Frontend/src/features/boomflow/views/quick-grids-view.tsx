import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useToolAction } from "@/features/boomflow/hooks/use-tool-action";
import { useAppStore } from "@/features/boomflow/store";
import type { QuickGridsUnit, ResolvedError } from "@/features/boomflow/types";
import { toFiniteNumber } from "@/features/boomflow/utils";

const MIL_PRESETS = [1, 5, 10, 20, 50, 100];
const MM_PRESETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5];

function resolveQuickGridsErrorDescription(
  error: ResolvedError,
  t: (key: string, options?: Record<string, string>) => string
): string {
  const detail = String(error.detail || "").trim();
  const fallback = error.message || t("checkAllegroAndLogs");
  if (!detail) return fallback;

  const normalized = detail.toLowerCase();
  if (normalized.includes("no design is open")) return t("errorNoDesign");
  if (normalized.includes("grid value must be greater than 0")) return t("errorInvalidValue");
  if (normalized.includes("unsupported unit")) return t("errorUnsupportedUnit");
  if (normalized.includes("unable to read the current design unit")) return t("errorNoUnit");
  if (normalized.includes("unable to apply the grid")) return t("errorApplyFailed");
  return fallback;
}

export function QuickGridsView() {
  const { t } = useTranslation("quick-grids");
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const runToolAction = useToolAction();

  const [customValue, setCustomValue] = useState("25");
  const [customUnit, setCustomUnit] = useState<QuickGridsUnit>("mil");

  const isInteractionLocked = busy || !bridgeAvailable;

  const applyGrid = useCallback(
    async (gridValue: number, unit: QuickGridsUnit) => {
      if (!bridgeAvailable) {
        toast.error(t("bridgeNotAvailable"));
        return;
      }
      if (!(gridValue > 0)) {
        toast.error(t("valueMustBeGreaterThanZero"));
        return;
      }

      toast.info(t("settingGrid", { value: String(gridValue), unit }));
      const result = await runToolAction(() => boomflowApi.quickGrids({ gridValue, unit }));
      if (result.ok) {
        toast.success(t("gridSet", { value: String(gridValue), unit }));
        return;
      }
      toast.error(t("quickGridsFailed"), {
        description: resolveQuickGridsErrorDescription(result.error, t)
      });
    },
    [bridgeAvailable, runToolAction, t]
  );

  const handleCustomApply = useCallback(() => {
    const value = toFiniteNumber(customValue, 0);
    if (!(value > 0)) {
      toast.error(t("valueMustBeGreaterThanZero"));
      return;
    }
    void applyGrid(value, customUnit);
  }, [applyGrid, customUnit, customValue, t]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("quickGridsConfiguration")}</CardTitle>
          <CardDescription>
            {t("quickGridsConfigurationDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>{t("milPresets")}</Label>
            <div className="flex flex-wrap gap-2">
              {MIL_PRESETS.map((preset) => (
                <Button
                  key={`mil-${preset}`}
                  variant="outline"
                  onClick={() => void applyGrid(preset, "mil")}
                  disabled={isInteractionLocked}
                >
                  {preset} {t("mil")}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t("mmPresets")}</Label>
            <div className="flex flex-wrap gap-2">
              {MM_PRESETS.map((preset) => (
                <Button
                  key={`mm-${preset}`}
                  variant="outline"
                  onClick={() => void applyGrid(preset, "mm")}
                  disabled={isInteractionLocked}
                >
                  {preset} {t("mm")}
                </Button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="quick-grids-value">{t("customGrid")}</Label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-2">
                <Label htmlFor="quick-grids-value" className="text-xs text-muted-foreground">
                  {t("gridValue")}
                </Label>
                <Input
                  id="quick-grids-value"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder={t("gridValuePlaceholder")}
                  value={customValue}
                  onChange={(e) => setCustomValue(e.target.value)}
                  disabled={isInteractionLocked}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="quick-grids-unit" className="text-xs text-muted-foreground">
                  {t("unit")}
                </Label>
                <Select
                  value={customUnit}
                  onValueChange={(value) => setCustomUnit(value as QuickGridsUnit)}
                  disabled={isInteractionLocked}
                >
                  <SelectTrigger id="quick-grids-unit" className="sm:w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="mil">{t("mil")}</SelectItem>
                      <SelectItem value="mm">{t("mm")}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
              <Button onClick={handleCustomApply} disabled={isInteractionLocked}>
                <IconPlaceholder lucide="Grid3x3" hugeicons="GridIcon" remixicon="RiGridLine" />
                {t("applyGrid")}
              </Button>
            </div>
          </div>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">
              {t("bridgeNotAvailable")}
            </p>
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
