import { AlertCircle, CheckCircle2, Circle } from "lucide-react";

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
    return <CheckCircle2 className="text-emerald-500 h-3 w-3" />;
  }
  if (status === "offline") {
    return <AlertCircle className="text-destructive h-3 w-3" />;
  }
  return <Circle className="text-muted-foreground h-3 w-3" />;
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
      ? "Allegro running"
      : "Allegro not running"
    : "Checking...";

  const modeLabel = bridgeStatus?.mode || "Unknown";

  return (
    <footer className="bg-background/95 supports-[backdrop-filter]:bg-background/60 flex h-8 shrink-0 items-center justify-between border-t px-4 text-xs backdrop-blur select-none">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5" title="Bridge Status">
          <StatusDot status={bridgeState} />
          <span className={bridgeReady ? "text-foreground" : "text-muted-foreground"}>
            Bridge: {bridgeReady ? "Online" : "Offline"}
          </span>
        </div>

        <Separator orientation="vertical" className="h-3" />

        <div className="text-muted-foreground flex items-center gap-1.5">
          <span>Session: {sessionLabel}</span>
        </div>
      </div>

      <div className="text-muted-foreground flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          <span>Mode: {modeLabel}</span>
        </div>
      </div>
    </footer>
  );
}
