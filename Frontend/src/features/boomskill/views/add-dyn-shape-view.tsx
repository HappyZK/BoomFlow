import { useState, useCallback } from "react";
import { Shapes } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import type { FiniteNumberResolver } from "@/features/boomskill/types";

interface AddDynShapeViewProps {
  busy: boolean;
  bridgeAvailable: boolean;
  runAddDynShape: (params: DynShapeParams) => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
}

interface DynShapeParams {
  netName: string;
  layer: string;
  shapeType: string;
  voidSpacingMils: number;
  thermalReliefWidth: number;
  thermalReliefGap: number;
  fillType: string;
  priority: number;
}

export function AddDynShapeView({
  busy,
  bridgeAvailable,
  runAddDynShape,
  toFiniteNumber
}: AddDynShapeViewProps) {
  const [netName, setNetName] = useState("GND");
  const [layer, setLayer] = useState("TOP");
  const [shapeType, setShapeType] = useState("RECTANGLE");
  const [voidSpacingMils, setVoidSpacingMils] = useState("10");
  const [thermalReliefWidth, setThermalReliefWidth] = useState("10");
  const [thermalReliefGap, setThermalReliefGap] = useState("10");
  const [fillType, setFillType] = useState("SOLID");
  const [priority, setPriority] = useState("1");
  const [error, setError] = useState<string | null>(null);

  const isInteractionLocked = busy || !bridgeAvailable;

  const handleRun = useCallback(async () => {
    if (!netName.trim()) {
      setError("Please enter a net name");
      return;
    }

    const voidSpacing = toFiniteNumber(voidSpacingMils, 10);
    const thermalWidth = toFiniteNumber(thermalReliefWidth, 10);
    const thermalGap = toFiniteNumber(thermalReliefGap, 10);
    const priorityNum = toFiniteNumber(priority, 1);

    if (voidSpacing < 0) {
      setError("Void spacing must be non-negative");
      return;
    }

    setError(null);
    await runAddDynShape({
      netName: netName.trim(),
      layer,
      shapeType,
      voidSpacingMils: voidSpacing,
      thermalReliefWidth: thermalWidth,
      thermalReliefGap: thermalGap,
      fillType,
      priority: priorityNum
    });
  }, [
    netName,
    layer,
    shapeType,
    voidSpacingMils,
    thermalReliefWidth,
    thermalReliefGap,
    fillType,
    priority,
    toFiniteNumber,
    runAddDynShape
  ]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Dynamic Shape Configuration</CardTitle>
          <CardDescription>
            Add and configure dynamic copper shapes for power/ground planes
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="net-name">Net Name</Label>
              <Input
                id="net-name"
                placeholder="e.g., GND, VCC"
                value={netName}
                onChange={(e) => setNetName(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="layer">Layer</Label>
              <Select
                value={layer}
                onValueChange={setLayer}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="layer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="TOP">Top</SelectItem>
                  <SelectItem value="BOTTOM">Bottom</SelectItem>
                  <SelectItem value="INNER1">Inner 1</SelectItem>
                  <SelectItem value="INNER2">Inner 2</SelectItem>
                  <SelectItem value="INNER3">Inner 3</SelectItem>
                  <SelectItem value="INNER4">Inner 4</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="shape-type">Shape Type</Label>
              <Select
                value={shapeType}
                onValueChange={setShapeType}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="shape-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="RECTANGLE">Rectangle</SelectItem>
                  <SelectItem value="POLYGON">Polygon</SelectItem>
                  <SelectItem value="CIRCLE">Circle</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="fill-type">Fill Type</Label>
              <Select
                value={fillType}
                onValueChange={setFillType}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="fill-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SOLID">Solid</SelectItem>
                  <SelectItem value="HATCHED">Hatched</SelectItem>
                  <SelectItem value="OUTLINE">Outline Only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="void-spacing">Void Spacing (mils)</Label>
            <Input
              id="void-spacing"
              type="number"
              step="1"
              min="0"
              value={voidSpacingMils}
              onChange={(e) => setVoidSpacingMils(e.target.value)}
              disabled={isInteractionLocked}
            />
            <p className="text-xs text-muted-foreground">
              Clearance around non-connected objects
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="thermal-width">Thermal Relief Width (mils)</Label>
              <Input
                id="thermal-width"
                type="number"
                step="1"
                min="1"
                value={thermalReliefWidth}
                onChange={(e) => setThermalReliefWidth(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="thermal-gap">Thermal Relief Gap (mils)</Label>
              <Input
                id="thermal-gap"
                type="number"
                step="1"
                min="1"
                value={thermalReliefGap}
                onChange={(e) => setThermalReliefGap(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="priority">Priority</Label>
            <Input
              id="priority"
              type="number"
              step="1"
              min="1"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              disabled={isInteractionLocked}
            />
            <p className="text-xs text-muted-foreground">
              Higher priority shapes override lower priority ones
            </p>
          </div>

          <Button
            onClick={handleRun}
            disabled={isInteractionLocked}
            className="w-full"
          >
            <Shapes className="mr-2 h-4 w-4" />
            Add Dynamic Shape
          </Button>

          {!bridgeAvailable && (
            <p className="text-center text-sm text-muted-foreground">
              Bridge not available. Please ensure Allegro is running.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Usage Tips</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <ul className="list-inside list-disc space-y-1">
            <li>Dynamic shapes automatically fill copper areas</li>
            <li>Thermal reliefs prevent heat sinking during soldering</li>
            <li>Void spacing creates clearance around traces and pads</li>
            <li>Use solid fill for power/ground planes</li>
            <li>Hatched fill reduces copper usage and stress</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
