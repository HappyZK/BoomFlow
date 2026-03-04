import { Badge } from "@/components/ui/badge";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import type {
  BridgeStatus,
  CaptureBridgeStatus,
  StatusDotState
} from "@/features/boomskill/types";

interface AppFooterProps {
  bridgeStatus: BridgeStatus | null;
  captureBridgeStatus: CaptureBridgeStatus | null;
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

function getStatusText(status: StatusDotState): string {
  if (status === "online") {
    return "online";
  }
  if (status === "offline") {
    return "offline";
  }
  return "unknown";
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

export function AppFooter({ bridgeStatus, captureBridgeStatus }: AppFooterProps) {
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
  const captureConnectionText = getStatusText(captureConnectionState);
  const captureRunningText = getStatusText(captureRunningState);
  const allegroConnectionText = getStatusText(allegroConnectionState);
  const allegroRunningText = getStatusText(allegroRunningState);

  return (
    <footer className="flex h-10 shrink-0 select-none items-center border-t px-4">
      <div className="mx-auto flex w-full items-center gap-2">
        <Badge variant="outline" className="gap-2 px-2 py-1 text-xs">
          <span className="font-medium">Capture</span>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
            title={`Capture process status: ${captureRunningText}`}
          >
            <span className="font-semibold">Run</span>
            <StatusIcon status={captureRunningState} />
          </span>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
            title={`Capture bridge connection: ${captureConnectionText}`}
          >
            <span className="font-semibold">Con</span>
            <StatusIcon status={captureConnectionState} />
          </span>
        </Badge>
        <Badge variant="outline" className="gap-2 px-2 py-1 text-xs">
          <span className="font-medium">Allegro</span>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
            title={`Allegro process status: ${allegroRunningText}`}
          >
            <span className="font-semibold">Run</span>
            <StatusIcon status={allegroRunningState} />
          </span>
          <span
            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground"
            title={`Allegro bridge connection: ${allegroConnectionText}`}
          >
            <span className="font-semibold">Con</span>
            <StatusIcon status={allegroConnectionState} />
          </span>
        </Badge>
      </div>
    </footer>
  );
}
