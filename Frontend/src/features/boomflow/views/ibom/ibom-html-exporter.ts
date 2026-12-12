import type { IbomBoardTheme, IbomRawDocument } from "./ibom-model";

export interface StandaloneHtmlExportOptions {
  initialTheme?: IbomBoardTheme;
  isDark?: boolean;
  includeInitialPlaced?: string[];
  includeInitialSourced?: string[];
}

function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function buildStandaloneIbomHtml(
  doc: IbomRawDocument,
  options: StandaloneHtmlExportOptions = {}
): string {
  const title = doc.pcbdata?.metadata?.title || "Interactive BOM";
  const rev = doc.pcbdata?.metadata?.revision || "";
  const pageTitle = rev ? `${title} (${rev}) - Interactive BOM` : `${title} - Interactive BOM`;
  const initialTheme =
    options.initialTheme === "green-pcb"
      ? "green-pcb"
      : options.initialTheme === "classic-dark"
        ? "classic-dark"
        : options.isDark === false
          ? "light"
          : "dark";

  const embeddedData = safeInlineJson(doc);
  const embeddedSeed = safeInlineJson({
    theme: initialTheme,
    placed: options.includeInitialPlaced ?? [],
    sourced: options.includeInitialSourced ?? []
  });

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(pageTitle)}</title>
<style>
  /* shadcn/ui Zinc Neutral Design Tokens */
  :root {
    --background: #ffffff;
    --foreground: #09090b;
    --card: #ffffff;
    --card-foreground: #09090b;
    --popover: #ffffff;
    --popover-foreground: #09090b;
    --primary: #18181b;
    --primary-foreground: #fafafa;
    --secondary: #f4f4f5;
    --secondary-foreground: #18181b;
    --muted: #f4f4f5;
    --muted-foreground: #71717a;
    --accent: #f4f4f5;
    --accent-foreground: #18181b;
    --border: #e4e4e7;
    --input: #e4e4e7;
    --ring: #18181b;
    --radius: 0.5rem;
    --canvas-bg: #f4f4f5;
    --hl: #dc2626;
    --hl-soft: rgba(220, 38, 38, 0.10);
    --ok: #16a34a;
    --ok-soft: rgba(22, 163, 74, 0.08);
    --warn: #d97706;
    --warn-soft: rgba(217, 119, 6, 0.12);
    --sky: #0284c7;
    --sky-soft: rgba(2, 132, 199, 0.10);
    --shadow-xs: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
    --shadow-md: 0 4px 12px -2px rgba(0, 0, 0, 0.10), 0 2px 4px -2px rgba(0, 0, 0, 0.06);
    --shadow-lg: 0 10px 28px -4px rgba(0, 0, 0, 0.16), 0 4px 10px -4px rgba(0, 0, 0, 0.08);
  }
  body.dark {
    --background: #09090b;
    --foreground: #fafafa;
    --card: #0e0e11;
    --card-foreground: #fafafa;
    --popover: #111114;
    --popover-foreground: #fafafa;
    --primary: #fafafa;
    --primary-foreground: #09090b;
    --secondary: #27272a;
    --secondary-foreground: #fafafa;
    --muted: #18181b;
    --muted-foreground: #a1a1aa;
    --accent: #27272a;
    --accent-foreground: #fafafa;
    --border: #27272a;
    --input: #27272a;
    --ring: #d4d4d8;
    --canvas-bg: #09090b;
    --hl: #ef4444;
    --hl-soft: rgba(239, 68, 68, 0.16);
    --ok: #22c55e;
    --ok-soft: rgba(34, 197, 94, 0.11);
    --warn: #f59e0b;
    --warn-soft: rgba(245, 158, 11, 0.16);
    --sky: #38bdf8;
    --sky-soft: rgba(56, 189, 248, 0.14);
    --shadow-xs: 0 1px 2px 0 rgba(0, 0, 0, 0.35);
    --shadow-md: 0 6px 16px -2px rgba(0, 0, 0, 0.45);
    --shadow-lg: 0 14px 36px -4px rgba(0, 0, 0, 0.65);
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "Microsoft YaHei", sans-serif;
    font-size: 12px; line-height: 1.4;
    -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, "JetBrains Mono", Consolas, monospace; font-variant-numeric: tabular-nums; }
  svg.ico { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }

  .app { display: flex; flex-direction: column; width: 100%; height: 100%; }

  /* Header Bar - Strictly Uniform 30px Controls */
  .header {
    height: 48px; padding: 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
    background: var(--card); border-bottom: 1px solid var(--border); flex-shrink: 0;
  }
  .header-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .logo-badge {
    width: 26px; height: 26px; border-radius: 6px; border: 1px solid var(--border); background: var(--muted);
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; color: var(--foreground);
  }
  .board-title {
    font-size: 13px; font-weight: 600; letter-spacing: -0.01em;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px;
  }
  .meta-group { display: flex; align-items: center; gap: 5px; overflow: hidden; }
  .badge {
    display: inline-flex; align-items: center; height: 20px; padding: 0 6px; border-radius: 5px;
    border: 1px solid var(--border); background: var(--muted); color: var(--muted-foreground);
    font-size: 11px; font-weight: 500; white-space: nowrap;
  }
  .badge-accent { border-color: transparent; background: var(--sky-soft); color: var(--sky); }

  .header-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }

  /* Progress pill */
  .progress-box {
    display: inline-flex; align-items: center; gap: 8px; height: 30px; padding: 0 10px;
    border: 1px solid var(--border); border-radius: 6px; background: var(--muted);
  }
  .progress-text { font-size: 11px; color: var(--muted-foreground); white-space: nowrap; }
  .progress-track { width: 84px; height: 6px; border-radius: 99px; background: var(--border); overflow: hidden; }
  .progress-fill { height: 100%; width: 0%; background: var(--ok); border-radius: 99px; transition: width 0.2s ease; }

  /* Uniform 30px shadcn TabsList (Segmented Control) */
  .seg {
    display: inline-flex; align-items: center; height: 30px; padding: 3px; gap: 2px;
    border-radius: 6px; background: var(--muted); border: 1px solid var(--border);
  }
  .seg button {
    height: 22px; padding: 0 9px; border-radius: 4px; border: none; background: transparent;
    color: var(--muted-foreground); font-size: 11px; font-weight: 500; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 4px;
    transition: background 0.12s, color 0.12s, box-shadow 0.12s; white-space: nowrap;
  }
  .seg button:hover { color: var(--foreground); }
  .seg button.active {
    background: var(--card); color: var(--foreground); box-shadow: var(--shadow-xs);
  }

  /* Uniform 30px shadcn Outline Buttons */
  .btn {
    height: 30px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--card); color: var(--foreground); font-size: 11px; font-weight: 500;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    cursor: pointer; transition: background 0.12s, border-color 0.12s; white-space: nowrap;
    box-shadow: var(--shadow-xs);
  }
  .btn:hover { background: var(--accent); }
  .btn.active { background: var(--primary); color: var(--primary-foreground); border-color: var(--primary); }
  .btn-icon { width: 30px; padding: 0; }
  .btn-sm { height: 26px; padding: 0 8px; font-size: 11px; }
  #btnRotate { min-width: 58px; }

  /* Main Split Workbench */
  .main { display: flex; flex: 1; min-height: 0; overflow: hidden; position: relative; }
  .bom-pane {
    width: clamp(440px, 36vw, 600px); min-width: 340px; max-width: 72%; display: flex; flex-direction: column;
    background: var(--card); border-right: 1px solid var(--border); flex-shrink: 0;
  }
  .main.layout-bom .bom-pane { width: 100%; max-width: none; border-right: none; }
  .main.layout-bom .pcb-pane, .main.layout-bom .resizer { display: none; }
  .main.layout-pcb .bom-pane, .main.layout-pcb .resizer { display: none; }

  .resizer {
    width: 5px; margin-left: -2px; margin-right: -3px; z-index: 10; cursor: col-resize; flex-shrink: 0;
    position: relative;
  }
  .resizer::after {
    content: ""; position: absolute; top: 0; bottom: 0; left: 2px; width: 1px;
    background: transparent; transition: background 0.15s;
  }
  .resizer:hover::after, .resizer.dragging::after { background: var(--sky); width: 2px; }

  /* BOM Filter Bar */
  .bom-toolbar {
    padding: 8px 10px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 7px;
    background: var(--card);
  }
  .bom-row-top { display: flex; align-items: center; gap: 6px; }
  .search-wrap { position: relative; flex: 1; min-width: 0; }
  .search-wrap svg.ico {
    position: absolute; left: 8px; top: 50%; transform: translateY(-50%);
    color: var(--muted-foreground); pointer-events: none;
  }
  .input {
    width: 100%; height: 30px; padding: 0 26px 0 28px; border-radius: 6px;
    border: 1px solid var(--input); background: var(--background); color: var(--foreground);
    font-size: 12px; outline: none; transition: border-color 0.15s, box-shadow 0.15s;
  }
  .input::placeholder { color: var(--muted-foreground); }
  .input:focus { border-color: var(--ring); }
  .search-clear {
    position: absolute; right: 6px; top: 50%; transform: translateY(-50%);
    width: 18px; height: 18px; border: none; border-radius: 4px; background: transparent;
    color: var(--muted-foreground); cursor: pointer; display: none; align-items: center; justify-content: center;
  }
  .search-clear:hover { background: var(--muted); color: var(--foreground); }
  .select {
    height: 30px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--input);
    background: var(--background); color: var(--foreground); font-size: 11px; font-weight: 500; outline: none;
    cursor: pointer;
  }
  .select:focus { border-color: var(--ring); }

  .bom-row-sub { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .pill-toggles { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
  .pill-toggle {
    height: 22px; padding: 0 8px; border-radius: 5px; border: 1px solid var(--border);
    background: transparent; color: var(--muted-foreground); font-size: 11px; font-weight: 500;
    cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: all 0.12s;
  }
  .pill-toggle:hover { background: var(--muted); color: var(--foreground); }
  .pill-toggle.on { background: var(--secondary); color: var(--foreground); border-color: var(--ring); }

  /* Shadcn Custom Checkbox */
  .cb {
    appearance: none; -webkit-appearance: none; width: 14px; height: 14px; margin: 0;
    border-radius: 4px; border: 1.5px solid var(--muted-foreground); background: var(--background);
    cursor: pointer; display: inline-grid; place-content: center; vertical-align: middle;
    transition: background 0.12s, border-color 0.12s;
  }
  .cb:hover { border-color: var(--foreground); }
  .cb:checked { background: var(--primary); border-color: var(--primary); }
  .cb.cb-ok:checked { background: var(--ok); border-color: var(--ok); }
  .cb:checked::after {
    content: ""; width: 8px; height: 5px; border-left: 1.8px solid var(--primary-foreground);
    border-bottom: 1.8px solid var(--primary-foreground); transform: rotate(-45deg) translate(0.5px, -0.5px);
  }
  .cb.cb-ok:checked::after { border-color: #ffffff; }

  /* Shadcn Switch */
  .sw {
    position: relative; display: inline-flex; align-items: center; width: 30px; height: 17px; flex-shrink: 0;
  }
  .sw input { opacity: 0; width: 0; height: 0; position: absolute; }
  .sw-track {
    width: 30px; height: 17px; border-radius: 99px; background: var(--border);
    transition: background 0.15s; cursor: pointer; position: relative;
  }
  .sw-track::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 13px; height: 13px;
    border-radius: 50%; background: var(--card); box-shadow: var(--shadow-xs);
    transition: transform 0.15s;
  }
  .sw input:checked + .sw-track { background: var(--primary); }
  .sw input:checked + .sw-track::after { transform: translateX(13px); }

  /* BOM Table - Generous RefDes Column + Clean Typography */
  .bom-scroll { flex: 1; overflow: auto; }
  table.bom { width: 100%; border-collapse: collapse; table-layout: fixed; }
  table.bom col.c-chk { width: 28px; }
  table.bom col.c-qty { width: 34px; }
  table.bom col.c-ref { width: auto; }
  table.bom col.c-val { width: 88px; }
  table.bom col.c-fp { width: 96px; }
  table.bom col.c-side { width: 36px; }

  table.bom thead th {
    position: sticky; top: 0; z-index: 2; height: 30px; padding: 0 6px;
    background: var(--muted); border-bottom: 1px solid var(--border);
    font-size: 11px; font-weight: 600; color: var(--muted-foreground); text-align: left;
    user-select: none; cursor: pointer; white-space: nowrap;
  }
  table.bom thead th:hover { color: var(--foreground); }
  table.bom thead th.sort-asc::after { content: " ↑"; color: var(--foreground); }
  table.bom thead th.sort-desc::after { content: " ↓"; color: var(--foreground); }
  table.bom thead th.tc, table.bom td.tc { text-align: center; }

  table.bom tbody tr {
    border-bottom: 1px solid var(--border); cursor: pointer; transition: background 0.1s;
  }
  table.bom tbody tr:hover { background: var(--accent); }
  table.bom tbody tr.placed { background: var(--ok-soft); }
  table.bom tbody tr.active { background: var(--hl-soft); }
  table.bom tbody tr.active td:first-child { box-shadow: inset 2px 0 0 var(--hl); }

  table.bom td { padding: 6px 6px; vertical-align: top; font-size: 11px; }
  .ref-list { display: flex; flex-wrap: wrap; gap: 3px; }
  .ref-chip {
    display: inline-flex; align-items: center; height: 18px; padding: 0 5px; border-radius: 4px;
    border: 1px solid var(--border); background: var(--background); color: var(--foreground);
    font-size: 10.5px; line-height: 1; transition: all 0.1s;
  }
  .ref-chip:hover { border-color: var(--ring); }
  .ref-chip.active { border-color: var(--hl); background: var(--hl); color: #ffffff; }
  .ref-chip.done { border-color: transparent; background: var(--ok-soft); color: var(--ok); text-decoration: line-through; }

  .val-cell { font-weight: 600; word-break: break-word; }
  .val-cell.done { text-decoration: line-through; opacity: 0.65; }
  .fp-cell { color: var(--muted-foreground); word-break: break-word; }
  .dnp-tag {
    display: inline-flex; align-items: center; height: 16px; padding: 0 4px; margin-left: 4px;
    border-radius: 4px; background: var(--warn-soft); color: var(--warn); font-size: 9.5px; font-weight: 600;
  }
  .side-pill {
    display: inline-flex; align-items: center; justify-content: center; height: 18px; min-width: 24px;
    padding: 0 4px; border-radius: 4px; border: 1px solid var(--border); background: var(--muted);
    font-size: 10px; font-weight: 500; color: var(--muted-foreground);
  }

  /* PCB Canvas Area */
  .pcb-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; background: var(--canvas-bg); }
  .canvases { flex: 1; min-height: 0; display: flex; position: relative; }
  .canvas-host { flex: 1; min-width: 0; min-height: 0; position: relative; overflow: hidden; }
  .canvas-host + .canvas-host { border-left: 1px solid var(--border); }
  .canvas-host canvas { display: block; width: 100%; height: 100%; cursor: grab; }
  .canvas-host canvas:active { cursor: grabbing; }

  .side-tag {
    position: absolute; top: 10px; left: 10px; pointer-events: none;
    display: inline-flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px;
    border-radius: 6px; border: 1px solid var(--border); background: var(--card);
    font-size: 10.5px; font-weight: 600; color: var(--foreground); box-shadow: var(--shadow-xs);
    opacity: 0.94;
  }
  .dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
  .dot-f { background: #10b981; }
  .dot-b { background: #0ea5e9; }

  .net-banner {
    position: absolute; top: 10px; right: 10px; z-index: 15; display: none; align-items: center; gap: 6px;
    height: 26px; padding: 0 8px 0 10px; border-radius: 6px; border: 1px solid var(--sky);
    background: var(--card); color: var(--sky); font-size: 11px; font-weight: 600; box-shadow: var(--shadow-md);
  }
  .net-banner.show { display: inline-flex; }
  .net-banner button {
    border: none; background: transparent; color: var(--muted-foreground); cursor: pointer;
    width: 18px; height: 18px; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center;
  }
  .net-banner button:hover { background: var(--muted); color: var(--foreground); }

  .tooltip {
    position: absolute; pointer-events: none; z-index: 20; display: none;
    background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border);
    border-radius: 6px; padding: 6px 9px; box-shadow: var(--shadow-md); max-width: 240px; font-size: 11px;
  }

  /* Bottom HUD */
  .hud {
    height: 26px; padding: 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px;
    background: var(--card); border-top: 1px solid var(--border); font-size: 10.5px; color: var(--muted-foreground);
    flex-shrink: 0;
  }
  .kbd-hints { display: flex; align-items: center; gap: 10px; }
  kbd {
    display: inline-flex; align-items: center; justify-content: center; height: 16px; min-width: 16px;
    padding: 0 4px; border-radius: 3px; border: 1px solid var(--border); background: var(--muted);
    font-family: inherit; font-size: 9.5px; color: var(--foreground); margin-right: 3px;
  }

  /* Shadcn Popover (Layers & Appearance) */
  .popover {
    position: absolute; top: 54px; right: 12px; z-index: 40; width: 276px; display: none;
    background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border);
    border-radius: 8px; padding: 12px; box-shadow: var(--shadow-lg);
  }
  .popover.open { display: block; }
  .pop-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .pop-title { font-size: 12px; font-weight: 600; }
  .pop-links { display: flex; gap: 8px; font-size: 11px; }
  .pop-links button {
    border: none; background: transparent; padding: 0; color: var(--muted-foreground); cursor: pointer; font-size: 11px;
  }
  .pop-links button:hover { color: var(--foreground); text-decoration: underline; }
  .layer-row {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 3.5px 0; cursor: pointer; font-size: 11.5px;
  }
  .layer-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .swatch { width: 10px; height: 10px; border-radius: 2px; border: 1px solid var(--border); flex-shrink: 0; }
  .layer-cnt { font-size: 10.5px; color: var(--muted-foreground); }
  .sep { border-top: 1px solid var(--border); margin: 9px 0; }
  .sw-row {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 3px 0; font-size: 11.5px; cursor: pointer;
  }
  .theme-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 5px; margin-top: 6px; }
  .theme-btn {
    height: 26px; border-radius: 6px; border: 1px solid var(--border); background: var(--background);
    color: var(--foreground); font-size: 11px; font-weight: 500; cursor: pointer;
    display: flex; align-items: center; justify-content: center; gap: 5px;
  }
  .theme-btn:hover { background: var(--accent); }
  .theme-btn.active { border-color: var(--ring); background: var(--secondary); font-weight: 600; }

  /* Subtle custom scrollbar */
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 99px; }
  ::-webkit-scrollbar-thumb:hover { background: var(--muted-foreground); }
</style>
</head>
<body>
<div class="app">
  <header class="header">
    <div class="header-left">
      <div class="logo-badge" title="BoomFlow Interactive BOM">
        <svg class="ico" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M9 12h12"/></svg>
      </div>
      <div class="board-title mono" id="boardTitle"></div>
      <div class="meta-group mono" id="metaPills"></div>
    </div>

    <div class="header-right">
      <div class="progress-box mono">
        <span class="progress-text" id="progressLabel">已贴 0/0 (0%)</span>
        <div class="progress-track"><div class="progress-fill" id="progressFill"></div></div>
      </div>

      <div class="seg" id="layoutSeg" role="tablist">
        <button data-layout="bom" title="仅 BOM 表格">BOM</button>
        <button data-layout="split" class="active" title="BOM + 位号图并排">并排</button>
        <button data-layout="pcb" title="仅 PCB 位号图">画布</button>
      </div>

      <div class="seg" id="sideSeg" role="tablist">
        <button data-side="F" title="仅顶层正面 (Top)">F</button>
        <button data-side="FB" class="active" title="正反面并排对比">FB</button>
        <button data-side="B" title="仅底层背面 (Bottom)">B</button>
      </div>

      <button class="btn mono" id="btnRotate" title="顺时针旋转 90° (R)">
        <svg class="ico" viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>
        <span id="rotLabel">0°</span>
      </button>

      <button class="btn" id="btnFit" title="自适应画布 (F)">
        <svg class="ico" viewBox="0 0 24 24"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>
        <span>适配</span>
      </button>

      <button class="btn" id="btnSettings" title="图层与显示选项">
        <svg class="ico" viewBox="0 0 24 24"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>
        <span>图层</span>
      </button>

      <button class="btn btn-icon" id="btnQuickTheme" title="快速切换浅色 / 深色主题">
        <svg class="ico" id="icoTheme" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
      </button>
    </div>
  </header>

  <div class="popover" id="settingsPop">
    <div class="pop-head">
      <span class="pop-title">显示图层</span>
      <div class="pop-links">
        <button id="btnAllLayers">全选</button>
        <button id="btnDefaultLayers">默认</button>
      </div>
    </div>
    <div id="layerChecks"></div>
    <div class="sep"></div>
    <label class="sw-row"><span>高亮 Pin 1 标记</span><span class="sw"><input type="checkbox" id="swPin1" checked /><span class="sw-track"></span></span></label>
    <label class="sw-row"><span>器件外框与已贴标记</span><span class="sw"><input type="checkbox" id="swBbox" checked /><span class="sw-track"></span></span></label>
    <label class="sw-row"><span>高亮时淡化背景</span><span class="sw"><input type="checkbox" id="swDim" checked /><span class="sw-track"></span></span></label>
    <label class="sw-row"><span>背面 (B) 水平镜像</span><span class="sw"><input type="checkbox" id="swMirror" checked /><span class="sw-track"></span></span></label>
    <div class="sep"></div>
    <div class="pop-title" style="font-size:11px;color:var(--muted-foreground)">画布配色方案</div>
    <div class="theme-grid" id="themeGrid">
      <button class="theme-btn" data-theme="light">浅色护眼</button>
      <button class="theme-btn" data-theme="dark">深色 Slate</button>
      <button class="theme-btn" data-theme="classic-dark">经典 iBOM</button>
      <button class="theme-btn" data-theme="green-pcb">绿油沉金</button>
    </div>
    <div class="sep"></div>
    <button class="btn btn-sm" id="btnResetChecks" style="width:100%">清空勾选进度</button>
  </div>

  <div class="main layout-split" id="mainArea">
    <aside class="bom-pane" id="bomPane">
      <div class="bom-toolbar">
        <div class="bom-row-top">
          <div class="search-wrap">
            <svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
            <input type="text" id="searchBox" class="input" placeholder="搜位号 / 数值 / 封装 / 网络..." />
            <button class="search-clear" id="btnClearSearch" title="清空搜索">×</button>
          </div>
          <select id="sideFilter" class="select" title="按贴装面筛选">
            <option value="ALL">全部面</option>
            <option value="F">顶层 F</option>
            <option value="B">底层 B</option>
          </select>
        </div>
        <div class="bom-row-sub">
          <div class="pill-toggles">
            <button class="pill-toggle on" id="togGrouped">合并同类</button>
            <button class="pill-toggle" id="togHidePlaced">隐藏已贴</button>
            <button class="pill-toggle" id="togHideDnp">隐藏 DNP</button>
          </div>
          <span class="mono" id="bomStats" style="font-size:10.5px;color:var(--muted-foreground)"></span>
        </div>
      </div>

      <div class="bom-scroll">
        <table class="bom">
          <colgroup>
            <col class="c-chk" /><col class="c-chk" /><col class="c-qty" />
            <col class="c-ref" /><col class="c-val" /><col class="c-fp" /><col class="c-side" />
          </colgroup>
          <thead>
            <tr>
              <th class="tc" title="备料 (Sourced)">备</th>
              <th class="tc" title="贴片 (Placed)">贴</th>
              <th class="tc" data-sort="qty">数</th>
              <th data-sort="ref">位号 (RefDes)</th>
              <th data-sort="val">数值</th>
              <th data-sort="fp">封装</th>
              <th class="tc">面</th>
            </tr>
          </thead>
          <tbody id="bomBody"></tbody>
        </table>
      </div>
    </aside>

    <div class="resizer" id="resizer"></div>

    <section class="pcb-pane">
      <div class="net-banner mono" id="netBanner">
        <span id="netBannerText"></span>
        <button id="btnClearNet" title="清除网络高亮">×</button>
      </div>
      <div class="canvases" id="canvases">
        <div class="canvas-host" id="hostF">
          <canvas id="canvasF"></canvas>
          <div class="side-tag mono"><span class="dot dot-f"></span>TOP 正面 (F)</div>
          <div class="tooltip mono" id="tipF"></div>
        </div>
        <div class="canvas-host" id="hostB">
          <canvas id="canvasB"></canvas>
          <div class="side-tag mono"><span class="dot dot-b"></span><span id="tagB">BOTTOM 背面镜像 (B)</span></div>
          <div class="tooltip mono" id="tipB"></div>
        </div>
      </div>
      <footer class="hud mono">
        <div id="hudLeft">就绪</div>
        <div class="kbd-hints">
          <span><kbd>↑</kbd><kbd>↓</kbd>切换</span>
          <span><kbd>Space</kbd>已贴</span>
          <span><kbd>F</kbd>适配</span>
          <span><kbd>R</kbd>旋转</span>
          <span><kbd>V</kbd>翻面</span>
          <span id="hudZoom">100%</span>
        </div>
      </footer>
    </section>
  </div>
</div>

<script>
const IBOM_RAW = ${embeddedData};
const IBOM_SEED = ${embeddedSeed};

(function () {
  const DEG = Math.PI / 180;
  const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const PALETTES = {
    light: {
      isDarkUi: false,
      canvasBg: "#f4f4f5", boardFill: "#ffffff", boardShadow: "rgba(9,9,11,0.10)",
      grid: "rgba(9,9,11,0.045)", edge: "#b45309",
      padSmd: "#64748b", padTh: "#475569", pin1: "#ea580c", drill: "#f4f4f5",
      track: "rgba(2,132,199,0.38)", zone: "rgba(22,163,74,0.13)",
      maskOpeningBg: "rgba(217,119,6,0.10)", exposedCopper: "#c27829",
      silk: "#09090b", fab: "rgba(13,148,136,0.46)",
      hlFill: "rgba(220,38,38,0.18)", hlStroke: "#dc2626",
      hlPad: "#dc2626", netHl: "#0284c7", netZone: "rgba(2,132,199,0.26)",
      hover: "#d97706", badgeBg: "rgba(24,24,27,0.92)", badgeTxt: "#fafafa", placedTint: "rgba(22,163,74,0.22)"
    },
    dark: {
      isDarkUi: true,
      canvasBg: "#09090b", boardFill: "#131720", boardShadow: "rgba(0,0,0,0.45)",
      grid: "rgba(255,255,255,0.045)", edge: "#eab308",
      padSmd: "#94a3b8", padTh: "#cbd5e1", pin1: "#f97316", drill: "#09090b",
      track: "rgba(56,189,248,0.44)", zone: "rgba(34,197,94,0.16)",
      maskOpeningBg: "rgba(245,158,11,0.12)", exposedCopper: "#c88332",
      silk: "#e4e4e7", fab: "rgba(94,234,212,0.46)",
      hlFill: "rgba(239,68,68,0.24)", hlStroke: "#f87171",
      hlPad: "#ef4444", netHl: "#38bdf8", netZone: "rgba(56,189,248,0.34)",
      hover: "#facc15", badgeBg: "rgba(24,24,27,0.94)", badgeTxt: "#fafafa", placedTint: "rgba(34,197,94,0.28)"
    },
    "classic-dark": {
      isDarkUi: true,
      canvasBg: "#18181b", boardFill: "#252c30", boardShadow: "rgba(0,0,0,0.5)",
      grid: "rgba(255,255,255,0.04)", edge: "#d4b24c",
      padSmd: "#878787", padTh: "#b5b5b5", pin1: "#ff6b35", drill: "#1c2023",
      track: "rgba(130,170,200,0.42)", zone: "rgba(80,145,115,0.20)",
      maskOpeningBg: "rgba(212,178,76,0.14)", exposedCopper: "#b8893c",
      silk: "#e2ebe4", fab: "rgba(128,180,180,0.42)",
      hlFill: "rgba(214,65,97,0.28)", hlStroke: "#ff5c7c",
      hlPad: "#ff3b6b", netHl: "#4ce0b3", netZone: "rgba(76,224,179,0.32)",
      hover: "#ffd166", badgeBg: "rgba(20,24,28,0.94)", badgeTxt: "#f4f6f8", placedTint: "rgba(74,222,128,0.26)"
    },
    "green-pcb": {
      isDarkUi: true,
      canvasBg: "#07110b", boardFill: "#0b331d", boardShadow: "rgba(0,0,0,0.55)",
      grid: "rgba(255,255,255,0.04)", edge: "#d8a848",
      padSmd: "#d4a63e", padTh: "#e2ba56", pin1: "#ff5722", drill: "#07110b",
      track: "rgba(48,168,96,0.72)", zone: "rgba(28,114,62,0.72)",
      maskOpeningBg: "rgba(138,118,66,0.36)", exposedCopper: "#b97631",
      silk: "#f8fafc", fab: "rgba(147,197,253,0.36)",
      hlFill: "rgba(255,71,87,0.30)", hlStroke: "#ff4757",
      hlPad: "#ff2e43", netHl: "#38bdf8", netZone: "rgba(56,189,248,0.36)",
      hover: "#fde047", badgeBg: "rgba(7,17,11,0.94)", badgeTxt: "#f8fafc", placedTint: "rgba(52,211,153,0.28)"
    }
  };

  function numOr(v, fb) { const n = Number(v); return (v !== undefined && v !== null && Number.isFinite(n)) ? n : fb; }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function safeP2D(s) { if (!s) return null; try { return new Path2D(s); } catch { return null; } }

  function buildOutlinePath(edgeList) {
    if (!edgeList || !edgeList.length) return null;
    const path = new Path2D();
    const prims = [];
    let loops = 0;
    for (const e of edgeList) {
      if (e.type === "circle" && e.start && e.radius > 0.01) {
        path.moveTo(e.start[0] + e.radius, e.start[1]);
        path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2);
        path.closePath();
        loops++;
      } else if (e.type === "segment" && e.start && e.end) {
        if (Math.hypot(e.end[0] - e.start[0], e.end[1] - e.start[1]) > 1e-4) {
          prims.push({ k: "seg", x1: e.start[0], y1: e.start[1], x2: e.end[0], y2: e.end[1], used: false });
        }
      } else if (e.type === "arc" && e.start && e.radius > 1e-4) {
        const saDeg = numOr(e.startangle, 0), eaDeg = numOr(e.endangle, 360);
        if (Math.abs(eaDeg - saDeg) >= 359.5) {
          path.moveTo(e.start[0] + e.radius, e.start[1]);
          path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2);
          path.closePath();
          loops++;
        } else {
          const sa = saDeg * DEG, ea = eaDeg * DEG;
          prims.push({
            k: "arc",
            x1: e.start[0] + e.radius * Math.cos(sa), y1: e.start[1] + e.radius * Math.sin(sa),
            x2: e.start[0] + e.radius * Math.cos(ea), y2: e.start[1] + e.radius * Math.sin(ea),
            cx: e.start[0], cy: e.start[1], r: e.radius, sa, ea, used: false
          });
        }
      }
    }
    const TOL = 0.08;
    for (let i = 0; i < prims.length; i++) {
      if (prims[i].used) continue;
      const p0 = prims[i]; p0.used = true;
      const loop = new Path2D();
      loop.moveTo(p0.x1, p0.y1);
      if (p0.k === "seg") loop.lineTo(p0.x2, p0.y2); else loop.arc(p0.cx, p0.cy, p0.r, p0.sa, p0.ea, false);
      let cx = p0.x2, cy = p0.y2, steps = 1;
      while (steps <= prims.length) {
        if (Math.hypot(cx - p0.x1, cy - p0.y1) <= TOL && steps >= 2) { loop.closePath(); path.addPath(loop); loops++; break; }
        let bi = -1, br = false, bd = TOL;
        for (let j = 0; j < prims.length; j++) {
          if (prims[j].used) continue;
          const pj = prims[j];
          const d1 = Math.hypot(cx - pj.x1, cy - pj.y1); if (d1 < bd) { bd = d1; bi = j; br = false; }
          const d2 = Math.hypot(cx - pj.x2, cy - pj.y2); if (d2 < bd) { bd = d2; bi = j; br = true; }
        }
        if (bi < 0) break;
        const nxt = prims[bi]; nxt.used = true; steps++;
        if (nxt.k === "seg") {
          const tx = br ? nxt.x1 : nxt.x2, ty = br ? nxt.y1 : nxt.y2;
          loop.lineTo(tx, ty); cx = tx; cy = ty;
        } else if (!br) {
          loop.arc(nxt.cx, nxt.cy, nxt.r, nxt.sa, nxt.ea, false); cx = nxt.x2; cy = nxt.y2;
        } else {
          loop.arc(nxt.cx, nxt.cy, nxt.r, nxt.ea, nxt.sa, true); cx = nxt.x1; cy = nxt.y1;
        }
      }
    }
    return loops > 0 ? path : null;
  }

  const pcb = IBOM_RAW.pcbdata || {};
  const meta = pcb.metadata || {};
  const rawBb = pcb.edges_bbox || {};
  const rMinX = numOr(rawBb.minx, 0), rMaxX = numOr(rawBb.maxx, 100);
  const rMinY = numOr(rawBb.miny, 0), rMaxY = numOr(rawBb.maxy, 80);
  const bbox = {
    minx: Math.min(rMinX, rMaxX),
    maxx: Math.max(rMinX, rMaxX),
    miny: Math.min(rMinY, rMaxY),
    maxy: Math.max(rMinY, rMaxY)
  };
  const bcx = (bbox.minx + bbox.maxx) * 0.5;
  const bcy = (bbox.miny + bbox.maxy) * 0.5;

  const prepDrawings = (arr) => (arr || []).map((d) => ({
    ...d,
    p2d: safeP2D(d.svgpath),
    isText: typeof d.text === "string" || (Boolean(d.svgpath) && typeof d.thickness === "number"),
    isRef: Boolean(d.ref),
    isVal: Boolean(d.val)
  }));
  const edges = prepDrawings(pcb.edges);
  const outlinePath = buildOutlinePath(edges);
  const silk = { F: prepDrawings(pcb.drawings?.silkscreen?.F), B: prepDrawings(pcb.drawings?.silkscreen?.B) };
  const fab = { F: prepDrawings(pcb.drawings?.fabrication?.F), B: prepDrawings(pcb.drawings?.fabrication?.B) };
  const soldermask = { F: prepDrawings(pcb.drawings?.soldermask?.F), B: prepDrawings(pcb.drawings?.soldermask?.B) };
  const tracks = { F: pcb.tracks?.F || [], B: pcb.tracks?.B || [] };
  function batchTracks(list) {
    const byNet = new Map(), buckets = new Map();
    const tented = new Path2D(), untented = new Path2D(), allV = new Path2D(), drills = new Path2D();
    let hasT = false, hasU = false, hasA = false, hasD = false;
    const getB = (w) => { const q = Math.max(0.05, Math.round((w || 0.15) * 100) / 100); let p = buckets.get(q); if (!p) { p = new Path2D(); buckets.set(q, p); } return p; };
    for (const t of list) {
      if (t.net) { let a = byNet.get(t.net); if (!a) { a = []; byNet.set(t.net, a); } a.push(t); }
      if (t.center && t.radius) {
        const p = getB(t.width), sa = (t.startangle || 0) * DEG, ea = (t.endangle || 360) * DEG;
        p.moveTo(t.center[0] + t.radius * Math.cos(sa), t.center[1] + t.radius * Math.sin(sa));
        p.arc(t.center[0], t.center[1], t.radius, sa, ea, false);
        continue;
      }
      if (!t.start || !t.end) continue;
      if (Math.hypot(t.start[0] - t.end[0], t.start[1] - t.end[1]) < 1e-4) {
        const x = t.start[0], y = t.start[1], r = Math.max(0.05, (t.width || 0.15) * 0.5);
        allV.moveTo(x + r, y); allV.arc(x, y, r, 0, Math.PI * 2); hasA = true;
        if (t.sm) { untented.moveTo(x + r, y); untented.arc(x, y, r, 0, Math.PI * 2); hasU = true; }
        else { tented.moveTo(x + r, y); tented.arc(x, y, r, 0, Math.PI * 2); hasT = true; }
        if (t.drillsize > 0.001) { const dr = t.drillsize * 0.5; drills.moveTo(x + dr, y); drills.arc(x, y, dr, 0, Math.PI * 2); hasD = true; }
        continue;
      }
      const p = getB(t.width); p.moveTo(t.start[0], t.start[1]); p.lineTo(t.end[0], t.end[1]);
    }
    return {
      buckets: [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([width, path]) => ({ width, path })),
      tented: hasT ? tented : null, untented: hasU ? untented : null, allV: hasA ? allV : null, drills: hasD ? drills : null, byNet
    };
  }
  const batchedTracks = { F: batchTracks(tracks.F), B: batchTracks(tracks.B) };
  const zones = {
    F: (pcb.zones?.F || []).map((z) => ({ ...z, p2d: safeP2D(z.svgpath) })),
    B: (pcb.zones?.B || []).map((z) => ({ ...z, p2d: safeP2D(z.svgpath) }))
  };

  const fpByRef = new Map();
  let padCount = 0;
  const footprints = (pcb.footprints || pcb.modules || []).map((fp) => {
    const pads = (fp.pads || []).map((p) => {
      padCount += (p.layers || []).length || 1;
      const sx = Math.abs((p.size && p.size[0]) || 0);
      const sy = Math.abs((p.size && p.size[1]) || 0);
      const ds = p.drillsize ? Math.max(p.drillsize[0] || 0, p.drillsize[1] || 0) : 0;
      return { ...p, p2d: safeP2D(p.svgpath), hitR: Math.max(0.15, Math.max(sx, sy, ds) * 0.5) };
    });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const addPt = (x, y) => { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; };
    if (fp.bbox && fp.bbox.pos && fp.bbox.size) {
      const [px, py] = fp.bbox.pos; const [rx, ry] = fp.bbox.relpos || [0, 0]; const [sw, sh] = fp.bbox.size;
      const rad = -(fp.bbox.angle || 0) * DEG, c = Math.cos(rad), s = Math.sin(rad);
      [[rx, ry], [rx + sw, ry], [rx + sw, ry + sh], [rx, ry + sh]].forEach(([lx, ly]) => addPt(px + lx * c - ly * s, py + lx * s + ly * c));
    }
    pads.forEach((p) => { addPt(p.pos[0] - p.hitR, p.pos[1] - p.hitR); addPt(p.pos[0] + p.hitR, p.pos[1] + p.hitR); });
    if (!Number.isFinite(x0)) { x0 = (fp.center?.[0] || 0) - 0.5; y0 = (fp.center?.[1] || 0) - 0.5; x1 = x0 + 1; y1 = y0 + 1; }
    const obj = { ...fp, pads, worldBb: [x0, y0, x1, y1] };
    fpByRef.set(fp.ref, obj);
    return obj;
  });

  const isDnp = (c) => {
    if (/dnp|no_stuff/i.test(c.attr || "")) return true;
    if (/^(nc|dnp)(\\/|\\s|$)/i.test((c.val || "").trim())) return true;
    const ef = c.extra_fields || {};
    for (const k of Object.keys(ef)) {
      if (/^(dnp|no_stuff|do_not_populate)$/i.test(k) && /^(1|true|yes|dnp|y)$/i.test(String(ef[k] || "").trim())) return true;
    }
    return false;
  };
  const compByRef = new Map();
  const components = (IBOM_RAW.components || []).map((c) => {
    const obj = { ...c, dnp: isDnp(c) };
    compByRef.set(c.ref, obj);
    return obj;
  }).sort((a, b) => COLLATOR.compare(a.ref, b.ref));

  const allDrw = [...silk.F, ...silk.B, ...fab.F, ...fab.B];
  const COUNTS = {
    edges: edges.length,
    pads: padCount,
    tracks: tracks.F.length + tracks.B.length,
    zones: zones.F.length + zones.B.length,
    soldermask: soldermask.F.length + soldermask.B.length,
    silkscreen: silk.F.length + silk.B.length,
    fabrication: fab.F.length + fab.B.length,
    refDes: allDrw.filter((d) => d.isRef).length,
    values: allDrw.filter((d) => d.isVal).length
  };

  const storageKey = "boomflow_ibom_html_" + (meta.title || "board") + "_" + components.length;
  let saved = { placed: IBOM_SEED.placed || [], sourced: IBOM_SEED.sourced || [] };
  try { const raw = localStorage.getItem(storageKey); if (raw) saved = JSON.parse(raw); } catch {}

  const defaultLayers = () => ({
    edges: true, pads: true, tracks: true, zones: true, soldermask: true,
    silkscreen: true, fabrication: true, refDes: true, values: false,
    pin1: true, bbox: true, dimOthers: true
  });

  const state = {
    theme: IBOM_SEED.theme || "light",
    layout: "split",
    side: "FB",
    rotation: 0,
    mirrorBack: true,
    grouped: true,
    hidePlaced: false,
    hideDnp: false,
    sideFilter: "ALL",
    query: "",
    sortBy: "ref",
    sortDir: 1,
    activeRowKey: null,
    hlRefs: new Set(),
    hoverRef: null,
    activeNet: null,
    placed: new Set(saved.placed || []),
    sourced: new Set(saved.sourced || []),
    layers: defaultLayers()
  };

  const LAYER_META = [
    ["edges", "板框与挖槽 (Edges)", "edge"],
    ["pads", "元器件焊盘 (Pads)", "padSmd"],
    ["tracks", "表层走线与过孔 (Tracks)", "netHl"],
    ["zones", "表层铺铜区域 (Zones)", "placedTint"],
    ["soldermask", "阻焊开窗露铜 (Solder Mask)", "exposedCopper"],
    ["silkscreen", "丝印层 (Silkscreen)", "silk"],
    ["fabrication", "装配层 (Fabrication)", "fab"],
    ["refDes", "位号文字 (RefDes)", "silk"],
    ["values", "数值文字 (Value)", "fab"]
  ];

  function saveChecks() {
    try { localStorage.setItem(storageKey, JSON.stringify({ placed: [...state.placed], sourced: [...state.sourced] })); } catch {}
    updateProgress();
  }

  // Header metadata
  document.getElementById("boardTitle").textContent = meta.title || "Interactive BOM";
  const pills = [];
  if (meta.revision) pills.push("Rev " + meta.revision);
  if (meta.company) pills.push(meta.company);
  pills.push((bbox.maxx - bbox.minx).toFixed(1) + "×" + (bbox.maxy - bbox.miny).toFixed(1) + " mm");
  pills.push(components.length + " 器件");
  if (meta.date) pills.push(meta.date);
  document.getElementById("metaPills").innerHTML = pills
    .map((p) => '<span class="badge">' + esc(p) + "</span>")
    .join("");

  function updateProgress() {
    const pool = components.filter((c) => !c.dnp);
    const active = pool.length ? pool : components;
    let done = 0;
    active.forEach((c) => { if (state.placed.has(c.ref)) done++; });
    const pct = active.length ? Math.round((done / active.length) * 100) : 0;
    document.getElementById("progressLabel").textContent = "已贴 " + done + "/" + active.length + " (" + pct + "%)";
    document.getElementById("progressFill").style.width = pct + "%";
  }

  function updateNetBanner() {
    const el = document.getElementById("netBanner");
    if (state.activeNet) {
      let pins = 0;
      footprints.forEach((f) => f.pads.forEach((p) => { if (p.net === state.activeNet) pins++; }));
      document.getElementById("netBannerText").textContent = "NET: " + state.activeNet + (pins ? " (" + pins + " 焊盘)" : "");
      el.classList.add("show");
    } else {
      el.classList.remove("show");
    }
  }

  function renderLayerChecks() {
    const pal = PALETTES[state.theme] || PALETTES.light;
    const lc = document.getElementById("layerChecks");
    lc.innerHTML = "";
    LAYER_META.forEach(([k, lbl, swKey]) => {
      const lab = document.createElement("label");
      lab.className = "layer-row";
      const cnt = COUNTS[k] || 0;
      if (cnt === 0) lab.style.opacity = "0.45";
      lab.innerHTML =
        '<span class="layer-left"><input type="checkbox" class="cb" ' + (state.layers[k] ? "checked" : "") + " />" +
        '<span class="swatch" style="background:' + pal[swKey] + '"></span>' +
        "<span>" + lbl + '</span></span><span class="layer-cnt mono">' + cnt + "</span>";
      lab.querySelector("input").onchange = (e) => { state.layers[k] = e.target.checked; drawAll(); };
      lc.appendChild(lab);
    });
  }

  function applyTheme() {
    const pal = PALETTES[state.theme] || PALETTES.light;
    document.body.classList.toggle("dark", Boolean(pal.isDarkUi));
    document.querySelectorAll("#themeGrid button").forEach((b) => b.classList.toggle("active", b.dataset.theme === state.theme));
    document.getElementById("icoTheme").innerHTML = pal.isDarkUi
      ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>'
      : '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>';
    renderLayerChecks();
    drawAll();
  }

  // BOM Rows
  let currentRows = [];
  function buildRows() {
    const q = state.query.trim().toLowerCase();
    const list = components.filter((c) => {
      if (state.hideDnp && c.dnp) return false;
      if (state.sideFilter !== "ALL" && c.layer !== state.sideFilter) return false;
      if (q) {
        const hay = (c.ref + " " + c.val + " " + c.footprint + " " + Object.values(c.extra_fields || {}).join(" ")).toLowerCase();
        const fp = fpByRef.get(c.ref);
        const netHit = fp && fp.pads.some((p) => (p.net || "").toLowerCase().includes(q));
        if (!hay.includes(q) && !netHit) return false;
      }
      return true;
    });
    let rows = [];
    if (state.grouped) {
      const m = new Map();
      for (const c of list) {
        const k = (c.val || "").toLowerCase() + "||" + (c.footprint || "").toLowerCase() + "||" + (c.dnp ? 1 : 0);
        if (!m.has(k)) m.set(k, { key: k, val: c.val, footprint: c.footprint, refs: [], layers: new Set(), dnp: c.dnp });
        const g = m.get(k);
        g.refs.push(c.ref);
        g.layers.add(c.layer);
      }
      rows = [...m.values()].map((g) => {
        g.refs.sort((a, b) => COLLATOR.compare(a, b));
        return { ...g, side: g.layers.size > 1 ? "F+B" : [...g.layers][0] || "F" };
      });
    } else {
      rows = list.map((c) => ({ key: c.ref, val: c.val, footprint: c.footprint, refs: [c.ref], side: c.layer, dnp: c.dnp }));
    }
    if (state.hidePlaced) {
      rows = rows.filter((r) => !r.refs.every((ref) => state.placed.has(ref)));
    }
    rows.sort((a, b) => {
      let d = 0;
      if (state.sortBy === "qty") d = a.refs.length - b.refs.length;
      else if (state.sortBy === "val") d = COLLATOR.compare(a.val || "", b.val || "");
      else if (state.sortBy === "fp") d = COLLATOR.compare(a.footprint || "", b.footprint || "");
      else d = COLLATOR.compare(a.refs[0] || "", b.refs[0] || "");
      return d * state.sortDir;
    });
    currentRows = rows;
    document.querySelectorAll("th[data-sort]").forEach((th) => {
      th.classList.toggle("sort-asc", th.dataset.sort === state.sortBy && state.sortDir === 1);
      th.classList.toggle("sort-desc", th.dataset.sort === state.sortBy && state.sortDir === -1);
    });
    document.getElementById("bomStats").textContent = rows.length + " 行 · " + rows.reduce((s, r) => s + r.refs.length, 0) + " 件";
    renderBomTable();
  }

  function renderBomTable() {
    const tbody = document.getElementById("bomBody");
    const frag = document.createDocumentFragment();
    for (const r of currentRows) {
      const tr = document.createElement("tr");
      tr.dataset.key = r.key;
      const allPlaced = r.refs.every((x) => state.placed.has(x));
      const allSourced = r.refs.every((x) => state.sourced.has(x));
      const isAct = state.activeRowKey === r.key || r.refs.some((x) => state.hlRefs.has(x));
      if (allPlaced) tr.classList.add("placed");
      if (isAct) tr.classList.add("active");

      const tdS = document.createElement("td"); tdS.className = "tc";
      const cbS = document.createElement("input"); cbS.type = "checkbox"; cbS.className = "cb"; cbS.checked = allSourced;
      cbS.onclick = (e) => { e.stopPropagation(); r.refs.forEach((x) => cbS.checked ? state.sourced.add(x) : state.sourced.delete(x)); saveChecks(); renderBomTable(); };
      tdS.appendChild(cbS); tr.appendChild(tdS);

      const tdP = document.createElement("td"); tdP.className = "tc";
      const cbP = document.createElement("input"); cbP.type = "checkbox"; cbP.className = "cb cb-ok"; cbP.checked = allPlaced;
      cbP.onclick = (e) => { e.stopPropagation(); r.refs.forEach((x) => cbP.checked ? state.placed.add(x) : state.placed.delete(x)); saveChecks(); if (state.hidePlaced) buildRows(); else renderBomTable(); drawAll(); };
      tdP.appendChild(cbP); tr.appendChild(tdP);

      const tdQ = document.createElement("td"); tdQ.className = "tc mono"; tdQ.textContent = String(r.refs.length); tr.appendChild(tdQ);

      const tdR = document.createElement("td");
      const wrap = document.createElement("div"); wrap.className = "ref-list mono";
      for (const rf of r.refs) {
        const sp = document.createElement("span");
        sp.className = "ref-chip" + (state.hlRefs.has(rf) ? " active" : "") + (state.placed.has(rf) ? " done" : "");
        sp.textContent = rf;
        sp.onclick = (e) => {
          e.stopPropagation();
          state.activeRowKey = r.key;
          state.hlRefs = new Set([rf]);
          state.activeNet = null;
          updateNetBanner();
          renderBomTable();
          focusRefs([rf]);
        };
        wrap.appendChild(sp);
      }
      tdR.appendChild(wrap); tr.appendChild(tdR);

      const tdV = document.createElement("td"); tdV.className = "mono val-cell" + (allPlaced ? " done" : "");
      tdV.textContent = r.val || "-";
      if (r.dnp) { const b = document.createElement("span"); b.className = "dnp-tag"; b.textContent = "DNP"; tdV.appendChild(b); }
      tr.appendChild(tdV);

      const tdF = document.createElement("td"); tdF.className = "mono fp-cell"; tdF.textContent = r.footprint || "-"; tr.appendChild(tdF);

      const tdSide = document.createElement("td"); tdSide.className = "tc";
      tdSide.innerHTML = '<span class="side-pill mono">' + r.side + "</span>";
      tr.appendChild(tdSide);

      tr.onclick = () => {
        state.activeRowKey = r.key;
        state.hlRefs = new Set(r.refs);
        state.activeNet = null;
        updateNetBanner();
        renderBomTable();
        focusRefs(r.refs);
      };
      frag.appendChild(tr);
    }
    tbody.innerHTML = "";
    tbody.appendChild(frag);
  }

  // Canvas Engine
  const cams = { F: { cx: 0, cy: 0, scale: 5 }, B: { cx: 0, cy: 0, scale: 5 } };
  const fitScales = { F: 5, B: 5 };
  const hosts = { F: document.getElementById("hostF"), B: document.getElementById("hostB") };
  const canvases = { F: document.getElementById("canvasF"), B: document.getElementById("canvasB") };
  const tips = { F: document.getElementById("tipF"), B: document.getElementById("tipB") };

  function flipSignFor(side) { return side === "B" && state.mirrorBack ? -1 : 1; }
  function worldToLocal(side, wx, wy) {
    const dx = (wx - bcx) * flipSignFor(side), dy = wy - bcy;
    const rad = state.rotation * DEG, c = Math.cos(rad), s = Math.sin(rad);
    return [dx * c - dy * s, dx * s + dy * c];
  }
  function screenToWorld(side, sx, sy) {
    const w = hosts[side].clientWidth || 400, h = hosts[side].clientHeight || 300;
    const cam = cams[side];
    const lx = cam.cx + (sx - w * 0.5) / cam.scale;
    const ly = cam.cy + (sy - h * 0.5) / cam.scale;
    const rad = state.rotation * DEG, c = Math.cos(rad), s = Math.sin(rad);
    const dx = lx * c + ly * s, dy = -lx * s + ly * c;
    return [bcx + dx * flipSignFor(side), bcy + dy];
  }
  function fitSide(side) {
    const w = Math.max(80, hosts[side].clientWidth), h = Math.max(80, hosts[side].clientHeight);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    [[bbox.minx, bbox.miny], [bbox.maxx, bbox.miny], [bbox.maxx, bbox.maxy], [bbox.minx, bbox.maxy]].forEach(([wx, wy]) => {
      const [lx, ly] = worldToLocal(side, wx, wy);
      if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (ly < y0) y0 = ly; if (ly > y1) y1 = ly;
    });
    const scale = Math.max(0.2, Math.min(200, Math.min((w * 0.86) / Math.max(1, x1 - x0), (h * 0.86) / Math.max(1, y1 - y0))));
    fitScales[side] = scale;
    cams[side] = { cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5, scale };
  }
  function updateZoomHud() {
    const s = state.side === "B" ? "B" : "F";
    const pct = Math.round((cams[s].scale / Math.max(0.1, fitScales[s])) * 100);
    document.getElementById("hudZoom").textContent = pct + "%";
  }
  function fitAll() { fitSide("F"); fitSide("B"); updateZoomHud(); drawAll(); }
  function focusRefs(refs) {
    for (const side of ["F", "B"]) {
      const fps = refs.map((r) => fpByRef.get(r)).filter((f) => f && f.layer === side);
      if (!fps.length) continue;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const fp of fps) {
        [[fp.worldBb[0], fp.worldBb[1]], [fp.worldBb[2], fp.worldBb[1]], [fp.worldBb[2], fp.worldBb[3]], [fp.worldBb[0], fp.worldBb[3]]].forEach(([wx, wy]) => {
          const [lx, ly] = worldToLocal(side, wx, wy);
          if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (ly < y0) y0 = ly; if (ly > y1) y1 = ly;
        });
      }
      const w = hosts[side].clientWidth || 400, h = hosts[side].clientHeight || 300;
      const spanX = Math.max(8, (x1 - x0) * 2.5), spanY = Math.max(8, (y1 - y0) * 2.5);
      cams[side] = { cx: (x0 + x1) * 0.5, cy: (y0 + y1) * 0.5, scale: Math.max(fitScales[side], Math.min(42, Math.min(w / spanX, h / spanY))) };
    }
    updateZoomHud();
    drawAll();
  }

  function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function drawPad(ctx, p) {
    if (p.p2d) { ctx.fill(p.p2d, "evenodd"); return; }
    const w = (p.size && p.size[0]) || 0, h = (p.size && p.size[1]) || 0;
    const sh = (p.shape || "rect").toLowerCase();
    if (sh === "circle") { const r = Math.max(w, h) * 0.5; if (r > 0.001) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); } }
    else if (sh === "oval" || sh === "roundrect") { rrect(ctx, -w / 2, -h / 2, w, h, sh === "oval" ? Math.min(w, h) / 2 : (p.radius || Math.min(w, h) * 0.25)); ctx.fill(); }
    else if (w > 0.001 && h > 0.001) ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  function drawDrawing(ctx, d, color, minW) {
    if (d.p2d) {
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (d.filled) ctx.fill(d.p2d, d.fillrule === "nonzero" ? "nonzero" : "evenodd");
      else { ctx.lineWidth = Math.max(minW, d.thickness || d.width || 0.12); ctx.stroke(d.p2d); }
      return;
    }
    if (d.text && d.pos) {
      ctx.save(); ctx.translate(d.pos[0], d.pos[1]); ctx.rotate(-(d.angle || 0) * DEG);
      if (d.attr && d.attr.includes("mirrored")) ctx.scale(-1, 1);
      ctx.fillStyle = color; ctx.font = "600 " + Math.max(0.25, d.height || 0.9) + "px monospace";
      const jx = (d.justify && d.justify[0]) || 0;
      ctx.textAlign = jx < 0 ? "left" : jx > 0 ? "right" : "center"; ctx.textBaseline = "bottom";
      ctx.fillText(d.text, 0, 0); ctx.restore(); return;
    }
    ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(minW, d.width || 0.12); ctx.lineCap = "round";
    if (d.type === "segment" && d.start && d.end) { ctx.beginPath(); ctx.moveTo(d.start[0], d.start[1]); ctx.lineTo(d.end[0], d.end[1]); ctx.stroke(); }
    else if (d.type === "circle" && d.start && d.radius) { ctx.beginPath(); ctx.arc(d.start[0], d.start[1], d.radius, 0, Math.PI * 2); d.filled ? ctx.fill() : ctx.stroke(); }
    else if (d.type === "arc" && d.start && d.radius) { ctx.beginPath(); ctx.arc(d.start[0], d.start[1], d.radius, (d.startangle || 0) * DEG, (d.endangle || 360) * DEG, false); ctx.stroke(); }
  }
  function drawTrack(ctx, t, color, drillColor, minW, untentedViaColor) {
    const lw = Math.max(minW, t.width || 0.15);
    if (t.center && t.radius) { ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(t.center[0], t.center[1], t.radius, (t.startangle || 0) * DEG, (t.endangle || 360) * DEG, false); ctx.stroke(); return; }
    if (!t.start || !t.end) return;
    if (Math.hypot(t.start[0] - t.end[0], t.start[1] - t.end[1]) < 1e-4) {
      ctx.fillStyle = (t.sm && untentedViaColor) ? untentedViaColor : color;
      ctx.beginPath(); ctx.arc(t.start[0], t.start[1], Math.max(minW, lw * 0.5), 0, Math.PI * 2); ctx.fill();
      if (t.drillsize > 0.001) { ctx.fillStyle = drillColor; ctx.beginPath(); ctx.arc(t.start[0], t.start[1], t.drillsize * 0.5, 0, Math.PI * 2); ctx.fill(); }
      return;
    }
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(t.start[0], t.start[1]); ctx.lineTo(t.end[0], t.end[1]); ctx.stroke();
  }

  function drawBatchedTracks(ctx, bt, color, drillColor, minW, untentedViaColor) {
    ctx.strokeStyle = color; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const b of bt.buckets) { ctx.lineWidth = Math.max(minW, b.width); ctx.stroke(b.path); }
    if (untentedViaColor) {
      if (bt.tented) { ctx.fillStyle = color; ctx.fill(bt.tented); }
      if (bt.untented) { ctx.fillStyle = untentedViaColor; ctx.fill(bt.untented); }
    } else if (bt.allV) {
      ctx.fillStyle = color; ctx.fill(bt.allV);
    }
    if (bt.drills) { ctx.fillStyle = drillColor; ctx.fill(bt.drills); }
  }

  const scCopper = document.createElement("canvas");
  const scMask = document.createElement("canvas");

  function drawSide(side) {
    const host = hosts[side], canvas = canvases[side];
    const w = host.clientWidth, h = host.clientHeight;
    if (w <= 4 || h <= 4) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    const pal = PALETTES[state.theme] || PALETTES.light;
    const cam = cams[side];
    const flip = flipSignFor(side);
    const minW = 0.8 / Math.max(0.5, cam.scale);
    const spot = state.layers.dimOthers && (state.hlRefs.size > 0 || Boolean(state.activeNet));
    const bgA = spot ? 0.34 : 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = pal.canvasBg; ctx.fillRect(0, 0, w, h);

    // Subtle adaptive grid
    const rawStep = 48 / cam.scale;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1e-6, rawStep))));
    const norm = rawStep / mag;
    const stepMm = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
    if (stepMm * cam.scale >= 14) {
      ctx.strokeStyle = pal.grid; ctx.lineWidth = 1; ctx.beginPath();
      const lMinX = cam.cx - w / (2 * cam.scale), lMaxX = cam.cx + w / (2 * cam.scale);
      const lMinY = cam.cy - h / (2 * cam.scale), lMaxY = cam.cy + h / (2 * cam.scale);
      for (let x = Math.floor(lMinX / stepMm) * stepMm; x <= lMaxX; x += stepMm) {
        const sx = Math.round(w / 2 + (x - cam.cx) * cam.scale) + 0.5;
        ctx.moveTo(sx, 0); ctx.lineTo(sx, h);
      }
      for (let y = Math.floor(lMinY / stepMm) * stepMm; y <= lMaxY; y += stepMm) {
        const sy = Math.round(h / 2 + (y - cam.cy) * cam.scale) + 0.5;
        ctx.moveTo(0, sy); ctx.lineTo(w, sy);
      }
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(w * 0.5 - cam.cx * cam.scale, h * 0.5 - cam.cy * cam.scale);
    ctx.scale(cam.scale, cam.scale);
    ctx.rotate(state.rotation * DEG);
    ctx.scale(flip, 1);
    ctx.translate(-bcx, -bcy);

    // 1. Exact PCB substrate silhouette (fast border stroke instead of expensive shadowBlur)
    ctx.save();
    ctx.fillStyle = pal.boardFill;
    if (outlinePath) {
      ctx.fill(outlinePath, "evenodd");
      ctx.strokeStyle = pal.boardShadow;
      ctx.lineWidth = Math.max(minW * 2, 0.18);
      ctx.stroke(outlinePath);
    } else {
      ctx.fillRect(bbox.minx, bbox.miny, bbox.maxx - bbox.minx, bbox.maxy - bbox.miny);
    }
    ctx.restore();

    if (state.layers.zones) {
      for (const z of zones[side]) {
        const isNet = Boolean(state.activeNet && z.net === state.activeNet);
        ctx.save(); ctx.globalAlpha = isNet ? 1 : bgA; ctx.fillStyle = isNet ? pal.netZone : pal.zone;
        if (z.p2d) ctx.fill(z.p2d, z.fillrule === "nonzero" ? "nonzero" : "evenodd");
        ctx.restore();
      }
    }
    const bt = batchedTracks[side];
    if (state.layers.tracks) {
      ctx.save(); ctx.globalAlpha = bgA;
      drawBatchedTracks(ctx, bt, pal.track, pal.drill, minW, state.layers.soldermask ? pal.exposedCopper : undefined);
      ctx.restore();
      if (state.activeNet) {
        const nt = bt.byNet.get(state.activeNet);
        if (nt) for (const t of nt) drawTrack(ctx, t, pal.netHl, pal.drill, minW * 1.25);
      }
    }
    if (state.layers.soldermask && soldermask[side].length > 0) {
      ctx.save(); ctx.globalAlpha = bgA;
      for (const d of soldermask[side]) drawDrawing(ctx, d, pal.maskOpeningBg, minW);
      ctx.restore();
      const pxW = canvas.width, pxH = canvas.height;
      if (scCopper.width !== pxW || scCopper.height !== pxH) { scCopper.width = pxW; scCopper.height = pxH; }
      if (scMask.width !== pxW || scMask.height !== pxH) { scMask.width = pxW; scMask.height = pxH; }
      const cCtx = scCopper.getContext("2d"), mCtx = scMask.getContext("2d");
      if (cCtx && mCtx) {
        const applyWorld = (target) => {
          target.setTransform(dpr, 0, 0, dpr, 0, 0);
          target.translate(w * 0.5 - cam.cx * cam.scale, h * 0.5 - cam.cy * cam.scale);
          target.scale(cam.scale, cam.scale);
          target.rotate(state.rotation * DEG);
          target.scale(flip, 1);
          target.translate(-bcx, -bcy);
        };
        mCtx.save(); mCtx.setTransform(1, 0, 0, 1, 0, 0); mCtx.globalCompositeOperation = "source-over"; mCtx.globalAlpha = 1; mCtx.clearRect(0, 0, pxW, pxH);
        applyWorld(mCtx);
        for (const d of soldermask[side]) drawDrawing(mCtx, d, "#ffffff", minW);
        mCtx.restore();

        cCtx.save(); cCtx.setTransform(1, 0, 0, 1, 0, 0); cCtx.globalCompositeOperation = "source-over"; cCtx.globalAlpha = 1; cCtx.clearRect(0, 0, pxW, pxH);
        applyWorld(cCtx);
        if (state.layers.zones) {
          for (const z of zones[side]) {
            const isNet = Boolean(state.activeNet && z.net === state.activeNet);
            cCtx.fillStyle = isNet ? pal.netHl : pal.exposedCopper;
            if (z.p2d) cCtx.fill(z.p2d, z.fillrule === "nonzero" ? "nonzero" : "evenodd");
          }
        }
        if (state.layers.tracks) {
          drawBatchedTracks(cCtx, bt, pal.exposedCopper, pal.drill, minW);
          if (state.activeNet) {
            const nt = bt.byNet.get(state.activeNet);
            if (nt) for (const t of nt) drawTrack(cCtx, t, pal.netHl, pal.drill, minW * 1.25);
          }
        }
        cCtx.setTransform(1, 0, 0, 1, 0, 0); cCtx.globalCompositeOperation = "destination-in"; cCtx.drawImage(scMask, 0, 0);
        cCtx.restore();

        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = bgA; ctx.drawImage(scCopper, 0, 0); ctx.restore();
      }
    }
    if (state.layers.fabrication) {
      ctx.save(); ctx.globalAlpha = bgA;
      for (const d of fab[side]) { if ((d.isRef && !state.layers.refDes) || (d.isVal && !state.layers.values)) continue; drawDrawing(ctx, d, pal.fab, minW); }
      ctx.restore();
    }
    if (state.layers.silkscreen) {
      ctx.save(); ctx.globalAlpha = bgA;
      for (const d of silk[side]) { if ((d.isRef && !state.layers.refDes) || (d.isVal && !state.layers.values)) continue; drawDrawing(ctx, d, pal.silk, minW); }
      ctx.restore();
    }

    const hlFps = [];
    for (const fp of footprints) {
      const isHl = state.hlRefs.has(fp.ref), isHov = state.hoverRef === fp.ref, isPl = state.placed.has(fp.ref);
      const onSide = fp.layer === side;
      if (onSide && isHl) hlFps.push(fp);
      if (onSide && isPl && !isHl && state.layers.bbox && fp.bbox && fp.bbox.pos && fp.bbox.size) {
        const rp = fp.bbox.relpos || [0, 0];
        ctx.save(); ctx.translate(fp.bbox.pos[0], fp.bbox.pos[1]); ctx.rotate(-(fp.bbox.angle || 0) * DEG);
        ctx.fillStyle = pal.placedTint; ctx.fillRect(rp[0], rp[1], fp.bbox.size[0], fp.bbox.size[1]); ctx.restore();
      }
      if (!state.layers.pads) continue;
      for (const p of fp.pads) {
        if (!p.layers || !p.layers.includes(side)) continue;
        const isNet = Boolean(state.activeNet && p.net === state.activeNet);
        ctx.save();
        ctx.globalAlpha = (isHl || isHov || isNet) ? 1 : bgA;
        ctx.translate(p.pos[0], p.pos[1]); ctx.rotate(-(p.angle || 0) * DEG);
        ctx.fillStyle = isHl ? pal.hlPad : isNet ? pal.netHl : isHov ? pal.hover : (p.type === "th" ? pal.padTh : pal.padSmd);
        drawPad(ctx, p);
        if (state.layers.pin1 && p.pin1) {
          ctx.strokeStyle = pal.pin1; ctx.lineWidth = Math.max(minW * 1.4, 0.08);
          const pw = (p.size && p.size[0]) || 0, ph = (p.size && p.size[1]) || 0, psh = (p.shape || "rect").toLowerCase();
          if (p.p2d) ctx.stroke(p.p2d);
          else if (psh === "circle") { const pr = Math.max(pw, ph) * 0.5; if (pr > 0.001) { ctx.beginPath(); ctx.arc(0, 0, pr, 0, Math.PI * 2); ctx.stroke(); } }
          else if (psh === "oval" || psh === "roundrect") { rrect(ctx, -pw / 2, -ph / 2, pw, ph, psh === "oval" ? Math.min(pw, ph) / 2 : (p.radius || Math.min(pw, ph) * 0.25)); ctx.stroke(); }
          else ctx.strokeRect(-pw / 2, -ph / 2, pw, ph);
        }
        if (p.drillsize && (p.drillsize[0] > 0.001 || p.drillsize[1] > 0.001)) {
          const ox = (p.offset && p.offset[0]) || 0, oy = (p.offset && p.offset[1]) || 0;
          ctx.fillStyle = pal.drill;
          if (p.drillshape === "oblong" && p.drillsize[0] > 0.001 && p.drillsize[1] > 0.001) {
            rrect(ctx, ox - p.drillsize[0] / 2, oy - p.drillsize[1] / 2, p.drillsize[0], p.drillsize[1], Math.min(p.drillsize[0], p.drillsize[1]) / 2); ctx.fill();
          } else { ctx.beginPath(); ctx.arc(ox, oy, Math.max(p.drillsize[0], p.drillsize[1]) * 0.5, 0, Math.PI * 2); ctx.fill(); }
        }
        ctx.restore();
      }
    }
    if (state.layers.bbox) {
      for (const fp of hlFps) {
        if (!fp.bbox || !fp.bbox.pos || !fp.bbox.size) continue;
        const rp = fp.bbox.relpos || [0, 0];
        ctx.save(); ctx.translate(fp.bbox.pos[0], fp.bbox.pos[1]); ctx.rotate(-(fp.bbox.angle || 0) * DEG);
        ctx.fillStyle = pal.hlFill; ctx.strokeStyle = pal.hlStroke; ctx.lineWidth = Math.max(minW * 2.2, 0.14);
        ctx.fillRect(rp[0], rp[1], fp.bbox.size[0], fp.bbox.size[1]);
        ctx.strokeRect(rp[0], rp[1], fp.bbox.size[0], fp.bbox.size[1]);
        ctx.restore();
      }
    }
    if (state.layers.edges) { for (const e of edges) drawDrawing(ctx, e, pal.edge, Math.max(minW * 1.4, 0.12)); }
    ctx.restore();

    // Screen-space upright RefDes callouts with collision avoidance
    ctx.save(); ctx.font = "700 11px ui-monospace, SFMono-Regular, Consolas, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const placedBadges = [];
    const collides = (x0, y0, x1, y1) => placedBadges.some(([a0, b0, a1, b1]) => x0 < a1 + 3 && x1 + 3 > a0 && y0 < b1 + 3 && y1 + 3 > b0);
    const badgeFps = hlFps.slice(0, 60);
    for (const fp of badgeFps) {
      const [lx, ly] = worldToLocal(side, (fp.worldBb[0] + fp.worldBb[2]) * 0.5, (fp.worldBb[1] + fp.worldBb[3]) * 0.5);
      const sx = w * 0.5 + (lx - cam.cx) * cam.scale, sy = h * 0.5 + (ly - cam.cy) * cam.scale;
      if (sx < -40 || sy < -30 || sx > w + 40 || sy > h + 30) continue;
      const bw = ctx.measureText(fp.ref).width + 10, bh = 18, bx = sx - bw / 2;
      let by = sy - bh - 8, attachY = by + bh;
      if (badgeFps.length > 1 && collides(bx, by, bx + bw, by + bh)) {
        const altY = sy + 8;
        if (!collides(bx, altY, bx + bw, altY + bh)) { by = altY; attachY = altY; }
        else continue;
      }
      placedBadges.push([bx, by, bx + bw, by + bh]);
      ctx.fillStyle = pal.hlStroke; ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = pal.hlStroke; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx, attachY); ctx.stroke();
      rrect(ctx, bx, by, bw, bh, 4); ctx.fillStyle = pal.badgeBg; ctx.fill(); ctx.stroke();
      ctx.fillStyle = pal.badgeTxt; ctx.fillText(fp.ref, sx, by + bh / 2 + 0.5);
    }
    ctx.restore();
  }

  function drawAll() {
    if (state.side === "F" || state.side === "FB") drawSide("F");
    if (state.side === "B" || state.side === "FB") drawSide("B");
  }

  function distSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTest(side, wx, wy) {
    const tol = Math.max(0.15, 5 / Math.max(0.5, cams[side].scale));
    let bestD = Infinity, bestFp = null, bestPad = null;
    if (state.layers.pads) {
      for (const fp of footprints) {
        if (wx < fp.worldBb[0] - tol || wx > fp.worldBb[2] + tol || wy < fp.worldBb[1] - tol || wy > fp.worldBb[3] + tol) continue;
        for (const p of fp.pads) {
          if (!p.layers || !p.layers.includes(side)) continue;
          const d = Math.hypot(wx - p.pos[0], wy - p.pos[1]);
          if (d <= p.hitR + tol && d < bestD) { bestD = d; bestFp = fp; bestPad = p; }
        }
      }
      if (bestFp) return { fp: bestFp, pad: bestPad, net: bestPad.net || null };
    }
    let bestArea = Infinity, hitFp = null;
    for (const fp of footprints) {
      if (fp.layer !== side) continue;
      const [x0, y0, x1, y1] = fp.worldBb;
      if (wx >= x0 - tol * 0.5 && wx <= x1 + tol * 0.5 && wy >= y0 - tol * 0.5 && wy <= y1 + tol * 0.5) {
        const a = Math.max(0.01, (x1 - x0) * (y1 - y0));
        if (a < bestArea) { bestArea = a; hitFp = fp; }
      }
    }
    if (hitFp) return { fp: hitFp, pad: null, net: null };
    if (state.layers.tracks) {
      let bn = null, bd = Infinity;
      for (const t of tracks[side]) {
        if (!t.net) continue;
        const r = Math.max(0.1, (t.width || 0.15) * 0.5) + tol;
        let d = Infinity;
        if (t.start && t.end) d = distSeg(wx, wy, t.start[0], t.start[1], t.end[0], t.end[1]);
        else if (t.center && t.radius) d = Math.abs(Math.hypot(wx - t.center[0], wy - t.center[1]) - t.radius);
        if (d <= r && d < bd) { bd = d; bn = t.net; }
      }
      if (bn) return { fp: null, pad: null, net: bn };
    }
    return { fp: null, pad: null, net: null };
  }

  function bindCanvas(side) {
    const c = canvases[side], tip = tips[side];
    let drag = null;
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      const w = hosts[side].clientWidth, h = hosts[side].clientHeight, cam = cams[side];
      const f = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      const ns = Math.max(0.2, Math.min(240, cam.scale * f));
      const lx = cam.cx + (sx - w * 0.5) / cam.scale, ly = cam.cy + (sy - h * 0.5) / cam.scale;
      cam.cx = lx - (sx - w * 0.5) / ns; cam.cy = ly - (sy - h * 0.5) / ns; cam.scale = ns;
      updateZoomHud();
      drawSide(side);
    }, { passive: false });
    c.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, cx: cams[side].cx, cy: cams[side].cy, moved: false };
    });
    c.addEventListener("pointermove", (e) => {
      const rect = c.getBoundingClientRect(), sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.hypot(dx, dy) > 3) drag.moved = true;
        if (drag.moved) { cams[side].cx = drag.cx - dx / cams[side].scale; cams[side].cy = drag.cy - dy / cams[side].scale; tip.style.display = "none"; drawSide(side); return; }
      }
      const [wx, wy] = screenToWorld(side, sx, sy);
      document.getElementById("hudLeft").textContent = "X " + wx.toFixed(2) + " · Y " + (-wy).toFixed(2) + " mm";
      const hit = hitTest(side, wx, wy);
      const nextHov = hit.fp ? hit.fp.ref : null;
      if (state.hoverRef !== nextHov) { state.hoverRef = nextHov; drawAll(); }
      if (hit.fp || hit.net) {
        const comp = hit.fp ? compByRef.get(hit.fp.ref) : null;
        tip.innerHTML = (hit.fp ? '<div style="font-weight:600">' + esc(hit.fp.ref) + (comp && comp.val ? ' <span style="font-weight:400;color:var(--muted-foreground)">' + esc(comp.val) + "</span>" : "") + "</div>" + (comp && comp.footprint ? '<div style="font-size:10px;color:var(--muted-foreground)">' + esc(comp.footprint) + "</div>" : "") : "") + (hit.net ? '<div style="font-size:10px;color:var(--sky);margin-top:2px">Net: ' + esc(hit.net) + "</div>" : "");
        tip.style.display = "block";
        tip.style.left = Math.min(sx + 14, Math.max(8, hosts[side].clientWidth - 190)) + "px";
        tip.style.top = Math.min(sy + 14, Math.max(8, hosts[side].clientHeight - 64)) + "px";
      } else tip.style.display = "none";
    });
    c.addEventListener("pointerup", (e) => {
      const wasDrag = drag && drag.moved; drag = null;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
      if (wasDrag) return;
      const rect = c.getBoundingClientRect();
      const [wx, wy] = screenToWorld(side, e.clientX - rect.left, e.clientY - rect.top);
      const hit = hitTest(side, wx, wy);
      if (hit.fp) {
        state.hlRefs = new Set([hit.fp.ref]);
        state.activeNet = hit.net || null;
        const row = currentRows.find((r) => r.refs.includes(hit.fp.ref));
        state.activeRowKey = row ? row.key : null;
        renderBomTable();
        const tr = row && document.querySelector('tr[data-key="' + CSS.escape(row.key) + '"]');
        if (tr) tr.scrollIntoView({ block: "nearest" });
      } else if (hit.net) {
        state.activeNet = hit.net;
      } else {
        state.hlRefs = new Set(); state.activeNet = null; state.activeRowKey = null;
        renderBomTable();
      }
      updateNetBanner();
      drawAll();
    });
    c.addEventListener("pointerleave", () => { tip.style.display = "none"; if (state.hoverRef) { state.hoverRef = null; drawAll(); } });
  }
  bindCanvas("F"); bindCanvas("B");

  // Controls Wiring
  function syncLayout() {
    document.getElementById("mainArea").className = "main layout-" + state.layout;
    document.querySelectorAll("#layoutSeg button").forEach((b) => b.classList.toggle("active", b.dataset.layout === state.layout));
    hosts.F.style.display = (state.side === "F" || state.side === "FB") ? "block" : "none";
    hosts.B.style.display = (state.side === "B" || state.side === "FB") ? "block" : "none";
    document.querySelectorAll("#sideSeg button").forEach((b) => b.classList.toggle("active", b.dataset.side === state.side));
    document.getElementById("tagB").textContent = state.mirrorBack ? "BOTTOM 背面镜像 (B)" : "BOTTOM 背面 (B)";
    requestAnimationFrame(fitAll);
  }
  document.querySelectorAll("#layoutSeg button").forEach((b) => b.onclick = () => { state.layout = b.dataset.layout; syncLayout(); });
  document.querySelectorAll("#sideSeg button").forEach((b) => b.onclick = () => { state.side = b.dataset.side; syncLayout(); });
  document.getElementById("btnRotate").onclick = () => { state.rotation = (state.rotation + 90) % 360; document.getElementById("rotLabel").textContent = state.rotation + "°"; fitAll(); };
  document.getElementById("btnFit").onclick = fitAll;
  document.getElementById("btnClearNet").onclick = () => { state.activeNet = null; updateNetBanner(); drawAll(); };
  document.getElementById("btnQuickTheme").onclick = () => {
    const isDark = (PALETTES[state.theme] || PALETTES.light).isDarkUi;
    state.theme = isDark ? "light" : "dark";
    applyTheme();
  };

  const pop = document.getElementById("settingsPop");
  const btnSettings = document.getElementById("btnSettings");
  btnSettings.onclick = (e) => { e.stopPropagation(); const open = pop.classList.toggle("open"); btnSettings.classList.toggle("active", open); };
  document.addEventListener("click", (e) => { if (!pop.contains(e.target) && !btnSettings.contains(e.target)) { pop.classList.remove("open"); btnSettings.classList.remove("active"); } });

  document.getElementById("btnAllLayers").onclick = () => {
    LAYER_META.forEach(([k]) => { state.layers[k] = true; });
    renderLayerChecks(); drawAll();
  };
  document.getElementById("btnDefaultLayers").onclick = () => {
    Object.assign(state.layers, defaultLayers());
    document.getElementById("swPin1").checked = true;
    document.getElementById("swBbox").checked = true;
    document.getElementById("swDim").checked = true;
    renderLayerChecks(); drawAll();
  };
  document.getElementById("swPin1").onchange = (e) => { state.layers.pin1 = e.target.checked; drawAll(); };
  document.getElementById("swBbox").onchange = (e) => { state.layers.bbox = e.target.checked; drawAll(); };
  document.getElementById("swDim").onchange = (e) => { state.layers.dimOthers = e.target.checked; drawAll(); };
  document.getElementById("swMirror").onchange = (e) => { state.mirrorBack = e.target.checked; syncLayout(); };
  document.querySelectorAll("#themeGrid button").forEach((b) => b.onclick = () => { state.theme = b.dataset.theme; applyTheme(); });
  document.getElementById("btnResetChecks").onclick = () => { state.placed.clear(); state.sourced.clear(); saveChecks(); buildRows(); drawAll(); };

  const searchBox = document.getElementById("searchBox"), btnClearSearch = document.getElementById("btnClearSearch");
  searchBox.oninput = (e) => { state.query = e.target.value; btnClearSearch.style.display = state.query ? "inline-flex" : "none"; buildRows(); };
  btnClearSearch.onclick = () => { searchBox.value = ""; state.query = ""; btnClearSearch.style.display = "none"; buildRows(); };
  document.getElementById("sideFilter").onchange = (e) => { state.sideFilter = e.target.value; buildRows(); };

  function bindPill(id, key) {
    const el = document.getElementById(id);
    el.onclick = () => { state[key] = !state[key]; el.classList.toggle("on", state[key]); buildRows(); };
  }
  bindPill("togGrouped", "grouped");
  bindPill("togHidePlaced", "hidePlaced");
  bindPill("togHideDnp", "hideDnp");

  document.querySelectorAll("th[data-sort]").forEach((th) => th.onclick = () => {
    const s = th.dataset.sort;
    if (state.sortBy === s) state.sortDir *= -1; else { state.sortBy = s; state.sortDir = 1; }
    buildRows();
  });

  // Resizer
  const resizer = document.getElementById("resizer"), bomPane = document.getElementById("bomPane");
  resizer.onpointerdown = (e) => {
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add("dragging");
    const sx = e.clientX, sw = bomPane.offsetWidth;
    const onMove = (ev) => { bomPane.style.width = Math.max(320, Math.min(window.innerWidth * 0.72, sw + ev.clientX - sx)) + "px"; drawAll(); };
    const onUp = () => { resizer.classList.remove("dragging"); resizer.removeEventListener("pointermove", onMove); resizer.removeEventListener("pointerup", onUp); };
    resizer.addEventListener("pointermove", onMove); resizer.addEventListener("pointerup", onUp);
  };

  // Keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "f") fitAll();
    else if (k === "r") { state.rotation = (state.rotation + 90) % 360; document.getElementById("rotLabel").textContent = state.rotation + "°"; fitAll(); }
    else if (k === "v") { state.side = state.side === "F" ? "B" : state.side === "B" ? "FB" : "F"; syncLayout(); }
    else if (k === "escape") { state.hlRefs = new Set(); state.activeNet = null; state.activeRowKey = null; updateNetBanner(); renderBomTable(); drawAll(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!currentRows.length) return;
      e.preventDefault();
      const idx = currentRows.findIndex((r) => r.key === state.activeRowKey);
      const next = e.key === "ArrowDown" ? (idx + 1) % currentRows.length : (idx <= 0 ? currentRows.length - 1 : idx - 1);
      const row = currentRows[next];
      state.activeRowKey = row.key; state.hlRefs = new Set(row.refs); state.activeNet = null;
      updateNetBanner(); renderBomTable(); focusRefs(row.refs);
      const tr = document.querySelector('tr[data-key="' + CSS.escape(row.key) + '"]');
      if (tr) tr.scrollIntoView({ block: "nearest" });
    } else if (e.key === " ") {
      const row = currentRows.find((r) => r.key === state.activeRowKey);
      if (!row) return;
      e.preventDefault();
      const allDone = row.refs.every((x) => state.placed.has(x));
      row.refs.forEach((x) => allDone ? state.placed.delete(x) : state.placed.add(x));
      saveChecks(); if (state.hidePlaced) buildRows(); else renderBomTable(); drawAll();
    }
  });

  window.addEventListener("resize", () => drawAll());
  updateProgress();
  buildRows();
  applyTheme();
  syncLayout();
})();
</script>
</body>
</html>
`;
}
