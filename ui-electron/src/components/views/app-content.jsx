import { AlertTriangle, FolderOpen, House, Image as ImageIcon, Settings, Terminal } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet
} from "@/components/ui/field";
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
  skillRunnerMode,
  setSkillRunnerMode,
  skillExecMode,
  setSkillExecMode,
  skillScript,
  setSkillScript,
  runSkillCommand,
  runSkillScript,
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
        <TabsTrigger value="home">
          <House />
          Home
        </TabsTrigger>
        <TabsTrigger value="settings">
          <Settings />
          Setting
        </TabsTrigger>
      </TabsList>

      <TabsContent value="home" className="space-y-4">
        <FieldGroup className="rounded-xl border p-4">
          <FieldSet>
            <FieldLegend variant="label" className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4" />
              Logo Input
            </FieldLegend>
            <FieldDescription>Text to BMP or direct BMP import.</FieldDescription>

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
          </FieldSet>
        </FieldGroup>
      </TabsContent>

      <TabsContent value="settings" className="space-y-4">
        <FieldGroup className="rounded-xl border p-6">
          <FieldSet>
            <FieldLegend variant="label">Runtime Settings</FieldLegend>
            <FieldDescription>Configure Allegro executable and working directory.</FieldDescription>

            <Field>
              <FieldLabel htmlFor="allegroExe">Allegro executable</FieldLabel>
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
            </Field>

            <Field>
              <FieldLabel htmlFor="workDir">Design working directory</FieldLabel>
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
            </Field>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={saveSettings} disabled={busy}>
                Save
              </Button>
              <Button type="button" onClick={() => runDiagnose()} disabled={busy}>
                Diagnose
              </Button>
            </div>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label" className="flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              SKILL Runner
            </FieldLegend>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={runInstall} disabled={busy}>
                Install
              </Button>
              <Button type="button" variant="outline" onClick={runLoad} disabled={busy}>
                Load
              </Button>
            </div>

            <Field>
              <FieldLabel>Execution mode</FieldLabel>
              <Select value={skillExecMode} onValueChange={setSkillExecMode}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto (bridge first)</SelectItem>
                  <SelectItem value="bridge">Bridge only</SelectItem>
                  <SelectItem value="spawn">Spawn new Allegro</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>
                Auto mode uses active session bridge first, then falls back to launching Allegro.
              </FieldDescription>
            </Field>

            <Tabs value={skillRunnerMode} onValueChange={setSkillRunnerMode}>
              <TabsList className="w-full">
                <TabsTrigger value="command">Command</TabsTrigger>
                <TabsTrigger value="script">Script</TabsTrigger>
              </TabsList>

              <TabsContent value="command" className="space-y-3">
                <Field>
                  <FieldLabel htmlFor="skillCmdMain">Command</FieldLabel>
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                    <Input
                      id="skillCmdMain"
                      value={skillCommand}
                      onChange={(event) => setSkillCommand(event.target.value)}
                      placeholder="boomskill_calculator_main()"
                      disabled={busy}
                    />
                    <Button type="button" onClick={runSkillCommand} disabled={busy}>
                      Run
                    </Button>
                  </div>
                  <FieldDescription>
                    Bridge mode expects SKILL expression format. Example: boomskill_calculator_main()
                  </FieldDescription>
                </Field>
              </TabsContent>

              <TabsContent value="script" className="space-y-3">
                <Field>
                  <FieldLabel htmlFor="skillScriptMain">SKILL Script</FieldLabel>
                  <textarea
                    id="skillScriptMain"
                    value={skillScript}
                    onChange={(event) => setSkillScript(event.target.value)}
                    placeholder={'printf("Hello from inline SKILL.\\n")'}
                    className="border-input dark:bg-input/30 h-36 w-full rounded-md border bg-transparent px-3 py-2 text-sm leading-5 shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50"
                    data-allow-select="true"
                    spellCheck={false}
                    disabled={busy}
                  />
                  <FieldDescription>
                    Script mode sends inline SKILL text through bridge API by temporary loading.
                  </FieldDescription>
                </Field>
                <Button type="button" onClick={runSkillScript} disabled={busy}>
                  Run Script
                </Button>
              </TabsContent>
            </Tabs>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Status</FieldLegend>

            {lastError ? (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle data-allow-select="true">{lastError.code}</AlertTitle>
                <AlertDescription data-allow-select="true">{lastError.message}</AlertDescription>
              </Alert>
            ) : null}

            <Field>
              <FieldLabel>Diagnostics</FieldLabel>
              {diagnostics.length ? (
                <ScrollArea className="h-44 rounded-md border">
                  <div className="space-y-2 p-3">
                    {diagnostics.map((item) => (
                      <div key={item.key} className="rounded-md border p-2">
                        <p className="text-sm font-medium" data-allow-select="true">
                          {item.ok ? "OK" : "FAIL"} - {item.key}
                        </p>
                        <p className="text-sm text-muted-foreground" data-allow-select="true">
                          {item.message}
                        </p>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              ) : (
                <FieldDescription>No diagnostics yet.</FieldDescription>
              )}
            </Field>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Process Log</FieldLegend>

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
          </FieldSet>
        </FieldGroup>
      </TabsContent>
    </Tabs>
  );
}
