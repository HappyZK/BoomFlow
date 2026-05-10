import { create } from "zustand";

import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useAppStore } from "@/features/boomflow/store";
import type { ResourceUpdateStatus, ResolvedError } from "@/features/boomflow/types";
import { resolveError } from "@/features/boomflow/utils";

interface ResourceUpdateState {
  resourceUpdateStatus: ResourceUpdateStatus | null;
  resourceUpdateBusy: boolean;
  setResourceUpdateStatus: (status: ResourceUpdateStatus | null) => void;
  loadResourceUpdateStatus: () => Promise<void>;
  checkForResourceUpdates: () => Promise<void>;
  downloadResourceUpdate: () => Promise<void>;
  applyResourceUpdate: () => Promise<void>;
}

function logResourceUpdateError(error: ResolvedError): void {
  const { appendLog } = useAppStore.getState();
  appendLog(`[error][${error.code}] ${error.message}`);
  if (error.detail) appendLog(`[error-detail] ${error.detail}`);
}

async function runResourceUpdateAction(
  set: (state: Partial<ResourceUpdateState>) => void,
  fallbackCode: string,
  action: () => Promise<ResourceUpdateStatus>
): Promise<void> {
  const { bridgeAvailable } = useAppStore.getState();
  if (!bridgeAvailable) {
    return;
  }

  set({ resourceUpdateBusy: true });
  try {
    const status = await action();
    set({ resourceUpdateStatus: status });
  } catch (error) {
    logResourceUpdateError(resolveError(error, fallbackCode));
  } finally {
    set({ resourceUpdateBusy: false });
  }
}

export const useResourceUpdateStore = create<ResourceUpdateState>((set) => ({
  resourceUpdateStatus: null,
  resourceUpdateBusy: false,

  setResourceUpdateStatus: (status) => set({ resourceUpdateStatus: status }),

  loadResourceUpdateStatus: async () => {
    const { bridgeAvailable } = useAppStore.getState();
    if (!bridgeAvailable) {
      return;
    }
    try {
      const status = await boomflowApi.getResourceUpdateStatus();
      set({ resourceUpdateStatus: status });
    } catch (error) {
      logResourceUpdateError(resolveError(error, "RESOURCE_UPDATE_STATUS_ERROR"));
    }
  },

  checkForResourceUpdates: async () => {
    await runResourceUpdateAction(
      set,
      "RESOURCE_UPDATE_CHECK_ERROR",
      () => boomflowApi.checkForResourceUpdates()
    );
  },

  downloadResourceUpdate: async () => {
    await runResourceUpdateAction(
      set,
      "RESOURCE_UPDATE_DOWNLOAD_ERROR",
      () => boomflowApi.downloadResourceUpdate()
    );
  },

  applyResourceUpdate: async () => {
    await runResourceUpdateAction(
      set,
      "RESOURCE_UPDATE_APPLY_ERROR",
      () => boomflowApi.applyResourceUpdate()
    );
  }
}));
