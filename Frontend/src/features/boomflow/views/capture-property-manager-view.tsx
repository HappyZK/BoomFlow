import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { SHADCN_PANEL_RADIUS } from "@/features/boomflow/constants";
import { useAppStore } from "@/features/boomflow/store";
import type {
  CapturePartTargetRef,
  CapturePropertyManagerDataResult,
  CapturePropertyManagerItem,
  CapturePropertyManagerScope
} from "@/features/boomflow/types";
import { cn } from "@/lib/utils";

const STORAGE_KEY_PREFS = "boomflow.capturePropertyManager.prefs.v1";
const DEFAULT_COLUMNS = ["Value", "PCB Footprint"];
const WIDE_BREAKPOINT_PX = 680;
const CORE_NON_DELETABLE_LOWER = new Set([
  "part reference",
  "reference",
  "value",
  "pcb footprint",
  "source library",
  "source package",
  "source part",
  "primitive",
  "graphic",
  "occurrence",
  "split part",
  "implementation path",
  "id"
]);

interface StoredPrefs {
  scope: CapturePropertyManagerScope;
  autoLocate: boolean;
  autoZoom: boolean;
  visibleColumns: string[];
}

function loadPrefs(): StoredPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredPrefs>;
      const scope: CapturePropertyManagerScope =
        parsed.scope === "page" || parsed.scope === "selection" ? parsed.scope : "design";
      const visibleColumns =
        Array.isArray(parsed.visibleColumns) && parsed.visibleColumns.length > 0
          ? parsed.visibleColumns.filter((c): c is string => typeof c === "string" && c.trim() !== "")
          : DEFAULT_COLUMNS;
      return {
        scope,
        autoLocate: parsed.autoLocate !== false,
        autoZoom: parsed.autoZoom !== false,
        visibleColumns
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return {
    scope: "design",
    autoLocate: true,
    autoZoom: true,
    visibleColumns: DEFAULT_COLUMNS
  };
}

function savePrefs(prefs: StoredPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const maybe = error as { message?: unknown; detail?: unknown };
    if (typeof maybe.message === "string" && maybe.message.trim()) {
      return maybe.message;
    }
    if (typeof maybe.detail === "string" && maybe.detail.trim()) {
      return maybe.detail;
    }
  }
  return String(error ?? "Unknown error");
}

function getItemKey(item: CapturePropertyManagerItem): string {
  return item.objectId || item.objectKey || `${item.pageName}::${item.refdes}`;
}

function shortPageLabel(item: { pageName: string; rawPageName?: string }): string {
  if (item.rawPageName && item.rawPageName.trim()) {
    return item.rawPageName;
  }
  const slashIdx = item.pageName.indexOf("/");
  return slashIdx >= 0 ? item.pageName.slice(slashIdx + 1) : item.pageName;
}

function getCellPropertyValue(item: CapturePropertyManagerItem, colName: string): string {
  if (colName in item.properties) {
    return item.properties[colName] ?? "";
  }
  const lower = colName.toLowerCase();
  if (lower === "part reference" || lower === "reference") return item.refdes;
  if (lower === "value") return item.value;
  if (lower === "pcb footprint") return item.footprint;
  for (const [k, v] of Object.entries(item.properties)) {
    if (k.toLowerCase() === lower) {
      return v ?? "";
    }
  }
  return "";
}

const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

type SortField = "__refdes__" | "__page__" | string;

export function CapturePropertyManagerView() {
  const { t } = useTranslation("capture-property-manager");
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);

  const initialPrefs = useMemo(() => loadPrefs(), []);
  const [scope, setScope] = useState<CapturePropertyManagerScope>(initialPrefs.scope);
  const [autoLocate, setAutoLocate] = useState<boolean>(initialPrefs.autoLocate);
  const [autoZoom, setAutoZoom] = useState<boolean>(initialPrefs.autoZoom);
  const [visibleColumns, setVisibleColumns] = useState<string[]>(initialPrefs.visibleColumns);

  const [data, setData] = useState<CapturePropertyManagerDataResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [pageFilter, setPageFilter] = useState<string>("__ALL__");
  const [sortField, setSortField] = useState<SortField>("__refdes__");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const [activeItemKey, setActiveItemKey] = useState<string>("");
  const [locatingKey, setLocatingKey] = useState<string>("");
  const [checkedKeys, setCheckedKeys] = useState<Set<string>>(() => new Set());

  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [inspectorSearch, setInspectorSearch] = useState("");
  const [editingPropKey, setEditingPropKey] = useState<string | null>(null);
  const [editingPropValue, setEditingPropValue] = useState("");
  const [savingProp, setSavingProp] = useState(false);

  const [addingPropOpen, setAddingPropOpen] = useState(false);
  const [newPropName, setNewPropName] = useState("");
  const [newPropValue, setNewPropValue] = useState("");

  const [batchPropName, setBatchPropName] = useState("");
  const [batchPropValue, setBatchPropValue] = useState("");
  const [batchSaving, setBatchSaving] = useState(false);

  const [isWideWindow, setIsWideWindow] = useState(false);
  const [isWideLayout, setIsWideLayout] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const expandedByUserRef = useRef(false);
  const locateSeqRef = useRef(0);
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  // Observe card width to switch seamlessly between stacked (380px) and side-by-side (>= 680px)
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateWidth = () => {
      const w = el.getBoundingClientRect().width;
      setIsWideLayout(w >= WIDE_BREAKPOINT_PX);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Persist user preferences
  useEffect(() => {
    savePrefs({ scope, autoLocate, autoZoom, visibleColumns });
  }, [scope, autoLocate, autoZoom, visibleColumns]);

  // Restore compact window width on unmount if user expanded via the Wide button
  useEffect(() => {
    return () => {
      if (expandedByUserRef.current) {
        expandedByUserRef.current = false;
        void boomflowApi.setWindowSize({ width: 380 }).catch(() => {});
      }
    };
  }, []);

  const handleToggleWindowWidth = useCallback(async () => {
    const nextWide = !isWideWindow;
    setIsWideWindow(nextWide);
    expandedByUserRef.current = nextWide;
    try {
      await boomflowApi.setWindowSize({ width: nextWide ? 980 : 380 });
    } catch {
      // Ignore in web preview
    }
  }, [isWideWindow]);

  const handleReadData = useCallback(
    async (targetScope?: CapturePropertyManagerScope, silent = false) => {
      const effectiveScope = targetScope ?? scope;
      setLoading(true);
      try {
        const result = await boomflowApi.getCapturePropertyManagerData({ scope: effectiveScope });
        setData(result);
        setPageFilter("__ALL__");
        setCheckedKeys(new Set());
        setEditingPropKey(null);
        setActiveItemKey((prev) => {
          if (prev && result.items.some((item) => getItemKey(item) === prev)) {
            return prev;
          }
          return result.items.length > 0 ? getItemKey(result.items[0]) : "";
        });
      } catch (error) {
        if (!silent) {
          toast.error(t("loadFailed", { message: getErrorMessage(error) }));
        }
      } finally {
        setLoading(false);
      }
    },
    [scope, t]
  );

  // Auto-load when Capture bridge is online or scope switches
  useEffect(() => {
    if (bridgeReady) {
      void handleReadData(scope, true);
    }
  }, [bridgeReady, scope, handleReadData]);

  const handleLocatePart = useCallback(
    async (item: CapturePropertyManagerItem, showToast: boolean) => {
      const key = getItemKey(item);
      const seq = ++locateSeqRef.current;
      setLocatingKey(key);
      try {
        const result = await boomflowApi.locateCapturePart({
          objectId: item.objectId,
          refdes: item.refdes,
          pageName: item.pageName,
          schematicName: item.schematicName,
          rawPageName: item.rawPageName,
          zoom: autoZoom,
          zoomOutSteps: 1
        });
        if (seq !== locateSeqRef.current) return;
        if (!result.located) {
          toast.warning(t("locateNotFound", { refdes: item.refdes || item.objectId }));
        } else if (showToast) {
          toast.success(
            t("locatedToast", {
              refdes: result.refdes || item.refdes,
              page: shortPageLabel({
                pageName: result.pageName || item.pageName,
                rawPageName: result.rawPageName || item.rawPageName
              })
            })
          );
        }
      } catch (error) {
        if (seq !== locateSeqRef.current) return;
        toast.error(t("locateFailed", { message: getErrorMessage(error) }));
      } finally {
        if (seq === locateSeqRef.current) {
          setLocatingKey("");
        }
      }
    },
    [autoZoom, t]
  );

  const handleSelectRow = useCallback(
    (item: CapturePropertyManagerItem, forceLocate = false) => {
      const key = getItemKey(item);
      setActiveItemKey(key);
      setEditingPropKey(null);
      if (forceLocate || autoLocate) {
        void handleLocatePart(item, forceLocate);
      }
    },
    [autoLocate, handleLocatePart]
  );

  // Available dynamic columns (exclude Part Reference / Reference since RefDes is always pinned first)
  const selectableColumns = useMemo(() => {
    const raw = data?.propertyColumns ?? [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const col of raw) {
      const low = col.toLowerCase();
      if (low === "part reference" || low === "reference") continue;
      if (!seen.has(low)) {
        seen.add(low);
        list.push(col);
      }
    }
    return list;
  }, [data]);

  const effectiveTableColumns = useMemo(() => {
    if (selectableColumns.length === 0) {
      return DEFAULT_COLUMNS;
    }
    const availableSet = new Set(selectableColumns);
    const filtered = visibleColumns.filter((c) => availableSet.has(c));
    return filtered.length > 0 ? filtered : selectableColumns.slice(0, 2);
  }, [selectableColumns, visibleColumns]);

  const readOnlyColumnSet = useMemo(() => {
    return new Set((data?.readOnlyColumns ?? []).map((k) => k.toLowerCase()));
  }, [data]);

  // Filtered and sorted items
  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const query = searchText.trim().toLowerCase();
    const list = items.filter((item) => {
      if (pageFilter !== "__ALL__" && item.pageName !== pageFilter) {
        return false;
      }
      if (!query) return true;
      if (
        item.refdes.toLowerCase().includes(query) ||
        item.value.toLowerCase().includes(query) ||
        item.footprint.toLowerCase().includes(query) ||
        item.partName.toLowerCase().includes(query) ||
        item.pageName.toLowerCase().includes(query)
      ) {
        return true;
      }
      for (const [k, v] of Object.entries(item.properties)) {
        if (k.toLowerCase().includes(query) || (v ?? "").toLowerCase().includes(query)) {
          return true;
        }
      }
      return false;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      let va = "";
      let vb = "";
      if (sortField === "__refdes__") {
        va = a.refdes;
        vb = b.refdes;
      } else if (sortField === "__page__") {
        va = a.pageName;
        vb = b.pageName;
      } else {
        va = getCellPropertyValue(a, sortField);
        vb = getCellPropertyValue(b, sortField);
      }
      const cmp = NATURAL_COLLATOR.compare(va, vb);
      if (cmp !== 0) return cmp * dir;
      return NATURAL_COLLATOR.compare(a.refdes, b.refdes);
    });
  }, [data, pageFilter, searchText, sortDir, sortField]);

  const activeItem = useMemo(() => {
    if (!activeItemKey) return null;
    const items = data?.items ?? [];
    return items.find((item) => getItemKey(item) === activeItemKey) ?? null;
  }, [activeItemKey, data]);

  const activeReadOnlySet = useMemo(() => {
    return new Set((activeItem?.readOnlyKeys ?? []).map((k) => k.toLowerCase()));
  }, [activeItem]);

  const activeInspectorProps = useMemo(() => {
    if (!activeItem) return [];
    const orderedKeys = data?.propertyColumns ?? Object.keys(activeItem.properties);
    const seen = new Set<string>();
    const entries: Array<{ name: string; value: string; readOnly: boolean; deletable: boolean }> = [];

    const pushKey = (name: string) => {
      const low = name.toLowerCase();
      if (seen.has(low)) return;
      seen.add(low);
      const value = activeItem.properties[name] ?? "";
      const readOnly = activeReadOnlySet.has(low) || readOnlyColumnSet.has(low);
      const deletable = !readOnly && !CORE_NON_DELETABLE_LOWER.has(low);
      entries.push({ name, value, readOnly, deletable });
    };

    for (const key of orderedKeys) {
      if (key in activeItem.properties) {
        pushKey(key);
      }
    }
    for (const key of Object.keys(activeItem.properties).sort((a, b) => NATURAL_COLLATOR.compare(a, b))) {
      pushKey(key);
    }

    const q = inspectorSearch.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) => e.name.toLowerCase().includes(q) || e.value.toLowerCase().includes(q)
    );
  }, [activeItem, activeReadOnlySet, data, inspectorSearch, readOnlyColumnSet]);

  const handleToggleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSortField(field);
        setSortDir("asc");
      }
    },
    [sortField]
  );

  const handleToggleColumn = useCallback((colName: string) => {
    setVisibleColumns((prev) => {
      if (prev.includes(colName)) {
        return prev.length > 1 ? prev.filter((c) => c !== colName) : prev;
      }
      return [...prev, colName];
    });
  }, []);

  const handleResetColumns = useCallback(() => {
    setVisibleColumns(DEFAULT_COLUMNS);
  }, []);

  const allFilteredChecked = useMemo(() => {
    if (filteredItems.length === 0) return false;
    return filteredItems.every((item) => checkedKeys.has(getItemKey(item)));
  }, [checkedKeys, filteredItems]);

  const handleToggleCheckAll = useCallback(() => {
    setCheckedKeys((prev) => {
      if (filteredItems.length === 0) return prev;
      const next = new Set(prev);
      if (filteredItems.every((item) => next.has(getItemKey(item)))) {
        for (const item of filteredItems) next.delete(getItemKey(item));
      } else {
        for (const item of filteredItems) next.add(getItemKey(item));
      }
      return next;
    });
  }, [filteredItems]);

  const handleToggleCheckItem = useCallback((item: CapturePropertyManagerItem) => {
    const key = getItemKey(item);
    setCheckedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  // Keyboard up/down stepping through filtered parts (auto-locates in Capture!)
  const handleTableKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (filteredItems.length === 0) return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;

      event.preventDefault();
      const currentIdx = filteredItems.findIndex((item) => getItemKey(item) === activeItemKey);
      const nextIdx =
        event.key === "ArrowDown"
          ? Math.min(filteredItems.length - 1, currentIdx + 1)
          : Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1);
      const nextItem = filteredItems[nextIdx];
      if (!nextItem) return;

      const nextKey = getItemKey(nextItem);
      rowRefs.current.get(nextKey)?.scrollIntoView({ block: "nearest" });
      handleSelectRow(nextItem, false);
    },
    [activeItemKey, filteredItems, handleSelectRow]
  );

  const patchLocalItemsProperty = useCallback(
    (targetKeys: Set<string>, propName: string, propValue: string | null) => {
      setData((prev) => {
        if (!prev) return prev;
        const lowerProp = propName.toLowerCase();
        const nextItems = prev.items.map((item) => {
          if (!targetKeys.has(getItemKey(item))) return item;
          const nextProps = { ...item.properties };
          if (propValue === null) {
            delete nextProps[propName];
          } else {
            nextProps[propName] = propValue;
          }
          return {
            ...item,
            refdes:
              propValue !== null && (lowerProp === "part reference" || lowerProp === "reference")
                ? propValue
                : item.refdes,
            value: propValue !== null && lowerProp === "value" ? propValue : item.value,
            footprint:
              propValue !== null && lowerProp === "pcb footprint" ? propValue : item.footprint,
            properties: nextProps
          };
        });
        const nextCols =
          propValue !== null && !prev.propertyColumns.some((c) => c.toLowerCase() === lowerProp)
            ? [...prev.propertyColumns, propName]
            : prev.propertyColumns;
        return { ...prev, propertyColumns: nextCols, items: nextItems };
      });
    },
    []
  );

  const buildTargets = (items: CapturePropertyManagerItem[]): CapturePartTargetRef[] =>
    items.map((item) => ({
      objectId: item.objectId,
      refdes: item.refdes,
      pageName: item.pageName
    }));

  const handleSaveInlineProperty = useCallback(
    async (propName: string, nextValue: string) => {
      if (!activeItem) return;
      setSavingProp(true);
      try {
        const res = await boomflowApi.updateCapturePartProperties({
          propName,
          propValue: nextValue,
          targets: buildTargets([activeItem])
        });
        if (res.updatedCount > 0) {
          patchLocalItemsProperty(new Set([getItemKey(activeItem)]), propName, nextValue);
          setEditingPropKey(null);
          toast.success(t("updateSuccess", { count: res.updatedCount, prop: propName }));
        } else {
          const reason = res.failures[0]?.message || "Write failed";
          toast.error(t("updateFailed", { message: reason }));
        }
      } catch (error) {
        toast.error(t("updateFailed", { message: getErrorMessage(error) }));
      } finally {
        setSavingProp(false);
      }
    },
    [activeItem, patchLocalItemsProperty, t]
  );

  const handleDeleteProperty = useCallback(
    async (propName: string) => {
      if (!activeItem) return;
      setSavingProp(true);
      try {
        const res = await boomflowApi.deleteCapturePartProperty({
          propName,
          targets: buildTargets([activeItem])
        });
        if (res.deletedCount > 0) {
          patchLocalItemsProperty(new Set([getItemKey(activeItem)]), propName, null);
          toast.success(t("deleteSuccess", { count: res.deletedCount, prop: propName }));
        } else {
          const reason = res.failures[0]?.message || "Delete failed";
          toast.error(t("deleteFailed", { message: reason }));
        }
      } catch (error) {
        toast.error(t("deleteFailed", { message: getErrorMessage(error) }));
      } finally {
        setSavingProp(false);
      }
    },
    [activeItem, patchLocalItemsProperty, t]
  );

  const handleAddProperty = useCallback(async () => {
    const cleanName = newPropName.trim();
    if (!activeItem || !cleanName) return;
    setSavingProp(true);
    try {
      const res = await boomflowApi.updateCapturePartProperties({
        propName: cleanName,
        propValue: newPropValue,
        targets: buildTargets([activeItem])
      });
      if (res.updatedCount > 0) {
        patchLocalItemsProperty(new Set([getItemKey(activeItem)]), cleanName, newPropValue);
        setNewPropName("");
        setNewPropValue("");
        setAddingPropOpen(false);
        toast.success(t("updateSuccess", { count: res.updatedCount, prop: cleanName }));
      } else {
        const reason = res.failures[0]?.message || "Write failed";
        toast.error(t("updateFailed", { message: reason }));
      }
    } catch (error) {
      toast.error(t("updateFailed", { message: getErrorMessage(error) }));
    } finally {
      setSavingProp(false);
    }
  }, [activeItem, newPropName, newPropValue, patchLocalItemsProperty, t]);

  const handleBatchApplyProperty = useCallback(async () => {
    const cleanName = batchPropName.trim();
    if (!cleanName || checkedKeys.size === 0 || !data) return;
    const targetsItems = data.items.filter((item) => checkedKeys.has(getItemKey(item)));
    if (targetsItems.length === 0) return;

    setBatchSaving(true);
    try {
      const res = await boomflowApi.updateCapturePartProperties({
        propName: cleanName,
        propValue: batchPropValue,
        targets: buildTargets(targetsItems)
      });
      if (res.updatedCount > 0) {
        const okSet = new Set(targetsItems.map((i) => getItemKey(i)));
        patchLocalItemsProperty(okSet, cleanName, batchPropValue);
        toast.success(t("updateSuccess", { count: res.updatedCount, prop: cleanName }));
      } else {
        const reason = res.failures[0]?.message || "Batch update failed";
        toast.error(t("updateFailed", { message: reason }));
      }
    } catch (error) {
      toast.error(t("updateFailed", { message: getErrorMessage(error) }));
    } finally {
      setBatchSaving(false);
    }
  }, [batchPropName, batchPropValue, checkedKeys, data, patchLocalItemsProperty, t]);

  const handleCopyValue = useCallback(
    (name: string, value: string) => {
      if (!navigator.clipboard) return;
      void navigator.clipboard.writeText(value).then(() => {
        toast.success(t("copiedValue", { name }));
      });
    },
    [t]
  );

  const showPageColumn = scope === "design" && (data?.pages.length ?? 0) > 1;
  const checkedCount = checkedKeys.size;
  const isInspectorExpanded = isWideLayout || !inspectorCollapsed;

  return (
    <Card ref={cardRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <CardHeader className="shrink-0 space-y-2 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <CardTitle className="flex flex-wrap items-center gap-1.5 text-base">
              <span>{t("title")}</span>
              {data?.rootSchematicName ? (
                <Badge variant="secondary" className="font-mono text-[10px] font-normal">
                  {t("rootBadge", { name: data.rootSchematicName })}
                </Badge>
              ) : null}
            </CardTitle>
            <CardDescription className="text-xs">{t("description")}</CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {bridgeAvailable ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1 px-2 text-xs"
                onClick={() => void handleToggleWindowWidth()}
                title={isWideWindow ? t("collapseWidth") : t("expandWidth")}
              >
                {isWideWindow ? (
                  <IconPlaceholder
                    lucide="Minimize2"
                    hugeicons="ArrowShrink01Icon"
                    remixicon="RiFullscreenExitLine"
                    className="size-3.5"
                  />
                ) : (
                  <IconPlaceholder
                    lucide="Maximize2"
                    hugeicons="ArrowExpand01Icon"
                    remixicon="RiFullscreenLine"
                    className="size-3.5"
                  />
                )}
                <span>{isWideWindow ? t("collapseWidth") : t("expandWidth")}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 px-2.5 text-xs"
              disabled={!bridgeReady || loading}
              onClick={() => void handleReadData()}
            >
              <IconPlaceholder
                lucide="RefreshCw"
                hugeicons="RefreshIcon"
                remixicon="RiRefreshLine"
                className={cn("size-3.5", loading && "animate-spin")}
              />
              <span>{loading ? t("refreshing") : t("refresh")}</span>
            </Button>
          </div>
        </div>

        {/* Scope switcher using standard Shadcn Tabs so active scope is unmistakable */}
        <Tabs
          value={scope}
          onValueChange={(v) => setScope(v as CapturePropertyManagerScope)}
          className="w-full"
        >
          <TabsList className="grid h-8 w-full grid-cols-3">
            <TabsTrigger value="design" disabled={loading} className="gap-1 px-1.5 text-xs">
              <IconPlaceholder
                lucide="Layers"
                hugeicons="Layers01Icon"
                remixicon="RiStackLine"
                className="size-3.5 shrink-0"
              />
              <span className="truncate">{t("scopeDesign")}</span>
            </TabsTrigger>
            <TabsTrigger value="page" disabled={loading} className="gap-1 px-1.5 text-xs">
              <IconPlaceholder
                lucide="FileText"
                hugeicons="File01Icon"
                remixicon="RiFileTextLine"
                className="size-3.5 shrink-0"
              />
              <span className="truncate">{t("scopePage")}</span>
            </TabsTrigger>
            <TabsTrigger value="selection" disabled={loading} className="gap-1 px-1.5 text-xs">
              <IconPlaceholder
                lucide="MousePointerClick"
                hugeicons="Cursor01Icon"
                remixicon="RiCursorLine"
                className="size-3.5 shrink-0"
              />
              <span className="truncate">{t("scopeSelection")}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Search + Page filter + Columns */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative min-w-0 flex-1" style={{ minWidth: 150 }}>
            <IconPlaceholder
              lucide="Search"
              hugeicons="Search01Icon"
              remixicon="RiSearchLine"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t("searchPlaceholder")}
              className="h-8 pl-8 pr-7 text-xs"
            />
            {searchText ? (
              <button
                type="button"
                onClick={() => setSearchText("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <IconPlaceholder
                  lucide="X"
                  hugeicons="Cancel01Icon"
                  remixicon="RiCloseLine"
                  className="size-3.5"
                />
              </button>
            ) : null}
          </div>

          {data && data.pages.length > 1 ? (
            <Select value={pageFilter} onValueChange={setPageFilter}>
              <SelectTrigger className="h-8 shrink-0 text-xs" style={{ width: 136 }}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__ALL__">
                  {t("allPages")} ({data.totalCount})
                </SelectItem>
                {data.pages.map((p) => (
                  <SelectItem key={p.pageName} value={p.pageName}>
                    {shortPageLabel(p)} ({p.partCount})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1 px-2 text-xs">
                <IconPlaceholder
                  lucide="Columns3"
                  hugeicons="ColumnInsertIcon"
                  remixicon="RiLayoutColumnLine"
                  className="size-3.5"
                />
                <span>{t("columns")}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-60 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium">{t("columnsTitle")}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-[11px]"
                  onClick={handleResetColumns}
                >
                  {t("resetColumns")}
                </Button>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {selectableColumns.map((col) => {
                  const checked = effectiveTableColumns.includes(col);
                  return (
                    <label
                      key={col}
                      className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted"
                    >
                      <Checkbox checked={checked} onCheckedChange={() => handleToggleColumn(col)} />
                      <span className="min-w-0 flex-1 truncate">{col}</span>
                      {readOnlyColumnSet.has(col.toLowerCase()) ? (
                        <IconPlaceholder
                          lucide="Lock"
                          hugeicons="LockIcon"
                          remixicon="RiLockLine"
                          className="size-3 shrink-0 text-muted-foreground"
                        />
                      ) : null}
                    </label>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Auto-locate / Zoom / Stats strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5">
              <Switch checked={autoLocate} onCheckedChange={setAutoLocate} className="scale-90" />
              <span className="text-foreground">{t("autoLocate")}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <Switch
                checked={autoZoom}
                onCheckedChange={setAutoZoom}
                disabled={!autoLocate}
                className="scale-90"
              />
              <span>{t("autoZoom")}</span>
            </label>
          </div>
          {data ? (
            <span className="font-mono text-[11px]">
              {t("countSummary", { shown: filteredItems.length, total: data.totalCount })}
            </span>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-3 pt-0">
        {!bridgeReady ? (
          <div
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-2 border border-dashed p-6 text-center text-xs text-muted-foreground",
              SHADCN_PANEL_RADIUS
            )}
          >
            <p>{t("bridgeOffline")}</p>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-2 border border-dashed p-6 text-center",
              SHADCN_PANEL_RADIUS
            )}
          >
            <IconPlaceholder
              lucide="TableProperties"
              hugeicons="Table01Icon"
              remixicon="RiTableView"
              className="size-8 text-muted-foreground/60"
            />
            <p className="text-sm font-medium">{t("emptyTitle")}</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              {scope === "selection" ? t("emptySelectionDescription") : t("emptyDescription")}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-1 h-8 gap-1.5 text-xs"
              disabled={loading}
              onClick={() => void handleReadData()}
            >
              <IconPlaceholder
                lucide="RefreshCw"
                hugeicons="RefreshIcon"
                remixicon="RiRefreshLine"
                className={cn("size-3.5", loading && "animate-spin")}
              />
              <span>{t("refresh")}</span>
            </Button>
          </div>
        ) : (
          <>
            {/* Batch edit bar when >= 2 rows checked */}
            {checkedCount >= 2 ? (
              <div
                className={cn(
                  "flex shrink-0 flex-wrap items-center gap-1.5 border bg-muted/40 px-2.5 py-2",
                  SHADCN_PANEL_RADIUS
                )}
              >
                <Badge variant="secondary" className="shrink-0 text-[11px]">
                  {t("batchSelected", { count: checkedCount })}
                </Badge>
                <Input
                  value={batchPropName}
                  onChange={(e) => setBatchPropName(e.target.value)}
                  placeholder={t("batchPropPlaceholder")}
                  list="boomflow-prop-columns-datalist"
                  className="h-7 w-28 text-xs"
                  disabled={batchSaving}
                />
                <Input
                  value={batchPropValue}
                  onChange={(e) => setBatchPropValue(e.target.value)}
                  placeholder={t("batchValuePlaceholder")}
                  className="h-7 min-w-0 flex-1 text-xs"
                  style={{ minWidth: 100 }}
                  disabled={batchSaving}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleBatchApplyProperty();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={batchSaving || !batchPropName.trim()}
                  onClick={() => void handleBatchApplyProperty()}
                >
                  {t("batchApply")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-1.5 text-xs"
                  onClick={() => setCheckedKeys(new Set())}
                >
                  {t("batchClearSelection")}
                </Button>
              </div>
            ) : null}

            <datalist id="boomflow-prop-columns-datalist">
              {selectableColumns
                .filter((c) => !readOnlyColumnSet.has(c.toLowerCase()))
                .map((col) => (
                  <option key={col} value={col} />
                ))}
            </datalist>

            {/* Unbreakable split layout: stacked (table guaranteed >= 240px, inspector capped 260px) or side-by-side when wide */}
            <div
              className="min-h-0 flex-1"
              style={
                isWideLayout
                  ? {
                      display: "grid",
                      gridTemplateColumns: "minmax(0, 1fr) 300px",
                      gap: 12,
                      height: "100%"
                    }
                  : {
                      display: "flex",
                      flexDirection: "column",
                      gap: 12,
                      height: "100%"
                    }
              }
            >
              {/* Parts Spreadsheet Table */}
              <div
                tabIndex={0}
                onKeyDown={handleTableKeyDown}
                style={
                  isWideLayout
                    ? { minHeight: 0, height: "100%" }
                    : { flex: "1 1 0%", minHeight: 240 }
                }
                className={cn(
                  "flex min-w-0 flex-col overflow-hidden border outline-none focus-visible:ring-1 focus-visible:ring-ring",
                  SHADCN_PANEL_RADIUS
                )}
              >
                <div className="min-h-0 flex-1 overflow-auto">
                  {filteredItems.length === 0 ? (
                    <div className="flex h-full items-center justify-center p-4 text-xs text-muted-foreground">
                      {t("emptyFiltered")}
                    </div>
                  ) : (
                    <Table className="w-full text-xs">
                      <TableHeader className="sticky top-0 z-10 bg-muted">
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="w-7 px-2">
                            <Checkbox
                              checked={allFilteredChecked}
                              onCheckedChange={handleToggleCheckAll}
                              aria-label={t("selectAll")}
                            />
                          </TableHead>
                          <TableHead
                            className="cursor-pointer select-none px-2 font-medium"
                            style={{ width: 72 }}
                            onClick={() => handleToggleSort("__refdes__")}
                          >
                            <span className="inline-flex items-center gap-1">
                              {t("colRefdes")}
                              {sortField === "__refdes__" ? (
                                <IconPlaceholder
                                  lucide={sortDir === "asc" ? "ChevronUp" : "ChevronDown"}
                                  hugeicons={sortDir === "asc" ? "ArrowUp01Icon" : "ArrowDown01Icon"}
                                  remixicon={sortDir === "asc" ? "RiArrowUpSLine" : "RiArrowDownSLine"}
                                  className="size-3"
                                />
                              ) : null}
                            </span>
                          </TableHead>
                          {effectiveTableColumns.map((col) => (
                            <TableHead
                              key={col}
                              className="cursor-pointer select-none px-2 font-medium"
                              style={{ maxWidth: 160 }}
                              onClick={() => handleToggleSort(col)}
                            >
                              <span className="inline-flex items-center gap-1 truncate">
                                <span className="truncate">{col}</span>
                                {sortField === col ? (
                                  <IconPlaceholder
                                    lucide={sortDir === "asc" ? "ChevronUp" : "ChevronDown"}
                                    hugeicons={sortDir === "asc" ? "ArrowUp01Icon" : "ArrowDown01Icon"}
                                    remixicon={sortDir === "asc" ? "RiArrowUpSLine" : "RiArrowDownSLine"}
                                    className="size-3 shrink-0"
                                  />
                                ) : null}
                              </span>
                            </TableHead>
                          ))}
                          {showPageColumn ? (
                            <TableHead
                              className="cursor-pointer select-none px-2 font-medium"
                              style={{ maxWidth: 130 }}
                              onClick={() => handleToggleSort("__page__")}
                            >
                              <span className="inline-flex items-center gap-1 truncate">
                                <span className="truncate">{t("colPage")}</span>
                                {sortField === "__page__" ? (
                                  <IconPlaceholder
                                    lucide={sortDir === "asc" ? "ChevronUp" : "ChevronDown"}
                                    hugeicons={sortDir === "asc" ? "ArrowUp01Icon" : "ArrowDown01Icon"}
                                    remixicon={sortDir === "asc" ? "RiArrowUpSLine" : "RiArrowDownSLine"}
                                    className="size-3 shrink-0"
                                  />
                                ) : null}
                              </span>
                            </TableHead>
                          ) : null}
                          <TableHead className="w-8 px-1.5 text-right" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredItems.map((item) => {
                          const key = getItemKey(item);
                          const isSelected = key === activeItemKey;
                          const isChecked = checkedKeys.has(key);
                          const isLocating = key === locatingKey;
                          return (
                            <TableRow
                              key={key}
                              ref={(el) => {
                                if (el) rowRefs.current.set(key, el);
                                else rowRefs.current.delete(key);
                              }}
                              data-state={isSelected ? "selected" : undefined}
                              onClick={() => handleSelectRow(item, false)}
                              className={cn(
                                "cursor-pointer transition-colors",
                                isSelected && "bg-muted font-medium"
                              )}
                            >
                              <TableCell
                                className="px-2 py-1.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Checkbox
                                  checked={isChecked}
                                  onCheckedChange={() => handleToggleCheckItem(item)}
                                />
                              </TableCell>
                              <TableCell className="whitespace-nowrap px-2 py-1.5 font-mono font-medium">
                                {item.refdes || "-"}
                              </TableCell>
                              {effectiveTableColumns.map((col) => {
                                const cellVal = getCellPropertyValue(item, col);
                                const isRo = readOnlyColumnSet.has(col.toLowerCase());
                                return (
                                  <TableCell
                                    key={col}
                                    title={cellVal}
                                    style={{ maxWidth: 160 }}
                                    className={cn(
                                      "truncate px-2 py-1.5",
                                      isRo && "italic text-muted-foreground"
                                    )}
                                  >
                                    {cellVal || (
                                      <span className="text-muted-foreground/45">-</span>
                                    )}
                                  </TableCell>
                                );
                              })}
                              {showPageColumn ? (
                                <TableCell
                                  title={item.pageName}
                                  style={{ maxWidth: 130 }}
                                  className="truncate px-2 py-1.5 text-muted-foreground"
                                >
                                  {shortPageLabel(item)}
                                </TableCell>
                              ) : null}
                              <TableCell
                                className="px-1.5 py-1 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-6"
                                  title={t("locateAction")}
                                  disabled={isLocating}
                                  onClick={() => handleSelectRow(item, true)}
                                >
                                  <IconPlaceholder
                                    lucide="Crosshair"
                                    hugeicons="Target01Icon"
                                    remixicon="RiFocus3Line"
                                    className={cn(
                                      "size-3.5",
                                      isLocating
                                        ? "animate-spin text-primary"
                                        : isSelected
                                          ? "text-primary"
                                          : "text-muted-foreground"
                                    )}
                                  />
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </div>

              {/* Selected Part Property Inspector */}
              <div
                style={
                  isWideLayout
                    ? { minHeight: 0, height: "100%" }
                    : isInspectorExpanded
                      ? { flex: "0 0 auto", height: 268 }
                      : { flex: "0 0 auto" }
                }
                className={cn(
                  "flex min-w-0 flex-col overflow-hidden border",
                  SHADCN_PANEL_RADIUS
                )}
              >
                <div className="flex shrink-0 items-center justify-between gap-2 border-b bg-muted/40 px-2.5 py-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    {!isWideLayout ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-5 shrink-0"
                        title={
                          inspectorCollapsed ? t("expandInspector") : t("collapseInspector")
                        }
                        onClick={() => setInspectorCollapsed((v) => !v)}
                      >
                        <IconPlaceholder
                          lucide={inspectorCollapsed ? "ChevronUp" : "ChevronDown"}
                          hugeicons={inspectorCollapsed ? "ArrowUp01Icon" : "ArrowDown01Icon"}
                          remixicon={inspectorCollapsed ? "RiArrowUpSLine" : "RiArrowDownSLine"}
                          className="size-3.5"
                        />
                      </Button>
                    ) : null}
                    {activeItem ? (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold">
                          {activeItem.refdes || activeItem.partName}
                        </span>
                        <span
                          className="truncate text-[11px] text-muted-foreground"
                          title={activeItem.pageName}
                        >
                          {shortPageLabel(activeItem)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs font-medium">{t("inspectorTitle")}</span>
                    )}
                  </div>
                  {activeItem ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-6"
                        title={t("locateAction")}
                        onClick={() => void handleLocatePart(activeItem, true)}
                      >
                        <IconPlaceholder
                          lucide="Crosshair"
                          hugeicons="Target01Icon"
                          remixicon="RiFocus3Line"
                          className="size-3"
                        />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-6"
                        title={t("addProp")}
                        onClick={() => {
                          setInspectorCollapsed(false);
                          setAddingPropOpen((v) => !v);
                        }}
                      >
                        <IconPlaceholder
                          lucide="Plus"
                          hugeicons="PlusSignIcon"
                          remixicon="RiAddLine"
                          className="size-3"
                        />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {isInspectorExpanded ? (
                  !activeItem ? (
                    <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground">
                      {t("inspectorEmpty")}
                    </div>
                  ) : (
                    <>
                      {/* Quick filter + Add Property inline form */}
                      <div className="shrink-0 space-y-1.5 border-b p-2">
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={inspectorSearch}
                            onChange={(e) => setInspectorSearch(e.target.value)}
                            placeholder={t("inspectorSearchPlaceholder")}
                            className="h-7 flex-1 text-xs"
                          />
                          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                            {t("propCount", { count: activeInspectorProps.length })}
                          </span>
                        </div>

                        {addingPropOpen ? (
                          <div className="flex items-center gap-1 pt-0.5">
                            <Input
                              value={newPropName}
                              onChange={(e) => setNewPropName(e.target.value)}
                              placeholder={t("propNamePlaceholder")}
                              className="h-7 w-24 text-xs"
                              disabled={savingProp}
                            />
                            <Input
                              value={newPropValue}
                              onChange={(e) => setNewPropValue(e.target.value)}
                              placeholder={t("propValuePlaceholder")}
                              className="h-7 min-w-0 flex-1 text-xs"
                              disabled={savingProp}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleAddProperty();
                                } else if (e.key === "Escape") {
                                  setAddingPropOpen(false);
                                }
                              }}
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 shrink-0 px-2 text-xs"
                              disabled={savingProp || !newPropName.trim()}
                              onClick={() => void handleAddProperty()}
                            >
                              {t("confirmAddProp")}
                            </Button>
                          </div>
                        ) : null}
                      </div>

                      {/* Property rows */}
                      <div className="min-h-0 flex-1 divide-y overflow-y-auto">
                        {activeInspectorProps.map((prop) => {
                          const isEditing = editingPropKey === prop.name;
                          return (
                            <div
                              key={prop.name}
                              className="group flex items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-muted/40"
                            >
                              <div
                                className="flex shrink-0 items-center gap-1 overflow-hidden"
                                style={{ width: 108 }}
                              >
                                <Label
                                  title={prop.name}
                                  className={cn(
                                    "truncate text-[11px] font-normal",
                                    prop.readOnly ? "text-muted-foreground" : "text-foreground/85"
                                  )}
                                >
                                  {prop.name}
                                </Label>
                                {prop.readOnly ? (
                                  <IconPlaceholder
                                    lucide="Lock"
                                    hugeicons="LockIcon"
                                    remixicon="RiLockLine"
                                    className="size-2.5 shrink-0 text-muted-foreground/70"
                                  />
                                ) : null}
                              </div>

                              {isEditing ? (
                                <div className="flex min-w-0 flex-1 items-center gap-1">
                                  <Input
                                    autoFocus
                                    value={editingPropValue}
                                    onChange={(e) => setEditingPropValue(e.target.value)}
                                    disabled={savingProp}
                                    className="h-6 min-w-0 flex-1 px-1.5 text-xs"
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        void handleSaveInlineProperty(prop.name, editingPropValue);
                                      } else if (e.key === "Escape") {
                                        setEditingPropKey(null);
                                      }
                                    }}
                                  />
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    className="size-6 shrink-0"
                                    disabled={savingProp}
                                    title={t("saveProp")}
                                    onClick={() =>
                                      void handleSaveInlineProperty(prop.name, editingPropValue)
                                    }
                                  >
                                    <IconPlaceholder
                                      lucide="Check"
                                      hugeicons="Tick02Icon"
                                      remixicon="RiCheckLine"
                                      className="size-3"
                                    />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-6 shrink-0"
                                    disabled={savingProp}
                                    title={t("cancelEdit")}
                                    onClick={() => setEditingPropKey(null)}
                                  >
                                    <IconPlaceholder
                                      lucide="X"
                                      hugeicons="Cancel01Icon"
                                      remixicon="RiCloseLine"
                                      className="size-3"
                                    />
                                  </Button>
                                </div>
                              ) : (
                                <>
                                  <div
                                    title={prop.value || t("emptyValue")}
                                    onDoubleClick={() => {
                                      if (!prop.readOnly) {
                                        setEditingPropKey(prop.name);
                                        setEditingPropValue(prop.value);
                                      }
                                    }}
                                    className={cn(
                                      "min-w-0 flex-1 truncate",
                                      prop.readOnly
                                        ? "italic text-muted-foreground"
                                        : "cursor-text font-mono text-[11px]",
                                      !prop.value && "text-muted-foreground/45"
                                    )}
                                  >
                                    {prop.value || "-"}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                                    {prop.value ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-5"
                                        title={t("copyValue")}
                                        onClick={() => handleCopyValue(prop.name, prop.value)}
                                      >
                                        <IconPlaceholder
                                          lucide="Copy"
                                          hugeicons="Copy01Icon"
                                          remixicon="RiFileCopyLine"
                                          className="size-3"
                                        />
                                      </Button>
                                    ) : null}
                                    {!prop.readOnly ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-5"
                                        title={t("editProp")}
                                        onClick={() => {
                                          setEditingPropKey(prop.name);
                                          setEditingPropValue(prop.value);
                                        }}
                                      >
                                        <IconPlaceholder
                                          lucide="Pencil"
                                          hugeicons="PencilEdit01Icon"
                                          remixicon="RiEditLine"
                                          className="size-3"
                                        />
                                      </Button>
                                    ) : null}
                                    {prop.deletable ? (
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="size-5 text-destructive/80 hover:text-destructive"
                                        title={t("deleteProp")}
                                        disabled={savingProp}
                                        onClick={() => void handleDeleteProperty(prop.name)}
                                      >
                                        <IconPlaceholder
                                          lucide="Trash2"
                                          hugeicons="Delete02Icon"
                                          remixicon="RiDeleteBinLine"
                                          className="size-3"
                                        />
                                      </Button>
                                    ) : null}
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )
                ) : null}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
