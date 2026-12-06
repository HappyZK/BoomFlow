import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Input } from "@/components/ui/input";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useAppStore } from "@/features/boomflow/store";
import type {
  AutoDetectAllegroResult,
  DiagnoseResult,
  InstallResult,
} from "@/features/boomflow/types";
import { resolveError } from "@/features/boomflow/utils";

interface StartupBridgeSetupDialogProps {
  ready: boolean;
}

const STARTUP_BRIDGE_PROMPT_DISMISSED_KEY = "boomflow-startup-bridge-prompt-dismissed";
const STARTUP_BRIDGE_CHECKED_VERSION_KEY = "boomflow-startup-bridge-checked-version";
const APP_VERSION = import.meta.env.PACKAGE_VERSION;

function detectFound(result: AutoDetectAllegroResult | null): boolean {
  return Boolean(result?.found && result.path);
}

function isPromptDismissedForVersion(): boolean {
  return typeof window !== "undefined" &&
    window.localStorage.getItem(STARTUP_BRIDGE_PROMPT_DISMISSED_KEY) === APP_VERSION;
}

function isBridgeCheckedForVersion(): boolean {
  return typeof window !== "undefined" &&
    window.localStorage.getItem(STARTUP_BRIDGE_CHECKED_VERSION_KEY) === APP_VERSION;
}

function rememberBridgeChecked() {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STARTUP_BRIDGE_CHECKED_VERSION_KEY, APP_VERSION);
  }
}

function rememberPromptDismissed() {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STARTUP_BRIDGE_PROMPT_DISMISSED_KEY, APP_VERSION);
  }
}

function forgetPromptDismissed() {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(STARTUP_BRIDGE_PROMPT_DISMISSED_KEY);
  }
}

function formatInstallResult(result: InstallResult, t: (key: string) => string): string {
  const parts = [
    `${t("settings:installStatus")}: ${result.status ? String(result.status) : t("settings:installStatusCompleted")}.`,
  ];
  const cadenceVersions = Array.isArray(result.cadenceVersions) ? result.cadenceVersions : [];
  const ilinitPaths = Array.isArray(result.ilinitPaths) ? result.ilinitPaths : [];
  const captureAutoloadPaths = Array.isArray(result.captureAutoloadPaths) ? result.captureAutoloadPaths : [];
  const warnings = Array.isArray(result.warnings) ? result.warnings : [];
  if (cadenceVersions.length) parts.push(`Cadence: ${cadenceVersions.join(", ")}.`);
  if (ilinitPaths.length) parts.push(`Allegro patched: ${ilinitPaths.length}.`);
  if (captureAutoloadPaths.length) parts.push(`Capture patched: ${captureAutoloadPaths.length}.`);
  if (warnings.length) parts.push(`Warnings: ${warnings.length}.`);
  return parts.join(" ");
}

function bridgeNeedsSetup(diagnose: DiagnoseResult | null): boolean {
  if (!diagnose || !Array.isArray(diagnose.checks)) {
    return true;
  }
  const bridgeChecks = diagnose.checks.filter((check) =>
    check.key === "boomflowMainIl" || check.key === "captureBridgeTcl"
  );
  return bridgeChecks.length === 0 || bridgeChecks.some((check) => !check.ok);
}

export function StartupBridgeSetupDialog({ ready }: StartupBridgeSetupDialogProps) {
  const { t } = useTranslation(["settings", "common"]);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const form = useAppStore((s) => s.form);
  const busy = useAppStore((s) => s.busy);
  const autoDetectAllegro = useAppStore((s) => s.autoDetectAllegro);
  const autoDetectCapture = useAppStore((s) => s.autoDetectCapture);
  const setupBridge = useAppStore((s) => s.setupBridge);
  const pickDirectory = useAppStore((s) => s.pickDirectory);
  const setForm = useAppStore((s) => s.setForm);
  const appendLog = useAppStore((s) => s.appendLog);
  const checkedRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [manualPath, setManualPath] = useState("");
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!ready || !bridgeAvailable || checkedRef.current) {
      return;
    }
    checkedRef.current = true;

    let cancelled = false;

    async function runStartupSetup() {
      setChecking(true);
      appendLog("[setup] First launch bridge setup check started.");
      try {
        const diagnose = await boomflowApi.diagnose();

        if (cancelled) {
          return;
        }

        if (!bridgeNeedsSetup(diagnose)) {
          if (isBridgeCheckedForVersion()) {
            appendLog("[setup] Bridge is already configured.");
            forgetPromptDismissed();
            return;
          }

          appendLog("[setup] Bridge is configured; refreshing bridge entries for this app version.");
          const result = await setupBridge();
          if (!cancelled && result) {
            rememberBridgeChecked();
            forgetPromptDismissed();
            toast.success(t("settings:installCompleted"), {
              description: formatInstallResult(result, t),
            });
          }
          return;
        }

        const [allegroResult, captureResult] = await Promise.all([
          autoDetectAllegro({ silent: true, persist: false }),
          autoDetectCapture({ silent: true, persist: false }),
        ]);

        if (cancelled) {
          return;
        }

        if (detectFound(allegroResult) || detectFound(captureResult)) {
          appendLog("[setup] Cadence detected on first launch; installing bridge.");
          const result = await setupBridge({
            allegroExe: allegroResult?.path,
            captureExe: captureResult?.path,
          });
          if (!cancelled && result) {
            rememberBridgeChecked();
            forgetPromptDismissed();
            toast.success(t("settings:installCompleted"), {
              description: formatInstallResult(result, t),
            });
          }
          return;
        }

        if (isPromptDismissedForVersion()) {
          appendLog("[setup] First launch bridge setup prompt is dismissed for this version.");
          return;
        }

        appendLog("[setup] Cadence auto-detect failed on first launch.");
        setManualPath(form.cadenceRoot.trim());
        setOpen(true);
      } catch (error) {
        if (cancelled) {
          return;
        }
        const resolved = resolveError(error, "STARTUP_BRIDGE_SETUP_ERROR");
        appendLog(`[setup] First launch bridge setup failed: ${resolved.message}`);
        setErrorMessage(resolved.message);
        setManualPath(form.cadenceRoot.trim());
        setOpen(true);
      } finally {
        if (!cancelled) {
          setChecking(false);
        }
      }
    }

    void runStartupSetup();

    return () => {
      cancelled = true;
    };
  }, [
    appendLog,
    autoDetectAllegro,
    autoDetectCapture,
    bridgeAvailable,
    form,
    ready,
    setupBridge,
    t,
  ]);

  async function handleBrowse() {
    const selected = await pickDirectory();
    if (selected) {
      setManualPath(selected);
      setErrorMessage("");
    }
  }

  async function handleInstall() {
    const cadenceRoot = manualPath.trim();
    if (!cadenceRoot) {
      setErrorMessage(t("settings:firstLaunchBridgePathRequired"));
      return;
    }

    setInstalling(true);
    setErrorMessage("");
    setForm((previous) => ({
      ...previous,
      cadenceRoot,
    }));

    try {
      const result = await setupBridge({ cadenceRoot });
      if (result) {
        rememberBridgeChecked();
        toast.success(t("settings:installCompleted"), {
          description: formatInstallResult(result, t),
        });
      }
      forgetPromptDismissed();
      setOpen(false);
    } catch (error) {
      const resolved = resolveError(error, "STARTUP_BRIDGE_SETUP_ERROR");
      setErrorMessage(resolved.message || t("settings:checkProcessLog"));
      toast.error(t("settings:installFailed"), {
        description: resolved.message || t("settings:checkProcessLog"),
      });
    } finally {
      setInstalling(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!installing) {
          if (!nextOpen) {
            rememberPromptDismissed();
          }
          setOpen(nextOpen);
        }
      }}
    >
      <DialogContent className="max-w-lg" showCloseButton={!installing}>
        <DialogHeader>
          <DialogTitle>{t("settings:firstLaunchBridgeTitle")}</DialogTitle>
          <DialogDescription>
            {checking
              ? t("settings:firstLaunchBridgeChecking")
              : t("settings:firstLaunchBridgeDesc")}
          </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="startup-cadence-root">
              {t("settings:cadenceRoot")}
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                id="startup-cadence-root"
                className="flex-1"
                value={manualPath}
                onChange={(event) => {
                  setManualPath(event.target.value);
                  setErrorMessage("");
                }}
                placeholder={t("settings:cadenceRootPlaceholder")}
                disabled={installing}
              />
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                onClick={() => void handleBrowse()}
                disabled={installing}
              >
                <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                {t("common:browse")}
              </Button>
            </div>
            <FieldDescription>
              {t("settings:firstLaunchBridgePathHelp")}
            </FieldDescription>
            {errorMessage ? <FieldError>{errorMessage}</FieldError> : null}
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              rememberPromptDismissed();
              setOpen(false);
            }}
            disabled={installing}
          >
            {t("settings:firstLaunchBridgeLater")}
          </Button>
          <Button
            type="button"
            onClick={() => void handleInstall()}
            disabled={busy || installing}
          >
            <IconPlaceholder lucide="Wrench" hugeicons="Wrench01Icon" remixicon="RiToolsLine" />
            {installing ? t("common:applying") : t("settings:fixBridge")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
