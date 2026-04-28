import { useCallback, useMemo, useState } from "react";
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

    // For each prefix, sort by original number and assign new refdes
    for (const [prefix, prefixItems] of byPrefix) {
      // Sort by original numeric part
      prefixItems.sort((a, b) => extractRefdesNumber(a.refdes) - extractRefdesNumber(b.refdes));

      const count = prefixItems.length;
      const seqDigits = count > 99 ? 3 : 2;

      for (let i = 0; i < prefixItems.length; i++) {
        const item = prefixItems[i];
        const seq = String(i + 1).padStart(seqDigits, "0");
        const newRefdes = `${prefix}${pageNumber}${seq}`;

        result.push({
          refdes: item.refdes,
          newRefdes,
          value: item.value || "",
          schematicPage: pageName,
          pageIndex: pageNumber
        });
      }
    }
  }

  return result;
}

export function CaptureReannotateView() {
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
      const result = await boomflowApi.getCaptureBomData({});
      const normalized: BomDataResult = {
        designName: String(result?.designName || ""),
        totalParts: Number(result?.totalParts || 0),
        items: Array.isArray(result?.items) ? result.items : [],
        message: typeof result?.message === "string" ? result.message : undefined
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
        toast.warning("No components found in the schematic.");
      }
    } catch (err) {
      toast.error("Failed to load schematic data.", {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const handleApply = useCallback(async () => {
    if (!preview.length) return;

    const itemsToApply = preview
      .filter((item) => item.refdes !== item.newRefdes && selectedPages.has(item.schematicPage))
      .map((item) => ({ refdes: item.refdes, newRefdes: item.newRefdes }));

    if (!itemsToApply.length) {
      toast.info("No changes needed — all reference designators already match.");
      return;
    }

    setApplying(true);
    try {
      const result = await boomflowApi.captureReannotate({ items: itemsToApply });
      const successCount = result?.successCount ?? 0;
      const failedCount = result?.failedCount ?? 0;

      if (failedCount > 0) {
        const failureDetails = (result?.failures || [])
          .slice(0, 5)
          .map((f) => `${f.refdes}: ${f.error}`)
          .join("; ");
        toast.error(`${failedCount} failed.`, { description: failureDetails });
      }

      if (successCount > 0) {
        toast.success(`Reannotation applied: ${successCount} updated${failedCount ? `, ${failedCount} failed` : ""}.`);
      }
    } catch (err) {
      toast.error("Reannotation failed.", {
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
          <CardTitle>Capture Reannotate</CardTitle>
          <CardDescription>
            Re-annotate reference designators by schematic page. Rule: Prefix + PageNumber + Sequence (e.g. C101, C102, ... C901, C902).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>
                Capture bridge is not connected. Load the bridge script in OrCAD Capture first.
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
              {loading ? "Loading..." : "Load Schematic Data"}
            </Button>

            {preview.length > 0 ? (
              <Button
                type="button"
                onClick={() => void handleApply()}
                disabled={isInteractionLocked || applying || !bridgeReady || changedCount === 0}
              >
                <IconPlaceholder lucide="Check" hugeicons="Tick01Icon" remixicon="RiCheckLine" />
                {applying ? "Applying..." : "Apply Reannotation"}
              </Button>
            ) : null}

            {preview.length > 0 ? (
              <Badge variant="secondary">
                {changedCount} change{changedCount !== 1 ? "s" : ""}
              </Badge>
            ) : null}
          </div>

          {groupedByPage.length > 0 ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium">Page Configuration</span>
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
                  {selectedPages.size === pageList.length ? "Deselect All" : "Select All"}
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
                      <AccordionTrigger className="py-3 hover:no-underline">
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
                            <div className="flex flex-direction items-center gap-2">
                              {pageChangedCount > 0 ? (
                                <div>
                                  <Badge variant="secondary" className="text-[10px]">
                                    {pageChangedCount} change{pageChangedCount !== 1 ? "s" : ""}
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
                              <TableHead className="whitespace-nowrap">Old</TableHead>
                              <TableHead className="whitespace-nowrap">New</TableHead>
                              <TableHead>Value</TableHead>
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
              <p className="text-sm text-muted-foreground">No annotatable components found.</p>
            ) : null
          )}

        </CardContent>
      </Card>
    </div>
  );
}

