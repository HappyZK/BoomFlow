import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type {
  CaptureOffpageApplyResult,
  CaptureOffpageMode,
  CaptureOffpagePreview,
  CaptureOffpageScope,
  CaptureOffpageSide
} from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

function getScopeDescription(mode: CaptureOffpageMode, scope: CaptureOffpageScope, t: (key: string) => string): string {
  if (mode === "batch") {
    return t("scopeDescriptionBatch");
  }
  if (scope === "page") {
    return t("scopeDescriptionPage");
  }
  return t("scopeDescriptionSelection");
}

function normalizePreviewItems(items: CaptureOffpagePreview["items"] | null | undefined) {
  return Array.isArray(items)
    ? items.map((item) => ({
        netName: String(item?.netName || ""),
        pageName: String(item?.pageName || ""),
        sourceKind: String(item?.sourceKind || ""),
        objectCount: Number(item?.objectCount || 0),
        existingOffpageCount: Number(item?.existingOffpageCount || 0),
        matchingPageCount: Number(item?.matchingPageCount || 0),
        referencePages: Array.isArray(item?.referencePages)
          ? item.referencePages.map((page) => String(page || "")).filter(Boolean)
          : [],
        targetX: Number(item?.targetX || 0),
        targetY: Number(item?.targetY || 0),
        connectorSide: (item?.connectorSide === "left" ? "left" : "right") as CaptureOffpageSide,
        symbolName: String(item?.symbolName || "")
      }))
    : [];
}

function createPreviewItemKey(item: { netName: string; pageName: string }): string {
  return `${item.pageName}::${item.netName}`;
}

function normalizeApplyResult(input: CaptureOffpageApplyResult | null | undefined): CaptureOffpageApplyResult | null {
  if (!input) {
    return null;
  }
  return {
    designName: String(input.designName || ""),
    activePageName: String(input.activePageName || ""),
    mode: input.mode === "smart" ? "smart" : "batch",
    scope: input.scope === "page" ? "page" : "selection",
    placedCount: Number(input.placedCount || 0),
    skippedCount: Number(input.skippedCount || 0),
    failedCount: Number(input.failedCount || 0),
    failures: Array.isArray(input.failures)
      ? input.failures.map((item) => ({
          netName: String(item?.netName || ""),
          pageName: String(item?.pageName || ""),
          error: String(item?.error || "")
        }))
      : [],
    items: normalizePreviewItems(input.items),
    message: typeof input.message === "string" ? input.message : undefined,
    libraryPath: typeof input.libraryPath === "string" ? input.libraryPath : undefined
  };
}

function normalizePreview(input: CaptureOffpagePreview | null | undefined): CaptureOffpagePreview | null {
  if (!input) {
    return null;
  }
  return {
    designName: String(input.designName || ""),
    activePageName: String(input.activePageName || ""),
    mode: input.mode === "smart" ? "smart" : "batch",
    scope: input.scope === "page" ? "page" : "selection",
    totalCandidates: Number(input.totalCandidates || 0),
    totalPlacements: Number(input.totalPlacements || 0),
    skippedCount: Number(input.skippedCount || 0),
    items: normalizePreviewItems(input.items),
    message: typeof input.message === "string" ? input.message : undefined,
    libraryPath: typeof input.libraryPath === "string" ? input.libraryPath : undefined
  };
}

export function CaptureOffpageView() {
  const { t } = useTranslation("capture-offpage");
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [mode, setMode] = useState<CaptureOffpageMode>("batch");
  const [scope, setScope] = useState<CaptureOffpageScope>("selection");
  const [connectorSide, setConnectorSide] = useState<CaptureOffpageSide>("right");
  const [preview, setPreview] = useState<CaptureOffpagePreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [applying, setApplying] = useState(false);
  const [selectedItemKeys, setSelectedItemKeys] = useState<Set<string>>(new Set());

  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;
  const effectiveScope = mode === "batch" ? "selection" : scope;
  const isInteractionLocked = busy;

  const scopeDescription = useMemo(
    () => getScopeDescription(mode, effectiveScope, t),
    [effectiveScope, mode, t]
  );
  const previewItemKeys = useMemo(
    () => (preview ? preview.items.map((item) => createPreviewItemKey(item)) : []),
    [preview]
  );
  const selectedPlacementCount = useMemo(
    () => previewItemKeys.filter((itemKey) => selectedItemKeys.has(itemKey)).length,
    [previewItemKeys, selectedItemKeys]
  );
  const allSelected = previewItemKeys.length > 0 && selectedPlacementCount === previewItemKeys.length;
  const partiallySelected = selectedPlacementCount > 0 && selectedPlacementCount < previewItemKeys.length;

  const handlePreview = useCallback(async () => {
    setLoadingPreview(true);
    try {
      const result = await boomflowApi.previewCaptureOffpage({
        mode,
        scope: effectiveScope,
        connectorSide
      });
      const normalized = normalizePreview(result);
      setPreview(normalized);
      setSelectedItemKeys(
        new Set(normalized ? normalized.items.map((item) => createPreviewItemKey(item)) : [])
      );
      if (!normalized) {
        toast.error(t("toastEmptyPreview"));
        return;
      }
      if (normalized.totalPlacements === 0) {
        toast.info(normalized.message || t("toastNoOffpageNeeded"));
        return;
      }
      toast.success(
        normalized.message ||
          t("toastPreviewReady", { count: normalized.totalPlacements })
      );
    } catch (err) {
      setPreview(null);
      setSelectedItemKeys(new Set());
      toast.error(t("toastPreviewFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setLoadingPreview(false);
    }
  }, [connectorSide, effectiveScope, mode]);

  const handleApply = useCallback(async () => {
    if (!preview) {
      return;
    }

    const selectedItems = preview.items
      .filter((item) => selectedItemKeys.has(createPreviewItemKey(item)))
      .map((item) => ({
        netName: item.netName,
        pageName: item.pageName
      }));

    if (!selectedItems.length) {
      toast.error(t("toastSelectAtLeastOne"));
      return;
    }

    setApplying(true);
    try {
      const result = await boomflowApi.applyCaptureOffpage({
        mode: preview.mode,
        scope: preview.scope,
        connectorSide: preview.items[0]?.connectorSide ?? connectorSide,
        selectedItems
      });
      const normalized = normalizeApplyResult(result);
      if (!normalized) {
        toast.error(t("toastEmptyApplyResult"));
        return;
      }
      setPreview((current) => {
        if (!current) {
          return current;
        }
        const failedKeys = new Set(
          normalized.failures.map((item) => createPreviewItemKey({ netName: item.netName, pageName: item.pageName }))
        );
        const nextItems = current.items.filter((item) => {
          const itemKey = createPreviewItemKey(item);
          if (!selectedItemKeys.has(itemKey)) {
            return true;
          }
          return failedKeys.has(itemKey);
        });
        return {
          ...current,
          items: nextItems,
          totalPlacements: nextItems.length
        };
      });
      setSelectedItemKeys((currentKeys) => {
        const nextKeys = new Set(currentKeys);
        const failedKeys = new Set(
          normalized.failures.map((item) => createPreviewItemKey({ netName: item.netName, pageName: item.pageName }))
        );
        for (const selectedItem of selectedItems) {
          const itemKey = createPreviewItemKey(selectedItem);
          if (!failedKeys.has(itemKey)) {
            nextKeys.delete(itemKey);
          }
        }
        return nextKeys;
      });
      if (normalized.failedCount > 0) {
        const failureMessage = normalized.failures
          .slice(0, 5)
          .map((item) => `${item.netName || t("unnamed")}: ${item.error}`)
          .join("; ");
        toast.error(t("toastPlacementsFailed", { count: normalized.failedCount }), { description: failureMessage });
      }
      toast.success(
        normalized.message ||
          t("toastPlacementComplete", {
            placed: normalized.placedCount,
            skipped: normalized.skippedCount,
            failed: normalized.failedCount
          })
      );
    } catch (err) {
      toast.error(t("toastAddOffpageFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setApplying(false);
    }
  }, [connectorSide, preview, selectedItemKeys]);

  const handleToggleItem = useCallback((itemKey: string, checked: boolean) => {
    setSelectedItemKeys((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(itemKey);
      } else {
        next.delete(itemKey);
      }
      return next;
    });
  }, []);

  const handleToggleAll = useCallback((checked: boolean) => {
    setSelectedItemKeys(checked ? new Set(previewItemKeys) : new Set());
  }, [previewItemKeys]);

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

          <div className="space-y-3 rounded-lg border p-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium">{t("mode")}</Label>
              <Tabs value={mode} onValueChange={(value) => setMode(value === "smart" ? "smart" : "batch")}>
                <TabsList variant="line" className="w-full">
                  <TabsTrigger value="batch">{t("batchGenerate")}</TabsTrigger>
                  <TabsTrigger value="smart">{t("smartFill")}</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("scope")}</Label>
                <Select
                  value={effectiveScope}
                  onValueChange={(value) => setScope(value === "page" ? "page" : "selection")}
                  disabled={mode === "batch"}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t("chooseScope")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="selection">{t("selection")}</SelectItem>
                      <SelectItem value="page">{t("activePage")}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("connectorSide")}</Label>
                <Select
                  value={connectorSide}
                  onValueChange={(value) => setConnectorSide(value === "left" ? "left" : "right")}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t("chooseSide")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="right">{t("right")}</SelectItem>
                      <SelectItem value="left">{t("left")}</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <p className="text-sm text-muted-foreground">{scopeDescription}</p>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={() => void handlePreview()}
                disabled={isInteractionLocked || loadingPreview || !bridgeReady}
              >
                <IconPlaceholder lucide="ScanSearch" hugeicons="Search01Icon" remixicon="RiSearchLine" />
                {loadingPreview ? t("previewing") : t("preview")}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => void handleApply()}
                disabled={
                  isInteractionLocked ||
                  applying ||
                  !bridgeReady ||
                  !preview ||
                  preview.totalPlacements === 0 ||
                  selectedPlacementCount === 0
                }
              >
                <IconPlaceholder lucide="WandSparkles" hugeicons="MagicWand01Icon" remixicon="RiMagicLine" />
                {applying ? t("applying") : t("apply")}
              </Button>

              {preview ? (
                <>
                  <Badge variant="secondary">
                    {t("placementCount", { count: preview.totalPlacements })}
                  </Badge>
                  <Badge variant="outline">
                    {t("skippedCount", { count: preview.skippedCount })}
                  </Badge>
                  <Badge variant="outline">
                    {t("selectedCount", { count: selectedPlacementCount })}
                  </Badge>
                </>
              ) : null}
            </div>
          </div>

          {preview ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 text-sm text-muted-foreground">
                {preview.designName ? <span>{t("designLabel", { name: preview.designName })}</span> : null}
                {preview.activePageName ? <span>{t("pageLabel", { name: preview.activePageName })}</span> : null}
                {preview.libraryPath ? <span>{t("libraryLabel", { path: preview.libraryPath })}</span> : null}
              </div>

              {preview.items.length ? (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="offpage-select-all"
                      checked={allSelected ? true : partiallySelected ? "indeterminate" : false}
                      onCheckedChange={(checked) => handleToggleAll(checked === true)}
                      disabled={isInteractionLocked || applying}
                    />
                    <label htmlFor="offpage-select-all" className="cursor-pointer font-medium">
                      {t("selectAllPreviewed")}
                    </label>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleToggleAll(true)}
                    disabled={isInteractionLocked || applying || allSelected}
                  >
                    {t("all")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleToggleAll(false)}
                    disabled={isInteractionLocked || applying || selectedPlacementCount === 0}
                  >
                    {t("clear")}
                  </Button>
                </div>
              ) : null}

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted/40">
                    <tr>
                      <th className="px-3 py-2">{t("colPick")}</th>
                      <th className="px-3 py-2">{t("colNet")}</th>
                      <th className="px-3 py-2">{t("colSource")}</th>
                      <th className="px-3 py-2">{t("colReferencePages")}</th>
                      <th className="px-3 py-2">{t("colPlacement")}</th>
                      <th className="px-3 py-2">{t("colSymbol")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.items.length ? (
                      preview.items.map((item, index) => {
                        const itemKey = createPreviewItemKey(item);
                        const checked = selectedItemKeys.has(itemKey);
                        return (
                        <tr key={`${item.pageName}-${item.netName}-${index}`} className={checked ? "border-t bg-muted/10" : "border-t"}>
                          <td className="px-3 py-2">
                            <Checkbox
                              id={`offpage-item-${index}`}
                              checked={checked}
                              onCheckedChange={(value) => handleToggleItem(itemKey, value === true)}
                              disabled={isInteractionLocked || applying}
                            />
                          </td>
                          <td className="px-3 py-2 font-mono">{item.netName || "-"}</td>
                          <td className="px-3 py-2">
                            <div>{item.sourceKind || "-"}</div>
                            <div className="text-xs text-muted-foreground">
                              {t("objectsOnPage", { count: item.objectCount, page: item.pageName || t("activePageLower") })}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            {item.referencePages.length ? item.referencePages.join(", ") : "-"}
                          </td>
                          <td className="px-3 py-2 font-mono">
                            {item.connectorSide}@({item.targetX.toFixed(2)}, {item.targetY.toFixed(2)})
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono">{item.symbolName || "-"}</div>
                            <div className="text-xs text-muted-foreground">
                              {t("matchedAndExisting", { matched: item.matchingPageCount, existing: item.existingOffpageCount })}
                            </div>
                          </td>
                        </tr>
                      )})
                    ) : (
                      <tr>
                        <td className="px-3 py-6 text-muted-foreground" colSpan={6}>
                          {t("noPlacementsNeeded")}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
