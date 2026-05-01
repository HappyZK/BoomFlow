import { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type { BomDataResult } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export function CaptureBomView() {
  const { t } = useTranslation("capture-bom");
  const busy = useAppStore((s) => s.busy);
  const pickDirectory = useAppStore((s) => s.pickDirectory);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [loadingBom, setLoadingBom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [format, setFormat] = useState<"csv" | "xlsx" | "tsv">("csv");
  const [bomData, setBomData] = useState<BomDataResult | null>(null);

  const isInteractionLocked = busy;
  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);

  const normalizedItems = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items)) {
      return [];
    }
    return bomData.items;
  }, [bomData]);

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
    let nextOutputDir = String(outputDir || "").trim();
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
      await boomflowApi.exportCaptureBom({
        outputDir: nextOutputDir,
        format
      });
      toast.success(t("toastExportCommandSent"), { description: nextOutputDir });
    } catch (err) {
      toast.error(t("toastExportBomFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setExporting(false);
    }
  }, [format, outputDir, pickDirectory]);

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

          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder={t("outputDirPlaceholder")}
              disabled={isInteractionLocked || exporting}
            />
            <Input
              value={format}
              onChange={(event) => {
                const next = String(event.target.value || "").trim().toLowerCase();
                if (next === "csv" || next === "xlsx" || next === "tsv") {
                  setFormat(next);
                }
              }}
              placeholder={t("formatPlaceholder")}
              disabled={isInteractionLocked || exporting}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void handlePickDirectory()}
              disabled={isInteractionLocked || exporting}
            >
              {t("browse")}
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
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

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-3 py-2">{t("colRefDes")}</th>
                  <th className="px-3 py-2">{t("colValue")}</th>
                  <th className="px-3 py-2">{t("colFootprint")}</th>
                  <th className="px-3 py-2">{t("colPage")}</th>
                </tr>
              </thead>
              <tbody>
                {normalizedItems.length ? (
                  normalizedItems.map((item, index) => (
                    <tr key={`${item.refdes || "item"}-${index}`} className="border-t">
                      <td className="px-3 py-2">{item.refdes || "-"}</td>
                      <td className="px-3 py-2">{item.value || "-"}</td>
                      <td className="px-3 py-2">{item.footprint || "-"}</td>
                      <td className="px-3 py-2">{item.schematicPage || "-"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="px-3 py-6 text-muted-foreground" colSpan={4}>
                      {t("noBomItems")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {bomData?.message && normalizedItems.length > 0 ? (
            <p className="text-sm text-muted-foreground">{bomData.message}</p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
