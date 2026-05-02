import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { invoke } from "@tauri-apps/api/core";
import type { BomItem, BomDataResult, ColumnMappingEntry, ColumnCategory } from "@/features/boomflow/types";
import { BOM_FIXED_FIELDS } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
  const prefix = mapping.prefix ?? "";
  const suffix = mapping.suffix ?? "";
  return raw || prefix || suffix ? `${prefix}${raw}${suffix}` : "-";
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

  const availablePropertyKeys = useMemo(() => {
    const dynamicKeys = new Set<string>();
    for (const item of normalizedItems) {
      if (item.properties) {
        for (const key of Object.keys(item.properties)) {
          dynamicKeys.add(key);
        }
      }
    }
    return Array.from(dynamicKeys).sort();
  }, [normalizedItems]);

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

  const handleLoadBom = useCallback(async () => {
    setLoadingBom(true);
    try {
      const result = await boomflowApi.getCaptureBomData({});
      const normalized: BomDataResult = {
        designName: String(result?.designName || ""),
        totalParts: Number(result?.totalParts || 0),
        items: Array.isArray(result?.items) ? result.items : [],
        message: typeof result?.message === "string" ? result.message : undefined
      };
      setBomData(normalized);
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
  }, []);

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
      const filePath = `${dir}/bom_export.${ext}`;
      await invoke("write_text_file", { path: filePath, content });
      toast.success(t("toastExportCommandSent"), { description: filePath });
    } catch (err) {
      toast.error(t("toastExportBomFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setExporting(false);
    }
  }, [format, outputDir, defaultOutputDir, pickDirectory, columnMappings, groupedItems]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>
            {t("description")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void handleLoadBom()}
              disabled={isInteractionLocked || loadingBom || !bridgeReady}
            >
              {loadingBom ? t("loading") : t("loadBomData")}
            </Button>
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto_auto]">
            <Input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder={defaultOutputDir || t("outputDirPlaceholder")}
              disabled={isInteractionLocked || exporting}
            />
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
            <div className="flex items-center gap-1">
              <Label className="text-xs text-muted-foreground whitespace-nowrap">{t("separator")}</Label>
              <Input
                className="w-14 h-8 text-xs"
                value={separator}
                onChange={(e) => setSeparator(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handlePickDirectory()}
              disabled={isInteractionLocked || exporting}
            >
              {t("browse")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleExportBom()}
              disabled={isInteractionLocked || exporting}
            >
              <IconPlaceholder lucide="Download" hugeicons="Download01Icon" remixicon="RiDownloadLine" />
              {exporting ? t("exporting") : t("exportBom")}
            </Button>
          </div>

          {normalizedItems.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">{t("columnMapping")}</Label>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleAddMapping}
                  disabled={isInteractionLocked}
                >
                  <IconPlaceholder lucide="Plus" hugeicons="PlusSignIcon" remixicon="RiAddLine" />
                </Button>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t("mapColColumn")}</TableHead>
                      <TableHead>{t("mapColCategory")}</TableHead>
                      <TableHead>{t("mapColProperty")}</TableHead>
                      <TableHead>{t("mapColPrefix")}</TableHead>
                      <TableHead>{t("mapColSuffix")}</TableHead>
                      <TableHead className="w-10"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {columnMappings.map((mapping) => (
                      <TableRow key={mapping.id}>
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
                            <SelectTrigger className="h-7 text-xs w-[110px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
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
                            <SelectTrigger className="h-7 text-xs w-[160px]">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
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
                          <Input
                            className="h-7 text-xs w-20"
                            value={mapping.prefix ?? ""}
                            onChange={(e) => handleUpdateMapping(mapping.id, { prefix: e.target.value })}
                            placeholder={t("prefixPlaceholder")}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            className="h-7 text-xs w-20"
                            value={mapping.suffix ?? ""}
                            onChange={(e) => handleUpdateMapping(mapping.id, { suffix: e.target.value })}
                            placeholder={t("suffixPlaceholder")}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                            onClick={() => handleDeleteMapping(mapping.id)}
                          >
                            <IconPlaceholder lucide="X" hugeicons="Cancel01Icon" remixicon="RiCloseLine" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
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
                      {columnMappings.map((mapping) => (
                        <TableCell key={mapping.id} className="whitespace-nowrap">
                          {getBomItemValue(item, mapping)}
                        </TableCell>
                      ))}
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
            </Table>
          </div>

          {bomData?.message && normalizedItems.length > 0 ? (
            <p className="text-sm text-muted-foreground">{bomData.message}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
