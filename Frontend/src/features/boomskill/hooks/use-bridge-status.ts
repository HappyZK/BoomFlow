import { useCallback, useRef, useState } from "react";

import { boomskillApi } from "@/features/boomskill/api/boomskill-api";
import { BRIDGE_STATUS_REFRESH_MS } from "@/features/boomskill/constants";
import type { BridgeStatus, CaptureBridgeStatus, ResolvedError } from "@/features/boomskill/types";
import { resolveError } from "@/features/boomskill/utils";

interface UseBridgeStatusOptions {
  bridgeAvailable: boolean;
  logError: (error: ResolvedError) => void;
}

export function useBridgeStatus({ bridgeAvailable, logError }: UseBridgeStatusOptions) {
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(
    bridgeAvailable
      ? null
      : { bridgeReady: false, allegroRunning: false, mode: "Web Preview" }
  );
  const [captureBridgeStatus, setCaptureBridgeStatus] = useState<CaptureBridgeStatus | null>(
    bridgeAvailable
      ? null
      : { bridgeReady: false, captureRunning: false, mode: "Web Preview" }
  );
  const timerRef = useRef<number | null>(null);

  const refreshBridgeStatus = useCallback(
    async ({ silent = true }: { silent?: boolean } = {}): Promise<void> => {
      if (!bridgeAvailable) {
        setBridgeStatus({ bridgeReady: false, allegroRunning: false, mode: "Web Preview" });
        setCaptureBridgeStatus({ bridgeReady: false, captureRunning: false, mode: "Web Preview" });
        return;
      }

      const [allegroResult, captureResult] = await Promise.allSettled([
        boomskillApi.getBridgeStatus(),
        boomskillApi.getCaptureBridgeStatus()
      ]);

      if (allegroResult.status === "fulfilled") {
        setBridgeStatus(allegroResult.value || null);
      } else if (!silent) {
        logError(resolveError(allegroResult.reason, "BRIDGE_STATUS_ERROR"));
      }

      if (captureResult.status === "fulfilled") {
        setCaptureBridgeStatus(captureResult.value || null);
      } else if (!silent) {
        logError(resolveError(captureResult.reason, "CAPTURE_BRIDGE_STATUS_ERROR"));
      }
    },
    [bridgeAvailable, logError]
  );

  function startPolling(): void {
    if (!bridgeAvailable) return;
    timerRef.current = window.setInterval(() => {
      void refreshBridgeStatus({ silent: true });
    }, BRIDGE_STATUS_REFRESH_MS);
  }

  function stopPolling(): void {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  return {
    bridgeStatus,
    captureBridgeStatus,
    refreshBridgeStatus,
    startPolling,
    stopPolling
  };
}
