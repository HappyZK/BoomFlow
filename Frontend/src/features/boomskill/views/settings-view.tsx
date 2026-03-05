import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";

import {
  FONT_OPTIONS,
  ICON_LIBRARY_OPTIONS,
  type FontName,
  type IconLibraryName,
  PRESETS,
  type PresetName,
  type StyleName,
  useStyle
} from "@/components/style-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import type {
  AppFormState,
  LogEntry,
  SetFormState
} from "@/features/boomskill/types";

interface SettingsViewProps {
  form: AppFormState;
  setForm: SetFormState;
  busy: boolean;
  bridgeAvailable: boolean;
  autoDetectAllegro: () => Promise<void>;
  autoDetectCapture: () => Promise<void>;
  pickExecutable: () => Promise<void>;
  pickCaptureExecutable: () => Promise<void>;
  saveSettings: () => Promise<void>;
  runDiagnose: () => Promise<void>;
  runInstall: () => Promise<void>;
  logs: LogEntry[];
  clearLogs: () => void;
}

const STYLE_OPTIONS: Array<{
  value: StyleName;
  id: string;
  label: string;
  description: string;
}> = [
    {
      value: "nova",
      id: "style-nova",
      label: "Nova",
      description: "Compact layout with reduced padding."
    },
    {
      value: "vega",
      id: "style-vega",
      label: "Vega",
      description: "Classic look with generous spacing."
    },
    {
      value: "lyra",
      id: "style-lyra",
      label: "Lyra",
      description: "Minimal and sharp with lighter visual weight."
    },
    {
      value: "maia",
      id: "style-maia",
      label: "Maia",
      description: "Rounded and warm with larger spacing."
    },
    {
      value: "mira",
      id: "style-mira",
      label: "Mira",
      description: "Dense and compact with small-radius controls."
    }
  ];

export function SettingsView({
  form,
  setForm,
  busy,
  bridgeAvailable,
  autoDetectAllegro,
  autoDetectCapture,
  pickExecutable,
  pickCaptureExecutable,
  saveSettings,
  runDiagnose,
  runInstall,
  logs,
  clearLogs
}: SettingsViewProps) {
  const actionDisabled = busy || !bridgeAvailable;
  const {
    style,
    setStyle,
    font,
    setFont,
    iconLibrary,
    setIconLibrary,
    preset,
    applyPreset
  } = useStyle();

  const activePresetDescription =
    preset === "custom"
      ? "Custom (manually adjusted)"
      : PRESETS.find((presetOption) => presetOption.name === preset)?.description ?? "Custom";

  return (
    <Card >
      <CardContent>
        <FieldGroup>
          <FieldSet>
            <FieldLegend variant="label">Runtime Settings</FieldLegend>
            <FieldDescription>Configure Allegro and OrCAD Capture executables.</FieldDescription>
            {!bridgeAvailable ? (
              <FieldDescription className="text-muted-foreground">
                Electron bridge is unavailable in browser preview mode.
              </FieldDescription>
            ) : null}

            <Field>
              <FieldLabel htmlFor="allegroExe">Allegro executable</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                <Input
                  id="allegroExe"
                  value={form.allegroExe}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, allegroExe: event.target.value }))
                  }
                  placeholder="C:\\Cadence\\SPB_17.4\\tools\\bin\\allegro.exe"
                  disabled={actionDisabled}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void autoDetectAllegro()}
                  disabled={actionDisabled}
                >
                  <IconPlaceholder lucide="SearchIcon" hugeicons="Search01Icon" remixicon="RiSearchLine" />
                  Auto Detect
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void pickExecutable()}
                  disabled={actionDisabled}
                >
                  <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                  Browse
                </Button>
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="captureExe">OrCAD Capture executable</FieldLabel>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                <Input
                  id="captureExe"
                  value={form.captureExe}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, captureExe: event.target.value }))
                  }
                  placeholder="C:\\Cadence\\SPB_17.4\\tools\\capture\\capture.exe"
                  disabled={actionDisabled}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void autoDetectCapture()}
                  disabled={actionDisabled}
                >
                  <IconPlaceholder lucide="SearchIcon" hugeicons="Search01Icon" remixicon="RiSearchLine" />
                  Auto Detect
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void pickCaptureExecutable()}
                  disabled={actionDisabled}
                >
                  <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                  Browse
                </Button>
              </div>
            </Field>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void saveSettings()} disabled={actionDisabled}>
                Save
              </Button>
              <Button type="button" onClick={() => void runDiagnose()} disabled={actionDisabled}>
                Diagnose
              </Button>
            </div>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">SKILL Runner</FieldLegend>
            <FieldDescription>
              Install bridge startup entries for Allegro and OrCAD Capture.
            </FieldDescription>

            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => void runInstall()} disabled={actionDisabled}>
                Install
              </Button>
            </div>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Appearance</FieldLegend>
            <FieldDescription>Preset controls style, font, and icon library together.</FieldDescription>

            <div className="space-y-6">
              <Field>
                <FieldLabel>Preset</FieldLabel>
                <FieldDescription className="text-xs">Current: {activePresetDescription}</FieldDescription>
                <RadioGroup
                  value={preset === "custom" ? "" : preset}
                  onValueChange={(value) => {
                    if (PRESETS.some((presetOption) => presetOption.name === value)) {
                      applyPreset(value as PresetName);
                    }
                  }}
                >
                  {PRESETS.map((presetOption) => {
                    const presetId = `preset-${presetOption.name}`;
                    return (
                      <Field key={presetOption.name} orientation="horizontal">
                        <RadioGroupItem value={presetOption.name} id={presetId} />
                        <FieldLabel htmlFor={presetId}>
                          <div>
                            <div className="font-medium">{presetOption.title}</div>
                            <div className="text-muted-foreground text-xs">
                              {presetOption.description}
                            </div>
                          </div>
                        </FieldLabel>
                      </Field>
                    );
                  })}
                </RadioGroup>
              </Field>

              <Field>
                <FieldLabel>Style</FieldLabel>
                <RadioGroup
                  value={style}
                  onValueChange={(value) => {
                    if (STYLE_OPTIONS.some((option) => option.value === value)) {
                      setStyle(value as StyleName);
                    }
                  }}
                >
                  {STYLE_OPTIONS.map((option) => (
                    <Field key={option.value} orientation="horizontal">
                      <RadioGroupItem value={option.value} id={option.id} />
                      <FieldLabel htmlFor={option.id}>
                        <div>
                          <div className="font-medium">{option.label}</div>
                          <div className="text-muted-foreground text-xs">
                            {option.description}
                          </div>
                        </div>
                      </FieldLabel>
                    </Field>
                  ))}
                </RadioGroup>
              </Field>

              <Field>
                <FieldLabel>Font</FieldLabel>
                <RadioGroup
                  value={font}
                  onValueChange={(value) => {
                    if (FONT_OPTIONS.some((option) => option.value === value)) {
                      setFont(value as FontName);
                    }
                  }}
                >
                  {FONT_OPTIONS.map((option) => {
                    const fontId = `font-${option.value}`;
                    return (
                      <Field key={option.value} orientation="horizontal">
                        <RadioGroupItem value={option.value} id={fontId} />
                        <FieldLabel htmlFor={fontId}>
                          <div>
                            <div className="font-medium" style={{ fontFamily: option.family }}>
                              {option.label}
                            </div>
                            <div className="text-muted-foreground text-xs">{option.family}</div>
                          </div>
                        </FieldLabel>
                      </Field>
                    );
                  })}
                </RadioGroup>
              </Field>

              <Field>
                <FieldLabel>Icon Library</FieldLabel>
                <RadioGroup
                  value={iconLibrary}
                  onValueChange={(value) => {
                    if (ICON_LIBRARY_OPTIONS.some((option) => option.value === value)) {
                      setIconLibrary(value as IconLibraryName);
                    }
                  }}
                >
                  {ICON_LIBRARY_OPTIONS.map((option) => {
                    const iconLibraryId = `icon-library-${option.value}`;
                    return (
                      <Field key={option.value} orientation="horizontal">
                        <RadioGroupItem value={option.value} id={iconLibraryId} />
                        <FieldLabel htmlFor={iconLibraryId}>
                          <div>
                            <div className="font-medium">{option.label}</div>
                            <div className="text-muted-foreground text-xs">{option.description}</div>
                          </div>
                        </FieldLabel>
                      </Field>
                    );
                  })}
                </RadioGroup>
              </Field>
            </div>
          </FieldSet>

          <FieldSeparator />

          <FieldSet>
            <FieldLegend variant="label">Process Log</FieldLegend>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={clearLogs}
            >
              Clear Logs
            </Button>
            <Card className="p-0">
                <ScrollArea className="h-64 rounded-md bg-muted/30">
                  <div className="space-y-1 p-3 font-mono text-xs">
                    {logs.map((log, index) => (
                      <div
                        key={`${log.timestamp}-${index}`}
                        className="break-all whitespace-pre-wrap"
                        data-allow-select="true"
                      >
                        <span className="text-muted-foreground mr-2">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </span>
                        <span
                          className={
                            log.type === "stderr"
                              ? "text-destructive"
                              : log.type === "stdout"
                                ? "text-foreground"
                                : "text-blue-500"
                          }
                        >
                          {log.message}
                        </span>
                      </div>
                    ))}
                    {logs.length === 0 ? (
                      <div className="text-muted-foreground italic">No logs available.</div>
                    ) : null}
                  </div>
                </ScrollArea>
            </Card>
          </FieldSet>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
