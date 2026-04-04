import { useCallback, useEffect } from "react";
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
import type { SilkState } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import {
  formatFontStyleFromToggles,
  normalizeFontStyleToggles
} from "@/features/boomflow/utils";

const HEIGHT_STEP_MM = 0.1;
const HEIGHT_MIN_MM = 0.1;
const HEIGHT_INPUT_CLASS_NAME =
  "[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

export function SilkToolView() {
  const silk = useAppStore((s) => s.silk);
  const setSilk = useAppStore((s) => s.setSilk);
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const bmpPreviewSrc = useAppStore((s) => s.bmpPreviewSrc);
  const bmpPreviewHint = useAppStore((s) => s.bmpPreviewHint);
  const bmpPreviewError = useAppStore((s) => s.bmpPreviewError);
  const setBmpPreviewError = useAppStore((s) => s.setBmpPreviewError);
  const fontFamilyOptions = useAppStore((s) => s.fontFamilyOptions);
  const fontFamilyOptionsLoaded = useAppStore((s) => s.fontFamilyOptionsLoaded);
  const layerClassOptions = useAppStore((s) => s.layerClassOptions);
  const layerSubclassOptions = useAppStore((s) => s.layerSubclassOptions);
  const toFiniteNumber = useAppStore((s) => s.toFiniteNumber);

  const { pickBmp, runPlaceSilk, loadSystemFontFamilies } = useAppStore.getState();

  const resolveFontFamilyStyle = (fontName: string): string => {
    const safe = String(fontName || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    return safe ? `"${safe}", "Segoe UI", sans-serif` : '"Segoe UI", sans-serif';
  };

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

  const renderPreviewField = () => (
    <Field>
      <FieldLabel>Preview</FieldLabel>
      {bmpPreviewSrc ? (
        <div className="border p-2">
          <img
            src={bmpPreviewSrc}
            alt="Silk preview"
            className="max-h-44 max-w-full"
            style={{ filter: silk.neg ? "invert(1)" : "none" }}
            onLoad={() => setBmpPreviewError("")}
            onError={() =>
              setBmpPreviewError("Cannot preview BMP. Check file path/format and retry.")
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
    const negativeId = `${idPrefix}-silkNeg`;

    return (
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
        <Field className="min-w-0">
          <FieldLabel htmlFor={heightId}>Height (mm)</FieldLabel>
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
              aria-label="Decrease height"
              onClick={() => stepSilkHeight(-1)}
              disabled={busy || toFiniteNumber(silk.picSizeMm, HEIGHT_MIN_MM) <= HEIGHT_MIN_MM}
            >
              <IconPlaceholder lucide="Minus" hugeicons="MinusSignIcon" remixicon="RiSubtractLine" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Increase height"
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
          <Label htmlFor={negativeId}>
            <Checkbox
              id={negativeId}
              checked={silk.neg}
              onCheckedChange={(checked) => updateSilkField("neg", Boolean(checked))}
              disabled={busy}
            />
            Negative
          </Label>
        </Button>
      </div>
    );
  };

  const renderLayerFields = () => (
    <div className="grid gap-6 sm:grid-cols-2">
      <Field>
        <FieldLabel>Layer class</FieldLabel>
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
        <FieldLabel>Layer subclass</FieldLabel>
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
        <FieldLabel>Place mode</FieldLabel>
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
              <div className="font-medium">Pick</div>
            </Field>
          </FieldLabel>
          <FieldLabel htmlFor={xyId}>
            <Field orientation="horizontal">
              <RadioGroupItem value="xy" id={xyId} />
              <div className="font-medium">XY</div>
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
          <FieldLabel htmlFor={xId}>X (mm)</FieldLabel>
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
          <FieldLabel htmlFor={yId}>Y (mm)</FieldLabel>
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
      <Button size="lg" type="button" onClick={() => void runPlaceSilk()} disabled={isActionLocked}>
        Place Silk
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
          Text
          </TabsTrigger>
        <TabsTrigger value="bmp">
          <IconPlaceholder
            lucide="AppWindowIcon"
            hugeicons="CursorInWindowIcon"
            remixicon="RiFileTextLine"
          />
          BMP
        </TabsTrigger>
      </TabsList>

      <TabsContent value="text" className="mt-0">
        <Card className="py-0">
          <FieldGroup className="gap-6 p-6">
            {!bridgeAvailable ? (
              <FieldDescription className="text-muted-foreground">
                Silk placement requires the BoomFlow desktop bridge.
              </FieldDescription>
            ) : null}
            {renderPreviewField()}
            <Field>
              <FieldLabel htmlFor="text-silkText">Silk text</FieldLabel>
              <Input
                id="text-silkText"
                value={silk.text}
                onChange={(event) => updateSilkField("text", event.target.value)}
                placeholder="Enter silk text..."
                disabled={busy}
              />
            </Field>
            <div className="flex min-w-0 items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field className="min-w-0">
                  <FieldLabel htmlFor="text-silkFont">Font</FieldLabel>
                  <Select
                    value={silk.font}
                    onValueChange={(value) => updateSilkField("font", value)}
                    disabled={busy}
                  >
                    <SelectTrigger
                      id="text-silkFont"
                      className="w-full"
                      style={{ fontFamily: resolveFontFamilyStyle(silk.font) }}
                    >
                      <SelectValue placeholder="Select font">
                        {silk.font ? (
                          <span
                            className="block truncate"
                            style={{ fontFamily: resolveFontFamilyStyle(silk.font) }}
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
                              style={{ fontFamily: resolveFontFamilyStyle(option) }}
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
                  <ToggleGroupItem value="bold" aria-label="Toggle bold">
                    <IconPlaceholder lucide="Bold" hugeicons="TextBoldIcon" remixicon="RiBold" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="italic" aria-label="Toggle italic">
                    <IconPlaceholder lucide="Italic" hugeicons="TextItalicIcon" remixicon="RiItalic" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="underline" aria-label="Toggle underline">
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
                Silk placement requires the BoomFlow desktop bridge.
              </FieldDescription>
            ) : null}
            {renderPreviewField()}
            <Field>
              <FieldLabel htmlFor="bmp-silkBmp">BMP path</FieldLabel>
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
                  Browse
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
