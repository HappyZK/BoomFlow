
import { AlertTriangle, FolderOpen, SearchIcon, Terminal } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsContents,
  TabsList,
  TabsTrigger
} from "@/components/animate-ui/components/animate/tabs";

export function SettingsView({
  form,
  setForm,
  busy,
  autoDetectAllegro,
  pickExecutable,
  saveSettings,
  runDiagnose,
  runInstall,
  runLoad,
  skillCommand,
  setSkillCommand,
  skillCommandParams,
  setSkillCommandParams,
  skillTimeoutMs,
  setSkillTimeoutMs,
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
  toFiniteNumber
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
              <SelectItem value="bridge">Bridge only</SelectItem>
            </SelectContent>
          </Select>
          <FieldDescription>
            Commands are executed only in the currently opened Allegro session bridge.
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="skillTimeoutMs">Bridge timeout (ms)</FieldLabel>
          <Input
            id="skillTimeoutMs"
            type="number"
            min="1000"
            step="1000"
            value={skillTimeoutMs}
            onChange={(event) =>
              setSkillTimeoutMs(Math.max(1000, toFiniteNumber(event.target.value, skillTimeoutMs)))
            }
            disabled={busy}
          />
        </Field>

        <Tabs value={skillRunnerMode} onValueChange={setSkillRunnerMode}>
          <TabsList className="w-full">
            <TabsTrigger value="command">Command</TabsTrigger>
            <TabsTrigger value="script">Script</TabsTrigger>
          </TabsList>

          <TabsContents>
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
                  Command supports function name with params. Example command: boomskill_calculator_main
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="skillCmdParams">Params (JSON array)</FieldLabel>
                <Input
                  id="skillCmdParams"
                  value={skillCommandParams}
                  onChange={(event) => setSkillCommandParams(event.target.value)}
                  placeholder='["arg1", 123, true]'
                  disabled={busy}
                />
                <FieldDescription>
                  Parameters are converted to SKILL values in order.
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
          </TabsContents>
        </Tabs>
      </FieldSet>

      <FieldSeparator />

      <FieldSet>
        <FieldLegend variant="label">Status</FieldLegend>

        {lastError ? (
          <Alert variant="destructive" className="overflow-hidden">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle className="break-all" data-allow-select="true">{lastError.code}</AlertTitle>
            <AlertDescription className="break-all whitespace-pre-wrap" data-allow-select="true">
              {lastError.message}
            </AlertDescription>
          </Alert>
        ) : null}

        <Field>
          <FieldLabel>Diagnostics</FieldLabel>
          {diagnostics.length ? (
            <ScrollArea className="h-44 rounded-md border">
              <div className="space-y-2 p-3">
                {diagnostics.map((item) => (
                  <div key={item.key} className="rounded-md border p-2">
                    <p className="text-sm font-medium break-all" data-allow-select="true">
                      {item.ok ? "OK" : "FAIL"} - {item.key}
                    </p>
                    <p className="text-sm text-muted-foreground break-all whitespace-pre-wrap" data-allow-select="true">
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
          className="self-start"
          onClick={clearLogs}
        >
          Clear Logs
        </Button>

        <ScrollArea className="h-64 rounded-md border bg-muted/30">
          <div className="space-y-1 p-3 font-mono text-xs">
            {logs.map((log, index) => (
              <div key={index} className="break-all whitespace-pre-wrap" data-allow-select="true">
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
