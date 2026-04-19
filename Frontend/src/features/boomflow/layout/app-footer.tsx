import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  BRIDGE_STATUS_REFRESH_FAST_MS,
  BRIDGE_STATUS_REFRESH_IDLE_MS,
  BRIDGE_STATUS_REFRESH_MS
} from "@/features/boomflow/constants";
import type {
  AllegroBridgeSession,
  BridgeStatus,
  CaptureBridgeStatus,
  StatusDotState
} from "@/features/boomflow/types";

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
  const setAllegroBridgeTargetPort = useAppStore((s) => s.setAllegroBridgeTargetPort);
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
  const allegroSessions = Array.isArray(bridgeStatus?.sessions)
    ? bridgeStatus.sessions
    : [];
  const selectedAllegroPort = bridgeStatus?.selectedPort ?? null;
  const captureConnectionState = resolveStatus(
    captureBridgeStatus,
    captureBridgeStatus?.bridgeReady
  );
  const captureRunningState = resolveStatus(
    captureBridgeStatus,
    captureBridgeStatus?.captureRunning
  );

  return (
    <footer className="shrink-0 select-none px-2 pb-1.5 pt-1">
      <Card
        size="sm"
        className=""
      >
        <CardContent className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-2.5">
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
            {allegroSessions.length > 1 ? <span>| {allegroSessions.length} sessions</span> : null}
            {selectedAllegroPort ? <span>| :{selectedAllegroPort}</span> : null}
          </Badge>
          {allegroSessions.length > 1 ? (
            <Select
              value={selectedAllegroPort ? String(selectedAllegroPort) : undefined}
              onValueChange={(value) => void setAllegroBridgeTargetPort(Number(value))}
            >
              <SelectTrigger
                size="sm"
                className="w-full max-w-full text-[10px] sm:w-auto sm:min-w-[150px]"
              >
                <SelectValue placeholder="Select Allegro port" />
              </SelectTrigger>
              <SelectContent position="popper">
                {allegroSessions.map((session: AllegroBridgeSession) => (
                  <SelectItem key={session.port} value={String(session.port)} className="text-[10px]">
                    {`${session.designName || "unnamed.brd"} :${session.port}${
                      session.nodePid ? ` (pid ${session.nodePid})` : ""
                    }`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </CardContent>
      </Card>
    </footer>
  );
}
