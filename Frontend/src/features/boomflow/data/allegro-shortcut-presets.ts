import type { ShortcutKind, TemplateShortcutItem } from "@/features/boomflow/types";

export interface AllegroCommandSuggestion {
  command: string;
  zh: string;
  en: string;
  category: "routing" | "view" | "layer" | "design";
  recommendedKind: ShortcutKind;
}

export interface AllegroShortcutTemplatePack {
  id: string;
  nameZh: string;
  nameEn: string;
  descZh: string;
  descEn: string;
  items: Array<TemplateShortcutItem & { descZh: string; descEn: string }>;
}

export const ALLEGRO_COMMAND_SUGGESTIONS: AllegroCommandSuggestion[] = [
  // Routing & Editing
  { command: "add connect", zh: "走线 (Add Connect)", en: "Add Connect (Route)", category: "routing", recommendedKind: "funckey" },
  { command: "slide", zh: "推挤修线 (Slide)", en: "Slide Etch", category: "routing", recommendedKind: "funckey" },
  { command: "move", zh: "移动 (Move)", en: "Move", category: "routing", recommendedKind: "funckey" },
  { command: "copy", zh: "复制 (Copy)", en: "Copy", category: "routing", recommendedKind: "funckey" },
  { command: "delete", zh: "删除 (Delete)", en: "Delete", category: "routing", recommendedKind: "funckey" },
  { command: "done", zh: "完成当前命令 (Done)", en: "Done", category: "routing", recommendedKind: "funckey" },
  { command: "oops", zh: "撤销上一步 (Oops)", en: "Oops (Step Back)", category: "routing", recommendedKind: "funckey" },
  { command: "cancel", zh: "取消命令 (Cancel)", en: "Cancel", category: "routing", recommendedKind: "funckey" },
  { command: "next", zh: "下一个目标 (Next)", en: "Next", category: "routing", recommendedKind: "funckey" },
  { command: "iangle 90", zh: "旋转 90° (Rotate 90)", en: "Rotate 90 deg", category: "routing", recommendedKind: "funckey" },
  { command: "iangle 45", zh: "旋转 45° (Rotate 45)", en: "Rotate 45 deg", category: "routing", recommendedKind: "funckey" },
  { command: "mirror", zh: "镜像翻转 (Mirror)", en: "Mirror", category: "routing", recommendedKind: "funckey" },
  { command: "vertex", zh: "添加拐点 (Vertex)", en: "Add Vertex", category: "routing", recommendedKind: "funckey" },
  { command: "delay tune", zh: "等长绕线 (Delay Tune)", en: "Delay Tune", category: "routing", recommendedKind: "funckey" },
  { command: "create fanout", zh: "扇出打孔 (Fanout)", en: "Create Fanout", category: "routing", recommendedKind: "funckey" },
  { command: "custom smooth", zh: "平滑走线 (Custom Smooth)", en: "Custom Smooth", category: "routing", recommendedKind: "alias" },
  { command: "zcopy shape", zh: "跨层复制铜皮 (Z-Copy)", en: "Z-Copy Shape", category: "routing", recommendedKind: "funckey" },
  { command: "shape add", zh: "添加动态铜皮 (Shape Add)", en: "Add Dynamic Shape", category: "routing", recommendedKind: "funckey" },
  { command: "shape select", zh: "选中/编辑铜皮 (Shape Select)", en: "Select Shape", category: "routing", recommendedKind: "funckey" },
  { command: "add line", zh: "画线 (Add Line)", en: "Add Line", category: "routing", recommendedKind: "funckey" },
  { command: "add text", zh: "添加文字 (Add Text)", en: "Add Text", category: "routing", recommendedKind: "funckey" },
  { command: "change", zh: "修改属性/层 (Change)", en: "Change", category: "routing", recommendedKind: "alias" },
  { command: "undo", zh: "全局撤销 (Undo)", en: "Undo", category: "routing", recommendedKind: "alias" },
  { command: "redo", zh: "重做 (Redo)", en: "Redo", category: "routing", recommendedKind: "alias" },

  // View & Display
  { command: "zoom fit", zh: "全板自适应缩放 (Zoom Fit)", en: "Zoom Fit", category: "view", recommendedKind: "alias" },
  { command: "zoom in", zh: "放大视图 (Zoom In)", en: "Zoom In", category: "view", recommendedKind: "alias" },
  { command: "zoom out", zh: "缩小视图 (Zoom Out)", en: "Zoom Out", category: "view", recommendedKind: "alias" },
  { command: "zoom previous", zh: "上一视图 (Zoom Prev)", en: "Zoom Previous", category: "view", recommendedKind: "alias" },
  { command: "redraw", zh: "刷新画面 (Redraw)", en: "Redraw", category: "view", recommendedKind: "alias" },
  { command: "color192", zh: "颜色管理 (Color192)", en: "Color Dialog (192)", category: "view", recommendedKind: "funckey" },
  { command: "grid toggle", zh: "开关格点显示 (Grid Toggle)", en: "Toggle Grid Display", category: "view", recommendedKind: "alias" },
  { command: "define grid", zh: "设置格点 (Define Grid)", en: "Define Grid", category: "view", recommendedKind: "funckey" },
  { command: "hilight", zh: "高亮对象 (Hilight)", en: "Highlight", category: "view", recommendedKind: "funckey" },
  { command: "dehilight", zh: "取消高亮 (Dehilight)", en: "Dehighlight", category: "view", recommendedKind: "funckey" },
  { command: "dehilight all", zh: "清除全部高亮 (Dehilight All)", en: "Dehighlight All", category: "view", recommendedKind: "alias" },
  { command: "assign color", zh: "给网络分配颜色 (Assign Color)", en: "Assign Net Color", category: "view", recommendedKind: "funckey" },
  { command: "'settoggle no_shape_fill;redraw'", zh: "切换铜皮实心/空心显示", en: "Toggle Shape Fill Display", category: "view", recommendedKind: "funckey" },
  { command: "'settoggle no_etch_shape_display;redraw'", zh: "切换铜皮显示/隐藏", en: "Toggle Etch Shape Visibility", category: "view", recommendedKind: "funckey" },

  // Layer & Ratsnest
  { command: "subclass -+", zh: "切换下一信号层", en: "Next Subclass Layer", category: "layer", recommendedKind: "funckey" },
  { command: "subclass --", zh: "切换上一信号层", en: "Previous Subclass Layer", category: "layer", recommendedKind: "funckey" },
  { command: "'pop bbdrill;pop swap;subclass top'", zh: "打孔并切到顶层 (TOP)", en: "Via & Switch to TOP", category: "layer", recommendedKind: "funckey" },
  { command: "'pop bbdrill;pop swap;subclass bottom'", zh: "打孔并切到底层 (BOTTOM)", en: "Via & Switch to BOTTOM", category: "layer", recommendedKind: "funckey" },
  { command: "rats net", zh: "显示选中网络飞线", en: "Show Net Ratsnest", category: "layer", recommendedKind: "funckey" },
  { command: "unrats net", zh: "隐藏选中网络飞线", en: "Hide Net Ratsnest", category: "layer", recommendedKind: "funckey" },
  { command: "rats all", zh: "显示全部飞线", en: "Show All Ratsnest", category: "layer", recommendedKind: "alias" },
  { command: "unrats all", zh: "隐藏全部飞线", en: "Hide All Ratsnest", category: "layer", recommendedKind: "alias" },

  // Design & Inspect
  { command: "show element", zh: "查看对象信息 (Show Element)", en: "Show Element", category: "design", recommendedKind: "alias" },
  { command: "show measure", zh: "测量间距 (Show Measure)", en: "Show Measure", category: "design", recommendedKind: "alias" },
  { command: "property edit", zh: "编辑属性 (Property Edit)", en: "Property Edit", category: "design", recommendedKind: "alias" },
  { command: "status", zh: "设计状态检查 (Status)", en: "Design Status", category: "design", recommendedKind: "funckey" },
  { command: "drc update", zh: "更新 DRC 检查", en: "Update DRC", category: "design", recommendedKind: "alias" },
  { command: "save", zh: "保存设计 (Save)", en: "Save Design", category: "design", recommendedKind: "alias" },
  { command: "toggle", zh: "走线切层/换向 (Toggle)", en: "Toggle", category: "design", recommendedKind: "alias" }
];

export const ALLEGRO_SHORTCUT_TEMPLATES: AllegroShortcutTemplatePack[] = [
  {
    id: "routing-essentials",
    nameZh: "高频单键走线包",
    nameEn: "Single-Key Routing Essentials",
    descZh: "左手单键覆盖走线、修线、移动、旋转、镜像与完成/撤销，效率拉满。",
    descEn: "Left-hand single keys for route, slide, move, rotate, mirror, done & oops.",
    items: [
      { kind: "funckey", key: "w", command: "add connect", comment: "Route (Add Connect)", descZh: "开始走线", descEn: "Add Connect" },
      { kind: "funckey", key: "s", command: "slide", comment: "Slide trace", descZh: "推挤修线", descEn: "Slide" },
      { kind: "funckey", key: "m", command: "move", comment: "Move object", descZh: "移动器件/对象", descEn: "Move" },
      { kind: "funckey", key: "d", command: "done", comment: "Finish command", descZh: "完成命令", descEn: "Done" },
      { kind: "funckey", key: "q", command: "oops", comment: "Step back", descZh: "退回上一步", descEn: "Oops" },
      { kind: "funckey", key: "e", command: "next", comment: "Next target", descZh: "下一个目标", descEn: "Next" },
      { kind: "funckey", key: "v", command: "vertex", comment: "Add vertex", descZh: "添加走线拐点", descEn: "Vertex" },
      { kind: "funckey", key: " ", command: "iangle 90", comment: "Rotate 90 deg", descZh: "空格旋转 90°", descEn: "Space Rotate 90°" },
      { kind: "funckey", key: "tab", command: "mirror", comment: "Mirror component", descZh: "Tab 镜像翻转", descEn: "Tab Mirror" },
      { kind: "funckey", key: "p", command: "'settoggle no_shape_fill;redraw'", comment: "Toggle shape fill", descZh: "切换铜皮填充显示", descEn: "Toggle Shape Fill" }
    ]
  },
  {
    id: "quick-layers",
    nameZh: "快速切层 & 飞线包",
    nameEn: "Quick Layer Switch & Ratsnest",
    descZh: "Ctrl+1/2 走线快速打孔切顶/底层，+/- 切相邻层，j/k 开关单网络飞线。",
    descEn: "Ctrl+1/2 switch top/bottom with via, +/- step layers, j/k net ratsnest.",
    items: [
      { kind: "funckey", key: "~1", command: "'pop bbdrill;pop swap;subclass top'", comment: "Switch to TOP", descZh: "打孔切至 TOP 层", descEn: "Via to TOP" },
      { kind: "funckey", key: "~2", command: "'pop bbdrill;pop swap;subclass bottom'", comment: "Switch to BOTTOM", descZh: "打孔切至 BOTTOM 层", descEn: "Via to BOTTOM" },
      { kind: "funckey", key: "+", command: "subclass -+", comment: "Next layer", descZh: "切换下一层", descEn: "Next Layer" },
      { kind: "funckey", key: "-", command: "subclass --", comment: "Previous layer", descZh: "切换上一层", descEn: "Prev Layer" },
      { kind: "funckey", key: "j", command: "rats net", comment: "Show net ratsnest", descZh: "显示网络飞线", descEn: "Show Net Rats" },
      { kind: "funckey", key: "k", command: "unrats net", comment: "Hide net ratsnest", descZh: "隐藏网络飞线", descEn: "Hide Net Rats" }
    ]
  },
  {
    id: "inspect-edit",
    nameZh: "常用查验 & 编辑包",
    nameEn: "Inspection & Common Aliases",
    descZh: "补齐 Ctrl+M 测距、Ctrl+I 查元素、Ctrl+E 改属性、Ctrl+Z 撤销与缩放键。",
    descEn: "Ctrl+M measure, Ctrl+I show element, Ctrl+E property edit, Ctrl+Z undo & zoom.",
    items: [
      { kind: "alias", key: "~M", command: "show measure", comment: "Measure distance", descZh: "测量间距", descEn: "Measure" },
      { kind: "alias", key: "~I", command: "show element", comment: "Show element info", descZh: "查看对象属性", descEn: "Show Element" },
      { kind: "alias", key: "~E", command: "property edit", comment: "Edit property", descZh: "编辑属性", descEn: "Property Edit" },
      { kind: "alias", key: "~D", command: "delete", comment: "Delete", descZh: "删除", descEn: "Delete" },
      { kind: "alias", key: "~Z", command: "undo", comment: "Undo", descZh: "撤销", descEn: "Undo" },
      { kind: "alias", key: "Pgup", command: "zoom in", comment: "Zoom in", descZh: "放大视图", descEn: "Zoom In" },
      { kind: "alias", key: "Pgdown", command: "zoom out", comment: "Zoom out", descZh: "缩小视图", descEn: "Zoom Out" },
      { kind: "alias", key: "Esc", command: "cancel", comment: "Cancel command", descZh: "取消当前命令", descEn: "Cancel" }
    ]
  }
];

const SPECIAL_KEY_DISPLAY: Record<string, string> = {
  " ": "Space",
  tab: "Tab",
  esc: "Esc",
  escape: "Esc",
  del: "Del",
  delete: "Del",
  pgup: "PgUp",
  pgdown: "PgDn",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  home: "Home",
  end: "End",
  insert: "Ins",
  ins: "Ins",
  backspace: "Bksp",
  return: "Enter",
  enter: "Enter"
};

/**
 * Formats an Allegro env key token into a clean primary badge label plus an
 * optional human-readable modifier hint (e.g. `~a` -> badge `~a`, hint `Ctrl+A`;
 * `" "` -> badge `Space`, hint `" "`).
 */
export function describeAllegroKey(key: string): {
  badge: string;
  hint: string | null;
} {
  if (key === " ") {
    return { badge: "Space", hint: '" "' };
  }

  // Ctrl+alphanumeric: ~a, ~A, ~1, ~SZ
  if (key.startsWith("~") && key.length >= 2) {
    const rest = key.slice(1);
    if (rest.length === 2 && (rest[0] === "S" || rest[0] === "s")) {
      return { badge: key, hint: `Ctrl+Shift+${rest[1].toUpperCase()}` };
    }
    return { badge: key, hint: `Ctrl+${rest.toUpperCase()}` };
  }

  const lower = key.toLowerCase();
  if (SPECIAL_KEY_DISPLAY[lower]) {
    const display = SPECIAL_KEY_DISPLAY[lower];
    return { badge: display, hint: display.toLowerCase() === lower ? null : key };
  }

  // Modified function or nav keys: SF2, CF5, CSF5, AF2, CUp, SDown, etc.
  const modMatch = key.match(/^([CSAcsa]+)(F\d{1,2}|Up|Down|Left|Right|Pgup|Pgdown|Home|End|Insert|Del|Tab|Esc)$/i);
  if (modMatch) {
    const modsRaw = modMatch[1].toUpperCase();
    const baseRaw = modMatch[2];
    const parts: string[] = [];
    if (modsRaw.includes("C")) parts.push("Ctrl");
    if (modsRaw.includes("A")) parts.push("Alt");
    if (modsRaw.includes("S")) parts.push("Shift");
    const baseLabel =
      SPECIAL_KEY_DISPLAY[baseRaw.toLowerCase()] ?? baseRaw.toUpperCase();
    parts.push(baseLabel);
    return { badge: key, hint: parts.join("+") };
  }

  return { badge: key, hint: null };
}

/**
 * Converts a browser KeyboardEvent into Allegro `env` shortcut syntax.
 * Returns null if only a modifier key (Ctrl/Shift/Alt/Meta) was pressed.
 */
export function keyboardEventToAllegroKey(event: KeyboardEvent): {
  key: string;
  recommendedKind?: ShortcutKind;
} | null {
  const rawKey = event.key;
  if (
    rawKey === "Control" ||
    rawKey === "Shift" ||
    rawKey === "Alt" ||
    rawKey === "Meta" ||
    rawKey === "CapsLock" ||
    rawKey === "NumLock" ||
    rawKey === "ScrollLock"
  ) {
    return null;
  }

  const ctrl = event.ctrlKey;
  const alt = event.altKey;
  const shift = event.shiftKey;

  // Function keys F1..F12
  if (/^F([1-9]|1[0-2])$/i.test(rawKey)) {
    const fKey = rawKey.toUpperCase();
    const prefix = `${ctrl ? "C" : ""}${alt ? "A" : ""}${shift ? "S" : ""}`;
    return { key: `${prefix}${fKey}`, recommendedKind: "alias" };
  }

  // Navigation / special keys
  const navMap: Record<string, string> = {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    PageUp: "Pgup",
    PageDown: "Pgdown",
    Home: "Home",
    End: "End",
    Insert: "Insert",
    Delete: "Del",
    Escape: "Esc",
    Tab: "tab",
    Backspace: "Backspace"
  };

  if (navMap[rawKey]) {
    const base = navMap[rawKey];
    const prefix = `${ctrl ? "C" : ""}${alt ? "A" : ""}${shift ? "S" : ""}`;
    if (prefix) {
      const pascalBase = base === "tab" ? "Tab" : base;
      return { key: `${prefix}${pascalBase}`, recommendedKind: "alias" };
    }
    return {
      key: base,
      recommendedKind: base === "tab" ? "funckey" : "alias"
    };
  }

  // Space bar
  if (rawKey === " " || event.code === "Space") {
    return { key: " ", recommendedKind: "funckey" };
  }

  // Ctrl + alphanumeric -> Allegro `~` notation
  if (ctrl && !alt && rawKey.length === 1) {
    const ch = rawKey;
    if (/^[a-zA-Z0-9]$/.test(ch)) {
      if (shift && /^[a-zA-Z]$/.test(ch)) {
        return { key: `~S${ch.toUpperCase()}`, recommendedKind: "alias" };
      }
      return { key: `~${ch.toUpperCase()}`, recommendedKind: "alias" };
    }
  }

  // Single printable character without Ctrl/Alt
  if (!ctrl && !alt && rawKey.length === 1) {
    return { key: rawKey, recommendedKind: "funckey" };
  }

  return null;
}
