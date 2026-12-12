import type { CompiledIbomBoard } from "../ibom/ibom-model";
import type { DiffLayerId, PcbDiffResult } from "./pcb-diff-engine";

export interface StandaloneDiffHtmlOptions {
  isDark?: boolean;
  initialLayer?: DiffLayerId;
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

export function buildStandalonePcbDiffHtml(
  boardA: CompiledIbomBoard,
  boardB: CompiledIbomBoard,
  diff: PcbDiffResult,
  options: StandaloneDiffHtmlOptions = {}
): string {
  const titleA = boardA.metadata.title || "Board A";
  const titleB = boardB.metadata.title || "Board B";
  const pageTitle = `${titleA} vs ${titleB} - PCB Diff Report`;

  const reportSummary = {
    isDark: Boolean(options.isDark),
    initialLayer: options.initialLayer || "TOP_ALL",
    offsetB: diff.offsetB,
    unionBbox: diff.unionBbox,
    boardMeta: diff.boardMeta,
    counts: diff.counts,
    layers: diff.layers.map((l) => ({
      id: l.id,
      label: l.label,
      shortLabel: l.shortLabel,
      group: l.group,
      sideHint: l.sideHint,
      onlyIn: l.onlyIn,
      countA: l.countA,
      countB: l.countB,
      addedCount: l.addedCount,
      removedCount: l.removedCount,
      changed: l.changed
    })),
    components: diff.components
      .filter((c) => c.status !== "unchanged")
      .map((c) => ({
        ref: c.ref,
        status: c.status,
        changeKinds: c.changeKinds,
        valA: c.compA?.val || "",
        valB: c.compB?.val || "",
        fpA: c.compA?.footprint || "",
        fpB: c.compB?.footprint || "",
        layerA: c.layerA,
        layerB: c.layerB,
        posA: c.posA,
        posB: c.posB,
        dx: Number(c.dx.toFixed(3)),
        dy: Number(c.dy.toFixed(3)),
        distMm: Number(c.distMm.toFixed(3)),
        dAngle: Number(c.dAngle.toFixed(1)),
        pinNetChanges: c.pinNetChanges,
        focusBb: c.focusBb
      })),
    nets: diff.nets
      .filter((n) => n.status !== "unchanged")
      .map((n) => ({
        name: n.name,
        status: n.status,
        pinCountA: n.pinCountA,
        pinCountB: n.pinCountB,
        addedPins: n.addedPins,
        removedPins: n.removedPins,
        trackCountA: n.trackCountA,
        trackCountB: n.trackCountB,
        zoneCountA: n.zoneCountA,
        zoneCountB: n.zoneCountB,
        focusBb: n.focusBb
      }))
  };

  const jsonA = safeInlineJson(boardA.raw);
  const jsonB = safeInlineJson(boardB.raw);
  const jsonReport = safeInlineJson(reportSummary);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(pageTitle)}</title>
<style>
  :root {
    --bg: #ffffff; --fg: #09090b; --card: #ffffff; --muted: #f4f4f5; --muted-fg: #71717a;
    --border: #e4e4e7; --primary: #18181b; --primary-fg: #fafafa; --accent: #f4f4f5;
    --canvas-bg: #f4f4f5; --del: #dc2626; --del-soft: rgba(220,38,38,0.12);
    --add: #16a34a; --add-soft: rgba(22,163,74,0.12); --mod: #d97706; --mod-soft: rgba(217,119,6,0.13);
    --sky: #0284c7; --shadow-xs: 0 1px 2px rgba(0,0,0,0.05);
  }
  body.dark {
    --bg: #09090b; --fg: #fafafa; --card: #0e0e11; --muted: #18181b; --muted-fg: #a1a1aa;
    --border: #27272a; --primary: #fafafa; --primary-fg: #09090b; --accent: #27272a;
    --canvas-bg: #09090b; --del: #ef4444; --del-soft: rgba(239,68,68,0.16);
    --add: #22c55e; --add-soft: rgba(34,197,94,0.16); --mod: #f59e0b; --mod-soft: rgba(245,158,11,0.16);
    --sky: #38bdf8; --shadow-xs: 0 1px 2px rgba(0,0,0,0.35);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--bg); color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "Microsoft YaHei", sans-serif;
    font-size: 12px; line-height: 1.4; -webkit-font-smoothing: antialiased;
  }
  .mono { font-family: ui-monospace, SFMono-Regular, "JetBrains Mono", Consolas, monospace; font-variant-numeric: tabular-nums; }
  svg.ico { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex-shrink: 0; }
  .app { display: flex; flex-direction: column; width: 100%; height: 100%; }

  .header {
    height: 48px; padding: 0 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;
    background: var(--card); border-bottom: 1px solid var(--border); flex-shrink: 0;
  }
  .h-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .logo {
    width: 26px; height: 26px; border-radius: 6px; border: 1px solid var(--border); background: var(--muted);
    display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .title { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 340px; }
  .pill {
    display: inline-flex; align-items: center; height: 20px; padding: 0 6px; border-radius: 5px;
    border: 1px solid var(--border); background: var(--muted); color: var(--muted-fg); font-size: 11px; font-weight: 500; white-space: nowrap;
  }
  .pill.add { border-color: transparent; background: var(--add-soft); color: var(--add); }
  .pill.del { border-color: transparent; background: var(--del-soft); color: var(--del); }
  .pill.mod { border-color: transparent; background: var(--mod-soft); color: var(--mod); }

  .h-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .seg {
    display: inline-flex; align-items: center; height: 30px; padding: 3px; gap: 2px;
    border-radius: 6px; background: var(--muted); border: 1px solid var(--border);
  }
  .seg button {
    height: 22px; padding: 0 9px; border-radius: 4px; border: none; background: transparent;
    color: var(--muted-fg); font-size: 11px; font-weight: 500; cursor: pointer; white-space: nowrap;
  }
  .seg button:hover { color: var(--fg); }
  .seg button.active { background: var(--card); color: var(--fg); box-shadow: var(--shadow-xs); }

  .btn {
    height: 30px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--card); color: var(--fg); font-size: 11px; font-weight: 500;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    cursor: pointer; white-space: nowrap; box-shadow: var(--shadow-xs);
  }
  .btn:hover { background: var(--accent); }
  .btn.active { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
  .btn-icon { width: 30px; padding: 0; }

  .main { display: flex; flex: 1; min-height: 0; overflow: hidden; }
  .sidebar {
    width: clamp(340px, 27vw, 440px); min-width: 280px; border-right: 1px solid var(--border);
    background: var(--card); display: flex; flex-direction: column; flex-shrink: 0;
  }
  .side-tabs { padding: 8px 10px 0; display: flex; gap: 4px; border-bottom: 1px solid var(--border); }
  .side-tabs button {
    flex: 1; height: 30px; border: none; border-bottom: 2px solid transparent; background: transparent;
    color: var(--muted-fg); font-size: 11.5px; font-weight: 500; cursor: pointer;
  }
  .side-tabs button.active { color: var(--fg); border-bottom-color: var(--fg); font-weight: 600; }

  .side-tools { padding: 8px 10px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 6px; }
  .input {
    width: 100%; height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--border);
    background: var(--bg); color: var(--fg); font-size: 11.5px; outline: none;
  }
  .filter-row { display: flex; gap: 4px; flex-wrap: wrap; }
  .f-pill {
    height: 22px; padding: 0 7px; border-radius: 5px; border: 1px solid var(--border); background: transparent;
    color: var(--muted-fg); font-size: 10.5px; font-weight: 500; cursor: pointer;
  }
  .f-pill.active { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }

  .list-scroll { flex: 1; overflow: auto; padding: 6px; }
  .item {
    padding: 7px 8px; border-radius: 6px; border: 1px solid var(--border); margin-bottom: 5px;
    cursor: pointer; transition: background 0.1s, border-color 0.1s;
  }
  .item:hover { background: var(--accent); }
  .item.active { border-color: var(--sky); background: rgba(2,132,199,0.08); }
  .item-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .item-sub { margin-top: 3px; font-size: 10.5px; color: var(--muted-fg); word-break: break-word; }

  .stage { flex: 1; min-width: 0; display: flex; flex-direction: column; background: var(--canvas-bg); position: relative; }
  .layer-strip {
    min-height: 36px; padding: 5px 10px; display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
    background: var(--card); border-bottom: 1px solid var(--border); flex-shrink: 0;
  }
  .ly-btn {
    height: 24px; padding: 0 8px; border-radius: 5px; border: 1px solid var(--border); background: var(--bg);
    color: var(--muted-fg); font-size: 11px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; gap: 5px;
  }
  .ly-btn:hover { color: var(--fg); background: var(--accent); }
  .ly-btn.active { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
  .dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
  .dot.chg { background: var(--mod); }
  .dot.ok { background: var(--add); opacity: 0.45; }

  .viewport { flex: 1; min-height: 0; display: flex; position: relative; }
  .pane { flex: 1; min-width: 0; min-height: 0; position: relative; overflow: hidden; }
  .pane + .pane { border-left: 1px solid var(--border); }
  .pane canvas { display: block; width: 100%; height: 100%; cursor: grab; }
  .pane canvas:active { cursor: grabbing; }

  .badge-float {
    position: absolute; top: 10px; left: 10px; pointer-events: none; z-index: 10;
    display: inline-flex; align-items: center; gap: 8px; padding: 4px 9px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--card); font-size: 10.5px; font-weight: 600; opacity: 0.94;
  }
  .swipe-line {
    position: absolute; top: 0; bottom: 0; width: 2px; background: var(--sky); pointer-events: none; z-index: 12; display: none;
  }
  .swipe-knob {
    position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
    width: 26px; height: 26px; border-radius: 50%; border: 1.5px solid var(--sky); background: var(--card);
    color: var(--sky); display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 700;
  }
  .hud {
    height: 26px; padding: 0 12px; display: flex; align-items: center; justify-content: space-between;
    background: var(--card); border-top: 1px solid var(--border); font-size: 10.5px; color: var(--muted-fg); flex-shrink: 0;
  }
  ::-webkit-scrollbar { width: 7px; height: 7px; }
  ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 99px; }
</style>
</head>
<body>
<div class="app">
  <header class="header">
    <div class="h-left">
      <div class="logo" title="BoomFlow PCB Diff Report">
        <svg class="ico" viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="18" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/></svg>
      </div>
      <div class="title mono" id="reportTitle"></div>
      <div class="h-left mono" id="summaryPills"></div>
    </div>
    <div class="h-right">
      <div class="seg" id="modeSeg">
        <button data-mode="overlay" class="active">叠加差异</button>
        <button data-mode="swipe">卷帘</button>
        <button data-mode="blink">闪烁</button>
        <button data-mode="side-by-side">并排</button>
      </div>
      <button class="btn" id="btnOnlyDiff" title="仅显示差异像素">只看差异</button>
      <button class="btn mono" id="btnRotate" style="min-width:54px">0°</button>
      <button class="btn" id="btnFit">适配</button>
      <button class="btn btn-icon" id="btnTheme" title="切换浅色/深色">◐</button>
    </div>
  </header>

  <div class="main">
    <aside class="sidebar">
      <div class="side-tabs" id="sideTabs">
        <button data-tab="comps" class="active" id="tabCompsBtn">器件变更</button>
        <button data-tab="nets" id="tabNetsBtn">网络变更</button>
        <button data-tab="layers" id="tabLayersBtn">图层概览</button>
      </div>
      <div class="side-tools" id="sideTools">
        <input type="text" id="searchInput" class="input" placeholder="搜索位号 / 网络 / 封装..." />
        <div class="filter-row" id="filterPills">
          <button class="f-pill active" data-f="all">全部</button>
          <button class="f-pill" data-f="added">新增</button>
          <button class="f-pill" data-f="removed">删除</button>
          <button class="f-pill" data-f="modified">变更</button>
        </div>
      </div>
      <div class="list-scroll" id="listBody"></div>
    </aside>

    <section class="stage">
      <div class="layer-strip" id="layerStrip"></div>
      <div class="viewport" id="viewport">
        <div class="pane" id="paneMain">
          <canvas id="cvMain"></canvas>
          <div class="badge-float mono" id="floatBadge"></div>
          <div class="swipe-line" id="swipeLine"><div class="swipe-knob">⇄</div></div>
        </div>
        <div class="pane" id="paneRight" style="display:none">
          <canvas id="cvRight"></canvas>
          <div class="badge-float mono"><span class="dot" style="background:var(--add)"></span>B 新版</div>
        </div>
      </div>
      <footer class="hud mono">
        <span id="hudCoord">就绪</span>
        <span id="hudRight">滚轮缩放 · 拖拽平移 · F 适配 · R 旋转 · Space 闪烁开关</span>
      </footer>
    </section>
  </div>
</div>

<script>
const RAW_A = ${jsonA};
const RAW_B = ${jsonB};
const REPORT = ${jsonReport};

(function () {
  const DEG = Math.PI / 180;
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function safeP2D(s) { if (!s) return null; try { return new Path2D(s); } catch { return null; } }
  function numOr(v, fb) { const n = Number(v); return (v !== undefined && v !== null && Number.isFinite(n)) ? n : fb; }

  function buildOutlinePath(edgeList) {
    if (!edgeList || !edgeList.length) return null;
    const path = new Path2D(), prims = [];
    let loops = 0;
    for (const e of edgeList) {
      if (e.type === "circle" && e.start && e.radius > 0.01) {
        path.moveTo(e.start[0] + e.radius, e.start[1]); path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2); path.closePath(); loops++;
      } else if (e.type === "segment" && e.start && e.end && Math.hypot(e.end[0] - e.start[0], e.end[1] - e.start[1]) > 1e-4) {
        prims.push({ k: "seg", x1: e.start[0], y1: e.start[1], x2: e.end[0], y2: e.end[1], used: false });
      } else if (e.type === "arc" && e.start && e.radius > 1e-4) {
        const saDeg = numOr(e.startangle, 0), eaDeg = numOr(e.endangle, 360);
        if (Math.abs(eaDeg - saDeg) >= 359.5) {
          path.moveTo(e.start[0] + e.radius, e.start[1]); path.arc(e.start[0], e.start[1], e.radius, 0, Math.PI * 2); path.closePath(); loops++;
        } else {
          const sa = saDeg * DEG, ea = eaDeg * DEG;
          prims.push({ k: "arc", x1: e.start[0] + e.radius * Math.cos(sa), y1: e.start[1] + e.radius * Math.sin(sa), x2: e.start[0] + e.radius * Math.cos(ea), y2: e.start[1] + e.radius * Math.sin(ea), cx: e.start[0], cy: e.start[1], r: e.radius, sa, ea, used: false });
        }
      }
    }
    const TOL = 0.08;
    for (let i = 0; i < prims.length; i++) {
      if (prims[i].used) continue;
      const p0 = prims[i]; p0.used = true;
      const loop = new Path2D(); loop.moveTo(p0.x1, p0.y1);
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
        if (nxt.k === "seg") { const tx = br ? nxt.x1 : nxt.x2, ty = br ? nxt.y1 : nxt.y2; loop.lineTo(tx, ty); cx = tx; cy = ty; }
        else if (!br) { loop.arc(nxt.cx, nxt.cy, nxt.r, nxt.sa, nxt.ea, false); cx = nxt.x2; cy = nxt.y2; }
        else { loop.arc(nxt.cx, nxt.cy, nxt.r, nxt.ea, nxt.sa, true); cx = nxt.x1; cy = nxt.y1; }
      }
    }
    return loops > 0 ? path : null;
  }

  function batchTracks(list) {
    const buckets = new Map();
    const allV = new Path2D(), drills = new Path2D();
    let hasA = false, hasD = false;
    const getB = (w) => { const q = Math.max(0.05, Math.round((w || 0.15) * 100) / 100); let p = buckets.get(q); if (!p) { p = new Path2D(); buckets.set(q, p); } return p; };
    for (const t of (list || [])) {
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
        if (t.drillsize > 0.001) { const dr = t.drillsize * 0.5; drills.moveTo(x + dr, y); drills.arc(x, y, dr, 0, Math.PI * 2); hasD = true; }
        continue;
      }
      const p = getB(t.width); p.moveTo(t.start[0], t.start[1]); p.lineTo(t.end[0], t.end[1]);
    }
    return {
      buckets: [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([width, path]) => ({ width, path })),
      allV: hasA ? allV : null, drills: hasD ? drills : null
    };
  }

  function prepBoard(raw) {
    const pcb = raw.pcbdata || {};
    const prepDrw = (arr) => (arr || []).map((d) => ({ ...d, p2d: safeP2D(d.svgpath) }));
    const prepZn = (arr) => (arr || []).map((z) => ({ ...z, p2d: safeP2D(z.svgpath) }));
    const edges = prepDrw(pcb.edges);
    const fps = (pcb.footprints || pcb.modules || []).map((fp) => ({
      ...fp,
      pads: (fp.pads || []).map((p) => ({ ...p, p2d: safeP2D(p.svgpath) }))
    }));
    const innerMap = new Map();
    for (const ly of (pcb.inner_layers || [])) {
      innerMap.set(String(ly.name || "").toUpperCase(), {
        name: ly.name, kind: ly.kind || "CONDUCTOR",
        bt: batchTracks(ly.tracks), zones: prepZn(ly.zones)
      });
    }
    const rawBb = pcb.edges_bbox || {};
    const rMinX = numOr(rawBb.minx, 0), rMaxX = numOr(rawBb.maxx, 100);
    const rMinY = numOr(rawBb.miny, 0), rMaxY = numOr(rawBb.maxy, 80);
    return {
      title: pcb.metadata?.title || "PCB",
      bbox: { minx: Math.min(rMinX, rMaxX), maxx: Math.max(rMinX, rMaxX), miny: Math.min(rMinY, rMaxY), maxy: Math.max(rMinY, rMaxY) },
      edges, outlinePath: buildOutlinePath(edges),
      silk: { F: prepDrw(pcb.drawings?.silkscreen?.F), B: prepDrw(pcb.drawings?.silkscreen?.B) },
      fab: { F: prepDrw(pcb.drawings?.fabrication?.F), B: prepDrw(pcb.drawings?.fabrication?.B) },
      sm: { F: prepDrw(pcb.drawings?.soldermask?.F), B: prepDrw(pcb.drawings?.soldermask?.B) },
      bt: { F: batchTracks(pcb.tracks?.F), B: batchTracks(pcb.tracks?.B) },
      zones: { F: prepZn(pcb.zones?.F), B: prepZn(pcb.zones?.B) },
      innerMap, footprints: fps
    };
  }

  const B_A = prepBoard(RAW_A);
  const B_B = prepBoard(RAW_B);
  const [OX, OY] = REPORT.offsetB || [0, 0];
  const UBB = REPORT.unionBbox;
  const BCX = (UBB.minx + UBB.maxx) * 0.5, BCY = (UBB.miny + UBB.maxy) * 0.5;

  const state = {
    isDark: Boolean(REPORT.isDark),
    mode: "overlay",
    layer: REPORT.initialLayer || "TOP_ALL",
    onlyDiff: false,
    rotation: 0,
    swipe: 0.5,
    blinkB: false,
    blinkOn: true,
    tab: "comps",
    filter: "all",
    query: "",
    selComp: null,
    selNet: null
  };

  // Header metadata
  document.getElementById("reportTitle").textContent = B_A.title + " → " + B_B.title;
  document.getElementById("summaryPills").innerHTML =
    '<span class="pill add">+' + REPORT.counts.compAdded + ' 新增</span>' +
    '<span class="pill del">-' + REPORT.counts.compRemoved + ' 删除</span>' +
    '<span class="pill mod">~' + REPORT.counts.compModified + ' 变更</span>' +
    '<span class="pill">' + REPORT.counts.layersChanged + '/' + REPORT.counts.layersTotal + ' 层变化</span>';
  document.getElementById("tabCompsBtn").textContent = "器件变更 (" + REPORT.components.length + ")";
  document.getElementById("tabNetsBtn").textContent = "网络变更 (" + REPORT.nets.length + ")";
  document.getElementById("tabLayersBtn").textContent = "图层 (" + REPORT.layers.length + ")";

  // Offscreen buffers
  const bufA = document.createElement("canvas"), bufB = document.createElement("canvas"), bufT = document.createElement("canvas");
  const smC = document.createElement("canvas"), smM = document.createElement("canvas");
  const cvMain = document.getElementById("cvMain"), cvRight = document.getElementById("cvRight");
  const paneMain = document.getElementById("paneMain"), paneRight = document.getElementById("paneRight");
  const cam = { cx: 0, cy: 0, scale: 8 };
  let cursorW = null;

  function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function drawDrw(ctx, d, col, minW) {
    if (d.p2d) {
      ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (d.filled) ctx.fill(d.p2d, d.fillrule === "nonzero" ? "nonzero" : "evenodd");
      else { ctx.lineWidth = Math.max(minW, d.thickness || d.width || 0.12); ctx.stroke(d.p2d); }
      return;
    }
    if (d.text && d.pos) {
      ctx.save(); ctx.translate(d.pos[0], d.pos[1]); ctx.rotate(-(d.angle || 0) * DEG);
      if (d.attr && d.attr.includes("mirrored")) ctx.scale(-1, 1);
      ctx.fillStyle = col; ctx.font = "600 " + Math.max(0.25, d.height || 0.9) + "px monospace";
      ctx.textAlign = "center"; ctx.textBaseline = "bottom"; ctx.fillText(d.text, 0, 0); ctx.restore(); return;
    }
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = Math.max(minW, d.width || 0.12); ctx.lineCap = "round";
    if (d.type === "segment" && d.start && d.end) { ctx.beginPath(); ctx.moveTo(d.start[0], d.start[1]); ctx.lineTo(d.end[0], d.end[1]); ctx.stroke(); }
    else if (d.type === "circle" && d.start && d.radius) { ctx.beginPath(); ctx.arc(d.start[0], d.start[1], d.radius, 0, Math.PI * 2); d.filled ? ctx.fill() : ctx.stroke(); }
    else if (d.type === "arc" && d.start && d.radius) { ctx.beginPath(); ctx.arc(d.start[0], d.start[1], d.radius, (d.startangle || 0) * DEG, (d.endangle || 360) * DEG, false); ctx.stroke(); }
  }
  function drawBT(ctx, bt, col, drillCol, minW) {
    ctx.strokeStyle = col; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const b of bt.buckets) { ctx.lineWidth = Math.max(minW, b.width); ctx.stroke(b.path); }
    if (bt.allV) { ctx.fillStyle = col; ctx.fill(bt.allV); }
    if (bt.drills && drillCol) {
      if (drillCol === "ERASE") { ctx.save(); ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000"; ctx.fill(bt.drills); ctx.restore(); }
      else { ctx.fillStyle = drillCol; ctx.fill(bt.drills); }
    }
  }
  function drawZones(ctx, list, col) {
    ctx.fillStyle = col;
    for (const z of list) if (z.p2d) ctx.fill(z.p2d, z.fillrule === "nonzero" ? "nonzero" : "evenodd");
  }
  function drawPads(ctx, brd, side, col, drillCol) {
    for (const fp of brd.footprints) {
      for (const p of fp.pads) {
        if (side === "TH") { if (p.type !== "th" && !p.drillsize) continue; }
        else if (!p.layers || !p.layers.includes(side)) continue;
        ctx.save(); ctx.translate(p.pos[0], p.pos[1]); ctx.rotate(-(p.angle || 0) * DEG);
        ctx.fillStyle = col;
        if (p.p2d) ctx.fill(p.p2d, "evenodd");
        else {
          const w = (p.size && p.size[0]) || 0, h = (p.size && p.size[1]) || 0, sh = (p.shape || "rect").toLowerCase();
          if (sh === "circle") { const r = Math.max(w, h) * 0.5; if (r > 0.001) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); } }
          else if (sh === "oval" || sh === "roundrect") { rrect(ctx, -w / 2, -h / 2, w, h, sh === "oval" ? Math.min(w, h) / 2 : Math.min(w, h) * 0.25); ctx.fill(); }
          else if (w > 0.001 && h > 0.001) ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        if (p.drillsize && (p.drillsize[0] > 0.001 || p.drillsize[1] > 0.001) && drillCol) {
          const ox = (p.offset && p.offset[0]) || 0, oy = (p.offset && p.offset[1]) || 0;
          if (drillCol === "ERASE") { ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "#000"; }
          else ctx.fillStyle = drillCol;
          ctx.beginPath(); ctx.arc(ox, oy, Math.max(p.drillsize[0], p.drillsize[1]) * 0.5, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    }
  }
  function drawChannelMask(ctx, brd, ch, minW) {
    const S = "#ffffff";
    if (ch === "ETCH_TOP") { drawZones(ctx, brd.zones.F, S); drawBT(ctx, brd.bt.F, S, "ERASE", minW); }
    else if (ch === "ETCH_BOTTOM") { drawZones(ctx, brd.zones.B, S); drawBT(ctx, brd.bt.B, S, "ERASE", minW); }
    else if (ch.startsWith("INNER:")) {
      const inn = brd.innerMap.get(ch.slice(6).toUpperCase());
      if (inn) { drawZones(ctx, inn.zones, S); drawBT(ctx, inn.bt, S, "ERASE", minW); drawPads(ctx, brd, "TH", S, "ERASE"); }
    }
    else if (ch === "PADS_F") drawPads(ctx, brd, "F", S, "ERASE");
    else if (ch === "PADS_B") drawPads(ctx, brd, "B", S, "ERASE");
    else if (ch === "SILK_F") for (const d of brd.silk.F) drawDrw(ctx, d, S, minW);
    else if (ch === "SILK_B") for (const d of brd.silk.B) drawDrw(ctx, d, S, minW);
    else if (ch === "SM_F") for (const d of brd.sm.F) drawDrw(ctx, d, S, minW);
    else if (ch === "SM_B") for (const d of brd.sm.B) drawDrw(ctx, d, S, minW);
    else if (ch === "FAB_F") for (const d of brd.fab.F) drawDrw(ctx, d, S, minW);
    else if (ch === "FAB_B") for (const d of brd.fab.B) drawDrw(ctx, d, S, minW);
    else if (ch === "OUTLINE") for (const e of brd.edges) drawDrw(ctx, e, S, Math.max(minW * 1.5, 0.14));
  }

  function drawRealistic(ctx, brd, ly, minW, pxW, pxH, applyW) {
    const dark = state.isDark, drill = dark ? "#07110b" : "#f4f4f5";
    ctx.save(); ctx.fillStyle = (ly === "TOP_ALL" || ly === "BOTTOM_ALL") ? "#0b331d" : (dark ? "#11161f" : "#ffffff");
    if (brd.outlinePath) ctx.fill(brd.outlinePath, "evenodd");
    else ctx.fillRect(brd.bbox.minx, brd.bbox.miny, brd.bbox.maxx - brd.bbox.minx, brd.bbox.maxy - brd.bbox.miny);
    ctx.restore();
    if (ly === "TOP_ALL" || ly === "BOTTOM_ALL") {
      const s = ly === "TOP_ALL" ? "F" : "B";
      drawZones(ctx, brd.zones[s], "rgba(28,114,62,0.72)");
      drawBT(ctx, brd.bt[s], "rgba(48,168,96,0.74)", "#07110b", minW);
      if (brd.sm[s].length) {
        for (const d of brd.sm[s]) drawDrw(ctx, d, "rgba(138,118,66,0.36)", minW);
        if (smC.width !== pxW || smC.height !== pxH) { smC.width = pxW; smC.height = pxH; smM.width = pxW; smM.height = pxH; }
        const cC = smC.getContext("2d"), cM = smM.getContext("2d");
        cM.setTransform(1,0,0,1,0,0); cM.globalCompositeOperation = "source-over"; cM.clearRect(0,0,pxW,pxH); applyW(cM);
        for (const d of brd.sm[s]) drawDrw(cM, d, "#fff", minW);
        cC.setTransform(1,0,0,1,0,0); cC.globalCompositeOperation = "source-over"; cC.clearRect(0,0,pxW,pxH); applyW(cC);
        drawZones(cC, brd.zones[s], "#b97631"); drawBT(cC, brd.bt[s], "#b97631", "#07110b", minW);
        cC.setTransform(1,0,0,1,0,0); cC.globalCompositeOperation = "destination-in"; cC.drawImage(smM, 0, 0);
        ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(smC, 0, 0); ctx.restore();
      }
      for (const d of brd.silk[s]) drawDrw(ctx, d, "#f8fafc", minW);
      drawPads(ctx, brd, s, "#d4a63e", "#07110b");
      for (const e of brd.edges) drawDrw(ctx, e, "#d8a848", Math.max(minW * 1.4, 0.12));
      return;
    }
    if (ly === "ETCH_TOP") { drawZones(ctx, brd.zones.F, "rgba(239,68,68,0.26)"); drawBT(ctx, brd.bt.F, "#ef4444", drill, minW); drawPads(ctx, brd, "F", "#fca5a5", drill); }
    else if (ly === "ETCH_BOTTOM") { drawZones(ctx, brd.zones.B, "rgba(56,189,248,0.26)"); drawBT(ctx, brd.bt.B, "#38bdf8", drill, minW); drawPads(ctx, brd, "B", "#7dd3fc", drill); }
    else if (ly.startsWith("INNER:")) {
      const inn = brd.innerMap.get(ly.slice(6).toUpperCase());
      if (inn) { const c = inn.kind === "PLANE" ? "#f59e0b" : "#a855f7"; drawZones(ctx, inn.zones, inn.kind === "PLANE" ? "rgba(245,158,11,0.28)" : "rgba(168,85,247,0.28)"); drawBT(ctx, inn.bt, c, drill, minW); drawPads(ctx, brd, "TH", c, drill); }
    }
    else if (ly === "PADS_F" || ly === "PADS_B") drawPads(ctx, brd, ly === "PADS_F" ? "F" : "B", "#eab308", drill);
    else if (ly === "SILK_F" || ly === "SILK_B") for (const d of brd.silk[ly === "SILK_F" ? "F" : "B"]) drawDrw(ctx, d, dark ? "#f8fafc" : "#0f172a", minW);
    else if (ly === "SM_F" || ly === "SM_B") for (const d of brd.sm[ly === "SM_F" ? "F" : "B"]) drawDrw(ctx, d, "rgba(234,179,8,0.7)", minW);
    else if (ly === "FAB_F" || ly === "FAB_B") for (const d of brd.fab[ly === "FAB_F" ? "F" : "B"]) drawDrw(ctx, d, dark ? "#5eead4" : "#0f766e", minW);
    for (const e of brd.edges) drawDrw(ctx, e, dark ? "#d8a848" : "#b45309", Math.max(minW * 1.4, 0.12));
  }

  function flipForLayer() {
    return ["BOTTOM_ALL", "ETCH_BOTTOM", "PADS_B", "SILK_B", "SM_B", "FAB_B"].includes(state.layer) ? -1 : 1;
  }
  function fit() {
    const w = Math.max(80, paneMain.clientWidth), h = Math.max(80, paneMain.clientHeight);
    const fl = flipForLayer(), rad = state.rotation * DEG, c = Math.cos(rad), s = Math.sin(rad);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    [[UBB.minx, UBB.miny], [UBB.maxx, UBB.miny], [UBB.maxx, UBB.maxy], [UBB.minx, UBB.maxy]].forEach(([wx, wy]) => {
      const dx = (wx - BCX) * fl, dy = wy - BCY, lx = dx * c - dy * s, ly = dx * s + dy * c;
      if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (ly < y0) y0 = ly; if (ly > y1) y1 = ly;
    });
    cam.cx = (x0 + x1) * 0.5; cam.cy = (y0 + y1) * 0.5;
    cam.scale = Math.max(0.2, Math.min(200, Math.min((w * 0.86) / Math.max(1, x1 - x0), (h * 0.86) / Math.max(1, y1 - y0))));
    draw();
  }
  function focusBb(bb) {
    if (!bb) return;
    const w = Math.max(80, paneMain.clientWidth), h = Math.max(80, paneMain.clientHeight);
    const fl = flipForLayer(), rad = state.rotation * DEG, c = Math.cos(rad), s = Math.sin(rad);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    [[bb[0], bb[1]], [bb[2], bb[1]], [bb[2], bb[3]], [bb[0], bb[3]]].forEach(([wx, wy]) => {
      const dx = (wx - BCX) * fl, dy = wy - BCY, lx = dx * c - dy * s, ly = dx * s + dy * c;
      if (lx < x0) x0 = lx; if (lx > x1) x1 = lx; if (ly < y0) y0 = ly; if (ly > y1) y1 = ly;
    });
    cam.cx = (x0 + x1) * 0.5; cam.cy = (y0 + y1) * 0.5;
    cam.scale = Math.max(3, Math.min(48, Math.min(w / Math.max(6, (x1 - x0) * 2.6), h / Math.max(6, (y1 - y0) * 2.6))));
    draw();
  }

  function drawFocusMarker(ctx, w, h, fl, rad) {
    const c = state.selComp;
    if (!c) return;
    const cx = (c.focusBb[0] + c.focusBb[2]) * 0.5, cy = (c.focusBb[1] + c.focusBb[3]) * 0.5;
    const dx = (cx - BCX) * fl, dy = cy - BCY, co = Math.cos(rad), si = Math.sin(rad);
    const sx = w * 0.5 + (dx * co - dy * si - cam.cx) * cam.scale;
    const sy = h * 0.5 + (dx * si + dy * co - cam.cy) * cam.scale;
    ctx.save();
    ctx.setTransform(Math.min(2, window.devicePixelRatio || 1), 0, 0, Math.min(2, window.devicePixelRatio || 1), 0, 0);
    ctx.strokeStyle = c.status === "added" ? "#22c55e" : c.status === "removed" ? "#ef4444" : "#f59e0b";
    ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx, sy, 14, 0, Math.PI * 2); ctx.stroke();
    ctx.font = "700 11px ui-monospace, Consolas, monospace";
    const lbl = c.ref + (c.distMm > 0.025 ? " Δ" + c.distMm.toFixed(2) + "mm" : "");
    const bw = ctx.measureText(lbl).width + 12;
    rrect(ctx, sx - bw / 2, sy - 38, bw, 20, 5);
    ctx.fillStyle = "rgba(9,9,11,0.92)"; ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#fafafa"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(lbl, sx, sy - 27.5);
    ctx.restore();
  }

  function draw() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const fl = flipForLayer(), rad = state.rotation * DEG, minW = 0.8 / Math.max(0.5, cam.scale);
    const bg = state.isDark ? "#09090b" : "#f4f4f5";
    const badge = document.getElementById("floatBadge");
    const swipeLine = document.getElementById("swipeLine");
    swipeLine.style.display = state.mode === "swipe" ? "block" : "none";
    swipeLine.style.left = (state.swipe * 100) + "%";

    const makeApply = (w, h, sx, sy) => (t) => {
      t.setTransform(dpr, 0, 0, dpr, 0, 0);
      t.translate(w * 0.5 - cam.cx * cam.scale, h * 0.5 - cam.cy * cam.scale);
      t.scale(cam.scale, cam.scale); t.rotate(rad); t.scale(fl, 1); t.translate(-BCX + sx, -BCY + sy);
    };

    if (state.mode === "side-by-side") {
      badge.innerHTML = '<span class="dot" style="background:var(--del)"></span>A 基准';
      [[paneMain, cvMain, B_A, 0, 0], [paneRight, cvRight, B_B, OX, OY]].forEach(([pn, cv, brd, sx, sy]) => {
        const w = pn.clientWidth, h = pn.clientHeight; if (w <= 4 || h <= 4) return;
        const pxW = Math.round(w * dpr), pxH = Math.round(h * dpr);
        if (cv.width !== pxW || cv.height !== pxH) { cv.width = pxW; cv.height = pxH; }
        const ctx = cv.getContext("2d"), ap = makeApply(w, h, sx, sy);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
        ctx.save(); ap(ctx); drawRealistic(ctx, brd, state.layer, minW, pxW, pxH, ap); ctx.restore();
        drawFocusMarker(ctx, w, h, fl, rad);
        if (cursorW) {
          const dx = (cursorW[0] - BCX) * fl, dy = cursorW[1] - BCY, co = Math.cos(rad), si = Math.sin(rad);
          const csx = w * 0.5 + (dx * co - dy * si - cam.cx) * cam.scale, csy = h * 0.5 + (dx * si + dy * co - cam.cy) * cam.scale;
          ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.strokeStyle = "rgba(56,189,248,0.55)"; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(csx, 0); ctx.lineTo(csx, h); ctx.moveTo(0, csy); ctx.lineTo(w, csy); ctx.stroke(); ctx.restore();
        }
      });
      return;
    }

    const w = paneMain.clientWidth, h = paneMain.clientHeight; if (w <= 4 || h <= 4) return;
    const pxW = Math.round(w * dpr), pxH = Math.round(h * dpr);
    if (cvMain.width !== pxW || cvMain.height !== pxH) { cvMain.width = pxW; cvMain.height = pxH; }
    if (bufA.width !== pxW || bufA.height !== pxH) { bufA.width = pxW; bufA.height = pxH; bufB.width = pxW; bufB.height = pxH; bufT.width = pxW; bufT.height = pxH; }
    const ctx = cvMain.getContext("2d"), apA = makeApply(w, h, 0, 0), apB = makeApply(w, h, OX, OY);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);

    if (state.mode === "blink") {
      badge.innerHTML = state.blinkB ? '<span class="dot" style="background:var(--add)"></span>B 新版 · ' + esc(B_B.title) : '<span class="dot" style="background:var(--del)"></span>A 基准 · ' + esc(B_A.title);
      ctx.save(); (state.blinkB ? apB : apA)(ctx);
      drawRealistic(ctx, state.blinkB ? B_B : B_A, state.layer, minW, pxW, pxH, state.blinkB ? apB : apA);
      ctx.restore();
    } else if (state.mode === "swipe") {
      badge.innerHTML = '<span class="dot" style="background:var(--del)"></span>左: A 基准 · 右: B 新版';
      const sx = Math.round(w * state.swipe);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, sx, h); ctx.clip(); apA(ctx); drawRealistic(ctx, B_A, state.layer, minW, pxW, pxH, apA); ctx.restore();
      ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.beginPath(); ctx.rect(sx, 0, w - sx, h); ctx.clip(); apB(ctx); drawRealistic(ctx, B_B, state.layer, minW, pxW, pxH, apB); ctx.restore();
    } else {
      badge.innerHTML = '<span style="color:var(--del)">■ 旧版删除(A)</span><span style="color:var(--add)">■ 新版新增(B)</span>' + (state.onlyDiff ? "" : '<span style="color:var(--muted-fg)">■ 一致</span>');
      ctx.save(); apA(ctx); ctx.fillStyle = state.isDark ? "#11141c" : "#ffffff";
      if (B_A.outlinePath) ctx.fill(B_A.outlinePath, "evenodd"); else ctx.fillRect(B_A.bbox.minx, B_A.bbox.miny, B_A.bbox.maxx - B_A.bbox.minx, B_A.bbox.maxy - B_A.bbox.miny);
      ctx.restore();
      const chs = state.layer === "TOP_ALL" ? ["ETCH_TOP", "SM_F", "PADS_F", "SILK_F", "OUTLINE"]
        : state.layer === "BOTTOM_ALL" ? ["ETCH_BOTTOM", "SM_B", "PADS_B", "SILK_B", "OUTLINE"] : [state.layer];
      const cA = bufA.getContext("2d"), cB = bufB.getContext("2d"), cT = bufT.getContext("2d");
      for (const ch of chs) {
        cA.setTransform(1,0,0,1,0,0); cA.globalCompositeOperation = "source-over"; cA.clearRect(0,0,pxW,pxH); apA(cA); drawChannelMask(cA, B_A, ch, minW);
        cB.setTransform(1,0,0,1,0,0); cB.globalCompositeOperation = "source-over"; cB.clearRect(0,0,pxW,pxH); apB(cB); drawChannelMask(cB, B_B, ch, minW);
        if (!state.onlyDiff) {
          cT.setTransform(1,0,0,1,0,0); cT.globalCompositeOperation = "source-over"; cT.clearRect(0,0,pxW,pxH); cT.drawImage(bufA,0,0);
          cT.globalCompositeOperation = "destination-in"; cT.drawImage(bufB,0,0); cT.globalCompositeOperation = "source-in";
          cT.fillStyle = state.isDark ? "rgba(148,163,184,0.28)" : "rgba(100,116,139,0.24)"; cT.fillRect(0,0,pxW,pxH);
          ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(bufT,0,0); ctx.restore();
        }
        cT.setTransform(1,0,0,1,0,0); cT.globalCompositeOperation = "source-over"; cT.clearRect(0,0,pxW,pxH); cT.drawImage(bufA,0,0);
        cT.globalCompositeOperation = "destination-out"; cT.drawImage(bufB,0,0); cT.globalCompositeOperation = "source-in"; cT.fillStyle = "#ef4444"; cT.fillRect(0,0,pxW,pxH);
        ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(bufT,0,0); ctx.restore();

        cT.setTransform(1,0,0,1,0,0); cT.globalCompositeOperation = "source-over"; cT.clearRect(0,0,pxW,pxH); cT.drawImage(bufB,0,0);
        cT.globalCompositeOperation = "destination-out"; cT.drawImage(bufA,0,0); cT.globalCompositeOperation = "source-in"; cT.fillStyle = "#22c55e"; cT.fillRect(0,0,pxW,pxH);
        ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(bufT,0,0); ctx.restore();
      }
    }
    drawFocusMarker(ctx, w, h, fl, rad);
  }

  function renderLayers() {
    const strip = document.getElementById("layerStrip");
    strip.innerHTML = "";
    REPORT.layers.forEach((l) => {
      const btn = document.createElement("button");
      btn.className = "ly-btn" + (state.layer === l.id ? " active" : "");
      btn.innerHTML = '<span class="dot ' + (l.changed ? "chg" : "ok") + '"></span><span>' + esc(l.shortLabel) + "</span>";
      btn.onclick = () => { state.layer = l.id; renderLayers(); draw(); };
      strip.appendChild(btn);
    });
  }

  function renderList() {
    const body = document.getElementById("listBody");
    const q = state.query.trim().toLowerCase();
    document.getElementById("sideTools").style.display = state.tab === "layers" ? "none" : "flex";
    body.innerHTML = "";
    if (state.tab === "layers") {
      REPORT.layers.forEach((l) => {
        const div = document.createElement("div");
        div.className = "item" + (state.layer === l.id ? " active" : "");
        div.innerHTML = '<div class="item-top"><span style="font-weight:600">' + esc(l.label) + '</span><span class="pill ' + (l.changed ? "mod" : "add") + '">' + (l.changed ? "有变化" : "一致") + '</span></div>' +
          '<div class="item-sub mono">A: ' + l.countA + ' · B: ' + l.countB + (l.changed ? ' · +' + l.addedCount + ' / -' + l.removedCount : "") + '</div>';
        div.onclick = () => { state.layer = l.id; renderLayers(); renderList(); draw(); };
        body.appendChild(div);
      });
      return;
    }
    if (state.tab === "comps") {
      const items = REPORT.components.filter((c) => {
        if (state.filter !== "all" && c.status !== state.filter) return false;
        if (q && !(c.ref + " " + c.valA + " " + c.valB + " " + c.fpA + " " + c.fpB).toLowerCase().includes(q)) return false;
        return true;
      });
      if (!items.length) { body.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted-fg)">无匹配器件变更</div>'; return; }
      items.forEach((c) => {
        const div = document.createElement("div");
        div.className = "item" + (state.selComp && state.selComp.ref === c.ref ? " active" : "");
        const stCls = c.status === "added" ? "add" : c.status === "removed" ? "del" : "mod";
        const stLbl = c.status === "added" ? "新增" : c.status === "removed" ? "删除" : c.changeKinds.join("/");
        let sub = "";
        if (c.status === "added") sub = (c.valB || "-") + " · " + (c.fpB || "-") + " (" + c.layerB + ")";
        else if (c.status === "removed") sub = (c.valA || "-") + " · " + (c.fpA || "-") + " (" + c.layerA + ")";
        else {
          const pts = [];
          if (c.distMm > 0.025) pts.push("移位 " + c.distMm.toFixed(2) + "mm");
          if (Math.abs(c.dAngle) > 0.5) pts.push("旋转 " + c.dAngle + "°");
          if (c.layerA !== c.layerB) pts.push(c.layerA + "→" + c.layerB);
          if (c.valA !== c.valB) pts.push(c.valA + "→" + c.valB);
          if (c.fpA !== c.fpB) pts.push(c.fpA + "→" + c.fpB);
          if (c.pinNetChanges.length) pts.push(c.pinNetChanges.length + " 引脚改网");
          sub = pts.join(" · ");
        }
        div.innerHTML = '<div class="item-top"><span class="mono" style="font-weight:700">' + esc(c.ref) + '</span><span class="pill ' + stCls + '">' + esc(stLbl) + '</span></div><div class="item-sub mono">' + esc(sub) + '</div>';
        div.onclick = () => {
          state.selComp = c; state.selNet = null;
          if (c.layerB === "B" || (!c.layerB && c.layerA === "B")) { state.layer = "BOTTOM_ALL"; renderLayers(); }
          renderList(); focusBb(c.focusBb);
        };
        body.appendChild(div);
      });
      return;
    }
    const items = REPORT.nets.filter((n) => {
      if (state.filter !== "all" && n.status !== state.filter) return false;
      if (q && !n.name.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!items.length) { body.innerHTML = '<div style="padding:20px;text-align:center;color:var(--muted-fg)">无匹配网络变更</div>'; return; }
    items.forEach((n) => {
      const div = document.createElement("div");
      div.className = "item" + (state.selNet && state.selNet.name === n.name ? " active" : "");
      const stCls = n.status === "added" ? "add" : n.status === "removed" ? "del" : "mod";
      const stLbl = n.status === "added" ? "新增网" : n.status === "removed" ? "删网" : "变更";
      const sub = "引脚 " + n.pinCountA + "→" + n.pinCountB + " · 走线 " + n.trackCountA + "→" + n.trackCountB +
        (n.addedPins.length ? " · +" + n.addedPins.slice(0, 4).join(",") : "") +
        (n.removedPins.length ? " · -" + n.removedPins.slice(0, 4).join(",") : "");
      div.innerHTML = '<div class="item-top"><span class="mono" style="font-weight:700">' + esc(n.name) + '</span><span class="pill ' + stCls + '">' + stLbl + '</span></div><div class="item-sub mono">' + esc(sub) + '</div>';
      div.onclick = () => { state.selNet = n; state.selComp = null; renderList(); focusBb(n.focusBb); };
      body.appendChild(div);
    });
  }

  function bindCanvas(cv) {
    let drag = null;
    cv.addEventListener("wheel", (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      const f = e.deltaY < 0 ? 1.18 : 1 / 1.18, ns = Math.max(0.2, Math.min(240, cam.scale * f));
      const lx = cam.cx + (sx - r.width * 0.5) / cam.scale, ly = cam.cy + (sy - r.height * 0.5) / cam.scale;
      cam.cx = lx - (sx - r.width * 0.5) / ns; cam.cy = ly - (sy - r.height * 0.5) / ns; cam.scale = ns;
      draw();
    }, { passive: false });
    cv.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left;
      cv.setPointerCapture(e.pointerId);
      if (state.mode === "swipe" && Math.abs(sx - r.width * state.swipe) <= 14) { drag = { k: "swipe" }; return; }
      drag = { k: "pan", x: e.clientX, y: e.clientY, cx: cam.cx, cy: cam.cy };
    });
    cv.addEventListener("pointermove", (e) => {
      const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      if (drag) {
        if (drag.k === "swipe") { state.swipe = Math.max(0.04, Math.min(0.96, sx / Math.max(1, r.width))); draw(); return; }
        cam.cx = drag.cx - (e.clientX - drag.x) / cam.scale; cam.cy = drag.cy - (e.clientY - drag.y) / cam.scale; draw(); return;
      }
      const fl = flipForLayer(), rad = state.rotation * DEG, co = Math.cos(rad), si = Math.sin(rad);
      const lx = cam.cx + (sx - r.width * 0.5) / cam.scale, ly = cam.cy + (sy - r.height * 0.5) / cam.scale;
      const wx = BCX + (lx * co + ly * si) * fl, wy = BCY + (-lx * si + ly * co);
      cursorW = [wx, wy];
      document.getElementById("hudCoord").textContent = "X " + wx.toFixed(2) + " · Y " + (-wy).toFixed(2) + " mm";
      if (state.mode === "side-by-side") draw();
    });
    cv.addEventListener("pointerup", (e) => { drag = null; if (cv.hasPointerCapture(e.pointerId)) cv.releasePointerCapture(e.pointerId); });
    cv.addEventListener("pointerleave", () => { cursorW = null; if (state.mode === "side-by-side") draw(); });
  }
  bindCanvas(cvMain); bindCanvas(cvRight);

  function syncMode() {
    paneRight.style.display = state.mode === "side-by-side" ? "block" : "none";
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    requestAnimationFrame(fit);
  }
  document.querySelectorAll("#modeSeg button").forEach((b) => b.onclick = () => { state.mode = b.dataset.mode; syncMode(); });
  document.getElementById("btnOnlyDiff").onclick = (e) => { state.onlyDiff = !state.onlyDiff; e.currentTarget.classList.toggle("active", state.onlyDiff); draw(); };
  document.getElementById("btnRotate").onclick = (e) => { state.rotation = (state.rotation + 90) % 360; e.currentTarget.textContent = state.rotation + "°"; fit(); };
  document.getElementById("btnFit").onclick = fit;
  document.getElementById("btnTheme").onclick = () => { state.isDark = !state.isDark; document.body.classList.toggle("dark", state.isDark); draw(); };

  document.querySelectorAll("#sideTabs button").forEach((b) => b.onclick = () => {
    state.tab = b.dataset.tab;
    document.querySelectorAll("#sideTabs button").forEach((x) => x.classList.toggle("active", x.dataset.tab === state.tab));
    renderList();
  });
  document.querySelectorAll("#filterPills button").forEach((b) => b.onclick = () => {
    state.filter = b.dataset.f;
    document.querySelectorAll("#filterPills button").forEach((x) => x.classList.toggle("active", x.dataset.f === state.filter));
    renderList();
  });
  document.getElementById("searchInput").oninput = (e) => { state.query = e.target.value; renderList(); };

  setInterval(() => { if (state.mode === "blink" && state.blinkOn) { state.blinkB = !state.blinkB; draw(); } }, 550);
  window.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "f") fit();
    else if (k === "r") { state.rotation = (state.rotation + 90) % 360; document.getElementById("btnRotate").textContent = state.rotation + "°"; fit(); }
    else if (e.key === " " && state.mode === "blink") { e.preventDefault(); state.blinkOn = !state.blinkOn; }
  });
  window.addEventListener("resize", () => draw());

  document.body.classList.toggle("dark", state.isDark);
  renderLayers();
  renderList();
  syncMode();
})();
</script>
</body>
</html>
`;
}
