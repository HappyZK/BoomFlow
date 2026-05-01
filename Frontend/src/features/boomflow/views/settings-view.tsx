import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SelectGroup,
} from "@/components/ui/select";

import {
  FONT_OPTIONS,
  ICON_LIBRARY_OPTIONS,
  type FontName,
  type IconLibraryName,
  PRESETS,
  type PresetName,
  type StyleName
} from "@/components/style-options";
import {
  useStyle
} from "@/components/style-context";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
  FieldSet
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { AppFormState, ResourceUpdateStatus } from "@/features/boomflow/types";
import { useAppStore } from "@/features/boomflow/store";

const STYLE_OPTIONS: Array<{
  value: StyleName;
  label: string;
  description: string;
}> = [
    {
      value: "nova",
      label: "Nova",
      description: "Compact layout with reduced padding."
    },
    {
      value: "vega",
      label: "Vega",
      description: "Classic look with generous spacing."
    },
    {
      value: "lyra",
      label: "Lyra",
      description: "Minimal and sharp with lighter visual weight."
    },
    {
      value: "maia",
      label: "Maia",
      description: "Rounded and warm with larger spacing."
    },
    {
      value: "mira",
      label: "Mira",
      description: "Dense and compact with small-radius controls."
    },
    {
      value: "luma",
      label: "Luma",
      description: "Rounded geometry with soft elevation and breathable layouts."
    },
    {
      value: "sera",
      label: "Sera",
      description: "Editorial and typographic."
    }
  ];

function formatBytes(bytes: number | undefined): string {
  const value = Number(bytes || 0);
  if (!Number.isFinite(value) || value <= 0) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  let size = value;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  const fixed = size >= 100 || unitIndex === 0 ? 0 : size >= 10 ? 1 : 2;
  return `${size.toFixed(fixed)} ${units[unitIndex]}`;
}

function resolveResourceUpdatePhaseLabel(status: ResourceUpdateStatus | null, t: (key: string) => string): string {
  switch (status?.phase) {
    case "disabled": return t("disabled");
    case "idle": return t("ready");
    case "checking": return t("checking");
    case "available": return t("updateAvailable");
    case "not-available": return t("upToDate");
    case "downloading": return t("downloading");
    case "downloaded": return t("readyToApply");
    case "applying": return t("applying");
    case "error": return t("error");
    default: return t("unknown");
  }
}

export function SettingsView() {
  const form = useAppStore((s) => s.form);
  const setForm = useAppStore((s) => s.setForm);
  const busy = useAppStore((s) => s.busy);
  const bridgeAvailable = useAppStore((s) => s.bridgeAvailable);
  const resourceUpdateStatus = useAppStore((s) => s.resourceUpdateStatus);
  const resourceUpdateBusy = useAppStore((s) => s.resourceUpdateBusy);
  const logs = useAppStore((s) => s.logs);
  const clearLogs = useAppStore((s) => s.clearLogs);

  const {
    handleSettingsAutoDetect: autoDetectAllegro,
    handleSettingsAutoDetectCapture: autoDetectCapture,
    handleSettingsBrowseExecutable: pickExecutable,
    handleSettingsBrowseCaptureExecutable: pickCaptureExecutable,
    handleSettingsSave: saveSettings,
    handleSettingsDiagnose: runDiagnose,
    handleSettingsInstall: runInstall,
    loadResourceUpdateStatus,
    refreshResourceUpdateStatus,
    checkForResourceUpdates,
    downloadResourceUpdate,
    applyResourceUpdate
  } = useAppStore.getState();

  const { t, i18n } = useTranslation("settings");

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

  // const activePresetDescription =
  //   preset === "custom"
  //     ? t("customPreset")
  //     : PRESETS.find((presetOption) => presetOption.name === preset)?.description || t("custom");

  useEffect(() => {
    if (!bridgeAvailable || resourceUpdateStatus !== null) {
      return;
    }
    void loadResourceUpdateStatus();
  }, [bridgeAvailable, resourceUpdateStatus, loadResourceUpdateStatus]);

  return (
    <Field>
      {/* <CardContent> */}
      {/* ── Accordion 折叠区 ── */}
      <Accordion
        key={style}
        type="multiple"
        className="[&_[data-slot=accordion-content]>div]:!h-auto style-vega:gap-2 style-nova:gap-2 style-lyra:gap-2">

        {/* ── 运行环境 ── */}
        <AccordionItem value="runtime" className="style-vega:rounded-lg style-vega:border style-nova:rounded-lg style-nova:border style-lyra:border">
          <AccordionTrigger className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">{t("runtimeBridge")}</AccordionTrigger>
          <AccordionContent className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">
            <FieldGroup>
              <FieldSet>
                <FieldDescription>{t("runtimeBridgeDesc")}</FieldDescription>
                {!bridgeAvailable ? (
                  <FieldDescription className="text-muted-foreground">
                    {t("bridgeUnavailablePreview")}
                  </FieldDescription>
                ) : null}

                <Field>
                  <FieldLabel htmlFor="allegroExe">{t("allegroExecutable")}</FieldLabel>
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
                      {t("autoDetect")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void pickExecutable()}
                      disabled={actionDisabled}
                    >
                      <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                      {t("browse")}
                    </Button>
                  </div>
                </Field>

                <Field>
                  <FieldLabel htmlFor="captureExe">{t("captureExecutable")}</FieldLabel>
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
                      {t("autoDetect")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void pickCaptureExecutable()}
                      disabled={actionDisabled}
                    >
                      <IconPlaceholder lucide="FolderOpen" hugeicons="FolderOpenIcon" remixicon="RiFolderOpenLine" />
                      {t("browse")}
                    </Button>
                  </div>
                </Field>

                <Field>
                  <FieldLabel htmlFor="componentLibraryUrl">{t("componentLibraryServer")}</FieldLabel>
                  <FieldDescription>
                    {t("componentLibraryServerDesc")}
                  </FieldDescription>
                  <Input
                    id="componentLibraryUrl"
                    value={form.componentLibraryUrl}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, componentLibraryUrl: event.target.value }))
                    }
                    placeholder="http://your-server:9091"
                  />
                </Field>

                <FieldSeparator />

                <Field>
                  <FieldLabel>{t("bridgeInstallation")}</FieldLabel>
                  <FieldDescription>
                    {t("bridgeInstallationDesc")}
                  </FieldDescription>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => void runInstall()} disabled={actionDisabled}>
                      {t("installBridge")}
                    </Button>
                  </div>
                </Field>

                <FieldSeparator />

                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => void saveSettings()} disabled={actionDisabled}>
                    {t("save")}
                  </Button>
                  <Button type="button" onClick={() => void runDiagnose()} disabled={actionDisabled}>
                    {t("diagnose")}
                  </Button>
                </div>
              </FieldSet>
            </FieldGroup>
          </AccordionContent>
        </AccordionItem>

        {/* ── AI 识别 ── */}
        <AccordionItem value="ai" className="style-vega:rounded-lg style-vega:border style-nova:rounded-lg style-nova:border style-lyra:border">
          <AccordionTrigger className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">{t("aiRecognition")}</AccordionTrigger>
          <AccordionContent className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">
            <FieldGroup>
              <FieldSet>
                <FieldDescription>
                  {t("aiRecognitionDesc")}
                </FieldDescription>

                <Field>
                  <FieldLabel>{t("provider")}</FieldLabel>
                  <RadioGroup
                    value={form.aiProvider}
                    onValueChange={(value) => setForm((prev) => ({ ...prev, aiProvider: value as AppFormState["aiProvider"] }))}
                    className="grid grid-cols-2 gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="claude" id="ai-claude" />
                      <label htmlFor="ai-claude">Claude</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="openai" id="ai-openai" />
                      <label htmlFor="ai-openai">OpenAI</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="doubao" id="ai-doubao" />
                      <label htmlFor="ai-doubao">豆包 (Doubao)</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="qwen" id="ai-qwen" />
                      <label htmlFor="ai-qwen">通义千问</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="zhipu" id="ai-zhipu" />
                      <label htmlFor="ai-zhipu">智谱 GLM</label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="custom" id="ai-custom" />
                      <label htmlFor="ai-custom">{t("custom")}</label>
                    </div>
                  </RadioGroup>
                </Field>

                <Field>
                  <FieldLabel htmlFor="aiBaseUrl">{t("apiBaseUrl")} {form.aiProvider === "custom" ? "" : t("apiBaseUrlOptional")}</FieldLabel>
                  <Input
                    id="aiBaseUrl"
                    value={form.aiBaseUrl}
                    onChange={(event) => setForm((prev) => ({ ...prev, aiBaseUrl: event.target.value }))}
                    placeholder={
                      {
                        claude: "https://api.anthropic.com/v1/messages",
                        openai: "https://api.openai.com/v1/chat/completions",
                        doubao: "https://ark.cn-beijing.volces.com/api/v3/chat/completions",
                        qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
                        zhipu: "https://open.bigmodel.cn/api/paas/v4/chat/completions",
                        custom: "https://your-api.com/v1/chat/completions",
                      }[form.aiProvider] || ""
                    }
                    disabled={!bridgeAvailable}
                  />
                  <FieldDescription>{form.aiProvider === "custom" ? t("apiBaseUrlRequired") : t("apiBaseUrlDefault")}</FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="aiApiKey">{t("apiKey")}</FieldLabel>
                  <Input
                    id="aiApiKey"
                    type="password"
                    value={form.aiApiKey}
                    onChange={(event) => setForm((prev) => ({ ...prev, aiApiKey: event.target.value }))}
                    placeholder={
                      { claude: "sk-ant-...", openai: "sk-...", doubao: "...", qwen: "sk-...", zhipu: "...", custom: "..." }[form.aiProvider] || "..."
                    }
                    disabled={!bridgeAvailable}
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="aiModel">{t("modelOptional")}</FieldLabel>
                  <Input
                    id="aiModel"
                    value={form.aiModel}
                    onChange={(event) => setForm((prev) => ({ ...prev, aiModel: event.target.value }))}
                    placeholder={
                      {
                        claude: "claude-sonnet-4-20250514",
                        openai: "gpt-4o",
                        doubao: "doubao-1.5-thinking-pro-vision",
                        qwen: "qwen-vl-max",
                        zhipu: "glm-4v-flash",
                        custom: "",
                      }[form.aiProvider] || ""
                    }
                    disabled={!bridgeAvailable}
                  />
                  <FieldDescription>{t("modelDefault")}</FieldDescription>
                </Field>
              </FieldSet>
            </FieldGroup>
          </AccordionContent>
        </AccordionItem>

        {/* ── 主题 ── */}
        <AccordionItem value="theme" className="style-vega:rounded-lg style-vega:border style-nova:rounded-lg style-nova:border style-lyra:border">
          <AccordionTrigger className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">{t("theme")}</AccordionTrigger>
          <AccordionContent className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">
            <FieldGroup>
              <Field>
                <FieldLabel>{t("language")}</FieldLabel>
                <Select
                  value={i18n.language}
                  onValueChange={(value) => void i18n.changeLanguage(value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="en">English</SelectItem>
                      <SelectItem value="zh">简体中文</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <div className="space-y-6">
                <Field>
                  <FieldLabel>{t("preset")}</FieldLabel>
                  <Select
                    value={preset === "custom" ? undefined : preset}
                    onValueChange={(value) => {
                      if (PRESETS.some((presetOption) => presetOption.name === value)) {
                        applyPreset(value as PresetName);
                      }
                    }}
                  >
                    <SelectTrigger className="h-auto! w-full">
                      <SelectValue placeholder={t("customPreset")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {PRESETS.map((presetOption) => (
                          <SelectItem key={presetOption.name} value={presetOption.name}>
                            <Item size="xs" className="w-full p-0">
                              <ItemContent className="gap-0 normal-case">
                                <ItemTitle className="font-sans">{presetOption.title}</ItemTitle>
                                <ItemDescription className="text-xs font-normal tracking-normal">
                                  {presetOption.description}
                                </ItemDescription>
                              </ItemContent>
                            </Item>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel>{t("style")}</FieldLabel>
                  <Select
                    value={style}
                    onValueChange={(value) => {
                      if (STYLE_OPTIONS.some((option) => option.value === value)) {
                        setStyle(value as StyleName);
                      }
                    }}
                  >
                    <SelectTrigger className="h-auto! w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {STYLE_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            <Item size="xs" className="w-full p-0">
                              <ItemContent className="gap-0 normal-case">
                                <ItemTitle className="font-sans">{option.label}</ItemTitle>
                                <ItemDescription className="text-xs font-normal tracking-normal">
                                  {option.description}
                                </ItemDescription>
                              </ItemContent>
                            </Item>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel>{t("font")}</FieldLabel>
                  <Select
                    value={font}
                    onValueChange={(value) => {
                      if (FONT_OPTIONS.some((option) => option.value === value)) {
                        setFont(value as FontName);
                      }
                    }}
                  >
                    <SelectTrigger className="h-auto! w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {FONT_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            <Item size="xs" className="w-full p-0">
                              <ItemContent className="gap-0 normal-case">
                                <ItemTitle className="font-sans" style={{ fontFamily: option.family }}>
                                  {option.label}
                                </ItemTitle>
                                <ItemDescription className="text-xs font-normal tracking-normal">
                                  {option.family}
                                </ItemDescription>
                              </ItemContent>
                            </Item>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel>{t("iconLibrary")}</FieldLabel>
                  <Select
                    value={iconLibrary}
                    onValueChange={(value) => {
                      if (ICON_LIBRARY_OPTIONS.some((option) => option.value === value)) {
                        setIconLibrary(value as IconLibraryName);
                      }
                    }}
                  >
                    <SelectTrigger className="h-auto! w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {ICON_LIBRARY_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={option.value}>
                            <Item size="xs" className="w-full p-0">
                              <ItemContent className="gap-0 normal-case">
                                <ItemTitle className="font-sans">{option.label}</ItemTitle>
                                <ItemDescription className="text-xs font-normal tracking-normal">
                                  {option.description}
                                </ItemDescription>
                              </ItemContent>
                            </Item>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </FieldGroup>
          </AccordionContent>
        </AccordionItem>

        {/* ── 应用更新 ── */}
        <AccordionItem value="update" className="style-vega:rounded-lg style-vega:border style-nova:rounded-lg style-nova:border style-lyra:border">
          <AccordionTrigger className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">{t("appUpdate")}</AccordionTrigger>
          <AccordionContent className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">
            <FieldGroup>
              <FieldSet>
                <FieldDescription>
                  {t("appUpdateDesc")}
                </FieldDescription>

                <Field>
                  <FieldLabel>{t("status")}</FieldLabel>
                  <FieldDescription>
                    {resolveResourceUpdatePhaseLabel(resourceUpdateStatus, t)}
                    {resourceUpdateStatus?.devMode ? ` · ${t("devBuild")}` : ""}
                  </FieldDescription>
                  <FieldDescription className="text-xs">
                    {resourceUpdateStatus?.message || t("updaterStatusUnavailable")}
                  </FieldDescription>
                  {resourceUpdateStatus?.lastError ? (
                    <FieldDescription className="text-xs text-destructive">
                      {resourceUpdateStatus.lastError}
                    </FieldDescription>
                  ) : null}
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field>
                    <FieldLabel>{t("currentApp")}</FieldLabel>
                    <FieldDescription className="text-xs">
                      {resourceUpdateStatus?.currentVersion || "-"}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel>{t("pendingLatest")}</FieldLabel>
                    <FieldDescription className="text-xs">
                      {resourceUpdateStatus?.pendingVersion ||
                        resourceUpdateStatus?.availableVersion ||
                        "-"}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel>{t("feedTemplate")}</FieldLabel>
                    <FieldDescription className="break-all text-xs">
                      {resourceUpdateStatus?.feedUrl || "-"}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel>{t("downloadProgress")}</FieldLabel>
                    <FieldDescription className="text-xs">
                      {resourceUpdateStatus?.phase === "downloading" ||
                        resourceUpdateStatus?.pendingVersion
                        ? `${Number(resourceUpdateStatus?.downloadPercent || 0).toFixed(1)}% · ${formatBytes(resourceUpdateStatus?.transferredBytes)} / ${formatBytes(resourceUpdateStatus?.totalBytes)}`
                        : "-"}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel>{t("manifest")}</FieldLabel>
                    <FieldDescription className="break-all text-xs">
                      {resourceUpdateStatus?.manifestUrl || "-"}
                    </FieldDescription>
                  </Field>
                  <Field>
                    <FieldLabel>{t("baseAppVersion")}</FieldLabel>
                    <FieldDescription className="text-xs">
                      {resourceUpdateStatus?.appVersion || "-"}
                    </FieldDescription>
                  </Field>
                </div>

                <FieldDescription className="text-xs">
                  {t("startup")}: {resourceUpdateStatus?.autoCheckOnStart ? t("autoCheck") : t("manual")} · {t("download")}:{" "}
                  {resourceUpdateStatus?.autoDownload ? t("auto") : t("manual")} · {t("applyLabel")}:{" "}
                  {resourceUpdateStatus?.autoApplyOnNextStart ? t("nextLaunch") : t("manual")}
                </FieldDescription>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void refreshResourceUpdateStatus()}
                    disabled={resourceUpdateBusy || !bridgeAvailable}
                  >
                    {t("refreshStatus")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void checkForResourceUpdates()}
                    disabled={resourceUpdateBusy || !bridgeAvailable || !resourceUpdateStatus?.canCheck}
                  >
                    {t("checkForUpdates")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void downloadResourceUpdate()}
                    disabled={
                      resourceUpdateBusy || !bridgeAvailable || !resourceUpdateStatus?.canDownload
                    }
                  >
                    {t("downloadUpdate")}
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void applyResourceUpdate()}
                    disabled={resourceUpdateBusy || !bridgeAvailable || !resourceUpdateStatus?.canApply}
                  >
                    {t("applyRestart")}
                  </Button>
                </div>
              </FieldSet>
            </FieldGroup>
          </AccordionContent>
        </AccordionItem>

        {/* ── 运行日志 ── */}
        <AccordionItem value="log" className="style-vega:rounded-lg style-vega:border style-nova:rounded-lg style-nova:border style-lyra:border">
          <AccordionTrigger className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">{t("processLog")}</AccordionTrigger>
          <AccordionContent className="style-vega:px-4 style-nova:px-2.5 style-lyra:px-2">
            <FieldGroup>
              <FieldSet>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start"
                  onClick={clearLogs}
                >
                  {t("clearLogs")}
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
                        <div className="text-muted-foreground italic">{t("noLogs")}</div>
                      ) : null}
                    </div>
                  </ScrollArea>
                </Card>
              </FieldSet>
            </FieldGroup>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {/* </CardContent> */}
    </Field>
  );
}
