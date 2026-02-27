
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

export function SettingsView({
  form,
  setForm,
  busy,
  autoDetectAllegro,
  pickExecutable,
  saveSettings,
  runDiagnose,
  runInstall,
  logs,
  clearLogs
}) {
  return (
    <FieldGroup className="rounded-xl border p-6">
      <FieldSet>
        <FieldLegend variant="label">Runtime Settings</FieldLegend>
        <FieldDescription>Configure Allegro executable.</FieldDescription>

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
              disabled={busy}
            />
            <Button type="button" variant="outline" onClick={autoDetectAllegro} disabled={busy}>
              <SearchIcon className="h-4 w-4" />
              Auto Detect
            </Button>
            <Button type="button" variant="outline" onClick={pickExecutable} disabled={busy}>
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
        <FieldLegend variant="label">SKILL Runner</FieldLegend>
        <FieldDescription>Install bridge entry for Allegro startup.</FieldDescription>

        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={runInstall} disabled={busy}>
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
