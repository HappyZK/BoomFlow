import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { toast } from "sonner";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useBmpPreview } from "@/features/boomflow/hooks/use-bmp-preview";
import { useToolAction } from "@/features/boomflow/hooks/use-tool-action";
import type { SilkState } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { useSilkToolStore } from "@/features/boomflow/stores/silk-tool-store";
import {
  buildMonochromeBmpFromText,
  formatFontStyleFromToggles,
  normalizeFontStyleToggles,
  prepareCanvasFontForText,
  resolveCanvasFontFamilyStyle,
  toFiniteNumber
} from "@/features/boomflow/utils";

const HEIGHT_STEP_MM = 0.1;
const HEIGHT_MIN_MM = 0.1;
const HEIGHT_INPUT_CLASS_NAME =
  "[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

export function SilkToolView() {
  const { t } = useTranslation("silk-tool");
  const silk = useSilkToolStore((s) => s.silk);
  const setSilk = useSilkToolStore((s) => s.setSilk);
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const fontFamilyOptions = useSilkToolStore((s) => s.fontFamilyOptions);
  const fontFamilyOptionsLoaded = useSilkToolStore((s) => s.fontFamilyOptionsLoaded);
  const layerClassOptions = useSilkToolStore((s) => s.layerClassOptions);
  const layerSubclassOptions = useSilkToolStore((s) => s.layerSubclassOptions);
  const appendLog = useAppStore((s) => s.appendLog);
  const runToolAction = useToolAction();
  const {
    bmpPreviewSrc,
    bmpPreviewHint,
    bmpPreviewError,
    setBmpPreviewError
  } = useBmpPreview(silk);

  const { pickBmp, loadSystemFontFamilies } = useSilkToolStore.getState();

  const availableFontFamilyOptions =
    silk.font && !fontFamilyOptions.includes(silk.font)
      ? [silk.font, ...fontFamilyOptions]
      : fontFamilyOptions;
  const styleToggleValues = normalizeFontStyleToggles(silk.style);
  const isActionLocked = busy || !bridgeAvailable;

  useEffect(() => {
    if (!bridgeAvailable || fontFamilyOptionsLoaded) {
      return;
    }
    void loadSystemFontFamilies();
  }, [bridgeAvailable, fontFamilyOptionsLoaded, loadSystemFontFamilies]);

  const updateSilkField = useCallback(
    function updateSilkField<Key extends keyof SilkState>(
      field: Key,
      value: SilkState[Key]
    ) {
      setSilk((previous) => ({ ...previous, [field]: value } as SilkState));
    },
    [setSilk]
  );

  const setSilkHeight = useCallback(
    (nextValue: unknown) => {
      setSilk((previous) => {
        const parsed = toFiniteNumber(nextValue, previous.picSizeMm);
        const clamped = Math.max(HEIGHT_MIN_MM, parsed);
        return {
          ...previous,
          picSizeMm: Number(clamped.toFixed(1))
        };
      });
    },
    [setSilk, toFiniteNumber]
  );

  const stepSilkHeight = useCallback(
    (direction: number) => {
      setSilk((previous) => {
        const base = toFiniteNumber(previous.picSizeMm, HEIGHT_MIN_MM);
        const stepped = Math.max(HEIGHT_MIN_MM, base + HEIGHT_STEP_MM * direction);
        return {
          ...previous,
          picSizeMm: Number(stepped.toFixed(1))
        };
      });
    },
    [setSilk, toFiniteNumber]
  );

  const handlePlaceSilk = useCallback(async () => {
    if (!bridgeAvailable) {
      toast.error(t("bridgeRequired"));
      return;
    }
    if (silk.mode === "bmp" && !String(silk.bmpPath || "").trim()) {
      appendLog("[warn] BMP path is empty.");
      toast.error(t("bmpPathEmpty"));
      return;
    }
    if (silk.mode === "text" && !String(silk.text || "").trim()) {
      appendLog("[warn] Silk text is empty.");
      toast.error(t("silkTextEmpty"));
      return;
    }

    toast.info(t("switchToAllegro"), {
      description: silk.placeMode === "pick" ? t("leftClickCanvas") : t("autoPlaceXY")
    });
    const result = await runToolAction(async () => {
      let mode: SilkState["mode"] = silk.mode;
      let bmpPath = silk.bmpPath;
      let cleanupBmp = false;
      if (silk.mode === "text") {
        const renderInput = {
          text: silk.text,
          font: silk.font,
          style: silk.style,
          sizeMm: silk.picSizeMm
        };
        await prepareCanvasFontForText(renderInput);
        const bytes = buildMonochromeBmpFromText(renderInput);
        const saved = await boomflowApi.saveTempSilkBmp({ bytes });
        bmpPath = saved.path;
        mode = "bmp";
        cleanupBmp = true;
        appendLog(`[silk] Generated temp BMP in renderer: ${bmpPath}`);
      }
      await boomflowApi.placeSilk({
        mode,
        bmpPath,
        cleanupBmp,
        text: silk.text,
        font: silk.font,
        style: silk.style,
        layerClass: silk.layerClass,
        layerSubclass: silk.layerSubclass,
        picSizeMm: silk.picSizeMm,
        placeMode: silk.placeMode,
        xMm: silk.xMm,
        yMm: silk.yMm,
        mirror: silk.mirror,
        neg: silk.neg
      });
    });
    if (result.ok) {
      toast.success(t("silkPlaced"));
      return;
    }
    if (result.error.code === "SILK_PLACE_CANCELLED") {
      toast.warning(t("silkCancelled"));
      return;
    }
    toast.error(t("silkFailed"), {
      description: result.error.message || t("checkAllegroAndLogs")
    });
  }, [appendLog, bridgeAvailable, runToolAction, silk, t]);

  const renderPreviewField = () => (
    <Field>
      <FieldLabel>{t("preview")}</FieldLabel>
      {bmpPreviewSrc ? (
        <div className="border p-2">
          <img
            src={bmpPreviewSrc}
            alt={t("silkPreview")}
            className="max-h-44 max-w-full"
            style={{
              filter: silk.neg ? "invert(1)" : "none",
              transform: silk.mode === "bmp" && silk.mirror ? "scaleX(-1)" : "none"
            }}
            onLoad={() => setBmpPreviewError("")}
            onError={() =>
              setBmpPreviewError(t("cannotPreviewBmp"))
            }
          />
        </div>
      ) : (
        <FieldDescription>{bmpPreviewHint}</FieldDescription>
      )}
      {bmpPreviewError ? (
        <FieldDescription className="text-destructive">{bmpPreviewError}</FieldDescription>
      ) : null}
    </Field>
  );

  const renderHeightAndNegativeRow = (idPrefix: string) => {
    const heightId = `${idPrefix}-silkHeight`;
    const mirrorId = `${idPrefix}-silkMirror`;
    const negativeId = `${idPrefix}-silkNeg`;

    return (
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor={heightId}>{t("heightMm")}</FieldLabel>
          <ButtonGroup className="w-full">
            <Input
              id={heightId}
              type="number"
              step={HEIGHT_STEP_MM}
              min={HEIGHT_MIN_MM}
              value={silk.picSizeMm}
              onChange={(event) => setSilkHeight(event.target.value)}
              disabled={busy}
              className={HEIGHT_INPUT_CLASS_NAME}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("decreaseHeight")}
              onClick={() => stepSilkHeight(-1)}
              disabled={busy || toFiniteNumber(silk.picSizeMm, HEIGHT_MIN_MM) <= HEIGHT_MIN_MM}
            >
              <IconPlaceholder lucide="Minus" hugeicons="MinusSignIcon" remixicon="RiSubtractLine" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("increaseHeight")}
              onClick={() => stepSilkHeight(1)}
              disabled={busy}
            >
              <IconPlaceholder lucide="Plus" hugeicons="PlusSignIcon" remixicon="RiAddLine" />
            </Button>
          </ButtonGroup>
        </Field>

        <Button
          asChild
          variant="outline"
          data-disabled={busy}
          className="cursor-pointer data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
        >
          <Label htmlFor={mirrorId}>
            <Checkbox
              id={mirrorId}
              checked={silk.mirror}
              onCheckedChange={(checked) => updateSilkField("mirror", Boolean(checked))}
              disabled={busy}
            />
            {t("mirror")}
          </Label>
        </Button>

        <Button
          asChild
          variant="outline"
          data-disabled={busy}
          className="cursor-pointer data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50"
        >
          <Label htmlFor={negativeId}>
            <Checkbox
              id={negativeId}
              checked={silk.neg}
              onCheckedChange={(checked) => updateSilkField("neg", Boolean(checked))}
              disabled={busy}
            />
            {t("negative")}
          </Label>
        </Button>
      </div>
    );
  };

  const renderLayerFields = () => (
    <div className="grid gap-6 sm:grid-cols-2">
      <Field>
        <FieldLabel>{t("layerClass")}</FieldLabel>
        <Select
          value={silk.layerClass}
          onValueChange={(value) => updateSilkField("layerClass", value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {layerClassOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel>{t("layerSubclass")}</FieldLabel>
        <Select
          value={silk.layerSubclass}
          onValueChange={(value) => updateSilkField("layerSubclass", value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {layerSubclassOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
    </div>
  );

  const renderPlaceModeField = (idPrefix: string) => {
    const pickId = `${idPrefix}-place-pick`;
    const xyId = `${idPrefix}-place-xy`;

    return (
      <Field>
        <FieldLabel>{t("placeMode")}</FieldLabel>
        <RadioGroup
          defaultValue={silk.placeMode}
          onValueChange={(value) =>
            updateSilkField("placeMode", value as SilkState["placeMode"])
          }
          className="grid grid-cols-2 gap-2"
        >
          <FieldLabel htmlFor={pickId}>
            <Field orientation="horizontal">
              <RadioGroupItem value="pick" id={pickId} />
              <div className="font-medium">{t("pick")}</div>
            </Field>
          </FieldLabel>
          <FieldLabel htmlFor={xyId}>
            <Field orientation="horizontal">
              <RadioGroupItem value="xy" id={xyId} />
              <div className="font-medium">{t("xy")}</div>
            </Field>
          </FieldLabel>
        </RadioGroup>
      </Field>
    );
  };

  const renderCoordinateFields = (idPrefix: string) => {
    if (silk.placeMode !== "xy") {
      return null;
    }

    const xId = `${idPrefix}-silkX`;
    const yId = `${idPrefix}-silkY`;

    return (
      <div className="flex min-w-0 items-end gap-2">
        <Field>
          <FieldLabel htmlFor={xId}>{t("xMm")}</FieldLabel>
          <Input
            id={xId}
            type="number"
            step="0.01"
            value={silk.xMm}
            onChange={(event) =>
              setSilk((previous) => ({
                ...previous,
                xMm: toFiniteNumber(event.target.value, previous.xMm)
              }))
            }
            disabled={busy}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={yId}>{t("yMm")}</FieldLabel>
          <Input
            id={yId}
            type="number"
            step="0.01"
            value={silk.yMm}
            onChange={(event) =>
              setSilk((previous) => ({
                ...previous,
                yMm: toFiniteNumber(event.target.value, previous.yMm)
              }))
            }
            disabled={busy}
          />
        </Field>
      </div>
    );
  };

  const renderCommonFields = (idPrefix: string) => (
    <>
      {renderHeightAndNegativeRow(idPrefix)}
      {renderLayerFields()}
      {renderPlaceModeField(idPrefix)}
      {renderCoordinateFields(idPrefix)}
      <Button size="lg" type="button" onClick={() => void handlePlaceSilk()} disabled={isActionLocked}>
        {t("placeSilk")}
      </Button>
    </>
  );

  return (
    <Tabs
      value={silk.mode}
      onValueChange={(value) => updateSilkField("mode", value as SilkState["mode"])}
    >
      <TabsList className="">
        <TabsTrigger value="text">
          <IconPlaceholder
            lucide="CodeIcon"
            hugeicons="CodeIcon"
            remixicon="RiFileImageLine"
          />
          {t("text")}
          </TabsTrigger>
        <TabsTrigger value="bmp">
          <IconPlaceholder
            lucide="AppWindowIcon"
            hugeicons="CursorInWindowIcon"
            remixicon="RiFileTextLine"
          />
          {t("bmp")}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="text" className="mt-0">
        <Card className="py-0">
          <FieldGroup className="gap-6 p-6">
            {!bridgeAvailable ? (
              <FieldDescription className="text-muted-foreground">
                {t("bridgeRequired")}
              </FieldDescription>
            ) : null}
            {renderPreviewField()}
            <Field>
              <FieldLabel htmlFor="text-silkText">{t("silkText")}</FieldLabel>
              <Input
                id="text-silkText"
                value={silk.text}
                onChange={(event) => updateSilkField("text", event.target.value)}
                placeholder={t("enterSilkText")}
                disabled={busy}
              />
            </Field>
            <div className="flex min-w-0 items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field className="min-w-0">
                  <FieldLabel htmlFor="text-silkFont">{t("font")}</FieldLabel>
                  <Select
                    value={silk.font}
                    onValueChange={(value) => updateSilkField("font", value)}
                    disabled={busy}
                  >
                    <SelectTrigger
                      id="text-silkFont"
                      className="w-full"
                      style={{ fontFamily: resolveCanvasFontFamilyStyle(silk.font) }}
                    >
                      <SelectValue placeholder={t("selectFont")}>
                        {silk.font ? (
                          <span
                            className="block truncate"
                            style={{ fontFamily: resolveCanvasFontFamilyStyle(silk.font) }}
                          >
                            {silk.font}
                          </span>
                        ) : null}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent
                      position="popper"
                      align="start"
                      className="max-w-[var(--radix-select-trigger-width)] min-w-[var(--radix-select-trigger-width)]"
                    >
                      <SelectGroup>
                        {availableFontFamilyOptions.map((option) => (
                          <SelectItem key={option} value={option} className="py-2">
                            <span
                              className="block truncate"
                              style={{ fontFamily: resolveCanvasFontFamilyStyle(option) }}
                            >
                              {option}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <div className="shrink-0">
                <ToggleGroup
                  variant="outline"
                  type="multiple"
                  disabled={busy}
                  value={styleToggleValues}
                  onValueChange={(values) =>
                    updateSilkField("style", formatFontStyleFromToggles(values))
                  }
                >
                  <ToggleGroupItem value="bold" aria-label={t("toggleBold")}>
                    <IconPlaceholder lucide="Bold" hugeicons="TextBoldIcon" remixicon="RiBold" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="italic" aria-label={t("toggleItalic")}>
                    <IconPlaceholder lucide="Italic" hugeicons="TextItalicIcon" remixicon="RiItalic" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="underline" aria-label={t("toggleUnderline")}>
                    <IconPlaceholder lucide="Underline" hugeicons="TextUnderlineIcon" remixicon="RiUnderline" />
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            </div>
            {renderCommonFields("text")}
          </FieldGroup>
        </Card>
      </TabsContent>

      <TabsContent value="bmp" className="mt-0">
        <Card className="py-0">
          <FieldGroup className="gap-6 p-6">
            {!bridgeAvailable ? (
              <FieldDescription className="text-muted-foreground">
                {t("bridgeRequired")}
              </FieldDescription>
            ) : null}
            {renderPreviewField()}
            <Field>
              <FieldLabel htmlFor="bmp-silkBmp">{t("bmpPath")}</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id="bmp-silkBmp"
                  value={silk.bmpPath}
                  onChange={(event) => updateSilkField("bmpPath", event.target.value)}
                  placeholder="E:\\silk.bmp"
                  disabled={busy}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void pickBmp()}
                  disabled={isActionLocked}
                >
                  <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                  {t("browse")}
                </Button>
              </div>
            </Field>
            {renderCommonFields("bmp")}
          </FieldGroup>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
