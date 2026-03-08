import { useState } from "react";
import { toast } from "sonner";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import type { ResourceUpdateStatus, ResolvedError } from "@/features/boomskill/types";
import { resolveError } from "@/features/boomskill/utils";

interface UseResourceUpdaterOptions {
  bridgeAvailable: boolean;
  ensureBridgeOrNotify: (label: string) => boolean;
  logError: (error: ResolvedError) => void;
}

export function useResourceUpdater({
  bridgeAvailable,
  ensureBridgeOrNotify,
  logError
}: UseResourceUpdaterOptions) {
  const [resourceUpdateStatus, setResourceUpdateStatus] = useState<ResourceUpdateStatus | null>(
    bridgeAvailable
      ? null
      : {
          enabled: false,
          phase: "disabled",
          message: "Resource updater is unavailable in browser preview mode.",
          reason: "browser-preview"
        }
  );
  const [resourceUpdateBusy, setResourceUpdateBusy] = useState(false);

  async function loadResourceUpdateStatus(): Promise<ResourceUpdateStatus> {
    const status = await boomskillApi.getResourceUpdateStatus();
    setResourceUpdateStatus(status);
    return status;
  }

  async function runResourceUpdateAction(
    actionLabel: string,
    action: () => Promise<ResourceUpdateStatus>,
    successMessage?: string
  ): Promise<void> {
    if (!ensureBridgeOrNotify(actionLabel)) {
      return;
    }
    setResourceUpdateBusy(true);
    try {
      const status = await action();
      setResourceUpdateStatus(status);
      if (status.phase === "error") {
        const resolved: ResolvedError = {
          code: "RESOURCE_UPDATE_ACTION_FAILED",
          message: status.lastError || status.message || `${actionLabel} failed.`,
          detail: status.message || ""
        };
        logError(resolved);
        toast.error(`${actionLabel} failed.`, {
          description: resolved.message
        });
        return;
      }
      if (successMessage) {
        toast.success(successMessage, {
          description: status.message || undefined
        });
      }
    } catch (error) {
      const resolved = resolveError(error, "RESOURCE_UPDATE_ACTION_FAILED");
      logError(resolved);
      toast.error(`${actionLabel} failed.`, {
        description: resolved.message
      });
    } finally {
      setResourceUpdateBusy(false);
    }
  }

  async function refreshResourceUpdateStatus(): Promise<void> {
    await runResourceUpdateAction("Refresh resource update status", () => loadResourceUpdateStatus());
  }

  async function checkForResourceUpdates(): Promise<void> {
    await runResourceUpdateAction(
      "Check resource updates",
      () => boomskillApi.checkForResourceUpdates(),
      "Resource update check started."
    );
  }

  async function downloadResourceUpdate(): Promise<void> {
    await runResourceUpdateAction(
      "Download resource update",
      () => boomskillApi.downloadResourceUpdate(),
      "Resource update download started."
    );
  }

  async function applyResourceUpdate(): Promise<void> {
    await runResourceUpdateAction(
      "Apply resource update",
      () => boomskillApi.applyResourceUpdate(),
      "Applying resource update."
    );
  }

  function subscribeToResourceUpdateStatusEvents(): () => void {
    return boomskillApi.onResourceUpdateStatus((status) => {
      setResourceUpdateStatus(status as ResourceUpdateStatus);
    });
  }

  return {
    resourceUpdateStatus,
    resourceUpdateBusy,
    loadResourceUpdateStatus,
    refreshResourceUpdateStatus,
    checkForResourceUpdates,
    downloadResourceUpdate,
    applyResourceUpdate,
    subscribeToResourceUpdateStatusEvents
  };
}
