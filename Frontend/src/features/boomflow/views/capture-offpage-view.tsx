import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type { CaptureOffpageDirection, CaptureOffpageMode, CaptureOffpageResult } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const DIRECTIONS: {
  key: CaptureOffpageDirection;
  lucide: string;
  hugeicons: string;
  remixicon: string;
}[] = [
  { key: "input", lucide: "ArrowLeftToLine", hugeicons: "ArrowLeft01Icon", remixicon: "RiArrowLeftLine" },
  { key: "output", lucide: "ArrowRightFromLine", hugeicons: "ArrowRight01Icon", remixicon: "RiArrowRightLine" },
  { key: "bidirectional", lucide: "ArrowLeftRight", hugeicons: "ArrowLeftRightIcon", remixicon: "RiArrowLeftRightLine" }
];

export function CaptureOffpageView() {
  const { t } = useTranslation("capture-offpage");
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);

  const [mode, setMode] = useState<CaptureOffpageMode>("offpage");
  const [creating, setCreating] = useState<string | null>(null);

  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;

  const handleCreate = useCallback(
    async (direction: CaptureOffpageDirection) => {
      setCreating(direction);
      try {
        const result: CaptureOffpageResult = await boomflowApi.createCaptureOffpage({ direction, mode });
        if (result.failedCount > 0 && result.placedCount > 0) {
          toast.warning(t("toastPartial", { placed: result.placedCount, failed: result.failedCount }), {
            description: result.failures?.slice(0, 3).map((f) => `${f.netName}: ${f.error}`).join("; ")
          });
        } else if (result.placedCount > 0) {
          toast.success(result.message || t("toastSuccess", { count: result.placedCount }));
        } else if (result.failedCount > 0) {
          toast.error(t("toastFailed"), {
            description: result.failures?.slice(0, 3).map((f) => `${f.netName}: ${f.error}`).join("; ")
          });
        } else {
          toast.info(result.message || t("toastSuccess", { count: 0 }));
        }
      } catch (err) {
        toast.error(t("toastFailed"), {
          description: err instanceof Error ? err.message : undefined
        });
      } finally {
        setCreating(null);
      }
    },
    [mode, t]
  );

  const handleWireNet = useCallback(async () => {
    setCreating("wire-net");
    try {
      const result: CaptureOffpageResult = await boomflowApi.createCaptureOffpage({ direction: "input", mode: "wire-net" });
      if (result.failedCount > 0 && result.placedCount > 0) {
        toast.warning(t("toastPartial", { placed: result.placedCount, failed: result.failedCount }), {
          description: result.failures?.slice(0, 3).map((f) => `${f.netName}: ${f.error}`).join("; ")
        });
      } else if (result.placedCount > 0) {
        toast.success(result.message || t("toastSuccess", { count: result.placedCount }));
      } else if (result.failedCount > 0) {
        toast.error(t("toastFailed"), {
          description: result.failures?.slice(0, 3).map((f) => `${f.netName}: ${f.error}`).join("; ")
        });
      } else {
        toast.info(result.message || t("toastSuccess", { count: 0 }));
      }
    } catch (err) {
      toast.error(t("toastFailed"), {
        description: err instanceof Error ? err.message : undefined
      });
    } finally {
      setCreating(null);
    }
  }, [t]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>{t("bridgeNotConnected")}</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2">
            <Tabs value={mode} onValueChange={(v) => setMode(v === "wire-net" ? "wire-net" : "offpage")}>
              <TabsList  className="w-full">
                <TabsTrigger value="offpage">{t("offpageMode")}</TabsTrigger>
                <TabsTrigger value="wire-net">{t("wireNetMode")}</TabsTrigger>
              </TabsList>
            </Tabs>
            <p className="text-xs text-muted-foreground">
              {mode === "wire-net" ? t("wireNetModeHint") : t("offpageModeHint")}
            </p>
          </div>

          {mode === "wire-net" ? (
            <Button
              type="button"
              variant="outline"
              className="flex h-auto w-full flex-col items-center gap-2 px-4 py-6 text-sm font-medium"
              onClick={() => void handleWireNet()}
              disabled={busy || creating !== null || !bridgeReady}
            >
              <IconPlaceholder lucide="Cable" hugeicons="ElectricWireIcon" remixicon="RiLink" className="size-5" />
              {creating === "wire-net" ? t("creating") : t("wireNetAction")}
            </Button>
          ) : (
            <ButtonGroup className="w-full">
              {DIRECTIONS.map((dir) => (
                <Button
                  key={dir.key}
                  type="button"
                  variant="outline"
                  className="flex h-auto flex-1 flex-col items-center gap-2 px-4 py-6 text-sm font-medium"
                  onClick={() => void handleCreate(dir.key)}
                  disabled={busy || creating !== null || !bridgeReady}
                >
                  <IconPlaceholder lucide={dir.lucide} hugeicons={dir.hugeicons} remixicon={dir.remixicon} className="size-5" />
                  {creating === dir.key ? t("creating") : t(dir.key)}
                </Button>
              ))}
            </ButtonGroup>
          )}

          <p className="text-xs text-muted-foreground">{t("footer")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
