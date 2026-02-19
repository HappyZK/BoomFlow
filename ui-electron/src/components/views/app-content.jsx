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
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";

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
      <TabsList>
        <TabsTrigger value="home" >
          <House  />
          Home
        </TabsTrigger>
        <TabsTrigger value="settings" >
          <Settings  />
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
          <CardContent>
            <FieldGroup className="gap-4">
              <Tabs
                value={logo.mode}
                onValueChange={(value) => setLogo((previous) => ({ ...previous, mode: value }))}
              >
                <TabsList className="w-full">
                  <TabsTrigger value="text">Text</TabsTrigger>
                  <TabsTrigger value="bmp">BMP</TabsTrigger>
                </TabsList>
                <TabsContent value="text" className="space-y-4">
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="logoText">Logo text</FieldLabel>
                      <Input
                        id="logoText"
                        value={logo.text}
                        onChange={(event) =>
                          setLogo((previous) => ({ ...previous, text: event.target.value }))
                        }
                        placeholder="Enter logo text..."
                        disabled={busy}
                      />
                    </Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="logoFont">Font</FieldLabel>
                        <Input
                          id="logoFont"
                          value={logo.font}
                          onChange={(event) =>
                            setLogo((previous) => ({ ...previous, font: event.target.value }))
                          }
                          disabled={busy}
                        />
                      </Field>
                      <Field>
                        <FieldLabel>Style</FieldLabel>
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
                      </Field>
                    </div>
                  </FieldGroup>
                </TabsContent>
                <TabsContent value="bmp" className="space-y-2">
                  <Field>
                    <FieldLabel htmlFor="logoBmp">BMP path</FieldLabel>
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
                  </Field>
                </TabsContent>
              </Tabs>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Layer class</FieldLabel>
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
                </Field>
                <Field>
                  <FieldLabel>Layer subclass</FieldLabel>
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
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="logoHeight">Height (mm)</FieldLabel>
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
                </Field>
                <Field>
                  <FieldLabel>Place mode</FieldLabel>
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
                </Field>
              </div>

              {logo.placeMode === "xy" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="logoX">X (mm)</FieldLabel>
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
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="logoY">Y (mm)</FieldLabel>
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
                  </Field>
                </div>
              ) : (
                <FieldDescription>
                  Pick mode: place logo with left click in Allegro canvas after apply.
                </FieldDescription>
              )}

              <Field orientation="horizontal" className="rounded-md border p-3">
                <Checkbox
                  id="logoNeg"
                  checked={logo.neg}
                  onCheckedChange={(checked) =>
                    setLogo((previous) => ({ ...previous, neg: Boolean(checked) }))
                  }
                  disabled={busy}
                />
                <FieldContent>
                  <FieldLabel htmlFor="logoNeg">Negative (mirror)</FieldLabel>
                </FieldContent>
              </Field>

              <Field className="rounded-md border p-3">
                <FieldLabel>BMP Preview</FieldLabel>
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
                  <FieldDescription>{bmpPreviewHint}</FieldDescription>
                )}
                {bmpPreviewError ? (
                  <FieldDescription className="text-destructive">{bmpPreviewError}</FieldDescription>
                ) : null}
              </Field>

              <Button type="button" onClick={runLogoApply} disabled={busy}>
                Apply Logo
              </Button>
            </FieldGroup>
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
                <AlertTitle data-allow-select="true">{lastError.code}</AlertTitle>
                <AlertDescription data-allow-select="true">{lastError.message}</AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2">
              <Label>Diagnostics</Label>
              {diagnostics.length ? (
                <ScrollArea className="h-44 rounded-md border">
                  <div className="space-y-2 p-3">
                    {diagnostics.map((item) => (
                      <div key={item.key} className="rounded-md border p-2">
                        <p className="text-sm font-medium" data-allow-select="true">
                          {item.ok ? "OK" : "FAIL"} - {item.key}
                        </p>
                        <p className="text-sm text-muted-foreground" data-allow-select="true">{item.message}</p>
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
              <pre className="text-xs leading-5" data-allow-select="true">{logs.join("\n")}</pre>
            </ScrollArea>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
