import type { VisualTraceRecord } from './trace-recorder.js';

export interface RenderTracePlayerOptions {
  /** 'local' enables step curation/exclusion + Hub export; 'standalone' is a clean self-contained share file. */
  mode: 'local' | 'standalone';
  /** Base64 data URLs keyed by frameFile (required in 'standalone' mode). */
  framesBase64?: Record<string, string>;
  /** Frame URL prefix in 'local' mode (e.g. '/api/traces/<id>/frames'). */
  localFramesBaseUrl?: string;
  /** Export POST endpoint in 'local' mode (e.g. '/api/traces/<id>/export'). */
  localExportUrl?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Render a zero-dependency, offline-capable interactive Visual Trace player HTML document.
 * Supports three Surfaces (Demo Replay, Audit / PR Proof, Efficiency Scorecard) plus
 * step-level curation & one-click export in 'local' mode.
 */
export function renderVisualTracePlayerHtml(
  trace: VisualTraceRecord,
  options: RenderTracePlayerOptions,
): string {
  const bootstrap = {
    mode: options.mode,
    trace,
    framesBase64: options.framesBase64 ?? {},
    localFramesBaseUrl: options.localFramesBaseUrl ?? '',
    localExportUrl: options.localExportUrl ?? '',
  };
  const pageTitle = `${trace.title || trace.id} — Hi0 Visual Trace`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(pageTitle)}</title>
<style>
  :root {
    --bg: #0b0d12;
    --panel: #121620;
    --panel-2: #171c28;
    --border: rgba(255,255,255,0.08);
    --border-strong: rgba(255,255,255,0.16);
    --text: #eef1f7;
    --muted: #8b95a8;
    --accent: #6ee7b7;
    --accent-2: #60a5fa;
    --warn: #fbbf24;
    --danger: #f87171;
    --radius: 12px;
    --font: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", sans-serif;
    --mono: ui-monospace, "SF Mono", "JetBrains Mono", Menlo, monospace;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; background: var(--bg); color: var(--text);
    font-family: var(--font); -webkit-font-smoothing: antialiased;
    min-height: 100vh;
  }
  a { color: var(--accent-2); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .shell {
    max-width: 1440px; margin: 0 auto; padding: 16px 20px 28px;
    display: flex; flex-direction: column; gap: 14px;
  }
  .topbar {
    display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
    padding: 12px 16px;
  }
  .brand-row { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
  .brand-pill {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
    background: linear-gradient(135deg, rgba(110,231,183,0.16), rgba(96,165,250,0.16));
    border: 1px solid rgba(110,231,183,0.3); font-size: 12px; font-weight: 600; color: var(--accent);
    white-space: nowrap;
  }
  .title-wrap { min-width: 0; flex: 1; }
  .title-text {
    font-size: 16px; font-weight: 650; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .title-input {
    width: 100%; max-width: 460px; background: var(--panel-2); color: var(--text);
    border: 1px solid var(--border); border-radius: 8px; padding: 5px 10px;
    font: inherit; font-size: 15px; font-weight: 600;
  }
  .title-input:focus { outline: none; border-color: var(--accent-2); }
  .meta-line { font-size: 12px; color: var(--muted); margin-top: 3px; display: flex; gap: 10px; flex-wrap: wrap; }
  .tabs {
    display: inline-flex; background: var(--bg); padding: 3px; border-radius: 10px; border: 1px solid var(--border);
  }
  .tab {
    border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 13px; font-weight: 500;
    padding: 6px 13px; border-radius: 7px; cursor: pointer; transition: all .15s;
  }
  .tab.active { background: var(--panel-2); color: var(--text); box-shadow: 0 1px 4px rgba(0,0,0,.35); }
  .actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .btn {
    border: 1px solid var(--border-strong); background: var(--panel-2); color: var(--text);
    font: inherit; font-size: 13px; font-weight: 550; padding: 7px 13px; border-radius: 9px;
    cursor: pointer; display: inline-flex; align-items: center; gap: 6px; transition: all .15s;
  }
  .btn:hover { background: #1f2636; border-color: rgba(255,255,255,0.28); }
  .btn.primary {
    background: linear-gradient(135deg, #10b981, #3b82f6); border-color: transparent; color: #fff;
  }
  .btn.primary:hover { filter: brightness(1.08); }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .privacy-banner {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
    background: rgba(251,191,36,0.08); border: 1px solid rgba(251,191,36,0.28);
    border-radius: 10px; padding: 9px 14px; font-size: 12.5px; color: #fde68a;
  }
  .demo-grid {
    display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 14px; align-items: start;
  }
  @media (max-width: 1040px) { .demo-grid { grid-template-columns: 1fr; } }
  .stage-card {
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
    overflow: hidden; display: flex; flex-direction: column;
  }
  .stage-viewport {
    position: relative; width: 100%; aspect-ratio: 16 / 10; background: #07090d;
    display: flex; align-items: center; justify-content: center; overflow: hidden;
  }
  .stage-viewport img {
    width: 100%; height: 100%; object-fit: contain; display: block; user-select: none;
  }
  .stage-empty {
    color: var(--muted); text-align: center; padding: 24px; max-width: 440px; font-size: 13.5px; line-height: 1.6;
  }
  .stage-svg {
    position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;
  }
  .stage-caption {
    position: absolute; left: 14px; right: 14px; bottom: 14px;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    background: rgba(11,13,18,0.82); backdrop-filter: blur(10px);
    border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 9px 13px;
    font-size: 13px; pointer-events: none;
  }
  .caption-left { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .caption-badge {
    font-family: var(--mono); font-size: 11px; padding: 2px 7px; border-radius: 6px;
    background: rgba(96,165,250,0.18); color: #93c5fd; white-space: nowrap;
  }
  .caption-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 500; }
  .caption-right { display: flex; gap: 6px; flex-shrink: 0; font-size: 11.5px; color: var(--muted); }
  .pill-wait {
    padding: 2px 7px; border-radius: 999px; background: rgba(110,231,183,0.14); color: var(--accent);
  }
  .controls {
    display: flex; flex-direction: column; gap: 10px; padding: 12px 14px;
    border-top: 1px solid var(--border); background: var(--panel);
  }
  .scrubber {
    display: flex; gap: 3px; align-items: center; height: 16px;
  }
  .scrub-seg {
    flex: 1; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.12);
    cursor: pointer; transition: all .15s; border: 0; padding: 0;
  }
  .scrub-seg.has-frame { background: rgba(96,165,250,0.34); }
  .scrub-seg.done { background: rgba(110,231,183,0.55); }
  .scrub-seg.active { height: 10px; background: var(--accent); }
  .scrub-seg.error { background: rgba(248,113,113,0.7); }
  .scrub-seg.excluded { opacity: 0.22; }
  .ctrl-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .ctrl-group { display: flex; align-items: center; gap: 6px; }
  .speed-btn {
    border: 1px solid var(--border); background: transparent; color: var(--muted);
    font-size: 12px; padding: 4px 8px; border-radius: 6px; cursor: pointer;
  }
  .speed-btn.active { background: var(--panel-2); color: var(--text); border-color: var(--accent-2); }
  .side-card {
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
    display: flex; flex-direction: column; max-height: 760px; overflow: hidden;
  }
  .side-head {
    padding: 11px 14px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 600;
  }
  .step-list { overflow-y: auto; flex: 1; padding: 8px; display: flex; flex-direction: column; gap: 5px; }
  .step-item {
    display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border-radius: 9px;
    border: 1px solid transparent; cursor: pointer; transition: all .12s; background: transparent;
  }
  .step-item:hover { background: rgba(255,255,255,0.04); }
  .step-item.active { background: var(--panel-2); border-color: rgba(110,231,183,0.4); }
  .step-item.excluded { opacity: 0.4; }
  .step-num {
    font-family: var(--mono); font-size: 11px; color: var(--muted); min-width: 22px; padding-top: 2px;
  }
  .step-body { min-width: 0; flex: 1; }
  .step-title { font-size: 12.5px; font-weight: 550; line-height: 1.35; word-break: break-word; }
  .step-sub {
    font-size: 11px; color: var(--muted); margin-top: 3px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center;
  }
  .tag {
    font-family: var(--mono); font-size: 10.5px; padding: 1px 6px; border-radius: 5px;
    background: rgba(255,255,255,0.06); color: #cbd5e1;
  }
  .tag.err { background: rgba(248,113,113,0.18); color: #fca5a5; }
  .tag.frame { background: rgba(96,165,250,0.16); color: #93c5fd; }
  .tag.priv { background: rgba(251,191,36,0.18); color: #fde68a; }
  .detail-box {
    border-top: 1px solid var(--border); padding: 11px 13px; background: #0e1118;
    font-size: 12px; max-height: 220px; overflow-y: auto;
  }
  .code-pre {
    margin: 6px 0 0; padding: 8px 10px; border-radius: 8px; background: #07090d;
    border: 1px solid var(--border); font-family: var(--mono); font-size: 11.5px;
    white-space: pre-wrap; word-break: break-word; color: #dbeafe;
  }
  .surface-panel {
    background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 18px;
  }
  .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 18px; }
  .kpi {
    background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; padding: 13px 15px;
  }
  .kpi-label { font-size: 12px; color: var(--muted); }
  .kpi-val { font-size: 22px; font-weight: 700; margin-top: 4px; }
  .kpi-sub { font-size: 11.5px; color: var(--muted); margin-top: 3px; }
  .bar-track {
    height: 14px; border-radius: 999px; background: rgba(255,255,255,0.08); overflow: hidden;
    display: flex; margin: 10px 0;
  }
  .bar-llm { background: #60a5fa; }
  .bar-exec { background: #34d399; }
  .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; margin-top: 12px; }
  .thumb-card {
    background: var(--panel-2); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; cursor: pointer;
  }
  .thumb-card img { width: 100%; aspect-ratio: 16/10; object-fit: cover; display: block; }
  .thumb-cap { padding: 8px 10px; font-size: 12px; color: var(--text); }
  .list-plain { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-direction: column; gap: 6px; }
  .list-plain li {
    padding: 7px 10px; border-radius: 8px; background: var(--panel-2); border: 1px solid var(--border);
    font-family: var(--mono); font-size: 12px; word-break: break-all;
  }
  .footer {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
    font-size: 12px; color: var(--muted); padding: 4px 2px;
  }
  .hidden { display: none !important; }
  @keyframes ripple {
    0% { r: 8; opacity: 0.95; stroke-width: 3; }
    100% { r: 30; opacity: 0; stroke-width: 1; }
  }
  .ripple-ring { animation: ripple 1.1s ease-out infinite; }
</style>
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div class="brand-row">
      <span class="brand-pill">Hi0 Visual Trace</span>
      <div class="title-wrap">
        <h1 class="title-text" id="titleReadonly"></h1>
        <input class="title-input hidden" id="titleInput" type="text" placeholder="Trace title..." />
        <div class="meta-line" id="metaLine"></div>
      </div>
    </div>
    <div class="tabs" role="tablist">
      <button class="tab active" data-tab="demo">Demo Replay</button>
      <button class="tab" data-tab="audit">Audit / PR</button>
      <button class="tab" data-tab="scorecard">Scorecard</button>
    </div>
    <div class="actions" id="localActions"></div>
  </header>

  <div class="privacy-banner hidden" id="privacyBanner">
    <span><strong>Curate before sharing:</strong> Uncheck any sensitive steps below before exporting. Excluded steps and their frames are permanently stripped from the exported file.</span>
    <span id="curateCount"></span>
  </div>

  <section id="viewDemo" class="demo-grid">
    <div class="stage-card">
      <div class="stage-viewport" id="stageViewport">
        <img id="stageImg" class="hidden" alt="Step keyframe" />
        <div id="stageEmpty" class="stage-empty"></div>
        <svg id="stageSvg" class="stage-svg" preserveAspectRatio="xMidYMid meet"></svg>
        <div class="stage-caption" id="stageCaption">
          <div class="caption-left">
            <span class="caption-badge" id="capTool"></span>
            <span class="caption-text" id="capSummary"></span>
          </div>
          <div class="caption-right" id="capRight"></div>
        </div>
      </div>
      <div class="controls">
        <div class="scrubber" id="scrubber"></div>
        <div class="ctrl-row">
          <div class="ctrl-group">
            <button class="btn" id="btnPrev" title="Previous step (Left Arrow)">Prev</button>
            <button class="btn primary" id="btnPlay" title="Play / Pause (Space)">Play</button>
            <button class="btn" id="btnNext" title="Next step (Right Arrow)">Next</button>
            <span style="font-size:12px;color:var(--muted);margin-left:6px" id="stepCounter"></span>
          </div>
          <div class="ctrl-group">
            <span style="font-size:12px;color:var(--muted)">Speed:</span>
            <button class="speed-btn" data-speed="0.5">0.5x</button>
            <button class="speed-btn active" data-speed="1">1x</button>
            <button class="speed-btn" data-speed="2">2x</button>
            <button class="speed-btn" data-speed="4">4x</button>
          </div>
        </div>
      </div>
    </div>

    <aside class="side-card">
      <div class="side-head">
        <span>Timeline Steps</span>
        <span style="font-size:11.5px;color:var(--muted)" id="sideSummary"></span>
      </div>
      <div class="step-list" id="stepList"></div>
      <div class="detail-box" id="detailBox"></div>
    </aside>
  </section>

  <section id="viewAudit" class="surface-panel hidden"></section>
  <section id="viewScorecard" class="surface-panel hidden"></section>

  <footer class="footer">
    <span>Recorded in <a href="https://hi0.app" target="_blank" rel="noopener">Hi0</a> · Zero-dead-air interactive desktop trace</span>
    <span id="footerStamp"></span>
  </footer>
</div>

<script id="hi0-trace-data" type="application/json">${safeJsonForScript(bootstrap)}</script>
<script>
(() => {
  const boot = JSON.parse(document.getElementById('hi0-trace-data').textContent || '{}');
  const trace = boot.trace;
  const isLocal = boot.mode === 'local';
  const steps = Array.isArray(trace.steps) ? trace.steps : [];
  const excluded = new Set();
  let curIdx = 0;
  let playing = false;
  let speed = 1;
  let playTimer = null;
  let activeTab = 'demo';

  const fmtMs = (ms) => {
    if (!Number.isFinite(ms) || ms <= 0) return '0ms';
    if (ms < 1000) return Math.round(ms) + 'ms';
    const s = ms / 1000;
    if (s < 60) return s.toFixed(1) + 's';
    const m = Math.floor(s / 60);
    return m + 'm ' + Math.round(s % 60) + 's';
  };

  const frameUrlFor = (file) => {
    if (!file) return '';
    if (boot.framesBase64 && boot.framesBase64[file]) return boot.framesBase64[file];
    if (boot.localFramesBaseUrl) return boot.localFramesBaseUrl.replace(/\\/+$/, '') + '/' + encodeURIComponent(file);
    return '';
  };

  const latestFrameForIndex = (idx) => {
    for (let i = idx; i >= 0; i--) {
      if (excluded.has(steps[i].seq)) continue;
      if (steps[i].frameFile) return { url: frameUrlFor(steps[i].frameFile), exact: i === idx, step: steps[i] };
    }
    return null;
  };

  const titleReadonly = document.getElementById('titleReadonly');
  const titleInput = document.getElementById('titleInput');
  const metaLine = document.getElementById('metaLine');
  const localActions = document.getElementById('localActions');
  const privacyBanner = document.getElementById('privacyBanner');
  const curateCount = document.getElementById('curateCount');

  if (isLocal) {
    titleReadonly.classList.add('hidden');
    titleInput.classList.remove('hidden');
    titleInput.value = trace.title || trace.id;
    privacyBanner.classList.remove('hidden');

    const btnExport = document.createElement('button');
    btnExport.className = 'btn primary';
    btnExport.textContent = 'Export Shareable HTML';
    btnExport.onclick = async () => {
      if (!boot.localExportUrl) return;
      btnExport.disabled = true;
      btnExport.textContent = 'Exporting...';
      try {
        const res = await fetch(boot.localExportUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            format: 'html',
            title: titleInput.value.trim() || trace.title,
            excludeSeqs: Array.from(excluded),
          }),
        });
        if (!res.ok) throw new Error('Export failed (' + res.status + ')');
        const html = await res.text();
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = (trace.id || 'hi0-trace') + '.hi0-trace.html';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch (err) {
        alert(String(err));
      } finally {
        btnExport.disabled = false;
        btnExport.textContent = 'Export Shareable HTML';
      }
    };
    localActions.appendChild(btnExport);
  } else {
    titleReadonly.textContent = trace.title || trace.id;
  }

  metaLine.textContent = [
    steps.length + ' steps',
    trace.frameCount + ' visual frames',
    'Exec ' + fmtMs(trace.totalExecMs),
    trace.totalLlmGapMs > 0 ? ('LLM wait compressed: ' + fmtMs(trace.totalLlmGapMs)) : null,
    trace.clients && trace.clients.length ? ('Agents: ' + trace.clients.join(', ')) : null,
  ].filter(Boolean).join(' · ');

  document.getElementById('footerStamp').textContent = trace.createdAt
    ? new Date(trace.createdAt).toLocaleString()
    : '';

  const renderOverlay = (step) => {
    const svg = document.getElementById('stageSvg');
    const vp = trace.viewport || { width: 1280, height: 800 };
    svg.setAttribute('viewBox', '0 0 ' + vp.width + ' ' + vp.height);
    svg.innerHTML = '';
    const hl = step && step.highlight;
    if (!hl) return;
    const ns = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs) => {
      const el = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };
    if (hl.width > 4 && hl.height > 4) {
      svg.appendChild(mk('rect', {
        x: hl.x, y: hl.y, width: hl.width, height: hl.height, rx: 8,
        fill: 'rgba(110,231,183,0.14)', stroke: '#6ee7b7', 'stroke-width': 2.5,
      }));
    }
    if (Array.isArray(hl.points) && hl.points.length >= 2) {
      svg.appendChild(mk('polyline', {
        points: hl.points.map((p) => p.x + ',' + p.y).join(' '),
        fill: 'none', stroke: '#60a5fa', 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }));
    } else if (hl.from && hl.to) {
      svg.appendChild(mk('line', {
        x1: hl.from.x, y1: hl.from.y, x2: hl.to.x, y2: hl.to.y,
        stroke: '#60a5fa', 'stroke-width': 3, 'stroke-dasharray': '7 5',
      }));
      svg.appendChild(mk('circle', { cx: hl.to.x, cy: hl.to.y, r: 7, fill: '#60a5fa' }));
    } else {
      const cx = hl.x + (hl.width || 0) / 2;
      const cy = hl.y + (hl.height || 0) / 2;
      svg.appendChild(mk('circle', {
        cx, cy, r: 10, fill: 'none', stroke: '#6ee7b7', 'stroke-width': 2.5, class: 'ripple-ring',
      }));
      svg.appendChild(mk('circle', { cx, cy, r: 5, fill: '#6ee7b7' }));
    }
  };

  const renderDetail = (step) => {
    const box = document.getElementById('detailBox');
    if (!step) {
      box.innerHTML = '<div style="color:var(--muted)">No steps recorded.</div>';
      return;
    }
    const parts = [];
    parts.push('<div style="display:flex;justify-content:space-between;gap:8px;color:var(--muted)"><span>Step #' + step.seq + ' · ' + step.tool + (step.action ? '.' + step.action : '') + '</span><span>' + fmtMs(step.elapsedMs) + '</span></div>');
    if (step.command) {
      parts.push('<pre class="code-pre">$ ' + escapeText(step.command) + '</pre>');
    }
    if (step.outputTail) {
      parts.push('<pre class="code-pre">' + escapeText(step.outputTail) + '</pre>');
    }
    if (step.errorMessage) {
      parts.push('<pre class="code-pre" style="color:#fca5a5">' + escapeText(step.errorMessage) + '</pre>');
    }
    if (step.workspaceDiff && step.workspaceDiff.length) {
      parts.push('<div style="margin-top:6px;color:var(--accent)">Modified: ' + escapeText(step.workspaceDiff.join(', ')) + '</div>');
    }
    if (step.privacySkippedFrame) {
      parts.push('<div style="margin-top:6px;color:#fde68a">Frame omitted automatically for privacy (login/credential step).</div>');
    }
    box.innerHTML = parts.join('');
  };

  const escapeText = (s) => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  const renderStepListAndScrubber = () => {
    const list = document.getElementById('stepList');
    const scrub = document.getElementById('scrubber');
    list.innerHTML = '';
    scrub.innerHTML = '';
    const keptCount = steps.filter((s) => !excluded.has(s.seq)).length;
    if (curateCount) curateCount.textContent = keptCount + ' / ' + steps.length + ' steps selected';
    document.getElementById('sideSummary').textContent = keptCount + ' steps';

    steps.forEach((step, idx) => {
      const isExcl = excluded.has(step.seq);
      const seg = document.createElement('button');
      seg.className = 'scrub-seg'
        + (step.frameFile ? ' has-frame' : '')
        + (idx < curIdx ? ' done' : '')
        + (idx === curIdx ? ' active' : '')
        + (step.status !== 'ok' ? ' error' : '')
        + (isExcl ? ' excluded' : '');
      seg.title = '#' + step.seq + ' ' + step.summary;
      seg.onclick = () => { stopPlay(); curIdx = idx; renderAll(); };
      scrub.appendChild(seg);

      const item = document.createElement('div');
      item.className = 'step-item' + (idx === curIdx ? ' active' : '') + (isExcl ? ' excluded' : '');
      if (isLocal) {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !isExcl;
        cb.title = 'Include this step in exported share file';
        cb.onclick = (e) => {
          e.stopPropagation();
          if (cb.checked) excluded.delete(step.seq);
          else excluded.add(step.seq);
          renderAll();
        };
        item.appendChild(cb);
      }
      const num = document.createElement('span');
      num.className = 'step-num';
      num.textContent = '#' + step.seq;
      const body = document.createElement('div');
      body.className = 'step-body';
      const title = document.createElement('div');
      title.className = 'step-title';
      title.textContent = step.summary;
      const sub = document.createElement('div');
      sub.className = 'step-sub';
      sub.innerHTML =
        '<span class="tag">' + escapeText(step.tool) + '</span>'
        + (step.frameFile ? '<span class="tag frame">frame</span>' : '')
        + (step.privacySkippedFrame ? '<span class="tag priv">privacy</span>' : '')
        + (step.status !== 'ok' ? '<span class="tag err">' + escapeText(step.status) + '</span>' : '')
        + '<span>' + fmtMs(step.elapsedMs) + '</span>';
      body.appendChild(title);
      body.appendChild(sub);
      item.appendChild(num);
      item.appendChild(body);
      item.onclick = () => { stopPlay(); curIdx = idx; renderAll(); };
      list.appendChild(item);
      if (idx === curIdx) {
        item.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  const renderStage = () => {
    const step = steps[curIdx];
    const img = document.getElementById('stageImg');
    const empty = document.getElementById('stageEmpty');
    const capTool = document.getElementById('capTool');
    const capSummary = document.getElementById('capSummary');
    const capRight = document.getElementById('capRight');
    const counter = document.getElementById('stepCounter');

    if (!step) {
      img.classList.add('hidden');
      empty.classList.remove('hidden');
      empty.textContent = 'No steps recorded in this trace yet.';
      capTool.textContent = '';
      capSummary.textContent = '';
      capRight.innerHTML = '';
      counter.textContent = '0 / 0';
      renderOverlay(null);
      renderDetail(null);
      return;
    }

    counter.textContent = 'Step ' + (curIdx + 1) + ' / ' + steps.length;
    capTool.textContent = step.tool + (step.action ? '.' + step.action : '');
    capSummary.textContent = step.summary;
    capRight.innerHTML =
      (step.llmGapMs && step.llmGapMs >= 1000 ? '<span class="pill-wait">skipped ' + fmtMs(step.llmGapMs) + ' wait</span>' : '')
      + '<span>' + fmtMs(step.elapsedMs) + '</span>';

    const frame = latestFrameForIndex(curIdx);
    if (frame && frame.url) {
      img.src = frame.url;
      img.classList.remove('hidden');
      empty.classList.add('hidden');
    } else {
      img.classList.add('hidden');
      empty.classList.remove('hidden');
      empty.textContent = step.privacySkippedFrame
        ? 'Visual frame omitted automatically during login / credential step.'
        : 'Headless shell / file step (no GUI keyframe captured yet).';
    }
    renderOverlay(frame && frame.exact ? step : (step.highlight ? step : null));
    renderDetail(step);
  };

  const renderAudit = () => {
    const el = document.getElementById('viewAudit');
    const kept = steps.filter((s) => !excluded.has(s.seq));
    const cmds = kept.filter((s) => s.command);
    const framed = kept.filter((s) => s.frameFile);
    const outputs = Array.from(new Set(kept.flatMap((s) => [...(s.workspaceDiff || []), ...(s.savedPath ? [s.savedPath] : [])])));
    el.innerHTML =
      '<div class="kpi-grid">'
      + '<div class="kpi"><div class="kpi-label">Total Actions</div><div class="kpi-val">' + kept.length + '</div><div class="kpi-sub">' + kept.filter((s) => s.status === 'ok').length + ' succeeded</div></div>'
      + '<div class="kpi"><div class="kpi-label">Visual Proof Frames</div><div class="kpi-val">' + framed.length + '</div><div class="kpi-sub">Click any card to jump</div></div>'
      + '<div class="kpi"><div class="kpi-label">Files Produced / Edited</div><div class="kpi-val">' + outputs.length + '</div><div class="kpi-sub">Workspace deliverables</div></div>'
      + '<div class="kpi"><div class="kpi-label">Dead Air Skipped</div><div class="kpi-val">' + fmtMs(trace.totalLlmGapMs) + '</div><div class="kpi-sub">Pure action: ' + fmtMs(trace.totalExecMs) + '</div></div>'
      + '</div>'
      + '<h3 style="margin:6px 0 4px;font-size:14px">Deliverables & Modified Files</h3>'
      + (outputs.length
        ? '<ul class="list-plain">' + outputs.map((o) => '<li>' + escapeText(o) + '</li>').join('') + '</ul>'
        : '<div style="color:var(--muted);font-size:13px">No workspace file diffs recorded.</div>')
      + '<h3 style="margin:18px 0 4px;font-size:14px">Shell Commands (' + cmds.length + ')</h3>'
      + (cmds.length
        ? '<ul class="list-plain">' + cmds.map((c) => '<li>#' + c.seq + ' [' + (c.exitCode ?? 0) + '] $ ' + escapeText(c.command) + '</li>').join('') + '</ul>'
        : '<div style="color:var(--muted);font-size:13px">No shell commands recorded.</div>')
      + '<h3 style="margin:18px 0 4px;font-size:14px">Visual Proof Gallery</h3>'
      + '<div class="gallery" id="auditGallery"></div>';

    const gal = el.querySelector('#auditGallery');
    framed.forEach((s) => {
      const card = document.createElement('div');
      card.className = 'thumb-card';
      card.innerHTML = '<img src="' + frameUrlFor(s.frameFile) + '" alt="" /><div class="thumb-cap">#' + s.seq + ' · ' + escapeText(s.summary) + '</div>';
      card.onclick = () => {
        curIdx = steps.findIndex((x) => x.seq === s.seq);
        switchTab('demo');
        renderAll();
      };
      gal.appendChild(card);
    });
  };

  const renderScorecard = () => {
    const el = document.getElementById('viewScorecard');
    const sc = trace.scorecard;
    const llmMs = sc ? sc.llmThinkMs : trace.totalLlmGapMs;
    const execMs = sc ? sc.toolExecMs : trace.totalExecMs;
    const total = Math.max(1, llmMs + execMs);
    const llmPct = Math.round((llmMs / total) * 100);
    const execPct = 100 - llmPct;
    const mix = (sc && sc.channelMix) || {};
    const mixRows = Object.entries(mix).filter(([, n]) => n > 0).map(([k, n]) => '<span class="tag">' + escapeText(k) + ': ' + n + '</span>').join(' ');

    el.innerHTML =
      '<div class="kpi-grid">'
      + '<div class="kpi"><div class="kpi-label">LLM Think Overhead</div><div class="kpi-val">' + fmtMs(llmMs) + '</div><div class="kpi-sub">' + llmPct + '% of active turn time</div></div>'
      + '<div class="kpi"><div class="kpi-label">Hi0 Runtime Execution</div><div class="kpi-val">' + fmtMs(execMs) + '</div><div class="kpi-sub">' + execPct + '% of active turn time</div></div>'
      + '<div class="kpi"><div class="kpi-label">Wall Clock Span</div><div class="kpi-val">' + fmtMs(trace.wallClockMs) + '</div><div class="kpi-sub">' + trace.stepCount + ' tool steps</div></div>'
      + '<div class="kpi"><div class="kpi-label">Wasted Turns</div><div class="kpi-val">' + (sc ? sc.wastedTurns : 0) + '</div><div class="kpi-sub">' + (sc ? Math.round((sc.wastedTurnRatio || 0) * 100) + '% ratio' : 'No anti-patterns flagged') + '</div></div>'
      + '</div>'
      + '<div style="font-size:13px;font-weight:600">LLM Think vs Hi0 Runtime Execution</div>'
      + '<div class="bar-track"><div class="bar-llm" style="width:' + llmPct + '%"></div><div class="bar-exec" style="width:' + execPct + '%"></div></div>'
      + '<div style="display:flex;gap:16px;font-size:12px;color:var(--muted)"><span style="color:#60a5fa">● LLM Think (' + llmPct + '%)</span><span style="color:#34d399">● Hi0 Execution (' + execPct + '%)</span></div>'
      + (mixRows ? '<div style="margin-top:16px;font-size:13px;font-weight:600">Channel Mix</div><div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">' + mixRows + '</div>' : '');
  };

  const renderAll = () => {
    renderStepListAndScrubber();
    renderStage();
    if (activeTab === 'audit') renderAudit();
    if (activeTab === 'scorecard') renderScorecard();
  };

  const nextPlayableIndex = (from) => {
    for (let i = from + 1; i < steps.length; i++) {
      if (!excluded.has(steps[i].seq)) return i;
    }
    return -1;
  };

  const stopPlay = () => {
    playing = false;
    if (playTimer) { clearTimeout(playTimer); playTimer = null; }
    document.getElementById('btnPlay').textContent = 'Play';
  };

  const scheduleNext = () => {
    if (!playing) return;
    const step = steps[curIdx];
    const baseDelay = step && step.frameFile ? 1250 : 750;
    const delay = Math.max(220, Math.round(baseDelay / speed));
    playTimer = setTimeout(() => {
      const nxt = nextPlayableIndex(curIdx);
      if (nxt === -1) { stopPlay(); return; }
      curIdx = nxt;
      renderAll();
      scheduleNext();
    }, delay);
  };

  const startPlay = () => {
    if (steps.length === 0) return;
    if (nextPlayableIndex(curIdx) === -1) {
      const first = steps.findIndex((s) => !excluded.has(s.seq));
      if (first === -1) return;
      curIdx = first;
    }
    playing = true;
    document.getElementById('btnPlay').textContent = 'Pause';
    renderAll();
    scheduleNext();
  };

  const switchTab = (tab) => {
    activeTab = tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    document.getElementById('viewDemo').classList.toggle('hidden', tab !== 'demo');
    document.getElementById('viewAudit').classList.toggle('hidden', tab !== 'audit');
    document.getElementById('viewScorecard').classList.toggle('hidden', tab !== 'scorecard');
    if (tab !== 'demo') stopPlay();
    renderAll();
  };

  document.querySelectorAll('.tab').forEach((b) => {
    b.onclick = () => switchTab(b.dataset.tab);
  });
  document.getElementById('btnPlay').onclick = () => (playing ? stopPlay() : startPlay());
  document.getElementById('btnPrev').onclick = () => { stopPlay(); if (curIdx > 0) { curIdx -= 1; renderAll(); } };
  document.getElementById('btnNext').onclick = () => { stopPlay(); if (curIdx < steps.length - 1) { curIdx += 1; renderAll(); } };
  document.querySelectorAll('.speed-btn').forEach((b) => {
    b.onclick = () => {
      speed = Number(b.dataset.speed) || 1;
      document.querySelectorAll('.speed-btn').forEach((x) => x.classList.toggle('active', x === b));
    };
  });
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if (e.code === 'Space') { e.preventDefault(); playing ? stopPlay() : startPlay(); }
    else if (e.code === 'ArrowRight') { stopPlay(); if (curIdx < steps.length - 1) { curIdx += 1; renderAll(); } }
    else if (e.code === 'ArrowLeft') { stopPlay(); if (curIdx > 0) { curIdx -= 1; renderAll(); } }
  });

  renderAll();
})();
</script>
</body>
</html>`;
}
