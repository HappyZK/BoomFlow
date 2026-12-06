import { useState, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SHADCN_ITEM_RADIUS } from "@/features/boomflow/constants";
import { useAppStore } from "@/features/boomflow/store";
import { cn } from "@/lib/utils";

export function CalculatorView() {
  const { t } = useTranslation("calculator");
  const busy = useAppStore((s) => s.busy);

  const [milsValue, setMilsValue] = useState("");
  const [mmValue, setMmValue] = useState("");

  const handleMilsChange = useCallback((value: string) => {
    // Only allow numbers and decimal point
    if (value && !/^[0-9.]*$/.test(value)) {
      return;
    }
    setMilsValue(value);

    const numValue = parseFloat(value);
    if (!isNaN(numValue) && numValue <= 393700787) {
      // Convert mils to mm: 1 mil = 0.0254 mm
      const mm = numValue * 0.0254;
      setMmValue(mm.toFixed(6).replace(/\.?0+$/, ""));
    } else if (!value) {
      setMmValue("");
    }
  }, []);

  const handleMmChange = useCallback((value: string) => {
    // Only allow numbers and decimal point
    if (value && !/^[0-9.]*$/.test(value)) {
      return;
    }
    setMmValue(value);

    const numValue = parseFloat(value);
    if (!isNaN(numValue) && numValue <= 2539999) {
      // Convert mm to mils: 1 mm = 39.3700787 mils
      const mils = numValue * 39.3700787;
      setMilsValue(mils.toFixed(6).replace(/\.?0+$/, ""));
    } else if (!value) {
      setMilsValue("");
    }
  }, []);

  const handleSwap = useCallback(() => {
    const temp = milsValue;
    setMilsValue(mmValue);
    setMmValue(temp);
  }, [milsValue, mmValue]);

  const handleClear = useCallback(() => {
    setMilsValue("");
    setMmValue("");
  }, []);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("unitConverter")}</CardTitle>
          <CardDescription>
            {t("unitConverterDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid gap-6 sm:grid-cols-[1fr_auto_1fr]">
            <div className="space-y-2">
              <Label htmlFor="mils-input">{t("mils")}</Label>
              <Input
                id="mils-input"
                type="text"
                placeholder={t("enterValueInMils")}
                value={milsValue}
                onChange={(e) => handleMilsChange(e.target.value)}
                disabled={busy}
              />
              <p className="text-xs text-muted-foreground">
                {t("maxMils")}
              </p>
            </div>

            <div className="flex items-center justify-center">
              <Button
                variant="outline"
                size="icon-lg"
                onClick={handleSwap}
                disabled={busy || (!milsValue && !mmValue)}
                title={t("swapValues")}
              >
                <IconPlaceholder lucide="ArrowLeftRight" hugeicons="ArrowLeftRightIcon" remixicon="RiArrowLeftRightLine" />
              </Button>
            </div>

            <div className="space-y-2">
              <Label htmlFor="mm-input">{t("millimeters")}</Label>
              <Input
                id="mm-input"
                type="text"
                placeholder={t("enterValueInMm")}
                value={mmValue}
                onChange={(e) => handleMmChange(e.target.value)}
                disabled={busy}
              />
              <p className="text-xs text-muted-foreground">
                {t("maxMm")}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={handleClear}
              disabled={busy || (!milsValue && !mmValue)}
            >
              {t("clear")}
            </Button>
          </div>

          <div className={cn("bg-muted p-4 text-sm", SHADCN_ITEM_RADIUS)}>
            <p className="font-medium mb-2">{t("conversionFormula")}</p>
            <ul className="space-y-1 text-muted-foreground">
              <li>- {t("milToMm")}</li>
              <li>- {t("mmToMils")}</li>
            </ul>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
