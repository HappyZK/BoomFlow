import { useState } from "react";
import { toast } from "sonner";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import type { OtaStatus, ResolvedError } from "@/features/boomskill/types";
import { resolveError } from "@/features/boomskill/utils";

interface UseOtaUpdaterOptions {
  bridgeAvailable: boolean;
  ensureBridgeOrNotify: (label: string) => boolean;
  logError: (error: ResolvedError) => void;
}

export function useOtaUpdater({
  bridgeAvailable,
  ensureBridgeOrNotify,
  logError
}: UseOtaUpdaterOptions) {
  const [otaStatus, setOtaStatus] = useState<OtaStatus | null>(
    bridgeAvailable
      ? null
      : {
          enabled: false,
          phase: "disabled",
          message: "Updater is unavailable in browser preview mode.",
          reason: "browser-preview"
        }
  );
  const [otaBusy, setOtaBusy] = useState(false);

  async function loadOtaStatus(): Promise<OtaStatus> {
    const status = await boomskillApi.getOtaStatus();
    setOtaStatus(status);
    return status;
  }

  async function runOtaAction(
    actionLabel: string,
    action: () => Promise<OtaStatus>,
    successMessage?: string
  ): Promise<void> {
    if (!ensureBridgeOrNotify(actionLabel)) {
      return;
    }
    setOtaBusy(true);
    try {
      const status = await action();
      setOtaStatus(status);
      if (successMessage) {
        toast.success(successMessage, {
          description: status.message || undefined
        });
      }
    } catch (error) {
      const resolved = resolveError(error, "OTA_ACTION_FAILED");
      logError(resolved);
      toast.error(`${actionLabel} failed.`, {
        description: resolved.message
      });
    } finally {
      setOtaBusy(false);
    }
  }

  async function refreshOtaStatus(): Promise<void> {
    await runOtaAction("Refresh OTA status", () => loadOtaStatus());
  }

  async function checkForOtaUpdates(): Promise<void> {
    await runOtaAction("Check OTA updates", () => boomskillApi.checkForOtaUpdates(), "Update check started.");
  }

  async function downloadOtaUpdate(): Promise<void> {
    await runOtaAction("Download OTA update", () => boomskillApi.downloadOtaUpdate(), "Update download started.");
  }

  async function installOtaUpdate(): Promise<void> {
    await runOtaAction("Install OTA update", () => boomskillApi.installOtaUpdate(), "Installing update.");
  }

  async function cancelOtaCountdown(): Promise<void> {
    await runOtaAction("Cancel OTA countdown", () => boomskillApi.cancelOtaCountdown(), "Install countdown cancelled.");
  }

  function subscribeToOtaStatusEvents(): () => void {
    return boomskillApi.onOtaStatus((status) => {
      setOtaStatus(status as OtaStatus);
    });
  }

  return {
    otaStatus,
    otaBusy,
    loadOtaStatus,
    refreshOtaStatus,
    checkForOtaUpdates,
    downloadOtaUpdate,
    installOtaUpdate,
    cancelOtaCountdown,
    subscribeToOtaStatusEvents
  };
}
