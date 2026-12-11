import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
  CaptureDesignSession,
  StatusDotState
} from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";
import { resolveError } from "@/features/boomflow/utils";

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
  const captureBusy = Boolean(captureBridgeStatus.busy);

  if ((allegroRunning && !allegroBridgeReady) || (captureRunning && !captureBridgeReady && !captureBusy)) {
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
  status: CaptureBridgeStatus | null,
  t: (key: string) => string
): FooterConnectionBadge {
  if (!bridgeAvailable) {
    return { label: t("webPreview"), status: "unknown" };
  }

  if (!status) {
    return { label: t("checking"), status: "unknown" };
  }

  if (status.bridgeReady) {
    if (status.busy) {
      return { label: t("busy"), status: "online" };
    }
    if ((status.designs?.length ?? 0) > 1 && !status.selectedDesign) {
      return { label: t("selectDesign"), status: "online" };
    }

    return { label: t("connected"), status: "online" };
  }

  if (status.captureRunning) {
    return { label: t("bridgeOffline"), status: "offline" };
  }

  return { label: t("notRunning"), status: "offline" };
}

function resolveAllegroConnectionBadge(
  bridgeAvailable: boolean,
  status: BridgeStatus | null,
  t: (key: string) => string
): FooterConnectionBadge {
  if (!bridgeAvailable) {
    return { label: t("webPreview"), status: "unknown" };
  }

  if (!status) {
    return { label: t("checking"), status: "unknown" };
  }

  if (status.bridgeReady) {
    if ((status.sessions?.length ?? 0) > 1 && !status.selectedPort) {
      return { label: t("selectSession"), status: "online" };
    }

    return { label: t("connected"), status: "online" };
  }

  if (status.allegroRunning) {
    return { label: t("bridgeOffline"), status: "offline" };
  }

  return { label: t("notRunning"), status: "offline" };
}

function resolveCaptureDesignName(design: CaptureDesignSession): string {
  const path = design.path || design.name;
  const separators = ["\\", "/"];
  let filename = path;
  for (const sep of separators) {
    const idx = filename.lastIndexOf(sep);
    if (idx >= 0) {
      filename = filename.slice(idx + 1);
    }
  }
  return filename || design.name || "unnamed.dsn";
}

function resolveCaptureDesignDescription(
  design: CaptureDesignSession
): string {
  const path = design.path;
  if (!path) return "";

  const separators = ["\\", "/"];
  let dir = path;
  for (const sep of separators) {
    const idx = dir.lastIndexOf(sep);
    if (idx >= 0) {
      dir = dir.slice(0, idx);
      break;
    }
  }

  if (!dir) return "";

  const maxLen = 36;
  if (dir.length > maxLen) {
    return "..." + dir.slice(-(maxLen - 3));
  }
  return dir;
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
  const { t } = useTranslation("header-footer");
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const bridgeStatus = useAppStore((s) => s.bridgeStatus);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);
  const setAllegroBridgeTargetPort = useAppStore((s) => s.setAllegroBridgeTargetPort);
  const setCaptureActiveDesign = useAppStore((s) => s.setCaptureActiveDesign);
  const refreshIntervalMs = resolveRefreshIntervalMs(bridgeStatus, captureBridgeStatus);

  useEffect(() => {
    if (!bridgeAvailable) {
      return;
    }

    let intervalId: number | null = null;
    let lastInteractiveRefreshAt = 0;
    const refresh = () => {
      void useAppStore.getState().refreshBridgeStatus({ silent: true });
    };
    const refreshInteractive = () => {
      const now = Date.now();
      if (now - lastInteractiveRefreshAt < 1000) {
        return;
      }
      lastInteractiveRefreshAt = now;
      refresh();
    };
    const handleFocus = () => refreshInteractive();
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshInteractive();
      }
    };

    const rafId = window.requestAnimationFrame(() => {
      refresh();
      intervalId = window.setInterval(() => {
        refresh();
      }, refreshIntervalMs);
    });
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pointerdown", refreshInteractive, { capture: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pointerdown", refreshInteractive, { capture: true });
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (intervalId !== null) {
        window.clearInterval(intervalId);
      }
    };
  }, [bridgeAvailable, refreshIntervalMs]);

  const allegroSessions = Array.isArray(bridgeStatus?.sessions)
    ? bridgeStatus.sessions
    : [];
  const selectedAllegroPort = bridgeStatus?.selectedPort ?? null;
  const captureConnectionBadge = resolveCaptureConnectionBadge(
    bridgeAvailable,
    captureBridgeStatus,
    t
  );
  const allegroConnectionBadge = resolveAllegroConnectionBadge(
    bridgeAvailable,
    bridgeStatus,
    t
  );
  const showAllegroSessionPicker = allegroSessions.length > 1;

  const captureDesigns = Array.isArray(captureBridgeStatus?.designs)
    ? captureBridgeStatus.designs
    : [];
  const selectedCaptureDesign = captureBridgeStatus?.selectedDesign ?? null;
  const showCaptureDesignPicker = captureDesigns.length > 1;
  const handleSelectCaptureDesign = async (path: string) => {
    try {
      await setCaptureActiveDesign(path);
    } catch (error) {
      const resolved = resolveError(error, "CAPTURE_BRIDGE_STATUS_ERROR");
      toast.error(t("failedSelectCaptureDesign"), {
        description: resolved.message || t("checkBridgeStateAndRetry")
      });
    }
  };
  const handleSelectAllegroSession = async (value: string) => {
    try {
      await setAllegroBridgeTargetPort(Number(value));
    } catch (error) {
      const resolved = resolveError(error, "BRIDGE_STATUS_ERROR");
      toast.error(t("failedSelectAllegroSession"), {
        description: resolved.message || t("checkBridgeStateAndRetry")
      });
    }
  };

  return (
    <footer>
      <Separator />
      <div className="mx-auto grid max-w-5xl grid-cols-2 gap-2 px-3 py-2 capitalize">
        {showCaptureDesignPicker ? (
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
            <HoverCardContent
              side="top"
              align="start"
              collisionPadding={16}
              className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden"
            >
              <p className="mb-2 text-xs font-medium">{t("selectDsnFile")}</p>
              <RadioGroup
                className="flex w-full min-w-0 flex-col gap-2"
                value={selectedCaptureDesign ?? undefined}
                onValueChange={(value) => void handleSelectCaptureDesign(value)}
              >
                {captureDesigns.map((design: CaptureDesignSession) => {
                  const radioId = `capture-design-${design.path}`;
                  const designName = resolveCaptureDesignName(design);
                  const designDesc = resolveCaptureDesignDescription(design);

                  return (
                    <FieldLabel
                      key={design.path}
                      htmlFor={radioId}
                      className="w-full min-w-0 max-w-full cursor-pointer overflow-hidden"
                    >
                      <Field
                        orientation="horizontal"
                        className="w-full min-w-0 items-center gap-2"
                      >
                        <FieldContent className="min-w-0 flex-1 overflow-hidden">
                          <FieldTitle
                            title={designName}
                            className="block w-full min-w-0 truncate text-xs font-medium"
                          >
                            {designName}
                          </FieldTitle>
                          <FieldDescription
                            title={design.path || designDesc}
                            className="block w-full min-w-0 truncate text-[10px] text-muted-foreground"
                          >
                            {designDesc}
                          </FieldDescription>
                        </FieldContent>
                        <RadioGroupItem
                          value={design.path}
                          id={radioId}
                          className="shrink-0"
                        />
                      </Field>
                    </FieldLabel>
                  );
                })}
              </RadioGroup>
            </HoverCardContent>
          </HoverCard>
        ) : (
          <Button variant="outline" className="w-full text-xs">
            Capture
            <Badge variant="secondary" className="text-[10px]">
              <StatusIcon status={captureConnectionBadge.status} />
              {captureConnectionBadge.label}
            </Badge>
          </Button>
        )}

        {showAllegroSessionPicker ? (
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
            <HoverCardContent
              side="top"
              align="end"
              collisionPadding={16}
              className="w-72 max-w-[calc(100vw-2rem)] overflow-hidden"
            >
              <p className="mb-2 text-xs font-medium">{t("selectAllegroSession")}</p>
              <RadioGroup
                className="flex w-full min-w-0 flex-col gap-2"
                value={selectedAllegroPort ? String(selectedAllegroPort) : undefined}
                onValueChange={(value) => void handleSelectAllegroSession(value)}
              >
                {allegroSessions.map((session: AllegroBridgeSession) => {
                  const radioId = `allegro-session-${session.port}`;
                  const sessionTitle = session.designName || "unnamed.brd";
                  const sessionDesc = resolveAllegroSessionDescription(session);

                  return (
                    <FieldLabel
                      key={session.port}
                      htmlFor={radioId}
                      className="w-full min-w-0 max-w-full cursor-pointer overflow-hidden"
                    >
                      <Field
                        orientation="horizontal"
                        className="w-full min-w-0 items-center gap-2"
                      >
                        <FieldContent className="min-w-0 flex-1 overflow-hidden">
                          <FieldTitle
                            title={sessionTitle}
                            className="block w-full min-w-0 truncate text-xs font-medium"
                          >
                            {sessionTitle}
                          </FieldTitle>
                          <FieldDescription
                            title={sessionDesc}
                            className="block w-full min-w-0 truncate text-[10px] text-muted-foreground"
                          >
                            {sessionDesc}
                          </FieldDescription>
                        </FieldContent>
                        <RadioGroupItem
                          value={String(session.port)}
                          id={radioId}
                          className="shrink-0"
                        />
                      </Field>
                    </FieldLabel>
                  );
                })}
              </RadioGroup>
            </HoverCardContent>
          </HoverCard>
        ) : (
          <Button variant="outline" className="w-full text-xs">
            Allegro
            <Badge variant="secondary" className="text-[10px]">
              <StatusIcon status={allegroConnectionBadge.status} />
              {allegroConnectionBadge.label}
            </Badge>
          </Button>
        )}
      </div>
    </footer>
  );
}
