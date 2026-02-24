import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AlertTriangle,
  BookmarkIcon,
  Bold,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Image as ImageIcon,
  Italic,
  Minus,
  Plus,
  SearchIcon,
  Terminal,
  Underline
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Item, ItemActions, ItemContent, ItemTitle, ItemDescription } from "@/components/ui/item";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const SKILL_TOOL_ITEMS = [
  {
    id: "silk",
    title: "Silk Import Tool",
    description: "Text to BMP or direct BMP import.",
    tags: ["import", "graphics"]
  },
  {
    id: "calculator",
    title: "Calculator",
    description: "Quick PCB-related calculations.",
    tags: ["utility"]
  },
  {
    id: "autovia",
    title: "Auto Via",
    description: "Automatically place vias by rule.",
    tags: ["automation"]
  },
  {
    id: "create-pad",
    title: "Create Pad",
    description: "Generate pad definitions fast.",
    tags: ["automation"]
  },
  {
    id: "add-dyn-shape",
    title: "Add Dynamic Shape",
    description: "Add and tune dynamic copper shapes.",
    tags: ["automation", "graphics"]
  },
  {
    id: "export-symbol",
    title: "Export Symbol",
    description: "Export symbols for reuse.",
    tags: ["management"]
  },
  {
    id: "logo-import",
    title: "Logo Import",
    description: "Import monochrome logos into board design.",
    tags: ["import", "graphics"]
  },
  {
    id: "package-manager",
    title: "Package Manager",
    description: "Manage SKILL packages and updates.",
    tags: ["management"]
  }
];

const HOME_TOOL_FILTER_ITEMS = [
  {
    id: "import",
    label: "Import",
    icon: FolderOpen
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: ImageIcon
  },
  {
    id: "automation",
    label: "Automation",
    icon: Terminal
  },
  {
    id: "management",
    label: "Management",
    icon: BookmarkIcon
  }
];

const TOOL_SWITCH_CARD_DURATION_MS = 320;
const TOOL_SWITCH_EASING = "cubic-bezier(0.22, 1, 0.36, 1)";
const BACK_TO_HOME_DURATION_MS = 320;

export function AppContent({
  currentView,
  selectedToolId,
  goHome,
  openTool,
  silk,
  setSilk,
  busy,
  pickBmp,
  bmpPreviewSrc,
  bmpPreviewHint,
  bmpPreviewError,
  setBmpPreviewError,
  runPlaceSilk,
  toFiniteNumber,
  form,
  setForm,
  pickExecutable,
  autoDetectAllegro,
  pickFolder,
  saveSettings,
  runDiagnose,
  runInstall,
  runLoad,
  skillCommand,
  setSkillCommand,
  skillCommandParams,
  setSkillCommandParams,
  skillTimeoutMs,
  setSkillTimeoutMs,
  skillRunnerMode,
  setSkillRunnerMode,
  skillExecMode,
  setSkillExecMode,
  skillScript,
  setSkillScript,
  runSkillCommand,
  runSkillScript,
  lastError,
  diagnostics,
  logs,
  clearLogs,
  fontFamilyOptions,
  layerClassOptions,
  layerSubclassOptions
}) {
  const STYLE_TOGGLE_ORDER = ["bold", "italic", "underline"];
  const HEIGHT_STEP_MM = 0.1;
  const HEIGHT_MIN_MM = 0.1;
  const FONT_ITEM_HEIGHT_PX = 40;
  const FONT_VIEWPORT_HEIGHT_PX = 280;
  const FONT_VIRTUAL_OVERSCAN = 8;
  const FONT_VIRTUALIZE_THRESHOLD = 120;
  const contentRootRef = useRef(null);
  const homeSearchInputRef = useRef(null);
  const toolOpenTimerRef = useRef(null);
  const [fontSelectPreloaded, setFontSelectPreloaded] = useState(false);
  const [fontSelectOpen, setFontSelectOpen] = useState(false);
  const [fontViewportScrollTop, setFontViewportScrollTop] = useState(0);
  const [homeHiddenToolId, setHomeHiddenToolId] = useState("");
  const [homeSearchKeyword, setHomeSearchKeyword] = useState("");
  const [homeActiveFilters, setHomeActiveFilters] = useState([]);
  const [toolSwitchTransition, setToolSwitchTransition] = useState(null);
  const [isBackToHomeTransition, setIsBackToHomeTransition] = useState(false);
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
  const normalizedHomeSearchKeyword = homeSearchKeyword.trim().toLowerCase();

  const visibleHomeToolItems = useMemo(() => {
    return SKILL_TOOL_ITEMS.filter((tool) => {
      const tags = Array.isArray(tool.tags) ? tool.tags : [];
      const searchable = `${tool.title} ${tool.description} ${tags.join(" ")}`.toLowerCase();
      const matchesSearch = !normalizedHomeSearchKeyword || searchable.includes(normalizedHomeSearchKeyword);
      const matchesFilter =
        homeActiveFilters.length === 0 ||
        homeActiveFilters.some((filterId) => tags.includes(filterId));
      return matchesSearch && matchesFilter;
    });
  }, [homeActiveFilters, normalizedHomeSearchKeyword]);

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
    shouldVirtualizeFontList,
    FONT_ITEM_HEIGHT_PX,
    FONT_VIEWPORT_HEIGHT_PX,
    FONT_VIRTUAL_OVERSCAN
  ]);

  const handleFontViewportScroll = useCallback((event) => {
    setFontViewportScrollTop(event.currentTarget.scrollTop);
  }, []);

  const handleHomeFilterToggle = useCallback((filterId, pressed) => {
    setHomeActiveFilters((previous) => {
      if (pressed) {
        if (previous.includes(filterId)) {
          return previous;
        }
        return [...previous, filterId];
      }
      return previous.filter((item) => item !== filterId);
    });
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

  const selectedTool = SKILL_TOOL_ITEMS.find((tool) => tool.id === selectedToolId) || null;
  const currentTitle =
    currentView === "settings"
      ? "Setting"
      : currentView === "tool"
        ? selectedTool?.title || "Tool Detail"
        : "Skill Tools";
  const currentDescription =
    currentView === "settings"
      ? "Configure runtime and SKILL execution options."
      : currentView === "tool"
        ? selectedTool?.description || "Tool details."
        : "Select a SKILL tool to open its detail page.";

  const handleToolCardOpen = useCallback(
    (event, tool) => {
      if (busy || currentView !== "home" || toolSwitchTransition || isBackToHomeTransition) {
        return;
      }

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (prefersReducedMotion) {
        openTool(tool.id);
        return;
      }

      const cardElement = event.currentTarget.closest("[data-tool-item-card]");
      const rootElement = contentRootRef.current;
      if (!cardElement || !rootElement) {
        openTool(tool.id);
        return;
      }

      const cardRect = cardElement.getBoundingClientRect();
      const rootRect = rootElement.getBoundingClientRect();
      const scrollViewportElement = rootElement.closest("[data-slot='scroll-area-viewport']");
      const scrollTop =
        scrollViewportElement && typeof scrollViewportElement.scrollTop === "number"
          ? scrollViewportElement.scrollTop
          : 0;
      const targetTop = rootRect.top + scrollTop;

      setHomeHiddenToolId(tool.id);
      setToolSwitchTransition({
        id: tool.id,
        title: tool.title,
        description: tool.description,
        top: cardRect.top,
        left: cardRect.left,
        width: cardRect.width,
        deltaY: targetTop - cardRect.top,
        moving: false
      });

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setToolSwitchTransition((previous) =>
            previous && previous.id === tool.id ? { ...previous, moving: true } : previous
          );
        });
      });

      if (toolOpenTimerRef.current !== null) {
        window.clearTimeout(toolOpenTimerRef.current);
      }

      toolOpenTimerRef.current = window.setTimeout(() => {
        openTool(tool.id);
        setToolSwitchTransition(null);
        setHomeHiddenToolId("");
        toolOpenTimerRef.current = null;
      }, TOOL_SWITCH_CARD_DURATION_MS);
    },
    [busy, currentView, isBackToHomeTransition, openTool, toolSwitchTransition]
  );

  const handleBackNavigation = useCallback(() => {
    if (busy || toolSwitchTransition || isBackToHomeTransition) {
      return;
    }

    if (currentView !== "tool") {
      goHome();
      return;
    }

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReducedMotion) {
      goHome();
      return;
    }

    setIsBackToHomeTransition(true);

    if (toolOpenTimerRef.current !== null) {
      window.clearTimeout(toolOpenTimerRef.current);
    }

    toolOpenTimerRef.current = window.setTimeout(() => {
      goHome();
      setIsBackToHomeTransition(false);
      setHomeHiddenToolId("");
      toolOpenTimerRef.current = null;
    }, BACK_TO_HOME_DURATION_MS);
  }, [busy, currentView, goHome, isBackToHomeTransition, toolSwitchTransition]);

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
    return () => {
      if (toolOpenTimerRef.current !== null) {
        window.clearTimeout(toolOpenTimerRef.current);
        toolOpenTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event) => {
      const isSearchShortcut =
        (event.metaKey || event.ctrlKey) && String(event.key || "").toLowerCase() === "k";
      if (!isSearchShortcut || currentView !== "home") {
        return;
      }
      event.preventDefault();
      homeSearchInputRef.current?.focus();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [currentView]);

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
    silk.font,
    FONT_ITEM_HEIGHT_PX,
    FONT_VIEWPORT_HEIGHT_PX
  ]);
  const shouldRenderHome = currentView === "home" || isBackToHomeTransition;
  const isInteractionLocked = busy || Boolean(toolSwitchTransition) || isBackToHomeTransition;
  const toolBackExitClass = currentView === "tool" && isBackToHomeTransition ? "tool-view-back-exit" : "";
  const homeBackEnterOverlayClass =
    currentView === "tool" && isBackToHomeTransition
      ? "absolute inset-x-0 top-0 z-0 !mt-0 pointer-events-none home-view-back-enter"
      : "";

  return (
    <div ref={contentRootRef} className="relative space-y-4">
      {currentView !== "home" ? (
        <Item
          variant="outline"
          className={`relative z-10 rounded-xl ${
            currentView === "tool" && !isBackToHomeTransition ? "tool-view-reveal tool-view-reveal-header" : ""
          } ${toolBackExitClass}`}
        >
          <ItemContent>
            <ItemTitle className="text-base font-semibold">{currentTitle}</ItemTitle>
            <ItemDescription>{currentDescription}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Button variant="outline" type="button" onClick={handleBackNavigation} disabled={isInteractionLocked}>
              <ChevronLeft className="h-4 w-4" />
              Back
            </Button>
          </ItemActions>
        </Item>
      ) : null}

      {shouldRenderHome ? (
        <div className={`space-y-3 ${homeBackEnterOverlayClass}`}>
          <div className="space-y-2">
            <InputGroup>
              <InputGroupAddon>
                <SearchIcon className="h-4 w-4" />
              </InputGroupAddon>
              <InputGroupInput
                ref={homeSearchInputRef}
                placeholder="Search tools..."
                value={homeSearchKeyword}
                onChange={(event) => setHomeSearchKeyword(event.target.value)}
                disabled={isInteractionLocked}
              />
              <InputGroupAddon align="inline-end">
                <Kbd>Ctrl+K</Kbd>
              </InputGroupAddon>
            </InputGroup>
            <div className="flex flex-wrap items-center gap-2">
              {HOME_TOOL_FILTER_ITEMS.map((filterItem) => {
                const FilterIcon = filterItem.icon;
                const pressed = homeActiveFilters.includes(filterItem.id);
                return (
                  <Toggle
                    key={filterItem.id}
                    aria-label={`Toggle ${filterItem.label} filter`}
                    size="sm"
                    variant="outline"
                    pressed={pressed}
                    onPressedChange={(next) => handleHomeFilterToggle(filterItem.id, next)}
                    disabled={isInteractionLocked}
                  >
                    <FilterIcon className="text-muted-foreground h-4 w-4 transition-colors" />
                    {filterItem.label}
                  </Toggle>
                );
              })}
              {homeSearchKeyword.trim() || homeActiveFilters.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setHomeSearchKeyword("");
                    setHomeActiveFilters([]);
                  }}
                  disabled={isInteractionLocked}
                >
                  Reset
                </Button>
              ) : null}
            </div>
          </div>

          {visibleHomeToolItems.length ? (
            visibleHomeToolItems.map((tool) => (
              <Item
                key={tool.id}
                data-tool-item-card
                variant="outline"
                className={`rounded-xl transition-opacity ${
                  homeHiddenToolId === tool.id ? "opacity-0" : "opacity-100"
                }`}
              >
                <ItemContent>
                  <ItemTitle className="text-base font-semibold">{tool.title}</ItemTitle>
                  <ItemDescription>{tool.description}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={(event) => handleToolCardOpen(event, tool)}
                    disabled={isInteractionLocked}
                  >
                    Open
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </ItemActions>
              </Item>
            ))
          ) : (
            <Item variant="outline" className="rounded-xl">
              <ItemContent>
                <ItemTitle className="text-base font-semibold">No tools found</ItemTitle>
                <ItemDescription>Try another keyword or clear current filters.</ItemDescription>
              </ItemContent>
            </Item>
          )}
        </div>
      ) : null}

      {currentView === "tool" && selectedToolId === "silk" ? (
        <FieldGroup
          className={`relative z-10 rounded-xl border p-6 ${
            isBackToHomeTransition ? "tool-view-back-exit" : "tool-view-reveal tool-view-reveal-body"
          }`}
        >
          <FieldSet className="gap-3">
            <FieldLegend variant="label" className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              Silk Import Tool
            </FieldLegend>
            <FieldDescription>Text to BMP or direct BMP import.</FieldDescription>

            <Tabs
              value={silk.mode}
              onValueChange={(value) => setSilk((previous) => ({ ...previous, mode: value }))}
            >
              <TabsList className="w-full">
                <TabsTrigger value="text">Text</TabsTrigger>
                <TabsTrigger value="bmp">BMP</TabsTrigger>
              </TabsList>
              <Field className="mt-4 rounded-md border p-2">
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
              <TabsContent value="text" className="space-y-3">
                <FieldGroup className="gap-3">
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
              <TabsContent value="bmp" className="space-y-2">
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

            <div className="grid gap-3 sm:grid-cols-2">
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
              <div className="grid gap-3 sm:grid-cols-2">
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
      ) : null}

      {currentView === "tool" && selectedToolId !== "silk" ? (
        <FieldGroup
          className={`relative z-10 rounded-xl border p-6 ${
            isBackToHomeTransition ? "tool-view-back-exit" : "tool-view-reveal tool-view-reveal-body"
          }`}
        >
          <FieldSet className="gap-3">
            <FieldLegend variant="label">{selectedTool?.title || "Tool Detail"}</FieldLegend>
            <FieldDescription>
              This tool detail page is reserved and will be implemented next.
            </FieldDescription>
          </FieldSet>
        </FieldGroup>
      ) : null}

      {currentView === "settings" ? (
        <FieldGroup className="rounded-xl border p-6">
          <FieldSet>
            <FieldLegend variant="label">Runtime Settings</FieldLegend>
            <FieldDescription>Configure Allegro executable and working directory.</FieldDescription>

            <Field>
              <FieldLabel htmlFor="allegroExe">Allegro executable</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                <Input
                  id="allegroExe"
                  value={form.allegroExe}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, allegroExe: event.target.value }))
                  }
                  placeholder="C:\\Cadence\\SPB_17.4\\tools\\bin\\allegro.exe"
                  disabled={busy}
                />
                <Button type="button" variant="outline" onClick={autoDetectAllegro} disabled={busy}>
                  <SearchIcon className="h-4 w-4" />
                  Auto Detect
                </Button>
                <Button type="button" variant="outline" onClick={pickExecutable} disabled={busy}>
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="workDir">Design working directory</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id="workDir"
                  value={form.designWorkingDir}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      designWorkingDir: event.target.value
                    }))
                  }
                  placeholder="E:\\PCB_Project\\board"
                  disabled={busy}
                />
                <Button type="button" variant="outline" onClick={pickFolder} disabled={busy}>
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              </div>
            </Field>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={saveSettings} disabled={busy}>
                Save
              </Button>
              <Button type="button" onClick={() => runDiagnose()} disabled={busy}>
                Diagnose
              </Button>
            </div>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label" className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              SKILL Runner
            </FieldLegend>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={runInstall} disabled={busy}>
                Install
              </Button>
              <Button type="button" variant="outline" onClick={runLoad} disabled={busy}>
                Load
              </Button>
            </div>

            <Field>
              <FieldLabel>Execution mode</FieldLabel>
              <Select value={skillExecMode} onValueChange={setSkillExecMode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto (bridge first)</SelectItem>
                  <SelectItem value="bridge">Bridge only</SelectItem>
                  <SelectItem value="spawn">Spawn new Allegro</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>
                Auto mode uses active session bridge first, then falls back to launching Allegro.
              </FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="skillTimeoutMs">Bridge timeout (ms)</FieldLabel>
              <Input
                id="skillTimeoutMs"
                type="number"
                min="1000"
                step="1000"
                value={skillTimeoutMs}
                onChange={(event) =>
                  setSkillTimeoutMs(Math.max(1000, toFiniteNumber(event.target.value, skillTimeoutMs)))
                }
                disabled={busy}
              />
            </Field>

            <Tabs value={skillRunnerMode} onValueChange={setSkillRunnerMode}>
              <TabsList className="w-full">
                <TabsTrigger value="command">Command</TabsTrigger>
                <TabsTrigger value="script">Script</TabsTrigger>
              </TabsList>

              <TabsContent value="command" className="space-y-3">
                <Field>
                  <FieldLabel htmlFor="skillCmdMain">Command</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <Input
                      id="skillCmdMain"
                      value={skillCommand}
                      onChange={(event) => setSkillCommand(event.target.value)}
                      placeholder="boomskill_calculator_main()"
                      disabled={busy}
                    />
                    <Button type="button" onClick={runSkillCommand} disabled={busy}>
                      Run
                    </Button>
                  </div>
                  <FieldDescription>
                    Command supports function name with params. Example command: boomskill_calculator_main
                  </FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="skillCmdParams">Params (JSON array)</FieldLabel>
                  <Input
                    id="skillCmdParams"
                    value={skillCommandParams}
                    onChange={(event) => setSkillCommandParams(event.target.value)}
                    placeholder='["arg1", 123, true]'
                    disabled={busy}
                  />
                  <FieldDescription>
                    Parameters are converted to SKILL values in order.
                  </FieldDescription>
                </Field>
              </TabsContent>

              <TabsContent value="script" className="space-y-3">
                <Field>
                  <FieldLabel htmlFor="skillScriptMain">SKILL Script</FieldLabel>
                  <textarea
                    id="skillScriptMain"
                    value={skillScript}
                    onChange={(event) => setSkillScript(event.target.value)}
                    placeholder={'printf("Hello from inline SKILL.\\n")'}
                    className="border-input dark:bg-input/30 h-36 w-full rounded-md border bg-transparent px-3 py-2 text-sm leading-5 shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
                    data-allow-select="true"
                    spellCheck={false}
                    disabled={busy}
                  />
                  <FieldDescription>
                    Script mode sends inline SKILL text through bridge API by temporary loading.
                  </FieldDescription>
                </Field>
                <Button type="button" onClick={runSkillScript} disabled={busy}>
                  Run Script
                </Button>
              </TabsContent>
            </Tabs>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Status</FieldLegend>

            {lastError ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle data-allow-select="true">{lastError.code}</AlertTitle>
                <AlertDescription data-allow-select="true">{lastError.message}</AlertDescription>
              </Alert>
            ) : null}

            <Field>
              <FieldLabel>Diagnostics</FieldLabel>
              {diagnostics.length ? (
                <ScrollArea className="h-44 rounded-md border">
                  <div className="space-y-2 p-3">
                    {diagnostics.map((item) => (
                      <div key={item.key} className="rounded-md border p-2">
                        <p className="text-sm font-medium" data-allow-select="true">
                          {item.ok ? "OK" : "FAIL"} - {item.key}
                        </p>
                        <p className="text-sm text-muted-foreground" data-allow-select="true">
                          {item.message}
                        </p>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              ) : (
                <FieldDescription>No diagnostics yet.</FieldDescription>
              )}
            </Field>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Process Log</FieldLegend>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearLogs}
              disabled={logs.length === 0}
            >
              Clear Log
            </Button>
            <Separator />
            <ScrollArea className="h-64 rounded-md border p-3">
              <pre className="text-xs leading-5" data-allow-select="true">{logs.join("\n")}</pre>
            </ScrollArea>
          </FieldSet>
        </FieldGroup>
      ) : null}

      {toolSwitchTransition ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-50"
          style={{
            top: `${toolSwitchTransition.top}px`,
            left: `${toolSwitchTransition.left}px`,
            width: `${toolSwitchTransition.width}px`,
            transform: `translateY(${toolSwitchTransition.moving ? toolSwitchTransition.deltaY : 0}px)`,
            transition: `transform ${TOOL_SWITCH_CARD_DURATION_MS}ms ${TOOL_SWITCH_EASING}`,
            willChange: "transform"
          }}
        >
          <Item variant="outline" className="rounded-xl bg-background shadow-xl">
            <ItemContent>
              <ItemTitle className="text-base font-semibold">{toolSwitchTransition.title}</ItemTitle>
              <ItemDescription>{toolSwitchTransition.description}</ItemDescription>
            </ItemContent>
          </Item>
        </div>
      ) : null}
    </div>
  );
}
