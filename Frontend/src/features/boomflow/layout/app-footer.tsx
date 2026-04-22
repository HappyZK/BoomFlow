import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle
} from "@/components/ui/field";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Separator } from "@/components/ui/separator"
import { HoverCard, HoverCardTrigger, HoverCardContent } from "@/components/ui/hover-card";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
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
import { useAppStore } from "@/features/boomflow/store";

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

interface FooterConnectionBadge {
  label: string;
  status: StatusDotState;
}

function resolveCaptureConnectionBadge(
  bridgeAvailable: boolean,
  status: CaptureBridgeStatus | null
): FooterConnectionBadge {
  if (!bridgeAvailable) {
    return { label: "Web Preview", status: "unknown" };
  }

  if (!status) {
    return { label: "Checking", status: "unknown" };
  }

  if (status.bridgeReady) {
    return { label: "Connected", status: "online" };
  }

  if (status.captureRunning) {
    return { label: "Bridge Offline", status: "offline" };
  }

  return { label: "Not Running", status: "offline" };
}

function resolveAllegroConnectionBadge(
  bridgeAvailable: boolean,
  status: BridgeStatus | null
): FooterConnectionBadge {
  if (!bridgeAvailable) {
    return { label: "Web Preview", status: "unknown" };
  }

  if (!status) {
    return { label: "Checking", status: "unknown" };
  }

  if (status.bridgeReady) {
    if ((status.sessions?.length ?? 0) > 1 && !status.selectedPort) {
      return { label: "Select Session", status: "online" };
    }

    return { label: "Connected", status: "online" };
  }

  if (status.allegroRunning) {
    return { label: "Bridge Offline", status: "offline" };
  }

  return { label: "Not Running", status: "offline" };
}

function resolveAllegroSessionDescription(
  session: AllegroBridgeSession
): string {
  const details = [`Port :${session.port}`];

  if (session.nodePid) {
    details.push(`PID ${session.nodePid}`);
  }

  return details.join(" | ");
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
  const captureConnectionBadge = resolveCaptureConnectionBadge(
    bridgeAvailable,
    captureBridgeStatus
  );
  const allegroConnectionBadge = resolveAllegroConnectionBadge(
    bridgeAvailable,
    bridgeStatus
  );

  return (
    <footer>
      <Separator />
      <div className="mx-auto grid max-w-5xl grid-cols-2 gap-2 px-4 py-2 capitalize">

        <div className="flex gap-2">
          <HoverCard openDelay={10} closeDelay={100}>
            <HoverCardTrigger asChild>
              <Button variant="outline" className="w-full text-xs">
                Capture
                <Badge variant="secondary" className="text-[10px]">
                  <StatusIcon status={captureConnectionBadge.status} />
                  {captureConnectionBadge.label}
                </Badge>
              </Button>
            </HoverCardTrigger>
            <HoverCardContent side="top" collisionPadding={16}>
              <Badge variant="outline" className="text-[10px]">
                Capture:
                <StatusIcon status={captureRunningState} />
                <span>| Bridge:</span>
                <StatusIcon status={captureConnectionState} />
              </Badge>

            </HoverCardContent>
          </HoverCard>
        </div>

        <div className="flex gap-2">
          <HoverCard openDelay={10} closeDelay={100}>
            <HoverCardTrigger asChild>
              <Button variant="outline" className="w-full text-xs">
                Allegro
                <Badge variant="secondary" className="text-[10px]">
                  <StatusIcon status={allegroConnectionBadge.status} />
                  {allegroConnectionBadge.label}
                </Badge>
              </Button>
            </HoverCardTrigger>
            <HoverCardContent side="top" collisionPadding={16}>
              <Badge variant="outline" className="text-[10px]">
                Allegro:
                <StatusIcon status={allegroRunningState} />
                <span>| Bridge:</span>
                <StatusIcon status={allegroConnectionState} />
                {allegroSessions.length > 1 ? <span>| {allegroSessions.length} sessions</span> : null}
                {selectedAllegroPort ? <span>| :{selectedAllegroPort}</span> : null}
              </Badge>
              
              {allegroSessions.length > 1 ? (
                <RadioGroup
                  className="gap-2 mt-2"
                  value={selectedAllegroPort ? String(selectedAllegroPort) : undefined}
                  onValueChange={(value) => void setAllegroBridgeTargetPort(Number(value))}
                >
                  {allegroSessions.map((session: AllegroBridgeSession) => {
                    const radioId = `allegro-session-${session.port}`;

                    return (
                      <FieldLabel
                        key={session.port}
                        htmlFor={radioId}
                        className="cursor-pointer"
                      >
                        <Field orientation="horizontal">
                          <FieldContent>
                            <FieldTitle className="min-w-0 truncate text-xs font-medium">
                              {session.designName || "unnamed.brd"}
                            </FieldTitle>
                            <FieldDescription className="text-[10px] text-muted-foreground">
                              {resolveAllegroSessionDescription(session)}
                            </FieldDescription>
                          </FieldContent>
                          <RadioGroupItem value={String(session.port)} id={radioId} />
                        </Field>
                      </FieldLabel>
                    );
                  })}
                </RadioGroup>
              ) : null}
            </HoverCardContent>
          </HoverCard>
        </div>

      </div >
    </footer >
  );
}
