import { useEffect, useState } from "react";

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
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!status) return;

    const phase = status.phase;
    const shouldOpen =
      phase === "available" ||
      phase === "downloading" ||
      phase === "downloaded";

    if (shouldOpen && !dismissed) {
      setOpen(true);
    }

    if (phase === "downloaded") {
      setDismissed(false);
    }
  }, [status, dismissed]);

  function handleDismiss() {
    setOpen(false);
    setDismissed(true);
  }

  function handleApply() {
    setOpen(false);
    onApplyUpdate();
  }

  if (!status || !status.enabled) return null;

  const phase = status.phase;
  const isDownloading = phase === "downloading";
  const isDownloaded = phase === "downloaded";
  const isAvailable = phase === "available";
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
              ? "更新已就绪"
              : isDownloading
                ? "正在下载更新"
                : "发现新版本"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isDownloaded
              ? `BoomFlow Desktop ${versionLabel} 已下载完成，点击安装后将自动重启应用以完成更新。`
              : isDownloading
                ? `正在下载 BoomFlow Desktop ${versionLabel}，请稍候...`
                : `发现新版本 BoomFlow Desktop ${versionLabel}，即将开始下载。`}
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
              后台继续
            </AlertDialogCancel>
          )}
          {isDownloaded && (
            <>
              <AlertDialogCancel onClick={handleDismiss}>
                稍后安装
              </AlertDialogCancel>
              <AlertDialogAction onClick={handleApply}>
                安装
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
