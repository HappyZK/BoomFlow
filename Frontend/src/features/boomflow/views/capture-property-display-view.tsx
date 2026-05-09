import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useAppStore } from "@/features/boomflow/store";
import type {
  CapturePropertyDisplayAction,
  CapturePropertyDisplayResult,
  CapturePropertyDisplayScope
} from "@/features/boomflow/types";

const PRESET_PROPERTIES = [
  "Value",
  "PCB Footprint",
  "Part Number",
  "Voltage",
  "VOLTAGE_RATING"
];

function StatTile({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-md border bg-muted/20 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export function CapturePropertyDisplayView() {
  const busy = useAppStore((s) => s.busy);
  const captureBridgeStatus = useAppStore((s) => s.captureBridgeStatus);
  const [scope, setScope] = useState<CapturePropertyDisplayScope>("selected");
  const [selectedProperties, setSelectedProperties] = useState<string[]>(["Value"]);
  const [customProperties, setCustomProperties] = useState("");
  const [displayType, setDisplayType] = useState(2);
  const [hideMode, setHideMode] = useState<"hide" | "delete">("hide");
  const [running, setRunning] = useState<CapturePropertyDisplayAction | null>(null);
  const [lastResult, setLastResult] = useState<CapturePropertyDisplayResult | null>(null);

  const bridgeReady = Boolean(captureBridgeStatus?.bridgeReady);
  const bridgeChecked = captureBridgeStatus !== null;
  const disabled = busy || running !== null || !bridgeReady;

  const properties = useMemo(() => {
    const values = [...selectedProperties];
    customProperties
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean)
      .forEach((item) => {
        if (!values.includes(item)) values.push(item);
      });
    return values.length ? values : ["Value"];
  }, [customProperties, selectedProperties]);

  const toggleProperty = useCallback((property: string, checked: boolean) => {
    setSelectedProperties((current) => {
      if (checked) {
        return current.includes(property) ? current : [...current, property];
      }
      return current.filter((item) => item !== property);
    });
  }, []);

  const runDisplayAction = useCallback(
    async (action: CapturePropertyDisplayAction) => {
      setRunning(action);
      try {
        const result = await boomflowApi.setCapturePropertyDisplay({
          scope,
          action,
          properties,
          displayType,
          hideMode
        });
        setLastResult(result);
        if (result.failedCount > 0 && result.changedCount > 0) {
          toast.warning(result.message || "Property display partially completed");
        } else if (result.failedCount > 0) {
          toast.error(result.message || "Property display failed");
        } else {
          toast.success(result.message || "Property display completed");
        }
      } catch (error) {
        toast.error("Property display failed", {
          description: error instanceof Error ? error.message : undefined
        });
      } finally {
        setRunning(null);
      }
    },
    [displayType, hideMode, properties, scope]
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Capture Property Display</CardTitle>
          <CardDescription>Batch show or hide component display properties on selected parts, current page, or full design.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {bridgeChecked && !bridgeReady ? (
            <Alert variant="destructive">
              <AlertDescription>Capture bridge is not connected.</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2">
            <Label>Scope</Label>
            <Tabs value={scope} onValueChange={(value) => setScope(value as CapturePropertyDisplayScope)}>
              <TabsList className="w-full">
                <TabsTrigger value="selected">Selected</TabsTrigger>
                <TabsTrigger value="page">Current Page</TabsTrigger>
                <TabsTrigger value="design">Full Design</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {PRESET_PROPERTIES.map((property) => (
              <label key={property} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                <Checkbox
                  checked={selectedProperties.includes(property)}
                  onCheckedChange={(checked) => toggleProperty(property, checked === true)}
                  disabled={disabled}
                />
                <span>{property}</span>
              </label>
            ))}
          </div>

          <div className="grid gap-2">
            <Label htmlFor="custom-properties">Custom properties</Label>
            <Input
              id="custom-properties"
              value={customProperties}
              placeholder="Manufacturer, Tolerance"
              onChange={(event) => setCustomProperties(event.target.value)}
              disabled={disabled}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <Label>Show style</Label>
              <ButtonGroup className="w-full">
                <Button type="button" variant={displayType === 2 ? "default" : "outline"} onClick={() => setDisplayType(2)} disabled={disabled}>
                  Value
                </Button>
                <Button type="button" variant={displayType === 1 ? "default" : "outline"} onClick={() => setDisplayType(1)} disabled={disabled}>
                  Name + Value
                </Button>
                <Button type="button" variant={displayType === 3 ? "default" : "outline"} onClick={() => setDisplayType(3)} disabled={disabled}>
                  Name
                </Button>
              </ButtonGroup>
            </div>
            <div className="space-y-2">
              <Label>Hide mode</Label>
              <ButtonGroup className="w-full">
                <Button type="button" variant={hideMode === "hide" ? "default" : "outline"} onClick={() => setHideMode("hide")} disabled={disabled}>
                  Set hidden
                </Button>
                <Button type="button" variant={hideMode === "delete" ? "default" : "outline"} onClick={() => setHideMode("delete")} disabled={disabled}>
                  Delete prop
                </Button>
              </ButtonGroup>
            </div>
          </div>

          <ButtonGroup className="w-full">
            <Button type="button" className="flex-1" onClick={() => void runDisplayAction("show")} disabled={disabled}>
              {running === "show" ? "Showing..." : "Show"}
            </Button>
            <Button type="button" variant="outline" className="flex-1" onClick={() => void runDisplayAction("hide")} disabled={disabled}>
              {running === "hide" ? "Hiding..." : "Hide"}
            </Button>
          </ButtonGroup>
        </CardContent>
      </Card>

      {lastResult ? (
        <Card>
          <CardHeader>
            <CardTitle>Last Result</CardTitle>
            <CardDescription>{lastResult.message}</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Parts" value={lastResult.processedPartCount} />
            <StatTile label="Operations" value={lastResult.operationCount} />
            <StatTile label="Changed" value={lastResult.changedCount} />
            <StatTile label="Failed" value={lastResult.failedCount} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
