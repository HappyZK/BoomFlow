import { FolderOpen, SearchIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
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

  return (
    <FieldGroup className="rounded-xl border p-6">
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
              <SearchIcon className="h-4 w-4" />
              Auto Detect
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void pickExecutable()}
              disabled={actionDisabled}
            >
              <FolderOpen className="h-4 w-4" />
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
              <SearchIcon className="h-4 w-4" />
              Auto Detect
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => void pickCaptureExecutable()}
              disabled={actionDisabled}
            >
              <FolderOpen className="h-4 w-4" />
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
        <FieldDescription>Install bridge entry for Allegro startup.</FieldDescription>

        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => void runInstall()} disabled={actionDisabled}>
            Install
          </Button>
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

        <ScrollArea className="h-64 rounded-md border bg-muted/30">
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
      </FieldSet>
    </FieldGroup>
  );
}
