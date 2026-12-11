#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const liveEntryFile = join(pkgRoot, 'mcp-app-ui', 'live-desktop.ts');
const liveOutHtmlFile = join(pkgRoot, 'dist', 'mcp-app-live.html');
const presentEntryFile = join(pkgRoot, 'mcp-app-ui', 'present-card.ts');
const presentOutHtmlFile = join(pkgRoot, 'dist', 'mcp-app-present.html');

async function bundleEntry(entry) {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });
  return result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
}

const [liveJsCode, presentJsCode] = await Promise.all([
  bundleEntry(liveEntryFile),
  bundleEntry(presentEntryFile),
]);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hi0 Computer</title>
<style>
  :root {
    --bg: var(--color-background-primary, #111318);
    --bar-bg: var(--color-background-secondary, #161922);
    --stage-bg: #111318;
    --fg: var(--color-text-primary, #f4f5f7);
    --fg-muted: var(--color-text-secondary, #9ca3af);
    --border: var(--color-border-primary, rgba(255, 255, 255, 0.1));
    --btn-bg: rgba(255, 255, 255, 0.08);
    --btn-bg-hover: rgba(255, 255, 255, 0.15);
    --warn: #f59e0b;
    --live: #22c55e;
    --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif);
  }
  [data-hi0-theme="light"] {
    --bg: var(--color-background-primary, #ffffff);
    --bar-bg: var(--color-background-secondary, #f5f7fa);
    --stage-bg: #f5f7fa;
    --fg: var(--color-text-primary, #0f172a);
    --fg-muted: var(--color-text-secondary, #64748b);
    --border: var(--color-border-primary, rgba(15, 23, 42, 0.1));
    --btn-bg: rgba(15, 23, 42, 0.06);
    --btn-bg-hover: rgba(15, 23, 42, 0.12);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    min-height: 440px;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--font);
    font-size: 12px;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .shell {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--bg);
  }
  .bar {
    flex: 0 0 34px;
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: var(--bar-bg);
    border-bottom: 1px solid var(--border);
  }
  .bar-left, .bar-right {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 220px;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--fg-muted);
    flex: 0 0 auto;
  }
  .dot-live { background: var(--live); box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.18); }
  .dot-takeover { background: var(--warn); box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.25); }
  .dot-awaiting { background: var(--warn); animation: pulse 1.3s ease-in-out infinite; }
  .dot-paused { background: #64748b; }
  .dot-offline { background: var(--fg-muted); opacity: 0.5; }
  @keyframes pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.85); }
  }
  .sub-label {
    color: var(--fg-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 220px;
  }
  .window-pills {
    display: none;
    align-items: center;
    gap: 4px;
    overflow: hidden;
  }
  .win-pill {
    appearance: none;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--fg-muted);
    border-radius: 6px;
    padding: 2px 7px;
    font: inherit;
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
  }
  .win-pill.active {
    background: var(--btn-bg-hover);
    color: var(--fg);
    font-weight: 500;
  }
  .win-pill.pinned {
    border-color: var(--live);
    color: var(--fg);
  }
  .btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 22px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--btn-bg);
    color: var(--fg);
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn:hover { background: var(--btn-bg-hover); }
  .btn-primary {
    background: var(--fg);
    color: var(--bg);
    border-color: transparent;
  }
  .btn-primary:hover { filter: brightness(0.92); background: var(--fg); }
  .btn-accent {
    background: var(--warn);
    color: #111827;
    border-color: transparent;
    font-weight: 600;
  }
  .btn-accent:hover { filter: brightness(0.95); background: var(--warn); }
  .stage {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--stage-bg);
    overflow: hidden;
    user-select: none;
  }
  .stage.takeover {
    box-shadow: inset 0 0 0 2px var(--warn);
    cursor: default;
  }
  canvas#screen {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: none;
  }
  .empty-state {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--fg-muted);
    font-size: 12px;
    font-weight: 500;
    pointer-events: none;
  }
  .handoff-bar {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 20;
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 7px 10px 7px 12px;
    border-radius: 10px;
    background: rgba(16, 20, 30, 0.9);
    color: #f8fafc;
    border: 1px solid rgba(245, 158, 11, 0.45);
    backdrop-filter: blur(12px);
  }
  .handoff-reason {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }
  #ime-sink {
    position: absolute;
    left: -9999px;
    top: 0;
    width: 1px;
    height: 1px;
    opacity: 0;
    pointer-events: none;
  }
</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div class="bar-left">
      <span class="status-chip"><span id="status-dot" class="dot"></span><span id="status-label">Idle</span></span>
      <span id="sub-label" class="sub-label" style="display:none"></span>
    </div>
    <div class="bar-right">
      <div id="window-pills" class="window-pills"></div>
      <button id="btn-takeover" class="btn" type="button" style="display:none">Take Over</button>
      <button id="btn-open" class="btn" type="button" style="display:none">Open</button>
    </div>
  </div>
  <div id="stage" class="stage">
    <canvas id="screen"></canvas>
    <div id="empty-state" class="empty-state"><span id="empty-label">Hi0 Computer</span></div>
    <div id="handoff-bar" class="handoff-bar">
      <span id="handoff-reason" class="handoff-reason"></span>
      <button id="btn-handoff-done" class="btn btn-accent" type="button">Hand Back</button>
    </div>
    <input id="ime-sink" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-hidden="true" />
  </div>
</div>
<script>${liveJsCode}</script>
</body>
</html>
`;

const presentHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hi0 Present</title>
<style>
  :root {
    --bg: var(--color-background-primary, #111318);
    --elev: var(--color-background-secondary, #171b24);
    --fg: var(--color-text-primary, #f4f5f7);
    --fg-muted: var(--color-text-secondary, #9ca3af);
    --border: var(--color-border-primary, rgba(255, 255, 255, 0.1));
    --btn-bg: rgba(255, 255, 255, 0.08);
    --btn-hover: rgba(255, 255, 255, 0.15);
    --live: #22c55e;
    --accent: #3b82f6;
    --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif);
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
  [data-hi0-theme="light"] {
    --bg: var(--color-background-primary, #ffffff);
    --elev: var(--color-background-secondary, #f6f8fb);
    --fg: var(--color-text-primary, #0f172a);
    --fg-muted: var(--color-text-secondary, #64748b);
    --border: var(--color-border-primary, rgba(15, 23, 42, 0.1));
    --btn-bg: rgba(15, 23, 42, 0.06);
    --btn-hover: rgba(15, 23, 42, 0.12);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--font);
    font-size: 13px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px;
    background: var(--bg);
  }
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }
  .head-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .title-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .card-title {
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .card-subtitle {
    font-size: 12px;
    color: var(--fg-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .head-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 0 0 auto;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--elev);
    border: 1px solid var(--border);
    font-size: 11px;
    font-weight: 500;
    color: var(--fg-muted);
    white-space: nowrap;
  }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--fg-muted);
  }
  .dot-live { background: var(--live); box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.2); }
  .dot-preview { background: var(--accent); }
  .dot-snapshot { background: var(--fg-muted); opacity: 0.6; }
  .visual-wrap {
    position: relative;
    display: none;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    overflow: hidden;
    border: 1px solid var(--border);
    background: var(--elev);
    max-height: 440px;
  }
  .visual-wrap.mode-3d {
    height: 360px;
    min-height: 320px;
    background: #0e1118;
  }
  [data-hi0-theme="light"] .visual-wrap.mode-3d {
    background: #f1f4f9;
  }
  .visual-img {
    display: block;
    max-width: 100%;
    max-height: 440px;
    object-fit: contain;
  }
  .visual-3d {
    display: none;
    width: 100%;
    height: 100%;
    cursor: grab;
    touch-action: none;
    user-select: none;
  }
  .visual-3d:active { cursor: grabbing; }
  .hud-group {
    position: absolute;
    display: none;
    align-items: center;
    gap: 4px;
    padding: 3px;
    border-radius: 999px;
    background: rgba(15, 20, 30, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(10px);
    z-index: 6;
  }
  [data-hi0-theme="light"] .hud-group {
    background: rgba(255, 255, 255, 0.84);
    border-color: rgba(15, 23, 42, 0.12);
  }
  .hud-tl { left: 10px; top: 10px; }
  .hud-bl { left: 10px; bottom: 10px; }
  .hud-pill {
    appearance: none;
    border: none;
    background: transparent;
    color: rgba(241, 245, 249, 0.78);
    font-family: var(--font);
    font-size: 11px;
    font-weight: 500;
    padding: 3px 8px;
    border-radius: 999px;
    cursor: pointer;
    line-height: 1.2;
  }
  [data-hi0-theme="light"] .hud-pill { color: rgba(15, 23, 42, 0.72); }
  .hud-pill:hover { background: rgba(255, 255, 255, 0.12); color: #fff; }
  [data-hi0-theme="light"] .hud-pill:hover { background: rgba(15, 23, 42, 0.08); color: #0f172a; }
  .hud-pill.active {
    background: rgba(255, 255, 255, 0.92);
    color: #0f172a;
    font-weight: 600;
  }
  [data-hi0-theme="light"] .hud-pill.active {
    background: #0f172a;
    color: #f8fafc;
  }
  .hud-stats {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: none;
    padding: 3px 8px;
    border-radius: 999px;
    background: rgba(15, 20, 30, 0.66);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: rgba(241, 245, 249, 0.78);
    font-family: var(--mono);
    font-size: 10.5px;
    backdrop-filter: blur(8px);
    pointer-events: none;
    z-index: 6;
  }
  [data-hi0-theme="light"] .hud-stats {
    background: rgba(255, 255, 255, 0.8);
    border-color: rgba(15, 23, 42, 0.1);
    color: rgba(15, 23, 42, 0.72);
  }
  .visual-busy {
    position: absolute;
    right: 10px;
    top: 10px;
    display: none;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.78);
    color: #f8fafc;
    font-size: 11px;
    backdrop-filter: blur(8px);
    z-index: 7;
  }
  .preview-note {
    display: none;
    font-size: 11px;
    color: var(--fg-muted);
  }
  .metrics {
    display: none;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
  }
  .metric {
    padding: 9px 11px;
    border-radius: 8px;
    background: var(--elev);
    border: 1px solid var(--border);
  }
  .metric-label {
    font-size: 11px;
    color: var(--fg-muted);
  }
  .metric-value {
    font-size: 15px;
    font-weight: 600;
    margin-top: 2px;
  }
  .metric-delta {
    font-size: 11px;
    color: var(--live);
    margin-top: 1px;
  }
  .controls {
    display: none;
    flex-direction: column;
    gap: 10px;
    padding: 11px 12px;
    border-radius: 10px;
    background: var(--elev);
    border: 1px solid var(--border);
  }
  .ctrl-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .ctrl-row-inline {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .ctrl-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .ctrl-label {
    font-size: 12px;
    font-weight: 500;
  }
  .ctrl-val {
    font-size: 11px;
    font-family: var(--mono);
    color: var(--fg-muted);
  }
  .ctrl-range {
    width: 100%;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .ctrl-range:disabled { opacity: 0.45; cursor: not-allowed; }
  .ctrl-select, .ctrl-text {
    height: 28px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--fg);
    font: inherit;
    font-size: 12px;
    min-width: 140px;
  }
  .ctrl-select:disabled, .ctrl-text:disabled { opacity: 0.5; cursor: not-allowed; }
  .ctrl-check {
    width: 16px;
    height: 16px;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .ctrl-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 2px;
  }
  .btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 26px;
    padding: 0 11px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--btn-bg);
    color: var(--fg);
    font: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn:hover:not(:disabled) { background: var(--btn-hover); }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-primary {
    background: var(--fg);
    color: var(--bg);
    border-color: transparent;
  }
  .btn-primary:hover:not(:disabled) { filter: brightness(0.92); background: var(--fg); }
  .md-body {
    display: none;
    font-size: 12.5px;
    color: var(--fg);
  }
  .md-body p { margin: 0 0 6px; }
  .md-body p:last-child { margin-bottom: 0; }
  .md-body ul { margin: 4px 0 6px; padding-left: 18px; }
  .md-body li { margin-bottom: 3px; }
  .md-body code {
    font-family: var(--mono);
    font-size: 11.5px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--elev);
  }
  .md-body pre {
    margin: 6px 0;
    padding: 9px 10px;
    border-radius: 8px;
    background: var(--elev);
    border: 1px solid var(--border);
    overflow-x: auto;
  }
  .md-body pre code { padding: 0; background: transparent; }
  .md-h { font-weight: 600; margin: 6px 0 4px; }
  .md-h1 { font-size: 14px; }
  .md-h2 { font-size: 13px; }
  .md-h3 { font-size: 12.5px; }
  .files {
    display: none;
    flex-wrap: wrap;
    gap: 6px;
  }
  .file-chip {
    display: inline-flex;
    align-items: center;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--elev);
    border: 1px solid var(--border);
    font-size: 11px;
    font-family: var(--mono);
    color: var(--fg-muted);
  }
  .status-foot {
    display: none;
    font-size: 11px;
    color: var(--fg-muted);
  }
</style>
</head>
<body>
<div class="card">
  <div class="head">
    <div class="head-main">
      <div class="title-row">
        <div id="card-title" class="card-title">Hi0 Preview</div>
      </div>
      <div id="card-subtitle" class="card-subtitle" style="display:none"></div>
    </div>
    <div class="head-right">
      <span class="badge"><span id="card-dot" class="dot"></span><span id="card-badge">Preview</span></span>
      <button id="btn-open" class="btn" type="button" style="display:none">Open</button>
    </div>
  </div>
  <div id="visual-wrap" class="visual-wrap">
    <canvas id="visual-3d" class="visual-3d"></canvas>
    <img id="visual-img" class="visual-img" alt="Preview" />
    <div id="hud-view" class="hud-group hud-tl">
      <button id="btn-view-3d" class="hud-pill active" type="button">3D</button>
      <button id="btn-view-render" class="hud-pill" type="button">Render</button>
    </div>
    <div id="hud-shade" class="hud-group hud-bl">
      <button id="btn-shade-studio" class="hud-pill active" type="button">Studio</button>
      <button id="btn-shade-clay" class="hud-pill" type="button">Clay</button>
      <button id="btn-shade-wire" class="hud-pill" type="button">Wire</button>
      <button id="btn-spin" class="hud-pill" type="button">Spin</button>
    </div>
    <div id="hud-stats" class="hud-stats"></div>
    <div id="visual-busy" class="visual-busy">Updating</div>
  </div>
  <div id="preview-note" class="preview-note"></div>
  <div id="metrics-grid" class="metrics"></div>
  <div id="controls-wrap" class="controls"></div>
  <div id="markdown-body" class="md-body"></div>
  <div id="files-row" class="files"></div>
  <div id="status-foot" class="status-foot"></div>
</div>
<script>${presentJsCode}</script>
</body>
</html>
`;

mkdirSync(dirname(liveOutHtmlFile), { recursive: true });
writeFileSync(liveOutHtmlFile, html, 'utf8');
writeFileSync(presentOutHtmlFile, presentHtml, 'utf8');
console.log(
  `Built MCP App bundles: live=${(Buffer.byteLength(html) / 1024).toFixed(1)} KB, present=${(Buffer.byteLength(presentHtml) / 1024).toFixed(1)} KB`,
);
