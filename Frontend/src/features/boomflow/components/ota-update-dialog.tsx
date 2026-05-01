import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import type { ResourceUpdateStatus } from "@/features/boomflow/types";

interface OtaUpdateDialogProps {
  status: ResourceUpdateStatus | null;
  onApplyUpdate: () => void;
}

function formatBytes(bytes: number | undefined): string {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const fixed = size >= 100 || unitIndex === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(fixed)} ${units[unitIndex]}`;
}

export function OtaUpdateDialog({ status, onApplyUpdate }: OtaUpdateDialogProps) {
  const { t } = useTranslation("ota");
  const [dismissed, setDismissed] = useState(false);

  function handleDismiss() {
    setDismissed(true);
  }

  function handleApply() {
    onApplyUpdate();
  }

  if (!status || !status.enabled) return null;

  const phase = status.phase;
  const isDownloading = phase === "downloading";
  const isDownloaded = phase === "downloaded";
  const isAvailable = phase === "available";
  const open = (isAvailable || isDownloading || isDownloaded) && (!dismissed || isDownloaded);
  const showProgress = isDownloading || isDownloaded;
  const progressPercent = isDownloaded ? 100 : Number(status.downloadPercent || 0);

  if (!isAvailable && !isDownloading && !isDownloaded) return null;

  const versionLabel = status.availableVersion || status.pendingVersion || "";

  return (
    <AlertDialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) handleDismiss(); }}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isDownloaded
              ? t("updateReady")
              : isDownloading
                ? t("downloadingUpdate")
                : t("newVersionFound")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isDownloaded
              ? t("updateReadyDesc", { version: versionLabel })
              : isDownloading
                ? t("downloadingUpdateDesc", { version: versionLabel })
                : t("newVersionFoundDesc", { version: versionLabel })}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {showProgress && (
          <div className="space-y-2">
            <Progress value={progressPercent} />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{progressPercent.toFixed(1)}%</span>
              <span>
                {formatBytes(status.transferredBytes)} / {formatBytes(status.totalBytes)}
              </span>
            </div>
          </div>
        )}

        <AlertDialogFooter>
          {!isDownloaded && (
            <AlertDialogCancel onClick={handleDismiss}>
              {t("continueInBackground")}
            </AlertDialogCancel>
          )}
          {isDownloaded && (
            <>
              <AlertDialogCancel onClick={handleDismiss}>
                {t("installLater")}
              </AlertDialogCancel>
              <AlertDialogAction onClick={handleApply}>
                {t("install")}
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
