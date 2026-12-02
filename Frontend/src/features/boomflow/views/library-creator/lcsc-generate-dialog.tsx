import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { boomflowApi } from "@/features/boomflow/api/boomflow-api";
import { useAppStore } from "@/features/boomflow/store";
import type {
  LcscCadenceEnv,
  LcscGenerateResult,
  LcscProgressEvent,
} from "@/features/boomflow/types";
import {
  buildLcscGeneratePayload,
  defaultLcscLibName,
  loadLcscPrefs,
  saveLcscPrefs,
  type LcscPersistedPrefs,
} from "./lcsc-prefs";

interface LcscGenerateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lcscCodes: string[];
  cadenceEnv: LcscCadenceEnv | null;
  autoPlaceAfterGenerate?: boolean;
}

export function LcscGenerateDialog({
  open,
  onOpenChange,
  lcscCodes,
  cadenceEnv,
  autoPlaceAfterGenerate = false,
}: LcscGenerateDialogProps) {
  const captureBridgeReady = useAppStore(
    (s) => Boolean(s.captureBridgeStatus?.bridgeReady)
  );
  const [prefs, setPrefs] = useState<LcscPersistedPrefs>(loadLcscPrefs);
  const [libraryName, setLibraryName] = useState(defaultLcscLibName);
  const [autoPlace, setAutoPlace] = useState(autoPlaceAfterGenerate);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<LcscProgressEvent | null>(null);
  const [result, setResult] = useState<LcscGenerateResult | null>(null);
  const [placingCode, setPlacingCode] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      const loaded = loadLcscPrefs();
      setPrefs(
        autoPlaceAfterGenerate ? { ...loaded, generateOlb: true } : loaded
      );
      setAutoPlace(autoPlaceAfterGenerate && captureBridgeReady);
      setResult(null);
      setProgress(null);
    }
  }, [open, autoPlaceAfterGenerate, captureBridgeReady]);

  useEffect(() => {
    saveLcscPrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    if (!open) return;
    const unlisten = boomflowApi.onLcscProgress((entry) => {
      if (entry && typeof entry === "object") {
        setProgress(entry as LcscProgressEvent);
      }
    });
    return unlisten;
  }, [open]);

  const patch = useCallback(
    <K extends keyof LcscPersistedPrefs>(key: K, value: LcscPersistedPrefs[K]) => {
      setPrefs((prev) => ({ ...prev, [key]: value }));
    },
    []
  );

  const pickDir = useCallback(
    async (field: "outputDir" | "appendPcbDir" | "appendStepDir" | "appendDevicesDir") => {
      const dir = await boomflowApi.pickDirectory();
      if (dir) patch(field, dir);
    },
    [patch]
  );

  const pickOlb = useCallback(async () => {
    const file = await boomflowApi.pickOlbFile();
    if (file) patch("appendOlbFile", file);
  }, [patch]);

  const handlePlaceInCapture = useCallback(
    async (olbPath: string, symbolName: string, lcscCode: string) => {
      setPlacingCode(lcscCode);
      toast.info(`已调起 OrCAD Capture 放置 ${symbolName}，请切换到原理图点击放置（Esc 取消）`);
      try {
        const res = await boomflowApi.lcscPlaceInCapture({ olbPath, symbolName });
        if (res.placed === false) {
          toast.info(`已取消放置：${symbolName}`);
        } else {
          toast.success(`已成功放置到 OrCAD Capture：${symbolName}`);
        }
      } catch (err: unknown) {
        const meta = (err as { meta?: { message?: string; detail?: string } })?.meta;
        toast.error(meta?.message || "放置到 Capture 失败", {
          description: meta?.detail || (err instanceof Error ? err.message : undefined),
        });
      } finally {
        setPlacingCode(null);
      }
    },
    []
  );

  const handleGenerate = useCallback(async () => {
    if (lcscCodes.length === 0) {
      toast.warning("请先勾选至少一个立创器件。");
      return;
    }
    if (prefs.mode === "new" && !prefs.outputDir.trim()) {
      toast.warning("请先选择输出目录。");
      return;
    }
    if (
      prefs.mode === "append" &&
      !prefs.appendOlbFile.trim() &&
      !prefs.appendPcbDir.trim()
    ) {
      toast.warning("追加模式请至少指定一个已有 .olb 文件或 PCB 封装目录。");
      return;
    }

    setBusy(true);
    setResult(null);
    setProgress({
      stage: "init",
      current: 0,
      total: lcscCodes.length,
      lcscCode: "",
      message: "准备生成任务...",
    });

    const payload = buildLcscGeneratePayload(lcscCodes, libraryName, prefs);

    try {
      const res = await boomflowApi.lcscGenerateCadenceLib(payload);
      setResult(res);
      if (res.ok) {
        toast.success(
          `封装库生成完成（${res.components.length} 个器件，耗时 ${(res.elapsedMs / 1000).toFixed(1)}s）`
        );
      } else {
        toast.warning("生成已完成，但部分器件存在告警，请查看结果详情。");
      }

      // Phase 3.1: Auto-place directly into OrCAD Capture if requested
      if (
        autoPlace &&
        captureBridgeReady &&
        res.olbPath &&
        res.components.length > 0
      ) {
        const first = res.components[0];
        if (first && first.olbStatus !== "failed" && first.olbStatus !== "fallback_edif") {
          void handlePlaceInCapture(res.olbPath, first.symbolName, first.lcscCode);
        }
      }
    } catch (err: unknown) {
      const meta = (err as { meta?: { message?: string; detail?: string } })?.meta;
      toast.error(meta?.message || "封装库生成失败", {
        description: meta?.detail || (err instanceof Error ? err.message : undefined),
      });
    } finally {
      setBusy(false);
    }
  }, [lcscCodes, libraryName, prefs, autoPlace, captureBridgeReady, handlePlaceInCapture]);

  const handleOpenFolder = useCallback(async (targetPath?: string | null) => {
    if (!targetPath) return;
    try {
      await boomflowApi.openLocalPath({ path: targetPath });
    } catch (err: unknown) {
      toast.error("无法打开目录", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  }, []);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-lg max-h-[88vh] overflow-x-hidden overflow-y-auto p-4 sm:p-5">
        <DialogHeader className="min-w-0 pr-6 text-left">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            <span>生成 Cadence 封装库</span>
            <Badge variant="secondary" className="font-normal">
              {lcscCodes.length} 个器件
            </Badge>
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            后台无头编译 OrCAD 原理图库 (.olb) 与 Allegro PCB 封装 (.dra/.psm/.pad/.ssm)，并自动校准绑定 3D STEP。
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="space-y-4 py-1">
            {cadenceEnv && !cadenceEnv.detected && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs">
                  未检测到本机 Cadence 安装路径，请先在设置页配置路径；否则仅可降级输出 EDIF 文件。
                </AlertDescription>
              </Alert>
            )}

            {/* Mode Switch using standard shadcn Tabs */}
            <Tabs
              value={prefs.mode}
              onValueChange={(v) => !busy && patch("mode", v as "new" | "append")}
            >
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="new" disabled={busy}>
                  新建封装库目录
                </TabsTrigger>
                <TabsTrigger value="append" disabled={busy}>
                  追加到已有封装库
                </TabsTrigger>
              </TabsList>
            </Tabs>

            {prefs.mode === "new" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="lcsc-lib-name">库名称</Label>
                  <Input
                    id="lcsc-lib-name"
                    value={libraryName}
                    onChange={(e) => setLibraryName(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lcsc-out-dir">输出根目录</Label>
                  <div className="flex gap-2">
                    <Input
                      id="lcsc-out-dir"
                      value={prefs.outputDir}
                      onChange={(e) => patch("outputDir", e.target.value)}
                      placeholder="选择输出文件夹..."
                      disabled={busy}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => pickDir("outputDir")}
                      disabled={busy}
                    >
                      浏览
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-lg border p-3">
                <p className="text-xs text-muted-foreground">
                  追加前自动备份原 .olb 文件（生成 .olb.bak），默认跳过同名已有器件。
                </p>
                <div className="space-y-1.5">
                  <Label className="text-xs">OrCAD 原理图库 (.olb)</Label>
                  <div className="flex gap-2">
                    <Input
                      value={prefs.appendOlbFile}
                      onChange={(e) => patch("appendOlbFile", e.target.value)}
                      placeholder="选择已有 .olb 文件..."
                      disabled={busy}
                    />
                    <Button type="button" variant="outline" onClick={pickOlb} disabled={busy}>
                      浏览
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Allegro PCB 封装目录</Label>
                  <div className="flex gap-2">
                    <Input
                      value={prefs.appendPcbDir}
                      onChange={(e) => patch("appendPcbDir", e.target.value)}
                      placeholder="选择已有 Allegro 封装文件夹..."
                      disabled={busy}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => pickDir("appendPcbDir")}
                      disabled={busy}
                    >
                      浏览
                    </Button>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">3D STEP 模型目录（可选）</Label>
                  <div className="flex gap-2">
                    <Input
                      value={prefs.appendStepDir}
                      onChange={(e) => patch("appendStepDir", e.target.value)}
                      placeholder="留空则自动建 3D 子目录"
                      disabled={busy}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => pickDir("appendStepDir")}
                      disabled={busy}
                    >
                      浏览
                    </Button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-muted-foreground">同名冲突策略</span>
                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant={prefs.duplicatePolicy === "skip" ? "secondary" : "ghost"}
                      onClick={() => patch("duplicatePolicy", "skip")}
                      disabled={busy}
                    >
                      跳过已有
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant={prefs.duplicatePolicy === "overwrite" ? "secondary" : "ghost"}
                      onClick={() => patch("duplicatePolicy", "overwrite")}
                      disabled={busy}
                    >
                      覆盖更新
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Output Options */}
            <div className="rounded-md border p-3 space-y-2.5">
              <p className="text-xs font-medium">输出内容与选项</p>
              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.generateOlb}
                    onCheckedChange={(v) => patch("generateOlb", Boolean(v))}
                    disabled={busy}
                  />
                  <span>OrCAD Capture 原理图库 (.olb)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.generateAllegro}
                    onCheckedChange={(v) => patch("generateAllegro", Boolean(v))}
                    disabled={busy}
                  />
                  <span>Allegro PCB 封装 (.dra/.psm/.pad/.ssm)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.downloadStep}
                    onCheckedChange={(v) => patch("downloadStep", Boolean(v))}
                    disabled={busy}
                  />
                  <span>下载 3D STEP 模型 (.step)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.bindStep3d}
                    onCheckedChange={(v) => patch("bindStep3d", Boolean(v))}
                    disabled={busy || !prefs.downloadStep || !prefs.generateAllegro}
                  />
                  <span>Allegro 自动绑定 3D STEP (axlStepSet)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.stripLcedaLogo}
                    onCheckedChange={(v) => patch("stripLcedaLogo", Boolean(v))}
                    disabled={busy || !prefs.downloadStep}
                  />
                  <span>自动去除 3D 中的 LCEDA / EasyEDA Logo</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.thermalPasteWindowing}
                    onCheckedChange={(v) => patch("thermalPasteWindowing", Boolean(v))}
                    disabled={busy || !prefs.generateAllegro}
                  />
                  <span>大散热焊盘钢网分窗开孔 (~65%)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.downloadDatasheet}
                    onCheckedChange={(v) => patch("downloadDatasheet", Boolean(v))}
                    disabled={busy}
                  />
                  <span>同步下载 PDF 数据手册</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <Checkbox
                    checked={prefs.generateDevicesTxt}
                    onCheckedChange={(v) => patch("generateDevicesTxt", Boolean(v))}
                    disabled={busy}
                  />
                  <span>导出 devices/*.txt 描述文件</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                  <Checkbox
                    checked={prefs.nameCompat31}
                    onCheckedChange={(v) => patch("nameCompat31", Boolean(v))}
                    disabled={busy}
                  />
                  <span>31 字符经典封装名兼容模式（兼容 Cadence 16.6 老工程）</span>
                </label>
                {lcscCodes.length === 1 && prefs.generateOlb && (
                  <label
                    className="flex items-center gap-2 cursor-pointer border-t pt-2 sm:col-span-2"
                    title={
                      captureBridgeReady
                        ? undefined
                        : "请先启动 OrCAD Capture 并打开原理图页面"
                    }
                  >
                    <Checkbox
                      checked={autoPlace && captureBridgeReady}
                      onCheckedChange={(v) => setAutoPlace(Boolean(v))}
                      disabled={busy || !captureBridgeReady}
                    />
                    <span className={!captureBridgeReady ? "text-muted-foreground" : "font-medium"}>
                      生成后直接放入当前 OrCAD Capture 原理图
                      {!captureBridgeReady ? "（Capture 未连接）" : ""}
                    </span>
                  </label>
                )}
              </div>
            </div>

            {busy && progress && (
              <div className="rounded-md border bg-muted/40 p-3 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-medium">
                  <IconPlaceholder
                    lucide="Loader2"
                    hugeicons="Loading01Icon"
                    remixicon="RiLoader4Line"
                    className="size-3.5 animate-spin text-primary"
                  />
                  <span>{progress.message}</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  阶段：{progress.stage} ({progress.current}/{progress.total})
                </p>
              </div>
            )}
          </div>
        ) : (
          /* Result View */
          <div className="min-w-0 space-y-3 py-1">
            {/* Compact Summary Banner */}
            <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-emerald-700 dark:text-emerald-400">
                  生成完成 · {result.components.length} 个器件 ·{" "}
                  {(result.elapsedMs / 1000).toFixed(1)}s
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="shrink-0 bg-background/80"
                  onClick={() => handleOpenFolder(result.outputRoot)}
                >
                  <IconPlaceholder
                    lucide="FolderOpen"
                    hugeicons="Folder02Icon"
                    remixicon="RiFolderOpenLine"
                  />
                  <span>打开目录</span>
                </Button>
              </div>
              <div className="space-y-1 text-[11px] leading-snug text-muted-foreground">
                <p className="break-all font-mono">{result.outputRoot}</p>
                {result.olbPath && (
                  <p className="break-all border-t border-emerald-500/20 pt-1 font-mono">
                    <span className="mr-1 font-sans font-medium text-foreground/80">
                      OLB
                    </span>
                    {result.olbPath}
                  </p>
                )}
              </div>
            </div>

            {/* Per-component Result Cards (narrow-window friendly, zero horizontal scroll) */}
            <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
              {result.components.map((c) => (
                <div
                  key={c.lcscCode}
                  className="space-y-2 rounded-lg border bg-card p-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="truncate font-medium text-foreground"
                          title={c.symbolName}
                        >
                          {c.symbolName}
                        </span>
                        <Badge
                          variant="secondary"
                          className="shrink-0 font-mono text-[10px] font-normal"
                        >
                          {c.lcscCode}
                        </Badge>
                      </div>
                      <p
                        className="truncate font-mono text-[11px] text-muted-foreground"
                        title={c.footprintName}
                      >
                        {c.footprintName}
                      </p>
                    </div>
                    {result.olbPath && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="shrink-0 whitespace-nowrap"
                        disabled={
                          !captureBridgeReady ||
                          placingCode === c.lcscCode ||
                          c.olbStatus === "failed" ||
                          c.olbStatus === "fallback_edif"
                        }
                        title={
                          captureBridgeReady
                            ? "放置到当前 OrCAD Capture 原理图"
                            : "请先启动 OrCAD Capture 并打开原理图页面"
                        }
                        onClick={() =>
                          handlePlaceInCapture(
                            result.olbPath!,
                            c.symbolName,
                            c.lcscCode
                          )
                        }
                      >
                        {placingCode === c.lcscCode ? "放置中..." : "放入 Capture"}
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill prefix="OrCAD" status={c.olbStatus} />
                    <StatusPill prefix="Allegro" status={c.allegroStatus} />
                    <StatusPill prefix="3D" status={c.stepStatus} />
                  </div>
                </div>
              ))}
            </div>

            {result.warnings.length > 0 && (
              <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
                <p className="font-medium text-amber-700 dark:text-amber-400">提示与告警</p>
                {result.warnings.map((w, i) => (
                  <p key={i} className="break-words text-[11px] leading-relaxed text-muted-foreground">
                    · {w}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex-row justify-end gap-2">
          {result ? (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setResult(null)}>
                返回配置
              </Button>
              <Button type="button" size="sm" onClick={() => onOpenChange(false)}>
                完成
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={busy}
              >
                取消
              </Button>
              <Button type="button" size="sm" onClick={handleGenerate} disabled={busy}>
                {busy ? "正在生成..." : "开始生成封装库"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusPill({ prefix, status }: { prefix: string; status: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    created: { label: "已生成", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
    created_with_3d: { label: "已绑3D", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
    appended: { label: "已追加", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
    downloaded: { label: "已下载", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
    downloaded_cleaned: { label: "已去Logo", cls: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
    skipped_exists: { label: "已存在", cls: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
    skipped_duplicate: { label: "同批去重", cls: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
    reused_in_batch: { label: "同批复用", cls: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
    fallback_edif: { label: "EDIF降级", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
    partial_dra_only: { label: "仅.dra", cls: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
    unavailable: { label: "无数据", cls: "bg-muted text-muted-foreground" },
    disabled: { label: "未勾选", cls: "bg-muted text-muted-foreground" },
    failed: { label: "失败", cls: "bg-red-500/15 text-red-700 dark:text-red-400" },
  };
  const info = map[status] ?? { label: status, cls: "bg-muted text-muted-foreground" };
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10px] font-medium ${info.cls}`}
    >
      <span className="opacity-70">{prefix}</span>
      <span>{info.label}</span>
    </span>
  );
}
