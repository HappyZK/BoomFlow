import { useCallback, useEffect, useMemo, useState } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import type { BomDataResult, BomItem, ReannotateItem } from "@/features/boomskill/types";
import { useAppStore } from "@/features/boomskill/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

/** Extract the letter prefix from a refdes, e.g. "C12" → "C", "U3A" → "U" */
function extractRefdesPrefix(refdes: string): string {
  const match = refdes.match(/^([A-Za-z]+)/);
  return match ? match[1].toUpperCase() : "";
}

/** Extract the numeric part from a refdes, e.g. "C12" → 12, "U3A" → 3 */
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
function buildReannotatePreview(
  bomData: BomDataResult
): ReannotateItem[] {
  const items = bomData.items;
  if (!items.length) return [];

  // Determine unique page names in order of first appearance
  const pageOrder: string[] = [];
  const pageSet = new Set<string>();
  for (const item of items) {
    const page = item.schematicPage || "Unknown";
    if (!pageSet.has(page)) {
      pageSet.add(page);
      pageOrder.push(page);
    }
  }

  // Group items by page
  const byPage = new Map<string, BomItem[]>();
  for (const item of items) {
    const page = item.schematicPage || "Unknown";
    const list = byPage.get(page) || [];
    list.push(item);
    byPage.set(page, list);
  }

  const result: ReannotateItem[] = [];

  for (let pageIdx = 0; pageIdx < pageOrder.length; pageIdx++) {
    const pageName = pageOrder[pageIdx];
    const pageNumber = pageIdx + 1; // 1-based page index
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

  const [bridgeReady, setBridgeReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [bomData, setBomData] = useState<BomDataResult | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isInteractionLocked = busy;

  // Check bridge status on mount
  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const status = await boomskillApi.getCaptureBridgeStatus();
        if (!cancelled) setBridgeReady(Boolean(status?.bridgeReady));
      } catch {
        if (!cancelled) setBridgeReady(false);
      }
    };
    void check();
    return () => { cancelled = true; };
  }, []);

  // Compute preview from BOM data
  const preview = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items) || !bomData.items.length) return [];
    return buildReannotatePreview(bomData);
  }, [bomData]);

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
    () => preview.filter((item) => item.refdes !== item.newRefdes).length,
    [preview]
  );

  const handleLoad = useCallback(async () => {
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const result = await boomskillApi.getCaptureBomData({});
      const normalized: BomDataResult = {
        designName: String(result?.designName || ""),
        totalParts: Number(result?.totalParts || 0),
        items: Array.isArray(result?.items) ? result.items : [],
        message: typeof result?.message === "string" ? result.message : undefined
      };
      setBomData(normalized);
      if (!normalized.items.length) {
        setError("No components found in the schematic.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load schematic data.");
    } finally {
      setLoading(false);
    }
  }, []);

  const handleApply = useCallback(async () => {
    if (!preview.length) return;

    const itemsToApply = preview
      .filter((item) => item.refdes !== item.newRefdes)
      .map((item) => ({ refdes: item.refdes, newRefdes: item.newRefdes }));

    if (!itemsToApply.length) {
      setSuccess("No changes needed — all reference designators already match.");
      return;
    }

    setApplying(true);
    setError("");
    setSuccess("");
    try {
      const result = await boomskillApi.captureReannotate({ items: itemsToApply });
      const successCount = result?.successCount ?? 0;
      const failedCount = result?.failedCount ?? 0;

      if (failedCount > 0) {
        const failureDetails = (result?.failures || [])
          .slice(0, 5)
          .map((f) => `${f.refdes}: ${f.error}`)
          .join("; ");
        setError(`${failedCount} failed. ${failureDetails}`);
      }

      if (successCount > 0) {
        setSuccess(`Reannotation applied: ${successCount} updated${failedCount ? `, ${failedCount} failed` : ""}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reannotation failed.");
    } finally {
      setApplying(false);
    }
  }, [preview]);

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
          {!bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>
                Capture bridge is not connected. Load the bridge script in OrCAD Capture first.
              </AlertDescription>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {success ? (
            <Alert>
              <AlertDescription>{success}</AlertDescription>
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
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted/40">
                  <tr>
                    <th className="px-3 py-2">Page</th>
                    <th className="px-3 py-2">Old RefDes</th>
                    <th className="px-3 py-2">New RefDes</th>
                    <th className="px-3 py-2">Value</th>
                  </tr>
                </thead>
                <tbody>
                  {groupedByPage.map((group, gIdx) => (
                    <>
                      {gIdx > 0 ? (
                        <tr key={`sep-${group.pageIndex}`}>
                          <td colSpan={4} className="p-0">
                            <Separator />
                          </td>
                        </tr>
                      ) : null}
                      <tr key={`hdr-${group.pageIndex}`} className="bg-muted/20">
                        <td colSpan={4} className="px-3 py-1.5 text-xs font-medium text-muted-foreground">
                          Page {group.pageIndex}: {group.pageName}
                        </td>
                      </tr>
                      {group.items.map((item, iIdx) => {
                        const changed = item.refdes !== item.newRefdes;
                        return (
                          <tr
                            key={`${group.pageIndex}-${item.refdes}-${iIdx}`}
                            className={changed ? "border-t" : "border-t text-muted-foreground"}
                          >
                            <td className="px-3 py-1.5" />
                            <td className="px-3 py-1.5 font-mono">{item.refdes}</td>
                            <td className="px-3 py-1.5 font-mono">
                              {changed ? (
                                <span className="font-semibold text-foreground">{item.newRefdes}</span>
                              ) : (
                                item.newRefdes
                              )}
                            </td>
                            <td className="px-3 py-1.5">{item.value || "-"}</td>
                          </tr>
                        );
                      })}
                    </>
                  ))}
                </tbody>
              </table>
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
