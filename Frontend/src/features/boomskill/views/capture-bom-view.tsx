import { useCallback, useEffect, useMemo, useState } from "react";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import type { BomDataResult } from "@/features/boomskill/types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface CaptureBomViewProps {
  busy: boolean;
  pickDirectory: () => Promise<string | null>;
}

export function CaptureBomView({ busy, pickDirectory }: CaptureBomViewProps) {
  const [statusText, setStatusText] = useState("Not checked");
  const [captureRunning, setCaptureRunning] = useState(false);
  const [bridgeReady, setBridgeReady] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [loadingBom, setLoadingBom] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [outputDir, setOutputDir] = useState("");
  const [format, setFormat] = useState<"csv" | "xlsx" | "tsv">("csv");
  const [bomData, setBomData] = useState<BomDataResult | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Capture BOM uses its own bridge status (bridgeReady), not the Allegro bridgeAvailable flag.
  const isInteractionLocked = busy;

  const normalizedItems = useMemo(() => {
    if (!bomData || !Array.isArray(bomData.items)) {
      return [];
    }
    return bomData.items;
  }, [bomData]);

  const refreshStatus = useCallback(async () => {
    setLoadingStatus(true);
    setError("");
    try {
      const status = await boomskillApi.getCaptureBridgeStatus();
      const ready = Boolean(status?.bridgeReady);
      const running = Boolean(status?.captureRunning);
      const mode = String(status?.mode || "unknown");
      setBridgeReady(ready);
      setCaptureRunning(running);
      setStatusText(`Bridge ${ready ? "online" : "offline"}, mode=${mode}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to query bridge status.";
      setError(message);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handlePing = useCallback(async () => {
    setError("");
    setSuccess("");
    try {
      const result = await boomskillApi.capturePing();
      setSuccess(`Ping success: ${String(result?.result ?? "pong")}`);
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ping failed.");
    }
  }, [refreshStatus]);

  const handleLoadBom = useCallback(async () => {
    setLoadingBom(true);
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
      setSuccess(
        `BOM loaded: ${normalized.totalParts || normalized.items.length} parts${normalized.designName ? ` (${normalized.designName})` : ""}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load BOM failed.");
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
    setError("");
    setSuccess("");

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
      await boomskillApi.exportCaptureBom({
        outputDir: nextOutputDir,
        format
      });
      setSuccess(`Export command sent. Output directory: ${nextOutputDir}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export BOM failed.");
    } finally {
      setExporting(false);
    }
  }, [format, outputDir, pickDirectory]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Capture BOM</CardTitle>
          <CardDescription>
            MVP path validation for OrCAD Capture bridge (ping, load BOM, export).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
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

          <div className="rounded-lg border p-3">
            <div className="text-sm">
              <div>
                Capture process: <span className={captureRunning ? "font-medium" : "text-muted-foreground"}>{captureRunning ? "Running" : "Not Running"}</span>
              </div>
              <div>
                Bridge: <span className={bridgeReady ? "font-medium" : "text-muted-foreground"}>{bridgeReady ? "Online" : "Offline"}</span>
              </div>
              <div className="text-muted-foreground">{statusText}</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void refreshStatus()}
                disabled={isInteractionLocked || loadingStatus}
              >
                <IconPlaceholder lucide="RefreshCw" hugeicons="RefreshIcon" remixicon="RiRefreshLine" />
                Refresh Status
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handlePing()}
                disabled={isInteractionLocked || loadingStatus}
              >
                <IconPlaceholder lucide="Wifi" hugeicons="Wifi01Icon" remixicon="RiWifiLine" />
                Ping Bridge
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => void handleLoadBom()}
              disabled={isInteractionLocked || loadingBom || !bridgeReady}
            >
              {loadingBom ? "Loading..." : "Load BOM Data"}
            </Button>
          </div>

          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <Input
              value={outputDir}
              onChange={(event) => setOutputDir(event.target.value)}
              placeholder="Output directory (optional for MVP)"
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
              placeholder="csv | xlsx | tsv"
              disabled={isInteractionLocked || exporting}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => void handlePickDirectory()}
              disabled={isInteractionLocked || exporting}
            >
              Browse
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleExportBom()}
              disabled={isInteractionLocked || exporting || !bridgeReady}
            >
              <IconPlaceholder lucide="Download" hugeicons="Download01Icon" remixicon="RiDownloadLine" />
              {exporting ? "Exporting..." : "Export BOM"}
            </Button>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40">
                <tr>
                  <th className="px-3 py-2">RefDes</th>
                  <th className="px-3 py-2">Value</th>
                  <th className="px-3 py-2">Footprint</th>
                  <th className="px-3 py-2">Page</th>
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
                      No BOM items loaded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {bomData?.message ? <p className="text-sm text-muted-foreground">{bomData.message}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}
