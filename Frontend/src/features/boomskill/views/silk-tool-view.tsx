import { useCallback } from "react";
import { Bold, FolderOpen, Italic, Minus, Plus, Underline } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldContent,
  FieldTitle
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
  SelectGroup,
  SelectLabel
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  FiniteNumberResolver,
  SetSilkState,
  SetStringState,
  SilkState
} from "@/features/boomskill/types";
import {
  formatFontStyleFromToggles,
  normalizeFontStyleToggles
} from "@/features/boomskill/utils";

const HEIGHT_STEP_MM = 0.1;
const HEIGHT_MIN_MM = 0.1;
const HEIGHT_INPUT_CLASS_NAME =
  "[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
const NEGATIVE_LABEL_CLASS_NAME =
  "hover:bg-accent/50 flex h-9 items-center gap-3 rounded-md border px-3 whitespace-nowrap has-[[aria-checked=true]]:border-blue-600 has-[[aria-checked=true]]:bg-blue-50 dark:has-[[aria-checked=true]]:border-blue-900 dark:has-[[aria-checked=true]]:bg-blue-950";
const NEGATIVE_CHECKBOX_CLASS_NAME =
  "data-[state=checked]:border-blue-600 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white dark:data-[state=checked]:border-blue-700 dark:data-[state=checked]:bg-blue-700";

interface SilkToolViewProps {
  silk: SilkState;
  setSilk: SetSilkState;
  busy: boolean;
  bridgeAvailable: boolean;
  bmpPreviewSrc: string;
  bmpPreviewHint: string;
  bmpPreviewError: string;
  setBmpPreviewError: SetStringState;
  pickBmp: () => Promise<void>;
  runPlaceSilk: () => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
  fontFamilyOptions: string[];
  layerClassOptions: string[];
  layerSubclassOptions: string[];
}

export function SilkToolView({
  silk,
  setSilk,
  busy,
  bridgeAvailable,
  bmpPreviewSrc,
  bmpPreviewHint,
  bmpPreviewError,
  setBmpPreviewError,
  pickBmp,
  runPlaceSilk,
  toFiniteNumber,
  fontFamilyOptions,
  layerClassOptions,
  layerSubclassOptions
}: SilkToolViewProps) {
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
        <div className="rounded-md border p-2">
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
              <Minus className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Increase height"
              onClick={() => stepSilkHeight(1)}
              disabled={busy}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </ButtonGroup>
        </Field>
        <FieldLabel className="rounded-lg h-8 flex items-center justify-center">
          <Field orientation="horizontal">
            <Checkbox
              id={negativeId}
              checked={silk.neg}
              onCheckedChange={(checked) => updateSilkField("neg", Boolean(checked))}
              disabled={busy} />
            Negative
          </Field>
        </FieldLabel>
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
          value={silk.placeMode}
          onValueChange={(value) =>
            updateSilkField("placeMode", value as SilkState["placeMode"])
          }
          className="flex items-center gap-4 rounded-lg border p-3 h-8"
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem value="pick" id={pickId} />
            <Label htmlFor={pickId}>Pick</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="xy" id={xyId} />
            <Label htmlFor={xyId}>XY</Label>
          </div>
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
      <div className="grid gap-6 sm:grid-cols-2">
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
      <Button type="button" onClick={() => void runPlaceSilk()} disabled={isActionLocked}>
        Place Silk
      </Button>
    </>
  );

  return (
    <Tabs
      value={silk.mode}
      onValueChange={(value) => updateSilkField("mode", value as SilkState["mode"])}
    >
      <TabsList className="w-full mt-2 mb-2">
        <TabsTrigger value="text">Text</TabsTrigger>
        <TabsTrigger value="bmp">BMP</TabsTrigger>
      </TabsList>

      <TabsContent value="text" className="mt-0">
        <Card className="py-0">
          <FieldGroup className="gap-6 p-6">
            {!bridgeAvailable ? (
              <FieldDescription className="text-muted-foreground">
                Silk placement requires BoomSkill Electron bridge.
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
                    <Bold className="h-4 w-4" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="italic" aria-label="Toggle italic">
                    <Italic className="h-4 w-4" />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="underline" aria-label="Toggle underline">
                    <Underline className="h-4 w-4" />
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
                Silk placement requires BoomSkill Electron bridge.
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
                  <FolderOpen className="h-4 w-4" />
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
