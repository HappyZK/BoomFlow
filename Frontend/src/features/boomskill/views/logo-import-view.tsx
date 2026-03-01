import { useState, useCallback, useEffect } from "react";
import { Upload, Image as ImageIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { FiniteNumberResolver } from "@/features/boomskill/types";

interface LogoImportViewProps {
  busy: boolean;
  bridgeAvailable: boolean;
  pickBmp: () => Promise<string | null>;
  runPlaceLogo: (params: PlaceLogoParams) => Promise<void>;
  toFiniteNumber: FiniteNumberResolver;
  fontFamilyOptions: string[];
  layerClassOptions: string[];
  layerSubclassOptions: string[];
}

interface PlaceLogoParams {
  bmpPath: string;
  text: string;
  font: string;
  layerClass: string;
  layerSubclass: string;
  heightMm: number;
  neg: boolean;
}

export function LogoImportView({
  busy,
  bridgeAvailable,
  pickBmp,
  runPlaceLogo,
  toFiniteNumber,
  fontFamilyOptions,
  layerClassOptions,
  layerSubclassOptions
}: LogoImportViewProps) {
  const [bmpPath, setBmpPath] = useState("");
  const [text, setText] = useState("");
  const [font, setFont] = useState("Arial");
  const [layerClass, setLayerClass] = useState("BOARD GEOMETRY");
  const [layerSubclass, setLayerSubclass] = useState("SILKSCREEN_TOP");
  const [heightMm, setHeightMm] = useState("5");
  const [neg, setNeg] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isInteractionLocked = busy || !bridgeAvailable;

  useEffect(() => {
    if (bmpPath) {
      // Create preview URL for the selected BMP
      setPreviewSrc(`file://${bmpPath}`);
    } else {
      setPreviewSrc(null);
    }
  }, [bmpPath]);

  const handlePickBmp = useCallback(async () => {
    setError(null);
    const path = await pickBmp();
    if (path) {
      setBmpPath(path);
    }
  }, [pickBmp]);

  const handleTextToBmp = useCallback(async () => {
    if (!text.trim()) {
      setError("Please enter text to convert");
      return;
    }
    setError(null);
    // This would call an API to convert text to BMP
    // For now, just show a message
    setError("Text to BMP conversion will be implemented");
  }, [text]);

  const handlePlace = useCallback(async () => {
    if (!bmpPath) {
      setError("Please load a BMP file first");
      return;
    }

    const height = toFiniteNumber(heightMm, 5);
    if (height <= 0) {
      setError("Height must be greater than 0");
      return;
    }

    setError(null);
    await runPlaceLogo({
      bmpPath,
      text,
      font,
      layerClass,
      layerSubclass,
      heightMm: height,
      neg
    });
  }, [bmpPath, text, font, layerClass, layerSubclass, heightMm, neg, toFiniteNumber, runPlaceLogo]);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Preview Card */}
        <Card>
          <CardHeader>
            <CardTitle>Preview</CardTitle>
            <CardDescription>BMP logo preview</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex aspect-video items-center justify-center rounded-lg border bg-muted">
              {previewSrc ? (
                <img
                  src={previewSrc}
                  alt="Logo preview"
                  className="max-h-full max-w-full object-contain"
                  onError={() => setError("Failed to load preview image")}
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <ImageIcon className="h-12 w-12" />
                  <p className="text-sm">No image loaded</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Settings Card */}
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>
            <CardDescription>Configure logo placement</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="layer-class">Layer Class</Label>
              <Select
                value={layerClass}
                onValueChange={setLayerClass}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="layer-class">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {layerClassOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="layer-subclass">Layer Subclass</Label>
              <Select
                value={layerSubclass}
                onValueChange={setLayerSubclass}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="layer-subclass">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {layerSubclassOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="height">Height (mm)</Label>
              <Input
                id="height"
                type="number"
                step="0.1"
                min="0.1"
                value={heightMm}
                onChange={(e) => setHeightMm(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>

            <div className="flex items-center space-x-2">
              <Checkbox
                id="neg"
                checked={neg}
                onCheckedChange={(checked) => setNeg(checked === true)}
                disabled={isInteractionLocked}
              />
              <Label htmlFor="neg" className="cursor-pointer">
                Negative (invert colors)
              </Label>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Text to BMP Section */}
      <Card>
        <CardHeader>
          <CardTitle>Text to BMP</CardTitle>
          <CardDescription>Convert text to BMP image</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="text">Text</Label>
              <Input
                id="text"
                placeholder="Enter text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                disabled={isInteractionLocked}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="font">Font</Label>
              <Select
                value={font}
                onValueChange={setFont}
                disabled={isInteractionLocked}
              >
                <SelectTrigger id="font">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {fontFamilyOptions.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Button
            onClick={handleTextToBmp}
            disabled={isInteractionLocked || !text.trim()}
            className="w-full"
          >
            Convert Text to BMP
          </Button>
        </CardContent>
      </Card>

      {/* Actions */}
      <Card>
        <CardContent className="pt-6">
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <Button
              onClick={handlePickBmp}
              disabled={isInteractionLocked}
              variant="outline"
              className="flex-1"
            >
              <Upload className="mr-2 h-4 w-4" />
              1. Load BMP
            </Button>

            <Button
              onClick={handlePlace}
              disabled={isInteractionLocked || !bmpPath}
              className="flex-1"
            >
              2. Place Logo
            </Button>
          </div>

          {!bridgeAvailable && (
            <p className="mt-4 text-center text-sm text-muted-foreground">
              Bridge not available. Please ensure Allegro is running.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
