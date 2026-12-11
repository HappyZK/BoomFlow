import { memo, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { IconPlaceholder } from "@/components/ui/icons/icon-placeholder";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SHADCN_ITEM_RADIUS } from "@/features/boomflow/constants";
import type {
  BatchFileReceipt,
  FootprintCatalogItem,
  NormalizeOps,
  PinEditOp,
  TextEditOp
} from "@/features/boomflow/types";
import { cn } from "@/lib/utils";

import { fmtDim, type CompiledFootprint, type CompiledPin, type CompiledText } from "./geometry";

interface EditBatchPanelProps {
  activeItem: FootprintCatalogItem | null;
  footprint: CompiledFootprint | null;
  selectedPin: CompiledPin | null;
  checkedDraItems: FootprintCatalogItem[];
  padNames: string[];
  unit: "mm" | "mil";
  busy: boolean;
  onApplyDraEdits: (payload: {
    pinEdits: PinEditOp[];
    textEdits: TextEditOp[];
    createBackup: boolean;
    compilePsm: boolean;
  }) => Promise<boolean>;
  onBatchNormalize: (payload: {
    draPaths: string[];
    ops: NormalizeOps;
    createBackup: boolean;
    compilePsm: boolean;
  }) => Promise<BatchFileReceipt[]>;
  onBatchCompile: (draPaths: string[]) => void;
  onRefreshInBoard: (symbolName: string) => void;
  onOpenInAllegro: (draPath: string) => void;
}

function toMm(valStr: string, unit: "mm" | "mil"): number | null {
  const n = Number(valStr);
  if (!Number.isFinite(n)) return null;
  return unit === "mil" ? n * 0.0254 : n;
}

export const EditBatchPanel = memo(function EditBatchPanel({
  activeItem,
  footprint,
  selectedPin,
  checkedDraItems,
  padNames,
  unit,
  busy,
  onApplyDraEdits,
  onBatchNormalize,
  onBatchCompile,
  onRefreshInBoard,
  onOpenInAllegro
}: EditBatchPanelProps) {
  const [subTab, setSubTab] = useState<"single" | "batch">("single");
  const [createBackup, setCreateBackup] = useState(true);
  const [compilePsm, setCompilePsm] = useState(true);

  // Single-pin draft
  const [pinNum, setPinNum] = useState("");
  const [pinX, setPinX] = useState("0");
  const [pinY, setPinY] = useState("0");
  const [pinRot, setPinRot] = useState("0");
  const [pinPs, setPinPs] = useState("");

  // Single-text draft
  const [selTextIdx, setSelTextIdx] = useState<string>("");
  const [txtVal, setTxtVal] = useState("");
  const [txtX, setTxtX] = useState("0");
  const [txtY, setTxtY] = useState("0");
  const [txtRot, setTxtRot] = useState("0");
  const [txtTb, setTxtTb] = useState("1");

  const [pendingPins, setPendingPins] = useState<PinEditOp[]>([]);
  const [pendingTexts, setPendingTexts] = useState<TextEditOp[]>([]);

  // Batch normalize controls
  const [enSilkW, setEnSilkW] = useState(false);
  const [silkW, setSilkW] = useState("0.15");
  const [enTb, setEnTb] = useState(false);
  const [normTb, setNormTb] = useState("1");
  const [centerRef, setCenterRef] = useState(false);
  const [centerVal, setCenterVal] = useState(false);
  const [enOrigin, setEnOrigin] = useState(false);
  const [originMode, setOriginMode] = useState<"pins_center" | "pin1" | "place_bound_center">("pins_center");
  const [enRepPad, setEnRepPad] = useState(false);
  const [repFrom, setRepFrom] = useState("");
  const [repTo, setRepTo] = useState("");
  const [enHeight, setEnHeight] = useState(false);
  const [heightMax, setHeightMax] = useState("");
  const [receipts, setReceipts] = useState<BatchFileReceipt[]>([]);

  useEffect(() => {
    setPendingPins([]);
    setPendingTexts([]);
    setSelTextIdx("");
  }, [activeItem?.id]);

  useEffect(() => {
    if (!selectedPin) return;
    setPinNum(selectedPin.num);
    setPinX(fmtDim(selectedPin.x, unit, 3));
    setPinY(fmtDim(selectedPin.y, unit, 3));
    setPinRot(String(selectedPin.r));
    setPinPs(selectedPin.ps);
  }, [selectedPin, unit]);

  const activeText: CompiledText | null =
    footprint && selTextIdx !== "" ? footprint.texts[Number(selTextIdx)] || null : null;

  useEffect(() => {
    if (!activeText) return;
    setTxtVal(activeText.text);
    setTxtX(fmtDim(activeText.x, unit, 3));
    setTxtY(fmtDim(activeText.y, unit, 3));
    setTxtRot(String(activeText.r));
    setTxtTb(activeText.tb || "1");
  }, [activeText, unit]);

  const stagePinUpdate = () => {
    if (!selectedPin) return;
    const xMm = toMm(pinX, unit);
    const yMm = toMm(pinY, unit);
    const rot = Number(pinRot);
    if (xMm === null || yMm === null || !Number.isFinite(rot)) {
      toast.error("请输入有效的坐标与角度数值");
      return;
    }
    const op: PinEditOp = {
      op: "update",
      origNumber: selectedPin.num,
      origXMm: selectedPin.x,
      origYMm: selectedPin.y,
      number: pinNum.trim(),
      xMm,
      yMm,
      rotation: rot,
      padstack: pinPs.trim()
    };
    setPendingPins((prev) => [
      ...prev.filter(
        (p) =>
          !(
            p.op !== "add" &&
            p.origNumber === selectedPin.num &&
            Math.hypot(p.origXMm - selectedPin.x, p.origYMm - selectedPin.y) < 0.01
          )
      ),
      op
    ]);
  };

  const stagePinAdd = () => {
    const xMm = toMm(pinX, unit);
    const yMm = toMm(pinY, unit);
    const rot = Number(pinRot);
    if (xMm === null || yMm === null || !Number.isFinite(rot) || !pinPs.trim()) {
      toast.error("新增引脚需填写有效坐标、角度与焊盘名");
      return;
    }
    setPendingPins((prev) => [
      ...prev,
      {
        op: "add",
        origNumber: "",
        origXMm: 0,
        origYMm: 0,
        number: pinNum.trim() || String((footprint?.pins.length || 0) + prev.length + 1),
        xMm,
        yMm,
        rotation: rot,
        padstack: pinPs.trim()
      }
    ]);
  };

  const stagePinDelete = () => {
    if (!selectedPin) return;
    setPendingPins((prev) => [
      ...prev.filter(
        (p) =>
          !(
            p.op !== "add" &&
            p.origNumber === selectedPin.num &&
            Math.hypot(p.origXMm - selectedPin.x, p.origYMm - selectedPin.y) < 0.01
          )
      ),
      {
        op: "delete",
        origNumber: selectedPin.num,
        origXMm: selectedPin.x,
        origYMm: selectedPin.y,
        number: selectedPin.num,
        xMm: selectedPin.x,
        yMm: selectedPin.y,
        rotation: selectedPin.r,
        padstack: selectedPin.ps
      }
    ]);
  };

  const stageTextUpdate = () => {
    if (!activeText) return;
    const xMm = toMm(txtX, unit);
    const yMm = toMm(txtY, unit);
    const rot = Number(txtRot);
    if (xMm === null || yMm === null || !Number.isFinite(rot)) {
      toast.error("请输入有效的字符坐标与角度");
      return;
    }
    setPendingTexts((prev) => [
      ...prev.filter((t) => !(t.layer === activeText.lyName && t.origText === activeText.text)),
      {
        op: "update",
        layer: activeText.lyName,
        origText: activeText.text,
        origXMm: activeText.x,
        origYMm: activeText.y,
        text: txtVal,
        xMm,
        yMm,
        rotation: rot,
        justify: activeText.j.toLowerCase(),
        mirrored: activeText.m,
        textBlock: txtTb.trim() || "1"
      }
    ]);
  };

  const handleSaveSingle = async () => {
    if (pendingPins.length === 0 && pendingTexts.length === 0) return;
    const ok = await onApplyDraEdits({
      pinEdits: pendingPins,
      textEdits: pendingTexts,
      createBackup,
      compilePsm
    });
    if (ok) {
      setPendingPins([]);
      setPendingTexts([]);
    }
  };

  const handleRunBatch = async () => {
    if (checkedDraItems.length === 0) {
      toast.error("请先在左侧勾选至少一个含 .dra 的封装");
      return;
    }
    const ops: NormalizeOps = {
      centerRefDes: centerRef,
      centerValue: centerVal
    };
    if (enSilkW) {
      const wMm = toMm(silkW, unit);
      if (!wMm || wMm <= 0) {
        toast.error("丝印线宽必须大于 0");
        return;
      }
      ops.silkWidthMm = wMm;
    }
    if (enTb && normTb.trim()) ops.refDesTextBlock = normTb.trim();
    if (enOrigin) ops.originMode = originMode;
    if (enRepPad) {
      if (!repFrom.trim() || !repTo.trim()) {
        toast.error("请填写原焊盘名与目标焊盘名");
        return;
      }
      ops.replacePadFrom = repFrom.trim();
      ops.replacePadTo = repTo.trim();
    }
    if (enHeight && heightMax.trim()) ops.placeBoundHeightMax = heightMax.trim();
    if (
      !ops.silkWidthMm &&
      !ops.refDesTextBlock &&
      !ops.centerRefDes &&
      !ops.centerValue &&
      !ops.originMode &&
      !ops.replacePadFrom &&
      !ops.placeBoundHeightMax
    ) {
      toast.error("请至少勾选一项规范化规则");
      return;
    }
    const res = await onBatchNormalize({
      draPaths: checkedDraItems.map((i) => i.draPath as string),
      ops,
      createBackup,
      compilePsm
    });
    setReceipts(res);
  };

  const pendingCount = pendingPins.length + pendingTexts.length;
  const datalistId = "bfh-pad-names-list";
  const visiblePadSuggestions = useMemo(() => {
    const q = (subTab === "single" ? pinPs : repTo || repFrom).trim().toLowerCase();
    if (!q) return padNames.slice(0, 80);
    const matches: string[] = [];
    for (const name of padNames) {
      if (name.toLowerCase().includes(q)) {
        matches.push(name);
        if (matches.length >= 80) break;
      }
    }
    return matches;
  }, [padNames, subTab, pinPs, repFrom, repTo]);

  return (
    <div className="space-y-3 text-xs">
      <datalist id={datalistId}>
        {visiblePadSuggestions.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <Tabs value={subTab} onValueChange={(v) => setSubTab(v as "single" | "batch")}>
        <TabsList className="grid h-7 w-full grid-cols-2">
          <TabsTrigger value="single" className="text-xs">
            单件微调
            {pendingCount > 0 && (
              <Badge variant="secondary" className="ml-1 h-4 px-1 font-mono text-[10px]">
                {pendingCount}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="batch" className="text-xs">
            批量规范 ({checkedDraItems.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="single" className="mt-3 space-y-3">
          {!activeItem || !activeItem.draPath ? (
            <div className={cn("border border-dashed border-border p-3 text-muted-foreground", SHADCN_ITEM_RADIUS)}>
              {activeItem
                ? "该条目仅有 .psm 编译产物，缺少同名 .dra 源文件，仅支持只读预览/对比。"
                : "请先选择一个含 .dra 的封装。"}
            </div>
          ) : (
            <>
              {/* Pin editor */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium">焊盘 / 引脚微调</span>
                  <span className="text-[11px] text-muted-foreground">
                    {selectedPin ? `已选 Pin ${selectedPin.num || "MECH"}` : "在画布点选焊盘"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <Label className="text-[11px] text-muted-foreground">引脚号</Label>
                    <Input value={pinNum} onChange={(e) => setPinNum(e.target.value)} className="h-7 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">旋转 (°)</Label>
                    <Input value={pinRot} onChange={(e) => setPinRot(e.target.value)} className="h-7 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">X ({unit})</Label>
                    <Input value={pinX} onChange={(e) => setPinX(e.target.value)} className="h-7 font-mono text-xs" />
                  </div>
                  <div>
                    <Label className="text-[11px] text-muted-foreground">Y ({unit})</Label>
                    <Input value={pinY} onChange={(e) => setPinY(e.target.value)} className="h-7 font-mono text-xs" />
                  </div>
                </div>
                <div>
                  <Label className="text-[11px] text-muted-foreground">Padstack 焊盘名</Label>
                  <Input
                    list={datalistId}
                    value={pinPs}
                    onChange={(e) => setPinPs(e.target.value)}
                    placeholder="输入或选择本地 .pad"
                    className="h-7 font-mono text-xs"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="secondary" className="h-7 flex-1 text-[11px]" disabled={!selectedPin} onClick={stagePinUpdate}>
                    暂存修改
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={stagePinAdd}>
                    + 新增
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px] text-destructive" disabled={!selectedPin} onClick={stagePinDelete}>
                    删除
                  </Button>
                </div>
              </div>

              <Separator />

              {/* Text editor */}
              <div className="space-y-2">
                <span className="font-medium">位号 / 字符编辑</span>
                <Select value={selTextIdx} onValueChange={setSelTextIdx}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue placeholder="选择要修改的字符..." />
                  </SelectTrigger>
                  <SelectContent>
                    {(footprint?.texts || []).map((t) => (
                      <SelectItem key={t.idx} value={String(t.idx)} className="font-mono text-xs">
                        {t.text} ({t.lyName.split("/").pop()})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {activeText && (
                  <>
                    <Input value={txtVal} onChange={(e) => setTxtVal(e.target.value)} className="h-7 font-mono text-xs" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <Label className="text-[11px] text-muted-foreground">X ({unit})</Label>
                        <Input value={txtX} onChange={(e) => setTxtX(e.target.value)} className="h-7 font-mono text-xs" />
                      </div>
                      <div>
                        <Label className="text-[11px] text-muted-foreground">Y ({unit})</Label>
                        <Input value={txtY} onChange={(e) => setTxtY(e.target.value)} className="h-7 font-mono text-xs" />
                      </div>
                      <div>
                        <Label className="text-[11px] text-muted-foreground">旋转 (°)</Label>
                        <Input value={txtRot} onChange={(e) => setTxtRot(e.target.value)} className="h-7 font-mono text-xs" />
                      </div>
                      <div>
                        <Label className="text-[11px] text-muted-foreground">TextBlock</Label>
                        <Input value={txtTb} onChange={(e) => setTxtTb(e.target.value)} className="h-7 font-mono text-xs" />
                      </div>
                    </div>
                    <Button type="button" size="sm" variant="secondary" className="h-7 w-full text-[11px]" onClick={stageTextUpdate}>
                      暂存字符修改
                    </Button>
                  </>
                )}
              </div>

              {/* Pending edits queue */}
              {pendingCount > 0 && (
                <div className={cn("space-y-1 border border-primary/40 bg-primary/5 p-2", SHADCN_ITEM_RADIUS)}>
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span>待写入变更 ({pendingCount})</span>
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setPendingPins([]);
                        setPendingTexts([]);
                      }}
                    >
                      清空
                    </button>
                  </div>
                  {pendingPins.map((p, idx) => (
                    <div key={`pp-${idx}`} className="flex items-center justify-between gap-1 font-mono text-[11px]">
                      <span className="truncate">
                        {p.op === "delete"
                          ? `− 删 Pin ${p.origNumber}`
                          : p.op === "add"
                            ? `+ 增 Pin ${p.number} (${p.padstack})`
                            : `~ Pin ${p.origNumber}${p.number !== p.origNumber ? `→${p.number}` : ""} (${fmtDim(p.xMm, unit, 2)},${fmtDim(p.yMm, unit, 2)})`}
                      </span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setPendingPins((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {pendingTexts.map((t, idx) => (
                    <div key={`pt-${idx}`} className="flex items-center justify-between gap-1 font-mono text-[11px]">
                      <span className="truncate">~ 字 "{t.text}" TB{t.textBlock}</span>
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setPendingTexts((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <Separator />

              <div className="space-y-2">
                <label className="flex cursor-pointer items-center justify-between">
                  <span>修改前备份至 .boomflow_backup</span>
                  <Switch checked={createBackup} onCheckedChange={setCreateBackup} />
                </label>
                <label className="flex cursor-pointer items-center justify-between">
                  <span>保存后同步编译 .psm</span>
                  <Switch checked={compilePsm} onCheckedChange={setCompilePsm} />
                </label>
                <Button type="button" size="sm" className="h-8 w-full text-xs" disabled={busy || pendingCount === 0} onClick={() => void handleSaveSingle()}>
                  <IconPlaceholder lucide="Save" hugeicons="FloppyDiskIcon" remixicon="RiSaveLine" className="mr-1.5 size-3.5" />
                  {busy ? "Allegro 写入中..." : `写入保存 .dra (${pendingCount})`}
                </Button>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={busy} onClick={() => onRefreshInBoard(activeItem.name)}>
                    刷新当前 .brd
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onOpenInAllegro(activeItem.draPath as string)}>
                    Allegro 精修
                  </Button>
                </div>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="batch" className="mt-3 space-y-2.5">
          <div className="text-[11px] text-muted-foreground">
            对左侧已勾选的 <span className="font-mono font-medium text-foreground">{checkedDraItems.length}</span> 个 `.dra` 批量执行规范化（自动跳过实心极性圆点以免改坏一脚标）。
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={enSilkW} onCheckedChange={(v) => setEnSilkW(v === true)} />
                <span>统一丝印线宽 ({unit})</span>
              </label>
              {enSilkW && (
                <Input value={silkW} onChange={(e) => setSilkW(e.target.value)} placeholder={unit === "mil" ? "6" : "0.15"} className="h-7 font-mono text-xs" />
              )}
            </div>

            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={enTb} onCheckedChange={(v) => setEnTb(v === true)} />
                <span>统一位号 / 值 TextBlock 编号</span>
              </label>
              {enTb && (
                <Input value={normTb} onChange={(e) => setNormTb(e.target.value)} placeholder="1" className="h-7 font-mono text-xs" />
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={centerRef} onCheckedChange={(v) => setCenterRef(v === true)} />
              <span>REF DES 位号归中到 (0, 0)</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2">
              <Checkbox checked={centerVal} onCheckedChange={(v) => setCenterVal(v === true)} />
              <span>COMPONENT VALUE 归中到 (0, 0)</span>
            </label>

            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={enOrigin} onCheckedChange={(v) => setEnOrigin(v === true)} />
                <span>原点归一</span>
              </label>
              {enOrigin && (
                <Select value={originMode} onValueChange={(v) => setOriginMode(v as typeof originMode)}>
                  <SelectTrigger className="h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pins_center">全部焊盘几何中心</SelectItem>
                    <SelectItem value="pin1">Pin 1 / A1 中心</SelectItem>
                    <SelectItem value="place_bound_center">PLACE_BOUND 中心</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={enRepPad} onCheckedChange={(v) => setEnRepPad(v === true)} />
                <span>批量替换焊盘 Padstack</span>
              </label>
              {enRepPad && (
                <div className="grid grid-cols-1 gap-1">
                  <Input list={datalistId} value={repFrom} onChange={(e) => setRepFrom(e.target.value)} placeholder="原焊盘名（忽略大小写）" className="h-7 font-mono text-xs" />
                  <Input list={datalistId} value={repTo} onChange={(e) => setRepTo(e.target.value)} placeholder="替换为新焊盘名" className="h-7 font-mono text-xs" />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={enHeight} onCheckedChange={(v) => setEnHeight(v === true)} />
                <span>补填 PLACE_BOUND 最大高度</span>
              </label>
              {enHeight && (
                <Input value={heightMax} onChange={(e) => setHeightMax(e.target.value)} placeholder="例如 1.20 mm" className="h-7 font-mono text-xs" />
              )}
            </div>
          </div>

          <Separator />

          <label className="flex cursor-pointer items-center justify-between">
            <span>修改前自动备份 .dra</span>
            <Switch checked={createBackup} onCheckedChange={setCreateBackup} />
          </label>
          <label className="flex cursor-pointer items-center justify-between">
            <span>修改后同步编译 .psm</span>
            <Switch checked={compilePsm} onCheckedChange={setCompilePsm} />
          </label>

          <div className="space-y-1.5">
            <Button type="button" size="sm" className="h-8 w-full text-xs" disabled={busy || checkedDraItems.length === 0} onClick={() => void handleRunBatch()}>
              {busy ? "批量执行中..." : `执行批量规范 (${checkedDraItems.length})`}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 w-full text-[11px]"
              disabled={busy || checkedDraItems.length === 0}
              onClick={() => onBatchCompile(checkedDraItems.map((i) => i.draPath as string))}
            >
              仅重编所选 .psm ({checkedDraItems.length})
            </Button>
          </div>

          {receipts.length > 0 && (
            <ScrollArea className={cn("max-h-40 border border-border bg-muted/25 p-2 font-mono text-[11px]", SHADCN_ITEM_RADIUS)}>
              <div className="space-y-1 pr-2">
                {receipts.map((r) => (
                  <div key={r.draPath} className="flex items-start justify-between gap-1.5">
                    <span className={cn("truncate", r.ok ? "text-foreground" : "text-destructive")} title={r.message}>
                      {r.ok ? "✓" : "✗"} {r.name}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{r.message}</span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
});
