import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { DndContext, closestCenter, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { SHADCN_PANEL_RADIUS } from "@/features/boomflow/constants";
import { cn } from "@/lib/utils";
import { invoke } from "@tauri-apps/api/core";
import type { BomItem, BomDataResult, ColumnMappingEntry, ColumnCategory } from "@/features/boomflow/types";
import { BOM_FIXED_FIELDS } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { toast } from "sonner";

let nextMappingId = 1;
function createMappingId(): string {
  return `col-${nextMappingId++}`;
}

const DEFAULT_COLUMN_MAPPINGS: ColumnMappingEntry[] = [
  { id: createMappingId(), columnName: "REFDES", category: "fixed", propertyKey: "refdes" },
  { id: createMappingId(), columnName: "VALUE", category: "fixed", propertyKey: "value" },
  { id: createMappingId(), columnName: "FOOTPRINT", category: "fixed", propertyKey: "footprint" },
];

function getParentDir(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const lastSlash = normalized.lastIndexOf("/");
  return lastSlash > 0 ? normalized.slice(0, lastSlash) : "";
}

function getBomItemValue(item: BomItem, mapping: ColumnMappingEntry): string {
  let raw: string;
  if (mapping.category === "fixed") {
    const val = item[mapping.propertyKey as keyof BomItem];
    raw = val != null ? String(val) : "";
  } else {
    raw = item.properties?.[mapping.propertyKey] ?? "";
  }
  return raw !== "" ? raw : "-";
}

function extractAvailablePropertyKeys(items: BomItem[]): string[] {
  const dynamicKeys = new Set<string>();
  for (const item of items) {
    if (item.properties) {
      for (const key of Object.keys(item.properties)) {
        dynamicKeys.add(key);
      }
    }
  }
  return Array.from(dynamicKeys).sort();
}

function SortableRow({ id, children }: { id: string; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    position: "relative" as const,
    zIndex: isDragging ? 1 : undefined,
  };
  return (
    <TableRow ref={setNodeRef} style={style} {...attributes} {...listeners}>
      {children}
    </TableRow>
  );
}

export function CaptureBomView() {
  const { t } = useTranslation("capture-bom");
  const busy = useAppStore((s) => s.busy);
  const pickDirectory = useAppStore((s) => s.pickDirectory);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [loadingBom, setLoadingBom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const defaultOutputDir = useMemo(() => {
    const path = captureBridgeStatus?.selectedDesign ?? "";
    return path ? getParentDir(path) : "";
  }, [captureBridgeStatus?.selectedDesign]);

  const [outputDir, setOutputDir] = useState("");
  const [format, setFormat] = useState<"csv" | "xlsx" | "tsv">("csv");
  const [bomData, setBomData] = useState<BomDataResult | null>(null);
  const [availablePropertyKeys, setAvailablePropertyKeys] = useState<string[]>([]);
  const [columnMappings, setColumnMappings] = useState<ColumnMappingEntry[]>(DEFAULT_COLUMN_MAPPINGS);
  const [separator, setSeparator] = useState(",");

  const isInteractionLocked = busy;
  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);

  const normalizedItems = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items)) {
      return [];
    }
    return bomData.items;
  }, [bomData]);

  const groupedItems = useMemo(() => {
    const groups = new Map<string, BomItem[]>();
    const groupColumns = columnMappings.filter(
      (m) => !(m.category === "fixed" && m.propertyKey === "refdes")
    );
    for (const item of normalizedItems) {
      const key = groupColumns.map((m) => getBomItemValue(item, m)).join("\0");
      const arr = groups.get(key);
      if (arr) {
        arr.push(item);
      } else {
        groups.set(key, [item]);
      }
    }
    const result: BomItem[] = [];
    for (const [, items] of groups) {
      const first = items[0];
      result.push({
        ...first,
        refdes: items.map((i) => i.refdes).join(separator),
        quantity: items.length,
      });
    }
    return result;
  }, [normalizedItems, separator, columnMappings]);

  const handleAddMapping = useCallback(() => {
    setColumnMappings((prev) => [
      ...prev,
      { id: createMappingId(), columnName: "", category: "property", propertyKey: "" },
    ]);
  }, []);

  const handleDeleteMapping = useCallback((id: string) => {
    setColumnMappings((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const handleUpdateMapping = useCallback((id: string, updates: Partial<ColumnMappingEntry>) => {
    setColumnMappings((prev) =>
      prev.map((m) => (m.id === id ? { ...m, ...updates } : m))
    );
  }, []);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setColumnMappings((prev) => {
      const oldIndex = prev.findIndex((m) => m.id === active.id);
      const newIndex = prev.findIndex((m) => m.id === over.id);
      return arrayMove(prev, oldIndex, newIndex);
    });
  }, []);

  const handleLoadBom = useCallback(async () => {
    setLoadingBom(true);
    try {
      const result = await boomflowApi.getCaptureBomData({
        designPath: captureBridgeStatus?.selectedDesign ?? ""
      });
      const normalized: BomDataResult = {
        designName: String(result?.designName || ""),
        totalParts: Number(result?.totalParts || 0),
        items: Array.isArray(result?.items) ? result.items : [],
        message: typeof result?.message === "string" ? result.message : undefined
      };
      setBomData(normalized);
      setAvailablePropertyKeys(extractAvailablePropertyKeys(normalized.items));
      const partCount = normalized.totalParts || normalized.items.length;
      if (partCount > 0) {
        toast.success(
          t("toastBomLoaded", { count: partCount, designName: normalized.designName || "" })
        );
      } else {
        toast.warning(normalized.message || t("toastNoBomItems"));
      }
    } catch (err) {
      toast.error(t("toastLoadBomFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setLoadingBom(false);
    }
  }, [captureBridgeStatus?.selectedDesign, t]);

  const handlePickDirectory = useCallback(async () => {
    const selected = await pickDirectory();
    if (selected) {
      setOutputDir(selected);
    }
  }, [pickDirectory]);

  const handleExportBom = useCallback(async () => {
    let nextOutputDir = String(outputDir || "").trim() || defaultOutputDir;
    if (!nextOutputDir) {
      const selected = await pickDirectory();
      if (!selected) {
        return;
      }
      nextOutputDir = selected;
      setOutputDir(selected);
    }

    setExporting(true);
    try {
      const headers = columnMappings.map((m) => m.columnName || m.propertyKey || "");
      const rows = groupedItems.map((item) =>
        columnMappings.map((m) => getBomItemValue(item, m))
      );

      let content: string;
      const ext = format;
      if (format === "tsv") {
        content = [headers.join("\t"), ...rows.map((r) => r.join("\t"))].join("\n");
      } else {
        const escapeCsv = (v: string) =>
          /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
        content = [
          headers.map(escapeCsv).join(","),
          ...rows.map((r) => r.map(escapeCsv).join(",")),
        ].join("\n");
      }

      const dir = nextOutputDir.replace(/\\/g, "/");
      const rawName = bomData?.designName?.trim() || "BOM";
      const baseName = rawName.split(/[/\\]/).pop() || "BOM";
      const designName = baseName.replace(/\.[^.]+$/, "").replace(/[/\\:*?"<>|]/g, "_");
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const filePath = `${dir}/${designName}_BOM_${date}.${ext}`;
      await invoke("write_text_file", { path: filePath, content });
      toast.success(t("toastExportCommandSent"), { description: filePath });
    } catch (err) {
      toast.error(t("toastExportBomFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setExporting(false);
    }
  }, [format, outputDir, defaultOutputDir, pickDirectory, columnMappings, groupedItems, bomData]);

  return (
    <div className="flex min-h-0 w-full max-w-full flex-1 flex-col gap-4">
      <Card className="flex min-h-0 w-full max-w-full flex-1 flex-col overflow-hidden">
        <CardHeader className="min-w-0 shrink-0">
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription className="break-words">
            {t("description")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex min-h-0 w-full max-w-full flex-1 flex-col gap-4">
          <div className="flex min-w-0 gap-2">
            <Button
              type="button"
              className="min-w-0 flex-1 basis-0 shrink overflow-hidden"
              onClick={() => void handleLoadBom()}
              disabled={isInteractionLocked || loadingBom || !bridgeReady}
            >
              <span className="truncate">{loadingBom ? t("loading") : t("loadBomData")}</span>
            </Button>
            <Button
              type="button"
              className="min-w-0 flex-1 basis-0 shrink overflow-hidden"
              onClick={() => void handleExportBom()}
              disabled={isInteractionLocked || exporting}
            >
              <IconPlaceholder lucide="Download" hugeicons="Download01Icon" remixicon="RiDownloadLine" />
              <span className="truncate">{exporting ? t("exporting") : t("exportBom")}</span>
            </Button>
          </div>

          <FieldGroup className="min-w-0">
            <Field className="min-w-0">
              <FieldLabel>{t("outputDirLabel")}</FieldLabel>
              <div className="flex min-w-0 flex-1 gap-2">
                <Input
                  value={outputDir}
                  onChange={(event) => setOutputDir(event.target.value)}
                  placeholder={defaultOutputDir || t("outputDirPlaceholder")}
                  disabled={isInteractionLocked || exporting}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="shrink-0"
                  onClick={() => void handlePickDirectory()}
                  disabled={isInteractionLocked || exporting}
                >
                  {t("browse")}
                </Button>
              </div>
            </Field>

            <Field className="min-w-0">
              <FieldLabel>{t("formatLabel")}</FieldLabel>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <Select
                  value={format}
                  onValueChange={(value) => setFormat(value as "csv" | "xlsx" | "tsv")}
                  disabled={isInteractionLocked || exporting}
                >
                  <SelectTrigger className="w-[100px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="csv">{t("formatCsv")}</SelectItem>
                      <SelectItem value="xlsx">{t("formatXlsx")}</SelectItem>
                      <SelectItem value="tsv">{t("formatTsv")}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Label className="text-xs text-muted-foreground whitespace-nowrap">{t("separator")}</Label>
                <Input
                  className="w-14 h-8 text-xs"
                  value={separator}
                  onChange={(e) => setSeparator(e.target.value)}
                  disabled={isInteractionLocked}
                />

              </div>
            </Field>
          </FieldGroup>

          {normalizedItems.length > 0 ? (
            <div className="min-w-0 space-y-2">
              <div className={cn("w-full max-w-full overflow-x-auto border [contain:inline-size]", SHADCN_PANEL_RADIUS)}>
                <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[restrictToVerticalAxis]} onDragEnd={handleDragEnd}>
                  <Table className="min-w-[400px]">
                    <TableHeader className="bg-muted">
                      <TableRow>
                        <TableHead className="w-8"></TableHead>
                        <TableHead>{t("mapColColumn")}</TableHead>
                        <TableHead>{t("mapColCategory")}</TableHead>
                        <TableHead>{t("mapColProperty")}</TableHead>
                        <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <SortableContext items={columnMappings.map((m) => m.id)} strategy={verticalListSortingStrategy}>
                      <TableBody>
                        {columnMappings.map((mapping) => (
                          <SortableRow key={mapping.id} id={mapping.id}>
                            <TableCell className="cursor-grab text-muted-foreground">
                              <IconPlaceholder lucide="GripVertical" hugeicons="DragDropIcon" remixicon="RiDraggable" className="size-4" />
                            </TableCell>
                            <TableCell>
                              <Input
                                className="h-7 text-xs"
                                value={mapping.columnName}
                                onChange={(e) => handleUpdateMapping(mapping.id, { columnName: e.target.value })}
                                placeholder={t("columnNamePlaceholder")}
                              />
                            </TableCell>
                            <TableCell>
                              <Select
                                value={mapping.category}
                                onValueChange={(value) => {
                                  const newCat = value as ColumnCategory;
                                  const firstKey = newCat === "fixed"
                                    ? BOM_FIXED_FIELDS[0].key
                                    : (availablePropertyKeys[0] ?? "");
                                  handleUpdateMapping(mapping.id, { category: newCat, propertyKey: firstKey });
                                }}
                              >
                                <SelectTrigger className="h-7 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent position="popper">
                                  <SelectGroup>
                                    <SelectItem value="fixed">{t("categoryFixed")}</SelectItem>
                                    <SelectItem value="property">{t("categoryProperty")}</SelectItem>
                                  </SelectGroup>
                                </SelectContent>
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Select
                                value={mapping.propertyKey}
                                onValueChange={(value) => handleUpdateMapping(mapping.id, { propertyKey: value })}
                              >
                                <SelectTrigger className="h-7 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent position="popper">
                                  <SelectGroup>
                                    {mapping.category === "fixed"
                                      ? BOM_FIXED_FIELDS.map((f) => (
                                        <SelectItem key={f.key} value={f.key}>{f.label}</SelectItem>
                                      ))
                                      : availablePropertyKeys.map((key) => (
                                        <SelectItem key={key} value={key}>{key}</SelectItem>
                                      ))
                                    }
                                  </SelectGroup>
                                </SelectContent>
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                onClick={() => handleDeleteMapping(mapping.id)}
                              >
                                <IconPlaceholder lucide="X" hugeicons="Cancel01Icon" remixicon="RiCloseLine" />
                              </Button>
                            </TableCell>
                          </SortableRow>
                        ))}
                        <TableRow>
                          <TableCell colSpan={5}>
                            <Button
                              variant="outline"
                              className="w-full h-7 text-xs text-muted-foreground hover:text-foreground"
                              onClick={handleAddMapping}
                              disabled={isInteractionLocked}
                            >
                              <IconPlaceholder lucide="Plus" hugeicons="PlusSignIcon" remixicon="RiAddLine" className="size-4" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      </TableBody>
                    </SortableContext>
                  </Table>
                </DndContext>
              </div>
            </div>
          ) : null}

          <div className={cn("flex min-h-[220px] w-full min-w-0 max-w-full flex-1 flex-col overflow-hidden border [contain:inline-size]", SHADCN_PANEL_RADIUS)}>
            <div className="min-h-0 w-full max-w-full flex-1 overflow-auto">
              <table data-slot="table" className="cn-table w-max min-w-full">
              <TableHeader className="sticky top-0 z-10 bg-muted">
                <TableRow>
                  {columnMappings.map((mapping) => (
                    <TableHead key={mapping.id} className="whitespace-nowrap">
                      {mapping.columnName || mapping.propertyKey || "-"}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {groupedItems.length > 0 ? (
                  groupedItems.map((item, index) => (
                    <TableRow key={`${item.refdes || "item"}-${index}`}>
                      {columnMappings.map((mapping) => {
                        const isRefDes = mapping.category === "fixed" && mapping.propertyKey === "refdes";
                        const value = getBomItemValue(item, mapping);
                        return (
                          <TableCell key={mapping.id} className={isRefDes ? "whitespace-normal min-w-[80px]" : "whitespace-nowrap"}>
                            {isRefDes && value !== "-" ? (() => {
                              const allRds = value.split(separator);
                              const MAX_VISIBLE = 10;
                              const visible = allRds.slice(0, MAX_VISIBLE);
                              const remaining = allRds.length - MAX_VISIBLE;
                              const refdesList = (rds: string[]) =>
                                rds.map((rd, i, arr) => (
                                  <span key={i} className="leading-tight">{rd}{i < arr.length - 1 ? separator : ""}</span>
                                ));
                              return (
                                <HoverCard openDelay={200} closeDelay={100}>
                                  <HoverCardTrigger asChild>
                                    <div className="flex flex-col gap-0.5 cursor-default">
                                      {refdesList(visible)}
                                      {remaining > 0 && (
                                        <span className="text-muted-foreground text-xs">+{remaining} more</span>
                                      )}
                                    </div>
                                  </HoverCardTrigger>
                                  <HoverCardContent side="right" align="start" className="w-auto max-h-[400px] overflow-y-auto">
                                    <div className="flex flex-col gap-0.5">
                                      {refdesList(allRds)}
                                    </div>
                                  </HoverCardContent>
                                </HoverCard>
                              );
                            })() : (
                              value
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={Math.max(columnMappings.length, 1)} className="text-center text-muted-foreground py-6">
                      {t("noBomItems")}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
              </table>
            </div>
          </div>

          {bomData?.message && normalizedItems.length > 0 ? (
            <p className="text-sm text-muted-foreground">{bomData.message}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
