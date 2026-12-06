import { useState, useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "sonner";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { SHADCN_ITEM_RADIUS, SHADCN_PANEL_RADIUS } from "@/features/boomflow/constants";
import { useToolAction } from "@/features/boomflow/hooks/use-tool-action";
import { useAppStore } from "@/features/boomflow/store";
import { toFiniteNumber } from "@/features/boomflow/utils";
import { cn } from "@/lib/utils";

export function CreatePadView() {
  const { t } = useTranslation("create-pad");
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const pickDirectory = useAppStore((s) => s.pickDirectory);
  const runToolAction = useToolAction();

  const [padType, setPadType] = useState<"smd" | "hole" | "via">("smd");
  const [padShape, setPadShape] = useState<"rectangle" | "circle" | "oblong">("rectangle");
  const [holeShape, setHoleShape] = useState<"circle" | "rectangle" | "oval">("circle");
  const [padName, setPadName] = useState("smd100_80");
  const [isCustomPadName, setIsCustomPadName] = useState(false);
  const [unit, setUnit] = useState<"mil" | "mm">("mil");
  const [width, setWidth] = useState("100");
  const [height, setHeight] = useState("80");
  const [holeDiameter1, setHoleDiameter1] = useState("40");
  const [holeDiameter2, setHoleDiameter2] = useState("60");
  const [soldermaskExpansion, setSoldermaskExpansion] = useState("4");
  const [showPreview, setShowPreview] = useState(false);

  const isInteractionLocked = busy || !bridgeAvailable;

  const suggestedPadName = useMemo(() => {
    const w = toFiniteNumber(width, 100);
    const h = toFiniteNumber(height, 80);
    const prefix = padType === "smd" ? "smd" : padType === "via" ? "via" : "pad";
    const shapeSuffix = padShape === "circle" ? "cir" : padShape === "oblong" ? "obl" : "";

    if (padShape === "circle") {
      return `${prefix}${shapeSuffix}${Math.round(w)}`;
    }
    return `${prefix}${shapeSuffix}${Math.round(w)}_${Math.round(h)}`;
  }, [padType, padShape, width, height]);

  const resolvedPadName = isCustomPadName ? padName : suggestedPadName;

  const handleUnitChange = useCallback((newUnit: "mil" | "mm") => {
    const oldUnit = unit;
    if (oldUnit === newUnit) return;

    const convert = (value: string) => {
      const num = toFiniteNumber(value, 0);
      if (newUnit === "mm") {
        // mil to mm
        return (num * 0.0254).toFixed(3);
      } else {
        // mm to mil
        return (num / 0.0254).toFixed(1);
      }
    };

    setWidth(convert(width));
    setHeight(convert(height));
    setHoleDiameter1(convert(holeDiameter1));
    setHoleDiameter2(convert(holeDiameter2));
    setSoldermaskExpansion(convert(soldermaskExpansion));
    setUnit(newUnit);
  }, [unit, width, height, holeDiameter1, holeDiameter2, soldermaskExpansion]);

  const handlePreview = useCallback(() => {
    setShowPreview((value) => !value);
  }, []);

  const handleSave = useCallback(async () => {
    const trimmedPadName = resolvedPadName.trim();
    if (!trimmedPadName) {
      toast.error(t("pleaseEnterPadName"));
      return;
    }

    const w = toFiniteNumber(width, 100);
    const h = toFiniteNumber(height, 80);
    const d1 = toFiniteNumber(holeDiameter1, 40);
    const d2 = toFiniteNumber(holeDiameter2, 60);
    const soldermask = toFiniteNumber(soldermaskExpansion, 4);

    if (w <= 0 || h <= 0) {
      toast.error(t("widthHeightMustBePositive"));
      return;
    }

    if ((padType === "hole" || padType === "via") && d1 <= 0) {
      toast.error(t("holeDiameterMustBePositive"));
      return;
    }

    if (!bridgeAvailable) {
      toast.error(t("bridgeNotAvailable"));
      return;
    }

    const outputDir = await pickDirectory();
    if (!outputDir) {
      return;
    }

    toast.info(t("creatingPad"));
    const result = await runToolAction(() => boomflowApi.createPad({
      padType,
      padShape,
      holeShape: padType !== "smd" ? holeShape : undefined,
      padName: trimmedPadName,
      outputDir,
      unit,
      width: w,
      height: h,
      holeDiameter1: padType !== "smd" ? d1 : undefined,
      holeDiameter2: padType !== "smd" && holeShape !== "circle" ? d2 : undefined,
      soldermaskExpansion: soldermask
    }));
    if (result.ok) {
      if (result.data.alreadyExists) {
        toast.warning(t("padAlreadyExists"), { description: result.data.filePath || t("useAnotherPadName") });
        return;
      }
      toast.success(t("padCreated"));
      return;
    }
    if (result.error.code === "CREATE_PAD_ALREADY_EXISTS") {
      toast.warning(t("padAlreadyExists"), { description: result.error.detail || t("useAnotherPadName") });
      return;
    }
    toast.error(t("createPadFailed"), {
      description: result.error.message || t("checkAllegroAndLogs")
    });
  }, [
    bridgeAvailable,
    resolvedPadName,
    padType,
    padShape,
    holeShape,
    unit,
    width,
    height,
    holeDiameter1,
    holeDiameter2,
    soldermaskExpansion,
    pickDirectory,
    runToolAction,
    t
  ]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("padConfiguration")}</CardTitle>
          <CardDescription>
            {t("padConfigurationDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {showPreview && (
            <div className={cn("flex h-36 items-center justify-center border bg-muted/20", SHADCN_PANEL_RADIUS)}>
              <div className={cn("relative flex size-28 items-center justify-center border border-dashed border-muted-foreground/40", SHADCN_ITEM_RADIUS)}>
                <div
                  className={
                    padShape === "circle"
                      ? "size-16 rounded-full bg-primary/80"
                      : padShape === "oblong"
                        ? "h-12 w-24 rounded-full bg-primary/80"
                        : "h-14 w-24 rounded-sm bg-primary/80"
                  }
                />
                {padType !== "smd" && (
                  <div className="absolute size-7 rounded-full bg-background ring-1 ring-border" />
                )}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>{t("padType")}</Label>
            <RadioGroup
              value={padType}
              onValueChange={(value) => setPadType(value as "smd" | "hole" | "via")}
              disabled={isInteractionLocked}
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="smd" id="type-smd" />
                <Label htmlFor="type-smd" className="cursor-pointer font-normal">
                  {t("smdSurfaceMount")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="hole" id="type-hole" />
                <Label htmlFor="type-hole" className="cursor-pointer font-normal">
                  {t("throughHole")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="via" id="type-via" />
                <Label htmlFor="type-via" className="cursor-pointer font-normal">
                  {t("via")}
                </Label>
              </div>
            </RadioGroup>
          </div>

          <div className="space-y-2">
            <Label>{t("padShape")}</Label>
            <RadioGroup
              value={padShape}
              onValueChange={(value) => setPadShape(value as "rectangle" | "circle" | "oblong")}
              disabled={isInteractionLocked || padType !== "smd"}
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="rectangle" id="shape-rect" />
                <Label htmlFor="shape-rect" className="cursor-pointer font-normal">
                  {t("rectangle")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="circle" id="shape-circle" />
                <Label htmlFor="shape-circle" className="cursor-pointer font-normal">
                  {t("circle")}
                </Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="oblong" id="shape-oblong" />
                <Label htmlFor="shape-oblong" className="cursor-pointer font-normal">
                  {t("oblong")}
                </Label>
              </div>
            </RadioGroup>
          </div>

          {padType !== "smd" && (
            <div className="space-y-2">
              <Label>{t("holeShape")}</Label>
              <RadioGroup
                value={holeShape}
                onValueChange={(value) => setHoleShape(value as "circle" | "rectangle" | "oval")}
                disabled={isInteractionLocked}
              >
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="circle" id="hole-circle" />
                  <Label htmlFor="hole-circle" className="cursor-pointer font-normal">
                    {t("circle")}
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="rectangle" id="hole-rect" />
                  <Label htmlFor="hole-rect" className="cursor-pointer font-normal">
                    {t("rectangle")}
                  </Label>
                </div>
                <div className="flex items-center space-x-2">
                  <RadioGroupItem value="oval" id="hole-oval" />
                  <Label htmlFor="hole-oval" className="cursor-pointer font-normal">
                    {t("oval")}
                  </Label>
                </div>
              </RadioGroup>
            </div>
          )}

          <div className="space-y-2">
              <Label htmlFor="pad-name">{t("padName")}</Label>
              <Input
                id="pad-name"
                value={resolvedPadName}
                onChange={(e) => {
                  const nextValue = e.target.value;
                  setPadName(nextValue);
                  setIsCustomPadName(Boolean(nextValue.trim()) && nextValue !== suggestedPadName);
                }}
                disabled={isInteractionLocked}
              />
            </div>

          <div className="space-y-2">
            <Label htmlFor="unit">{t("unit")}</Label>
            <Select
              value={unit}
              onValueChange={(value) => handleUnitChange(value as "mil" | "mm")}
              disabled={isInteractionLocked}
            >
              <SelectTrigger id="unit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="mil">mil</SelectItem>
                  <SelectItem value="mm">mm</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="width">{t("widthUnit", { unit })}</Label>
              <Input
                id="width"
                type="number"
                step="0.1"
                min="0.1"
                value={width}
                onChange={(e) => setWidth(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="height">
                {t(padShape === "circle" ? "diameterUnit" : "heightUnit", { unit })}
              </Label>
              <Input
                id="height"
                type="number"
                step="0.1"
                min="0.1"
                value={height}
                onChange={(e) => setHeight(e.target.value)}
                disabled={isInteractionLocked || padShape === "circle"}
              />
            </div>
          </div>

          {padType !== "smd" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="hole-d1">
                  {t(holeShape === "circle" ? "holeDiameterUnit" : "holeWidthUnit", { unit })}
                </Label>
                <Input
                  id="hole-d1"
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={holeDiameter1}
                  onChange={(e) => setHoleDiameter1(e.target.value)}
                  disabled={isInteractionLocked}
                />
              </div>

              {holeShape !== "circle" && (
                <div className="space-y-2">
                  <Label htmlFor="hole-d2">{t("holeHeightUnit", { unit })}</Label>
                  <Input
                    id="hole-d2"
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={holeDiameter2}
                    onChange={(e) => setHoleDiameter2(e.target.value)}
                    disabled={isInteractionLocked}
                  />
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="soldermask">{t("soldermaskExpansionUnit", { unit })}</Label>
            <Input
              id="soldermask"
              type="number"
              step="0.1"
              min="0"
              value={soldermaskExpansion}
              onChange={(e) => setSoldermaskExpansion(e.target.value)}
              disabled={isInteractionLocked}
            />
          </div>

          <div className="flex gap-2">
            <Button
              onClick={handlePreview}
              disabled={isInteractionLocked}
              variant="outline"
              className="flex-1"
            >
              <IconPlaceholder lucide="Eye" hugeicons="ViewIcon" remixicon="RiEyeLine" />
              {t("preview")}
            </Button>

            <Button
              onClick={handleSave}
              disabled={isInteractionLocked}
              className="flex-1"
            >
              <IconPlaceholder lucide="Save" hugeicons="FloppyDiskIcon" remixicon="RiSaveLine" />
              {t("savePad")}
            </Button>
          </div>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">
              {t("bridgeNotAvailable")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
