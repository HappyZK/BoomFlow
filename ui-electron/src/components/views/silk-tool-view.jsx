
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bold, FolderOpen, Italic, Minus, Plus, Underline } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsContents,
  TabsList,
  TabsTrigger
} from "@/components/animate-ui/components/animate/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const STYLE_TOGGLE_ORDER = ["bold", "italic", "underline"];
const HEIGHT_STEP_MM = 0.1;
const HEIGHT_MIN_MM = 0.1;
const FONT_ITEM_HEIGHT_PX = 40;
const FONT_VIEWPORT_HEIGHT_PX = 280;
const FONT_VIRTUAL_OVERSCAN = 8;
const FONT_VIRTUALIZE_THRESHOLD = 120;

export function SilkToolView({
  silk,
  setSilk,
  busy,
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
}) {
  const [fontSelectPreloaded, setFontSelectPreloaded] = useState(false);
  const [fontSelectOpen, setFontSelectOpen] = useState(false);
  const [fontViewportScrollTop, setFontViewportScrollTop] = useState(0);
  const fontViewportRef = useRef(null);

  const parseFontStyleToggles = (styleValue) => {
    const tokens = String(styleValue || "")
      .toLowerCase()
      .split(/[,\s|]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    return STYLE_TOGGLE_ORDER.filter((token) => tokens.includes(token));
  };

  const formatFontStyleFromToggles = (values) => {
    const labels = {
      bold: "Bold",
      italic: "Italic",
      underline: "Underline"
    };
    const normalized = STYLE_TOGGLE_ORDER.filter((token) => Array.isArray(values) && values.includes(token));
    if (!normalized.length) {
      return "Regular";
    }
    return normalized.map((token) => labels[token]).join(", ");
  };

  const resolveFontFamilyStyle = (fontName) => {
    const safe = String(fontName || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"');
    return safe ? `"${safe}", "Segoe UI", sans-serif` : '"Segoe UI", sans-serif';
  };

  const availableFontFamilyOptions =
    silk.font && !fontFamilyOptions.includes(silk.font)
      ? [silk.font, ...fontFamilyOptions]
      : fontFamilyOptions;
  const styleToggleValues = parseFontStyleToggles(silk.style);
  const shouldVirtualizeFontList = availableFontFamilyOptions.length >= FONT_VIRTUALIZE_THRESHOLD;

  const virtualizedFontWindow = useMemo(() => {
    if (!shouldVirtualizeFontList) {
      return {
        visibleOptions: availableFontFamilyOptions,
        topPaddingPx: 0,
        bottomPaddingPx: 0
      };
    }

    const total = availableFontFamilyOptions.length;
    const visibleCount = Math.ceil(FONT_VIEWPORT_HEIGHT_PX / FONT_ITEM_HEIGHT_PX);
    const startIndex = Math.max(
      0,
      Math.floor(fontViewportScrollTop / FONT_ITEM_HEIGHT_PX) - FONT_VIRTUAL_OVERSCAN
    );
    const endIndex = Math.min(total, startIndex + visibleCount + FONT_VIRTUAL_OVERSCAN * 2);

    return {
      visibleOptions: availableFontFamilyOptions.slice(startIndex, endIndex),
      topPaddingPx: startIndex * FONT_ITEM_HEIGHT_PX,
      bottomPaddingPx: Math.max(0, (total - endIndex) * FONT_ITEM_HEIGHT_PX)
    };
  }, [
    availableFontFamilyOptions,
    fontViewportScrollTop,
    shouldVirtualizeFontList
  ]);

  const handleFontViewportScroll = useCallback((event) => {
    setFontViewportScrollTop(event.currentTarget.scrollTop);
  }, []);

  const setSilkHeight = useCallback(
    (nextValue) => {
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
    (direction) => {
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

  useEffect(() => {
    let timeoutId = null;
    let idleId = null;

    const warmFontSelect = () => setFontSelectPreloaded(true);

    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(warmFontSelect, { timeout: 1200 });
    } else {
      timeoutId = window.setTimeout(warmFontSelect, 120);
    }

    return () => {
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, []);

  useEffect(() => {
    if (!fontSelectOpen || !shouldVirtualizeFontList) {
      return;
    }
    if (!fontViewportRef.current) {
      return;
    }

    const selectedIndex = availableFontFamilyOptions.indexOf(silk.font);
    if (selectedIndex < 0) {
      return;
    }

    const viewport = fontViewportRef.current;
    const viewportHeight = viewport.clientHeight || FONT_VIEWPORT_HEIGHT_PX;
    const selectedTop = selectedIndex * FONT_ITEM_HEIGHT_PX;
    const selectedBottom = selectedTop + FONT_ITEM_HEIGHT_PX;
    const currentTop = viewport.scrollTop;
    const currentBottom = currentTop + viewportHeight;

    if (selectedTop < currentTop || selectedBottom > currentBottom) {
      const centeredTop = Math.max(
        0,
        selectedTop - Math.floor(viewportHeight / 2) + Math.floor(FONT_ITEM_HEIGHT_PX / 2)
      );
      viewport.scrollTop = centeredTop;
      setFontViewportScrollTop(centeredTop);
    }
  }, [
    availableFontFamilyOptions,
    fontSelectOpen,
    shouldVirtualizeFontList,
    silk.font
  ]);

  return (
    <FieldGroup className="relative z-10 rounded-xl border p-6">
      <FieldSet>
        <Tabs
          value={silk.mode}
          onValueChange={(value) => setSilk((previous) => ({ ...previous, mode: value }))}
          className="gap-6"
        >
          <TabsList className="w-full">
            <TabsTrigger value="text">Text</TabsTrigger>
            <TabsTrigger value="bmp">BMP</TabsTrigger>
          </TabsList>
          <Field className="rounded-md border p-2">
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
          <TabsContents>
            <TabsContent value="text">
              <FieldGroup className="gap-6">
                <Field>
                  <FieldLabel htmlFor="silkText">Silk text</FieldLabel>
                  <Input
                    id="silkText"
                    value={silk.text}
                    onChange={(event) =>
                      setSilk((previous) => ({ ...previous, text: event.target.value }))
                    }
                    placeholder="Enter silk text..."
                    disabled={busy}
                  />
                </Field>
                <div className="flex w-full min-w-0 flex-nowrap items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Field className="w-auto min-w-0">
                      <FieldLabel htmlFor="silkFont">Font</FieldLabel>
                      <Select
                        value={silk.font}
                        onOpenChange={(open) => {
                          setFontSelectOpen(open);
                          if (!open) {
                            setFontViewportScrollTop(0);
                          }
                        }}
                        onValueChange={(value) =>
                          setSilk((previous) => ({ ...previous, font: value }))
                        }
                        disabled={busy}
                      >
                        <SelectTrigger
                          id="silkFont"
                          className="w-full min-w-0"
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
                          sideOffset={4}
                          forceMount={fontSelectPreloaded}
                          withScrollButtons={!shouldVirtualizeFontList}
                          className={
                            shouldVirtualizeFontList
                              ? "w-[var(--radix-select-trigger-width)] overflow-hidden"
                              : "w-[var(--radix-select-trigger-width)]"
                          }
                          viewportRef={shouldVirtualizeFontList ? fontViewportRef : undefined}
                          onViewportScroll={
                            shouldVirtualizeFontList ? handleFontViewportScroll : undefined
                          }
                          viewportStyle={
                            shouldVirtualizeFontList
                              ? { maxHeight: `${FONT_VIEWPORT_HEIGHT_PX}px`, height: `${FONT_VIEWPORT_HEIGHT_PX}px` }
                              : undefined
                          }
                          viewportClassName={
                            shouldVirtualizeFontList ? "overflow-y-auto p-1" : undefined
                          }
                        >
                          {shouldVirtualizeFontList && virtualizedFontWindow.topPaddingPx > 0 ? (
                            <div
                              aria-hidden="true"
                              style={{ height: `${virtualizedFontWindow.topPaddingPx}px` }}
                            />
                          ) : null}
                          {virtualizedFontWindow.visibleOptions.map((option) => (
                            <SelectItem
                              key={option}
                              value={option}
                              className={shouldVirtualizeFontList ? "h-10 py-0" : "py-2"}
                            >
                              <span
                                className="block truncate"
                                style={{ fontFamily: resolveFontFamilyStyle(option) }}
                              >
                                {option}
                              </span>
                            </SelectItem>
                          ))}
                          {shouldVirtualizeFontList && virtualizedFontWindow.bottomPaddingPx > 0 ? (
                            <div
                              aria-hidden="true"
                              style={{ height: `${virtualizedFontWindow.bottomPaddingPx}px` }}
                            />
                          ) : null}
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
                        setSilk((previous) => ({
                          ...previous,
                          style: formatFontStyleFromToggles(values)
                        }))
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
              </FieldGroup>
            </TabsContent>
            <TabsContent value="bmp">
              <Field>
                <FieldLabel htmlFor="silkBmp">BMP path</FieldLabel>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <Input
                    id="silkBmp"
                    value={silk.bmpPath}
                    onChange={(event) =>
                      setSilk((previous) => ({ ...previous, bmpPath: event.target.value }))
                    }
                    placeholder="E:\\silk.bmp"
                    disabled={busy}
                  />
                  <Button type="button" variant="outline" onClick={pickBmp} disabled={busy}>
                    <FolderOpen className="h-4 w-4" />
                    Browse
                  </Button>
                </div>
              </Field>
            </TabsContent>
          </TabsContents>
        </Tabs>

        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <Field className="min-w-0">
            <FieldLabel htmlFor="silkHeight">Height (mm)</FieldLabel>
            <ButtonGroup className="w-full">
              <Input
                id="silkHeight"
                type="number"
                step={HEIGHT_STEP_MM}
                min={HEIGHT_MIN_MM}
                value={silk.picSizeMm}
                onChange={(event) => setSilkHeight(event.target.value)}
                disabled={busy}
                className="[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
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

          <Label
            htmlFor="silkNeg"
            className="hover:bg-accent/50 flex h-9 items-center gap-3 rounded-md border px-3 whitespace-nowrap has-[[aria-checked=true]]:border-blue-600 has-[[aria-checked=true]]:bg-blue-50 dark:has-[[aria-checked=true]]:border-blue-900 dark:has-[[aria-checked=true]]:bg-blue-950"
          >
            <Checkbox
              id="silkNeg"
              checked={silk.neg}
              onCheckedChange={(checked) =>
                setSilk((previous) => ({ ...previous, neg: Boolean(checked) }))
              }
              disabled={busy}
              className="data-[state=checked]:border-blue-600 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white dark:data-[state=checked]:border-blue-700 dark:data-[state=checked]:bg-blue-700"
            />
            <span className="text-sm leading-none font-medium">Negative</span>
          </Label>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field>
            <FieldLabel>Layer class</FieldLabel>
            <Select
              value={silk.layerClass}
              onValueChange={(value) =>
                setSilk((previous) => ({ ...previous, layerClass: value }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {layerClassOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Layer subclass</FieldLabel>
            <Select
              value={silk.layerSubclass}
              onValueChange={(value) =>
                setSilk((previous) => ({ ...previous, layerSubclass: value }))
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {layerSubclassOptions.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Field>
          <FieldLabel>Place mode</FieldLabel>
          <RadioGroup
            value={silk.placeMode}
            onValueChange={(value) =>
              setSilk((previous) => ({ ...previous, placeMode: value }))
            }
            className="flex items-center gap-4 rounded-md border p-3"
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem value="pick" id="place-pick" />
              <Label htmlFor="place-pick">Pick</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem value="xy" id="place-xy" />
              <Label htmlFor="place-xy">XY</Label>
            </div>
          </RadioGroup>
        </Field>

        {silk.placeMode === "xy" ? (
          <div className="grid gap-6 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="silkX">X (mm)</FieldLabel>
              <Input
                id="silkX"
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
              <FieldLabel htmlFor="silkY">Y (mm)</FieldLabel>
              <Input
                id="silkY"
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
        ) : null}

        <Button type="button" onClick={runPlaceSilk} disabled={busy}>
          Place Silk
        </Button>
      </FieldSet>
    </FieldGroup>
  );
}
