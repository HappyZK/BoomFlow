import { useState, useCallback } from "react";
import { Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { FiniteNumberResolver } from "@/features/boomskill/types";

interface AutoViaViewProps {
  busy: boolean;
  bridgeAvailable: boolean;
  runAutoVia: (params: AutoViaParams) => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
}

interface AutoViaParams {
  netName: string;
  viaType: string;
  spacingMils: number;
  gridMils: number;
  layers: string;
}

export function AutoViaView({
  busy,
  bridgeAvailable,
  runAutoVia,
  toFiniteNumber
}: AutoViaViewProps) {
  const [netName, setNetName] = useState("GND");
  const [viaType, setViaType] = useState("VIA");
  const [spacingMils, setSpacingMils] = useState("50");
  const [gridMils, setGridMils] = useState("100");
  const [layers, setLayers] = useState("1-2");
  const [error, setError] = useState<string | null>(null);

  const isInteractionLocked = busy || !bridgeAvailable;

  const handleRun = useCallback(async () => {
    if (!netName.trim()) {
      setError("Please enter a net name");
      return;
    }

    const spacing = toFiniteNumber(spacingMils, 50);
    const grid = toFiniteNumber(gridMils, 100);

    if (spacing <= 0) {
      setError("Spacing must be greater than 0");
      return;
    }

    if (grid <= 0) {
      setError("Grid must be greater than 0");
      return;
    }

    setError(null);
    await runAutoVia({
      netName: netName.trim(),
      viaType,
      spacingMils: spacing,
      gridMils: grid,
      layers
    });
  }, [netName, viaType, spacingMils, gridMils, layers, toFiniteNumber, runAutoVia]);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Auto Via Configuration</CardTitle>
          <CardDescription>
            Automatically place vias on ground or power nets
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="net-name">Net Name</Label>
            <Input
              id="net-name"
              placeholder="e.g., GND, VCC, VDD"
              value={netName}
              onChange={(e) => setNetName(e.target.value)}
              disabled={isInteractionLocked}
            />
            <p className="text-xs text-muted-foreground">
              Enter the net name to place vias on (typically GND or power nets)
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="via-type">Via Type</Label>
            <Select
              value={viaType}
              onValueChange={setViaType}
              disabled={isInteractionLocked}
            >
              <SelectTrigger id="via-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VIA">Standard Via</SelectItem>
                <SelectItem value="MICROVIA">Micro Via</SelectItem>
                <SelectItem value="BLIND">Blind Via</SelectItem>
                <SelectItem value="BURIED">Buried Via</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="spacing">Via Spacing (mils)</Label>
              <Input
                id="spacing"
                type="number"
                step="1"
                min="1"
                value={spacingMils}
                onChange={(e) => setSpacingMils(e.target.value)}
                disabled={isInteractionLocked}
              />
              <p className="text-xs text-muted-foreground">
                Minimum spacing between vias
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="grid">Grid Size (mils)</Label>
              <Input
                id="grid"
                type="number"
                step="1"
                min="1"
                value={gridMils}
                onChange={(e) => setGridMils(e.target.value)}
                disabled={isInteractionLocked}
              />
              <p className="text-xs text-muted-foreground">
                Via placement grid
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="layers">Layer Range</Label>
            <Input
              id="layers"
              placeholder="e.g., 1-2, 1-4"
              value={layers}
              onChange={(e) => setLayers(e.target.value)}
              disabled={isInteractionLocked}
            />
            <p className="text-xs text-muted-foreground">
              Specify layer range (e.g., 1-2 for top to bottom)
            </p>
          </div>

          <Button
            onClick={handleRun}
            disabled={isInteractionLocked}
            className="w-full"
          >
            <Zap className="mr-2 h-4 w-4" />
            Run Auto Via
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
            <li>Ensure the net exists in your design before running</li>
            <li>Typical spacing for GND vias: 50-100 mils</li>
            <li>Grid size should match your design grid</li>
            <li>Vias will be placed automatically on copper areas</li>
            <li>Review and adjust via placement after generation</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
