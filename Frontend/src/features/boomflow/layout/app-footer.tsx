import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import {
  BRIDGE_STATUS_REFRESH_FAST_MS,
  BRIDGE_STATUS_REFRESH_IDLE_MS,
  BRIDGE_STATUS_REFRESH_MS
} from "@/features/boomflow/constants";
import type { BridgeStatus, CaptureBridgeStatus, StatusDotState } from "@/features/boomflow/types";

function resolveRefreshIntervalMs(
  bridgeStatus: BridgeStatus | null,
  captureBridgeStatus: CaptureBridgeStatus | null
): number {
  if (!bridgeStatus || !captureBridgeStatus) {
    return BRIDGE_STATUS_REFRESH_FAST_MS;
  }

  const allegroRunning = Boolean(bridgeStatus.allegroRunning);
  const captureRunning = Boolean(captureBridgeStatus.captureRunning);
  const allegroBridgeReady = Boolean(bridgeStatus.bridgeReady);
  const captureBridgeReady = Boolean(captureBridgeStatus.bridgeReady);

  if ((allegroRunning && !allegroBridgeReady) || (captureRunning && !captureBridgeReady)) {
    return BRIDGE_STATUS_REFRESH_FAST_MS;
  }

  if (!allegroRunning && !captureRunning) {
    return BRIDGE_STATUS_REFRESH_IDLE_MS;
  }

  return BRIDGE_STATUS_REFRESH_MS;
}
import { useAppStore } from "@/features/boomflow/store";

interface StatusIconProps {
  status: StatusDotState;
}

function resolveStatus(source: unknown, value: boolean | undefined): StatusDotState {
  if (!source) {
    return "unknown";
  }
  if (typeof value !== "boolean") {
    return "unknown";
  }
  return value ? "online" : "offline";
}

function getStatusColorClass(status: StatusDotState): string {
  if (status === "online") {
    return "text-emerald-500";
  }
  if (status === "offline") {
    return "text-rose-500";
  }
  return "text-muted-foreground";
}

function StatusIcon({ status }: StatusIconProps) {
  const className = `size-3 ${getStatusColorClass(status)}`;

  if (status === "online") {
    return (
      <IconPlaceholder
        className={className}
        lucide="CheckCircle2"
        hugeicons="CheckmarkCircle01Icon"
        remixicon="RiCheckboxCircleLine"
      />
    );
  }
  if (status === "offline") {
    return (
      <IconPlaceholder
        className={className}
        lucide="AlertCircle"
        hugeicons="AlertCircleIcon"
        remixicon="RiAlertLine"
      />
    );
  }
  return (
    <IconPlaceholder
      className={className}
      lucide="Circle"
      hugeicons="CircleIcon"
      remixicon="RiCheckboxBlankCircleLine"
    />
  );
}

export function AppFooter() {
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const bridgeStatus = useAppStore((s) => s.bridgeStatus);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);
  const refreshIntervalMs = resolveRefreshIntervalMs(bridgeStatus, captureBridgeStatus);

  useEffect(() => {
    if (!bridgeAvailable) {
      return;
    }

    let intervalId: number | null = null;
    const refresh = () => {
      void useAppStore.getState().refreshBridgeStatus({ silent: true });
    };
    const handleFocus = () => {
      refresh();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refresh();
      }
    };

    const rafId = window.requestAnimationFrame(() => {
      refresh();
      intervalId = window.setInterval(() => {
        refresh();
      }, refreshIntervalMs);
    });
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [bridgeAvailable, refreshIntervalMs]);

  const allegroConnectionState = resolveStatus(bridgeStatus, bridgeStatus?.bridgeReady);
  const allegroRunningState = resolveStatus(bridgeStatus, bridgeStatus?.allegroRunning);
  const captureConnectionState = resolveStatus(
    captureBridgeStatus,
    captureBridgeStatus?.bridgeReady
  );
  const captureRunningState = resolveStatus(
    captureBridgeStatus,
    captureBridgeStatus?.captureRunning
  );

  return (
    <footer className="flex h-10 shrink-0 select-none items-center border-t px-4">
      <div className="mx-auto flex w-full items-center gap-2">
        <Badge variant="outline" className="text-[10px]">
          Capture:
          <StatusIcon status={captureRunningState} />
          <span>| Bridge:</span>
          <StatusIcon status={captureConnectionState} />
        </Badge>
        <Badge variant="outline" className="text-[10px]">
          Allegro:
          <StatusIcon status={allegroRunningState} />
          <span>| Bridge:</span>
          <StatusIcon status={allegroConnectionState} />
        </Badge>
      </div>
    </footer>
  );
}
