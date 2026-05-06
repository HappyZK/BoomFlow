import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import type { CaptureOffpageDirection, CaptureOffpageMode, CaptureOffpageResult } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const DIRECTIONS: {
  key: CaptureOffpageDirection;
  lucide: string;
  hugeicons: string;
  remixicon: string;
  colorClass: string;
}[] = [
  {
    key: "input",
    lucide: "ArrowLeftToLine",
    hugeicons: "ArrowLeft01Icon",
    remixicon: "RiArrowLeftLine",
    colorClass: "border-pink-400 bg-pink-50 text-pink-700 hover:bg-pink-100 dark:bg-pink-950 dark:text-pink-300 dark:hover:bg-pink-900"
  },
  {
    key: "output",
    lucide: "ArrowRightFromLine",
    hugeicons: "ArrowRight01Icon",
    remixicon: "RiArrowRightLine",
    colorClass: "border-green-400 bg-green-50 text-green-700 hover:bg-green-100 dark:bg-green-950 dark:text-green-300 dark:hover:bg-green-900"
  },
  {
    key: "bidirectional",
    lucide: "ArrowLeftRight",
    hugeicons: "ArrowLeftRightIcon",
    remixicon: "RiArrowLeftRightLine",
    colorClass: "border-blue-400 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-900"
  }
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
              className="flex h-auto w-full flex-col items-center gap-2 rounded-lg border-blue-400 bg-blue-50 px-4 py-6 text-sm font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-900"
              onClick={() => void handleWireNet()}
              disabled={busy || creating !== null || !bridgeReady}
            >
              <IconPlaceholder lucide="Cable" hugeicons="CableIcon" remixicon="RiLink" className="size-5" />
              {creating === "wire-net" ? t("creating") : t("wireNetAction")}
              <span className="text-xs font-normal opacity-70">{t("wireNetActionHint")}</span>
            </Button>
          ) : (
            <div className="grid grid-cols-3 gap-3">
              {DIRECTIONS.map((dir) => (
                <Button
                  key={dir.key}
                  type="button"
                  variant="outline"
                  className={`flex h-auto flex-col items-center gap-2 rounded-lg px-4 py-6 text-sm font-medium ${dir.colorClass}`}
                  onClick={() => void handleCreate(dir.key)}
                  disabled={busy || creating !== null || !bridgeReady}
                >
                  <IconPlaceholder lucide={dir.lucide} hugeicons={dir.hugeicons} remixicon={dir.remixicon} className="size-5" />
                  {creating === dir.key ? t("creating") : t(dir.key)}
                  <span className="text-xs font-normal opacity-70">{t(`${dir.key}Hint`)}</span>
                </Button>
              ))}
            </div>
          )}

          <p className="text-xs text-muted-foreground">{t("footer")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
