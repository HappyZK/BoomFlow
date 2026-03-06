import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import type { OtaStatus } from "@/features/boomskill/types";

interface OtaOverlayProps {
  otaStatus: OtaStatus | null;
  otaBusy: boolean;
  installOtaUpdate: () => Promise<void>;
  cancelOtaCountdown: () => Promise<void>;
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

function shouldShowOverlay(status: OtaStatus | null): boolean {
  if (!status || !status.enabled) return false;
  return (
    status.phase === "downloading" ||
    status.phase === "downloaded" ||
    status.phase === "installing"
  );
}

function resolveTitle(status: OtaStatus): string {
  switch (status.phase) {
    case "downloading":
      return "Downloading Update";
    case "downloaded":
      return status.restartCountdownSeconds && status.restartCountdownSeconds > 0
        ? "Update Ready — Restarting Soon"
        : "Update Ready";
    case "installing":
      return "Installing Update";
    default:
      return "Update";
  }
}

function resolveDescription(status: OtaStatus): string {
  const version = status.downloadedVersion || status.availableVersion || "";
  switch (status.phase) {
    case "downloading": {
      const pct = Number(status.downloadPercent || 0).toFixed(1);
      return `Downloading ${version ? `v${version}` : "update"}... ${pct}%  ·  ${formatBytes(status.transferredBytes)} / ${formatBytes(status.totalBytes)}`;
    }
    case "downloaded": {
      if (status.restartCountdownSeconds && status.restartCountdownSeconds > 0) {
        return `v${version} is ready. BoomSkill will restart in ${status.restartCountdownSeconds}s to finish installation.`;
      }
      return `v${version} is downloaded and ready to install.`;
    }
    case "installing":
      return `Installing v${version}... BoomSkill will restart shortly.`;
    default:
      return status.message || "";
  }
}

export function OtaOverlay({
  otaStatus,
  otaBusy,
  installOtaUpdate,
  cancelOtaCountdown
}: OtaOverlayProps) {
  const visible = shouldShowOverlay(otaStatus);
  if (!visible || !otaStatus) return null;

  const title = resolveTitle(otaStatus);
  const description = resolveDescription(otaStatus);
  const isDownloading = otaStatus.phase === "downloading";
  const isDownloaded = otaStatus.phase === "downloaded";
  const isInstalling = otaStatus.phase === "installing";
  const hasCountdown = isDownloaded && (otaStatus.restartCountdownSeconds ?? 0) > 0;

  return (
    <Dialog open modal={false}>
      <DialogContent
        showCloseButton={false}
        onInteractOutside={(e) => e.preventDefault()}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {isDownloading ? (
          <Progress value={otaStatus.downloadPercent ?? 0} className="h-2" />
        ) : null}

        {isInstalling ? (
          <div className="flex items-center gap-3">
            <div className="border-primary h-4 w-4 animate-spin rounded-full border-2 border-t-transparent" />
            <span className="text-muted-foreground text-sm">Finalizing...</span>
          </div>
        ) : null}

        {(isDownloaded && !isInstalling) ? (
          <DialogFooter>
            {hasCountdown ? (
              <Button
                variant="outline"
                onClick={() => void cancelOtaCountdown()}
                disabled={otaBusy}
              >
                Cancel
              </Button>
            ) : null}
            <Button
              onClick={() => void installOtaUpdate()}
              disabled={otaBusy || !otaStatus.canInstall}
            >
              Install Now
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
