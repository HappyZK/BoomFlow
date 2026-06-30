import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type { BomDataResult, BomItem, ReannotateItem } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

/** Extract the letter prefix from a refdes, e.g. "C12" 鈫?"C", "U3A" 鈫?"U" */
function extractRefdesPrefix(refdes: string): string {
  const match = refdes.match(/^([A-Za-z]+)/);
  return match ? match[1].toUpperCase() : "";
}

/** Extract the numeric part from a refdes, e.g. "C12" 鈫?12, "U3A" 鈫?3 */
function extractRefdesNumber(refdes: string): number {
  const match = refdes.match(/^[A-Za-z]+(\d+)/);
  return match ? Number(match[1]) : 0;
}

function getRefdesBase(refdes: string): string {
  const match = refdes.trim().match(/^([A-Za-z_]+\d+)([A-Za-z])?$/);
  return match ? match[1].toUpperCase() : refdes.trim().toUpperCase();
}

function buildApplyItems(preview: ReannotateItem[], selectedPages: Set<string>) {
  const items = new Map<string, { refdes: string; newRefdes: string; schematicPage: string; objectKey?: string }>();
  for (const item of preview) {
    if (item.refdes === item.newRefdes || !selectedPages.has(item.schematicPage)) continue;
    const base = getRefdesBase(item.refdes);
    const key = `${item.schematicPage}\u0000${base}`;
    if (!items.has(key)) {
      items.set(key, {
        refdes: base,
        newRefdes: item.newRefdes,
        schematicPage: item.schematicPage,
        objectKey: item.objectKey
      });
    }
  }
  return Array.from(items.values());
}

/**
 * Build a reannotation preview from BOM data.
 *
 * Rule: prefix + pageIndex + two-digit sequence (01-99).
 * If a page has more than 99 parts with the same prefix, expand to 3-digit sequence.
 */
function getPageOrder(items: BomItem[]): string[] {
  const pageOrder: string[] = [];
  const pageSet = new Set<string>();
  for (const item of items) {
    const page = item.schematicPage || "Unknown";
    if (!pageSet.has(page)) {
      pageSet.add(page);
      pageOrder.push(page);
    }
  }
  return pageOrder;
}

function isRootSchematicName(pageName: string, allPages: string[]): boolean {
  return allPages.some((p) => p !== pageName && p.startsWith(pageName + "/"));
}

function getActualPages(items: BomItem[]): string[] {
  const allPages = getPageOrder(items);
  return allPages.filter((p) => !isRootSchematicName(p, allPages));
}

function extractPageNumberFromName(pageName: string): number | null {
  const slashIdx = pageName.lastIndexOf("/");
  const segment = slashIdx >= 0 ? pageName.slice(slashIdx + 1) : pageName;
  const match = segment.match(/(\d+)/);
  return match ? Number(match[1]) : null;
}

function getSchematicRoot(pages: string[]): string {
  if (!pages.length) return "";
  const first = pages[0];
  const slashIdx = first.indexOf("/");
  if (slashIdx < 0) return "";
  const prefix = first.slice(0, slashIdx);
  if (pages.every((p) => p.startsWith(prefix + "/"))) return prefix;
  return "";
}

function getShortPageName(pageName: string, root: string): string {
  if (root && pageName.startsWith(root + "/")) {
    const shortName = pageName.slice(root.length + 1);
    return shortName.endsWith("/" + root) ? shortName.slice(0, -(root.length + 1)) : shortName;
  }
  const slashIdx = pageName.lastIndexOf("/");
  if (slashIdx >= 0) return pageName.slice(slashIdx + 1);
  return pageName;
}

function buildReannotatePreview(
  bomData: BomDataResult,
  pageNumberMap: Record<string, number>
): ReannotateItem[] {
  const items = bomData.items;
  if (!items.length) return [];

  const pageOrder = getPageOrder(items);
  const actualPages = pageOrder.filter((p) => !isRootSchematicName(p, pageOrder));

  const byPage = new Map<string, BomItem[]>();
  for (const item of items) {
    const page = item.schematicPage || "Unknown";
    if (isRootSchematicName(page, pageOrder)) continue;
    const list = byPage.get(page) || [];
    list.push(item);
    byPage.set(page, list);
  }

  const result: ReannotateItem[] = [];

  for (let pageIdx = 0; pageIdx < actualPages.length; pageIdx++) {
    const pageName = actualPages[pageIdx];
    const pageNumber = pageNumberMap[pageName] ?? (pageIdx + 1);
    const pageItems = byPage.get(pageName) || [];

    // Group by prefix within this page
    const byPrefix = new Map<string, BomItem[]>();
    for (const item of pageItems) {
      const prefix = extractRefdesPrefix(item.refdes);
      if (!prefix) continue; // skip items without valid refdes prefix
      const list = byPrefix.get(prefix) || [];
      list.push(item);
      byPrefix.set(prefix, list);
    }

    // For each prefix, sort by original base number and assign one new base
    // refdes per physical part. Multi-unit suffixes such as U1A/U1B or CON0C
    // are matched on the Tcl side, but the new value sent to Capture must stay
    // as the base (for example CON300), otherwise Capture may append the unit
    // suffix twice or renumber sibling units inconsistently.
    for (const [prefix, prefixItems] of byPrefix) {
      const byBase = new Map<string, BomItem[]>();
      for (const item of prefixItems) {
        const base = getRefdesBase(item.refdes);
        const list = byBase.get(base) || [];
        list.push(item);
        byBase.set(base, list);
      }

      const baseGroups = Array.from(byBase.entries()).sort(
        ([a], [b]) => extractRefdesNumber(a) - extractRefdesNumber(b) || a.localeCompare(b)
      );
      const seqDigits = baseGroups.length > 99 ? 3 : 2;

      for (let i = 0; i < baseGroups.length; i++) {
        const [, baseItems] = baseGroups[i];
        const seq = String(i).padStart(seqDigits, "0");
        const newRefdes = `${prefix}${pageNumber}${seq}`;

        for (const item of baseItems) {
          result.push({
            refdes: item.refdes,
            newRefdes,
            value: item.value || "",
            schematicPage: pageName,
            pageIndex: pageNumber,
            objectKey: item.objectKey
          });
        }
      }
    }
  }

  return result;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function chunkItems<T>(items: T[], chunkSize: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
}

export function CaptureReannotateView() {
  const { t } = useTranslation("capture-reannotate");
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [bomData, setBomData] = useState<BomDataResult | null>(null);
  const [pageNumberMap, setPageNumberMap] = useState<Record<string, number>>({});
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());

  const isInteractionLocked = busy;
  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;

  const pageList = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items) || !bomData.items.length) return [];
    return getActualPages(bomData.items);
  }, [bomData]);

  const schematicRoot = useMemo(() => getSchematicRoot(pageList), [pageList]);

  const preview = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items) || !bomData.items.length) return [];
    return buildReannotatePreview(bomData, pageNumberMap);
  }, [bomData, pageNumberMap]);

  // Group preview items by page for display
  const groupedByPage = useMemo(() => {
    const groups: { pageIndex: number; pageName: string; items: ReannotateItem[] }[] = [];
    const map = new Map<number, { pageName: string; items: ReannotateItem[] }>();

    for (const item of preview) {
      let group = map.get(item.pageIndex);
      if (!group) {
        group = { pageName: item.schematicPage, items: [] };
        map.set(item.pageIndex, group);
      }
      group.items.push(item);
    }

    for (const [pageIndex, group] of map) {
      groups.push({ pageIndex, pageName: group.pageName, items: group.items });
    }

    groups.sort((a, b) => a.pageIndex - b.pageIndex);
    return groups;
  }, [preview]);

  const changedCount = useMemo(
    () => preview.filter((item) => item.refdes !== item.newRefdes && selectedPages.has(item.schematicPage)).length,
    [preview, selectedPages]
  );

  const handleLoad = useCallback(async () => {
    setLoading(true);
    try {
      const designPath = captureBridgeStatus?.selectedDesign ?? "";
      // Load the BOM through a Capture-side cursor. Offset pagination still made
      // OrCAD rescan earlier pages on every chunk; the cursor advances by page and
      // page-local part index so each request only touches the next slice.
      const CHUNK_SIZE = 50;
      const MAX_CHUNKS = 1000;
      const allItems: BomItem[] = [];
      let designName = "";
      let lastMessage: string | undefined;
      let pageIndex = 0;
      let partIndex = 0;
      for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
        const result = await boomflowApi.getCaptureBomData({
          designPath,
          paginationMode: "cursor",
          useActiveDesign: true,
          lightweight: true,
          pageIndex,
          partIndex,
          limit: CHUNK_SIZE
        });
        if (result?.designName) designName = String(result.designName);
        if (typeof result?.message === "string") lastMessage = result.message;
        const chunkItems = Array.isArray(result?.items) ? (result.items as BomItem[]) : [];
        allItems.push(...chunkItems);

        if (!result?.hasMore) break;
        const nextPageIndex = Number(result?.nextPageIndex);
        const nextPartIndex = Number(result?.nextPartIndex);
        if (!Number.isFinite(nextPageIndex) || !Number.isFinite(nextPartIndex)) break;
        if (nextPageIndex < pageIndex || (nextPageIndex === pageIndex && nextPartIndex <= partIndex)) break;
        pageIndex = nextPageIndex;
        partIndex = nextPartIndex;
        await delay(75);
      }

      const normalized: BomDataResult = {
        designName,
        totalParts: allItems.length,
        items: allItems,
        message: lastMessage
      };
      setBomData(normalized);
      setSelectedPages(new Set());
      if (normalized.items.length) {
        const pages = getActualPages(normalized.items);
        const defaultMap: Record<string, number> = {};
        let fallbackSeq = 1;
        for (const page of pages) {
          const extracted = extractPageNumberFromName(page);
          if (extracted !== null) {
            defaultMap[page] = extracted;
          } else {
            defaultMap[page] = fallbackSeq++;
          }
        }
        setPageNumberMap(defaultMap);
      } else {
        setPageNumberMap({});
        toast.warning(t("toastNoComponents"));
      }
    } catch (err) {
      toast.error(t("toastLoadFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setLoading(false);
    }
  }, [captureBridgeStatus?.selectedDesign, t]);

  const handleApply = useCallback(async () => {
    if (!preview.length) return;

    const itemsToApply = buildApplyItems(preview, selectedPages);

    if (!itemsToApply.length) {
      toast.info(t("toastNoChangesNeeded"));
      return;
    }

    setApplying(true);
    try {
      let successCount = 0;
      let failedCount = 0;
      const failures: { refdes: string; error: string }[] = [];

      for (const batch of chunkItems(itemsToApply, 10)) {
        const result = await boomflowApi.captureReannotate({ items: batch });
        successCount += result?.successCount ?? 0;
        failedCount += result?.failedCount ?? 0;
        failures.push(...(result?.failures || []));
        await delay(100);
      }

      if (failedCount > 0) {
        const failureDetails = failures
          .slice(0, 5)
          .map((f) => `${f.refdes}: ${f.error}`)
          .join("; ");
        toast.error(t("toastFailedCount", { count: failedCount }), { description: failureDetails });
      }

      if (successCount > 0) {
        toast.success(t("toastReannotationApplied", { updated: successCount, failed: failedCount }));
      }
    } catch (err) {
      toast.error(t("toastReannotationFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setApplying(false);
    }
  }, [preview, selectedPages]);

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
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>
                {t("bridgeNotConnected")}
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => void handleLoad()}
              disabled={isInteractionLocked || loading || !bridgeReady}
            >
              <IconPlaceholder lucide="RefreshCw" hugeicons="Refresh01Icon" remixicon="RiRefreshLine" />
              {loading ? t("loading") : t("loadSchematicData")}
            </Button>

            {preview.length > 0 ? (
              <Button
                type="button"
                onClick={() => void handleApply()}
                disabled={isInteractionLocked || applying || !bridgeReady || changedCount === 0}
              >
                <IconPlaceholder lucide="Check" hugeicons="Tick01Icon" remixicon="RiCheckLine" />
                {applying ? t("applying") : t("applyReannotation")}
              </Button>
            ) : null}

            {preview.length > 0 ? (
              <Badge variant="secondary">
                {t("changeCount", { count: changedCount })}
              </Badge>
            ) : null}
          </div>

          {groupedByPage.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => {
                    if (selectedPages.size === pageList.length) {
                      setSelectedPages(new Set());
                    } else {
                      setSelectedPages(new Set(pageList));
                    }
                  }}
                  disabled={isInteractionLocked}
                >
                  {selectedPages.size === pageList.length ? t("deselectAll") : t("selectAll")}
                </Button>
                {schematicRoot ? (
                  <span className="text-xs text-muted-foreground truncate min-w-0">{schematicRoot}</span>
                ) : null}
              </div>

              <Accordion type="multiple" className="w-full">
                {groupedByPage.map((group) => {
                  const isSelected = selectedPages.has(group.pageName);
                  const pageChangedCount = group.items.filter((item) => item.refdes !== item.newRefdes).length;
                  return (
                    <AccordionItem key={group.pageIndex} value={String(group.pageIndex)}>
                      <AccordionTrigger className="py-3 hover:no-underline items-center">
                        <div className="flex flex-1 flex-col gap-1.5 min-w-0 text-left">
                          <div className="flex items-center gap-2 justify-between">
                            <div className="flex flex-direction items-center gap-2">
                              <div
                                className="shrink-0"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Checkbox
                                  checked={isSelected}
                                  onCheckedChange={(checked) => {
                                    setSelectedPages((prev) => {
                                      const next = new Set(prev);
                                      if (checked) {
                                        next.add(group.pageName);
                                      } else {
                                        next.delete(group.pageName);
                                      }
                                      return next;
                                    });
                                  }}
                                  disabled={isInteractionLocked}
                                />
                              </div>
                              <span className="text-sm">
                                {getShortPageName(group.pageName, schematicRoot)}
                              </span>
                            </div>
                            <div className="flex flex-direction items-center gap-2 px-2">
                              {pageChangedCount > 0 ? (
                                <div>
                                  <Badge variant="secondary" className="text-[10px]">
                                    {t("changeCount", { count: pageChangedCount })}
                                  </Badge>
                                </div>
                              ) : null}
                              <Input
                                type="number"
                                min={0}
                                className="w-14 shrink-0 text-center text-xs"
                                value={pageNumberMap[group.pageName] ?? group.pageIndex}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (!Number.isFinite(val) || val < 0) return;
                                  setPageNumberMap((prev) => ({ ...prev, [group.pageName]: val }));
                                }}
                                disabled={isInteractionLocked}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </div>
                          </div>
                        </div>
                      </AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="whitespace-nowrap">{t("colOld")}</TableHead>
                              <TableHead className="whitespace-nowrap">{t("colNew")}</TableHead>
                              <TableHead>{t("colValue")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {group.items.map((item, iIdx) => {
                              const changed = item.refdes !== item.newRefdes;
                              return (
                                <TableRow
                                  key={`${group.pageIndex}-${item.refdes}-${iIdx}`}
                                  className={!changed ? "text-muted-foreground" : ""}
                                >
                                  <TableCell className="font-mono whitespace-nowrap">{item.refdes}</TableCell>
                                  <TableCell className="font-mono whitespace-nowrap">
                                    {changed ? (
                                      <span className="font-semibold text-foreground">{item.newRefdes}</span>
                                    ) : (
                                      item.newRefdes
                                    )}
                                  </TableCell>
                                  <TableCell className="max-w-[200px] truncate">{item.value || "-"}</TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                  );
                })}
              </Accordion>
            </div>
          ) : (
            bomData ? (
              <p className="text-sm text-muted-foreground">{t("noAnnotatableComponents")}</p>
            ) : null
          )}

        </CardContent>
      </Card>
    </div>
  );
}

