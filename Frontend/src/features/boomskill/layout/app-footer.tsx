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
