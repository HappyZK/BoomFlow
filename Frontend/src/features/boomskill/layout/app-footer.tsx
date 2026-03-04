import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import { Separator } from "@/components/ui/separator";
import type { BridgeStatus, StatusDotState } from "@/features/boomskill/types";

interface StatusDotProps {
  status: StatusDotState;
}

interface AppFooterProps {
  bridgeStatus: BridgeStatus | null;
}

function StatusDot({ status }: StatusDotProps) {
  if (status === "online") {
    return <IconPlaceholder lucide="CheckCircle2" hugeicons="CheckmarkCircle01Icon" remixicon="RiCheckboxCircleLine" />;
  }
  if (status === "offline") {
    return <IconPlaceholder lucide="AlertCircle" hugeicons="AlertCircleIcon" remixicon="RiAlertLine" />;
  }
  return <IconPlaceholder lucide="Circle" hugeicons="CircleIcon" remixicon="RiCheckboxBlankCircleLine" />;
}

export function AppFooter({ bridgeStatus }: AppFooterProps) {
  const bridgeReady = Boolean(bridgeStatus?.bridgeReady);
  const bridgeState: StatusDotState = bridgeReady
    ? "online"
    : bridgeStatus
      ? "offline"
      : "unknown";
  const sessionLabel = bridgeStatus
    ? bridgeStatus.allegroRunning
      ? "Running"
      : "Not Running"
    : "Checking...";

  const getModeDisplay = (mode?: string) => {
    if (!mode || mode === "unknown") return "Unknown";
    if (mode === "tcp") return "TCP";
    // Browser preview mode
    return mode;
  };

  const modeLabel = getModeDisplay(bridgeStatus?.mode);

  return (
    <footer className="bg-background/95 supports-[backdrop-filter]:bg-background/60 flex h-8 shrink-0 items-center justify-between border-t px-4 text-xs backdrop-blur select-none">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5" title="Bridge connection status">
          <StatusDot status={bridgeState} />
          <span className={bridgeReady ? "text-foreground font-medium" : "text-muted-foreground"}>
            {bridgeReady ? "Connected" : "Disconnected"}
          </span>
        </div>

        <Separator orientation="vertical" className="h-3" />

        <div className="flex items-center gap-1.5" title="Allegro session status">
          <span className="text-muted-foreground/70">Allegro:</span>
          <span className={bridgeStatus?.allegroRunning ? "text-foreground" : "text-muted-foreground"}>
            {sessionLabel}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5" title="Communication mode">
        <span className="text-muted-foreground/70">Mode:</span>
        <span className="text-foreground font-medium">{modeLabel}</span>
      </div>
    </footer>
  );
}
