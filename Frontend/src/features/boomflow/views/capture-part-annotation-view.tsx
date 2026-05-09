import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useAppStore } from "@/features/boomflow/store";
import type {
  CapturePartAnnotationAction,
  CapturePartAnnotationMarker,
  CapturePartAnnotationResult
} from "@/features/boomflow/types";

interface MarkerPanelProps {
  marker: CapturePartAnnotationMarker;
  title: string;
  propText: string;
  prefix: string;
  disabled: boolean;
  runningKey: string | null;
  onPrefixChange: (value: string) => void;
  onRun: (marker: CapturePartAnnotationMarker, action: CapturePartAnnotationAction) => void;
}

function MarkerPanel({
  marker,
  title,
  propText,
  prefix,
  disabled,
  runningKey,
  onPrefixChange,
  onRun
}: MarkerPanelProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{propText}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-2">
          <Label htmlFor={`${marker}-prefix`}>Value prefix</Label>
          <Input
            id={`${marker}-prefix`}
            value={prefix}
            onChange={(event) => onPrefixChange(event.target.value)}
            disabled={disabled}
          />
        </div>
        <ButtonGroup className="w-full">
          {(["mark", "clear", "toggle"] as CapturePartAnnotationAction[]).map((action) => {
            const key = `${marker}:${action}`;
            return (
              <Button
                key={action}
                type="button"
                variant={action === "mark" ? "default" : "outline"}
                className="flex-1"
                disabled={disabled}
                onClick={() => onRun(marker, action)}
              >
                {runningKey === key ? "Running..." : action}
              </Button>
            );
          })}
        </ButtonGroup>
      </CardContent>
    </Card>
  );
}

export function CapturePartAnnotationView() {
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);
  const [dnpPrefix, setDnpPrefix] = useState("*");
  const [ncPrefix, setNcPrefix] = useState("NC ");
  const [updateValue, setUpdateValue] = useState(true);
  const [showDisplayProp, setShowDisplayProp] = useState(true);
  const [greyPart, setGreyPart] = useState(true);
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<CapturePartAnnotationResult | null>(null);

  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;
  const disabled = busy || runningKey !== null || !bridgeReady;

  const runAnnotation = useCallback(
    async (marker: CapturePartAnnotationMarker, action: CapturePartAnnotationAction) => {
      const key = `${marker}:${action}`;
      setRunningKey(key);
      try {
        const result = await boomflowApi.annotateCaptureParts({
          marker,
          action,
          valuePrefix: marker === "nc" ? ncPrefix : dnpPrefix,
          updateValue,
          showDisplayProp,
          greyPart
        });
        setLastResult(result);
        if (result.failedCount > 0 && result.successCount > 0) {
          toast.warning(result.message || "Annotation partially completed");
        } else if (result.failedCount > 0) {
          toast.error(result.message || "Annotation failed");
        } else {
          toast.success(result.message || "Annotation completed");
        }
      } catch (error) {
        toast.error("Annotation failed", {
          description: error instanceof Error ? error.message : undefined
        });
      } finally {
        setRunningKey(null);
      }
    },
    [dnpPrefix, greyPart, ncPrefix, showDisplayProp, updateValue]
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Capture DNP / NC</CardTitle>
          <CardDescription>Apply BOM properties, Value prefixes, display props, and grey styling to selected parts.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>Capture bridge is not connected.</AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="update-value">Value prefix</Label>
              <Switch id="update-value" checked={updateValue} onCheckedChange={setUpdateValue} disabled={disabled} />
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="display-prop">Display prop</Label>
              <Switch id="display-prop" checked={showDisplayProp} onCheckedChange={setShowDisplayProp} disabled={disabled} />
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="grey-part">Grey part</Label>
              <Switch id="grey-part" checked={greyPart} onCheckedChange={setGreyPart} disabled={disabled} />
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <MarkerPanel
          marker="dnp"
          title="DNP"
          propText="DNP=YES"
          prefix={dnpPrefix}
          disabled={disabled}
          runningKey={runningKey}
          onPrefixChange={setDnpPrefix}
          onRun={(marker, action) => void runAnnotation(marker, action)}
        />
        <MarkerPanel
          marker="nc"
          title="NCC / NC"
          propText="NCC=NC"
          prefix={ncPrefix}
          disabled={disabled}
          runningKey={runningKey}
          onPrefixChange={setNcPrefix}
          onRun={(marker, action) => void runAnnotation(marker, action)}
        />
      </div>

      {lastResult ? (
        <Card>
          <CardHeader>
            <CardTitle>Last Result</CardTitle>
            <CardDescription>{lastResult.message}</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-md border bg-muted/20 px-3 py-2">
              <div className="text-xs text-muted-foreground">Processed</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{lastResult.processedCount}</div>
            </div>
            <div className="rounded-md border bg-muted/20 px-3 py-2">
              <div className="text-xs text-muted-foreground">Marked</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{lastResult.markedCount}</div>
            </div>
            <div className="rounded-md border bg-muted/20 px-3 py-2">
              <div className="text-xs text-muted-foreground">Cleared</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{lastResult.clearedCount}</div>
            </div>
            <div className="rounded-md border bg-muted/20 px-3 py-2">
              <div className="text-xs text-muted-foreground">Failed</div>
              <div className="mt-1 text-lg font-semibold tabular-nums">{lastResult.failedCount}</div>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
