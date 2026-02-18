import { AlertTriangle, FolderOpen, House, Image as ImageIcon, Settings, Terminal } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function AppContent({
  currentView,
  setCurrentView,
  logo,
  setLogo,
  busy,
  pickBmp,
  bmpPreviewSrc,
  bmpPreviewHint,
  bmpPreviewError,
  setBmpPreviewError,
  runLogoApply,
  toFiniteNumber,
  form,
  setForm,
  pickExecutable,
  pickFolder,
  saveSettings,
  runDiagnose,
  runInstall,
  runLoad,
  skillCommand,
  setSkillCommand,
  runSkillCommand,
  lastError,
  diagnostics,
  logs,
  clearLogs,
  fontStyleOptions,
  layerClassOptions,
  layerSubclassOptions
}) {
  return (
    <Tabs value={currentView} onValueChange={setCurrentView} className="space-y-4">
      <TabsList className="grid w-full max-w-[260px] grid-cols-2">
        <TabsTrigger value="home" className="gap-2">
          <House className="h-4 w-4" />
          Home
        </TabsTrigger>
        <TabsTrigger value="settings" className="gap-2">
          <Settings className="h-4 w-4" />
          Setting
        </TabsTrigger>
      </TabsList>

      <TabsContent value="home" className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              Logo Input
            </CardTitle>
            <CardDescription>Text to BMP or direct BMP import.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Tabs
              value={logo.mode}
              onValueChange={(value) => setLogo((previous) => ({ ...previous, mode: value }))}
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="text">Text</TabsTrigger>
                <TabsTrigger value="bmp">BMP</TabsTrigger>
              </TabsList>
              <TabsContent value="text" className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="logoText">Logo text</Label>
                  <Input
                    id="logoText"
                    value={logo.text}
                    onChange={(event) =>
                      setLogo((previous) => ({ ...previous, text: event.target.value }))
                    }
                    placeholder="Enter logo text..."
                    disabled={busy}
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="logoFont">Font</Label>
                    <Input
                      id="logoFont"
                      value={logo.font}
                      onChange={(event) =>
                        setLogo((previous) => ({ ...previous, font: event.target.value }))
                      }
                      disabled={busy}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Style</Label>
                    <Select
                      value={logo.style}
                      onValueChange={(value) =>
                        setLogo((previous) => ({ ...previous, style: value }))
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select style" />
                      </SelectTrigger>
                      <SelectContent>
                        {fontStyleOptions.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="bmp" className="space-y-2">
                <Label htmlFor="logoBmp">BMP path</Label>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <Input
                    id="logoBmp"
                    value={logo.bmpPath}
                    onChange={(event) =>
                      setLogo((previous) => ({ ...previous, bmpPath: event.target.value }))
                    }
                    placeholder="E:\\logo.bmp"
                    disabled={busy}
                  />
                  <Button type="button" variant="outline" onClick={pickBmp} disabled={busy}>
                    <FolderOpen className="h-4 w-4" />
                    Browse
                  </Button>
                </div>
              </TabsContent>
            </Tabs>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Layer class</Label>
                <Select
                  value={logo.layerClass}
                  onValueChange={(value) =>
                    setLogo((previous) => ({ ...previous, layerClass: value }))
                  }
                >
                  <SelectTrigger>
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
                <Label>Layer subclass</Label>
                <Select
                  value={logo.layerSubclass}
                  onValueChange={(value) =>
                    setLogo((previous) => ({ ...previous, layerSubclass: value }))
                  }
                >
                  <SelectTrigger>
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
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="logoHeight">Height (mm)</Label>
                <Input
                  id="logoHeight"
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={logo.picSizeMm}
                  onChange={(event) =>
                    setLogo((previous) => ({
                      ...previous,
                      picSizeMm: toFiniteNumber(event.target.value, previous.picSizeMm)
                    }))
                  }
                  disabled={busy}
                />
              </div>
              <div className="space-y-2">
                <Label>Place mode</Label>
                <RadioGroup
                  value={logo.placeMode}
                  onValueChange={(value) =>
                    setLogo((previous) => ({ ...previous, placeMode: value }))
                  }
                  className="flex items-center gap-4 rounded-md border p-3"
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="pick" id="place-pick" />
                    <Label htmlFor="place-pick">Pick</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="xy" id="place-xy" />
                    <Label htmlFor="place-xy">XY</Label>
                  </div>
                </RadioGroup>
              </div>
            </div>

            {logo.placeMode === "xy" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="logoX">X (mm)</Label>
                  <Input
                    id="logoX"
                    type="number"
                    step="0.01"
                    value={logo.xMm}
                    onChange={(event) =>
                      setLogo((previous) => ({
                        ...previous,
                        xMm: toFiniteNumber(event.target.value, previous.xMm)
                      }))
                    }
                    disabled={busy}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="logoY">Y (mm)</Label>
                  <Input
                    id="logoY"
                    type="number"
                    step="0.01"
                    value={logo.yMm}
                    onChange={(event) =>
                      setLogo((previous) => ({
                        ...previous,
                        yMm: toFiniteNumber(event.target.value, previous.yMm)
                      }))
                    }
                    disabled={busy}
                  />
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Pick mode: place logo with left click in Allegro canvas after apply.
              </p>
            )}

            <div className="flex items-center gap-2 rounded-md border p-3">
              <Checkbox
                id="logoNeg"
                checked={logo.neg}
                onCheckedChange={(checked) =>
                  setLogo((previous) => ({ ...previous, neg: Boolean(checked) }))
                }
                disabled={busy}
              />
              <Label htmlFor="logoNeg">Negative (mirror)</Label>
            </div>

            <div className="space-y-2 rounded-md border p-3">
              <Label>BMP Preview</Label>
              {bmpPreviewSrc ? (
                <div className="rounded-md border p-2">
                  <img
                    src={bmpPreviewSrc}
                    alt="Logo preview"
                    className="max-h-44 max-w-full"
                    onLoad={() => setBmpPreviewError("")}
                    onError={() =>
                      setBmpPreviewError("Cannot preview BMP. Check file path/format and retry.")
                    }
                  />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{bmpPreviewHint}</p>
              )}
              {bmpPreviewError ? <p className="text-sm text-destructive">{bmpPreviewError}</p> : null}
            </div>

            <Button type="button" onClick={runLogoApply} disabled={busy}>
              Apply Logo
            </Button>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="settings" className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Runtime Settings</CardTitle>
            <CardDescription>Configure Allegro executable and working directory.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="allegroExe">Allegro executable</Label>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id="allegroExe"
                  value={form.allegroExe}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, allegroExe: event.target.value }))
                  }
                  placeholder="C:\\Cadence\\SPB_17.4\\tools\\bin\\allegro.exe"
                  disabled={busy}
                />
                <Button type="button" variant="outline" onClick={pickExecutable} disabled={busy}>
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="workDir">Design working directory</Label>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id="workDir"
                  value={form.designWorkingDir}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      designWorkingDir: event.target.value
                    }))
                  }
                  placeholder="E:\\PCB_Project\\board"
                  disabled={busy}
                />
                <Button type="button" variant="outline" onClick={pickFolder} disabled={busy}>
                  <FolderOpen className="h-4 w-4" />
                  Browse
                </Button>
              </div>
            </div>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={saveSettings} disabled={busy}>
                Save
              </Button>
              <Button type="button" onClick={() => runDiagnose()} disabled={busy}>
                Diagnose
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              SKILL Runner
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={runInstall} disabled={busy}>
                Install
              </Button>
              <Button type="button" variant="outline" onClick={runLoad} disabled={busy}>
                Load
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="skillCmdMain">Command</Label>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input
                  id="skillCmdMain"
                  value={skillCommand}
                  onChange={(event) => setSkillCommand(event.target.value)}
                  placeholder="gt_calculator_main"
                  disabled={busy}
                />
                <Button type="button" onClick={runSkillCommand} disabled={busy}>
                  Run
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {lastError ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>{lastError.code}</AlertTitle>
                <AlertDescription>{lastError.message}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label>Diagnostics</Label>
              {diagnostics.length ? (
                <ScrollArea className="h-44 rounded-md border">
                  <div className="space-y-2 p-3">
                    {diagnostics.map((item) => (
                      <div key={item.key} className="rounded-md border p-2">
                        <p className="text-sm font-medium">
                          {item.ok ? "OK" : "FAIL"} - {item.key}
                        </p>
                        <p className="text-sm text-muted-foreground">{item.message}</p>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              ) : (
                <p className="text-sm text-muted-foreground">No diagnostics yet.</p>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Process Log</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearLogs}
              disabled={logs.length === 0}
            >
              Clear Log
            </Button>
            <Separator />
            <ScrollArea className="h-64 rounded-md border p-3">
              <pre className="text-xs leading-5">{logs.join("\n")}</pre>
            </ScrollArea>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
