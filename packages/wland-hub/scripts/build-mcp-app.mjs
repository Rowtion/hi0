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

  /* ---------- Full 3-Pane 3D Studio Workbench Layout ---------- */
  .studio {
    display: none;
    flex-direction: column;
    width: 100%;
    height: 604px;
    background: var(--bg);
    color: var(--fg);
    overflow: hidden;
    user-select: none;
  }
  .studio.active { display: flex; }
  .card.hidden { display: none; }

  .st-topbar {
    height: 42px;
    flex: 0 0 42px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: var(--elev);
    border-bottom: 1px solid var(--border);
  }
  .st-brand {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }
  .st-title {
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 185px;
  }
  .st-tools {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .st-tools::-webkit-scrollbar { display: none; }
  .st-seg {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 7px;
    background: rgba(128, 128, 128, 0.14);
    border: 1px solid var(--border);
    gap: 2px;
  }
  .st-seg-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--fg-muted);
    font-family: var(--font);
    font-size: 11px;
    font-weight: 500;
    padding: 3px 7px;
    border-radius: 5px;
    cursor: pointer;
    line-height: 1.2;
    white-space: nowrap;
  }
  .st-seg-btn:hover { color: var(--fg); }
  .st-seg-btn.active {
    background: var(--bg);
    color: var(--fg);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
  }
  .st-icon-btn {
    appearance: none;
    border: 1px solid var(--border);
    background: var(--btn-bg);
    color: var(--fg);
    font-family: var(--font);
    font-size: 11px;
    font-weight: 500;
    padding: 4px 8px;
    border-radius: 6px;
    cursor: pointer;
    line-height: 1.2;
    white-space: nowrap;
  }
  .st-icon-btn:hover:not(:disabled) { background: var(--btn-hover); }
  .st-icon-btn:disabled { opacity: 0.35; cursor: not-allowed; }
  .st-icon-btn.active {
    background: var(--accent);
    color: #fff;
    border-color: transparent;
  }
  .st-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex: 0 0 auto;
  }

  .st-main {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }

  /* Left Scene Outliner */
  .st-outliner {
    width: 152px;
    flex: 0 0 152px;
    display: flex;
    flex-direction: column;
    background: var(--elev);
    border-right: 1px solid var(--border);
    min-height: 0;
  }
  .st-outliner.collapsed { display: none; }
  @media (max-width: 680px) {
    .st-outliner:not(.force-open) { display: none; }
  }
  .st-pane-head {
    height: 30px;
    flex: 0 0 30px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 10px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--fg-muted);
    border-bottom: 1px solid var(--border);
  }
  .st-part-list {
    flex: 1 1 0;
    overflow-y: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .st-part-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border-radius: 6px;
    cursor: pointer;
    font-size: 11.5px;
    color: var(--fg);
  }
  .st-part-row:hover { background: var(--btn-bg); }
  .st-part-row.selected {
    background: rgba(59, 130, 246, 0.18);
    color: #93c5fd;
  }
  [data-hi0-theme="light"] .st-part-row.selected {
    background: rgba(59, 130, 246, 0.14);
    color: #1d4ed8;
  }
  .st-part-eye {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--fg-muted);
    cursor: pointer;
    padding: 0 2px;
    font-size: 11px;
    line-height: 1;
    flex: 0 0 auto;
  }
  .st-part-eye.off { opacity: 0.35; }
  .st-part-name {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .st-part-tris {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--fg-muted);
    flex: 0 0 auto;
  }
  .st-outliner-foot {
    padding: 7px 8px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  /* Center 3D / Render Viewport */
  .st-viewport {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    background: #0e1118;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  [data-hi0-theme="light"] .st-viewport { background: #eef1f7; }
  .st-canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: grab;
    touch-action: none;
  }
  .st-canvas:active { cursor: grabbing; }
  .st-render-img {
    display: none;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
  .st-gizmo {
    position: absolute;
    right: 10px;
    top: 10px;
    width: 68px;
    height: 68px;
    cursor: pointer;
    z-index: 6;
  }
  .st-dim-pill {
    position: absolute;
    left: 10px;
    bottom: 10px;
    display: none;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(15, 20, 30, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: rgba(241, 245, 249, 0.85);
    font-family: var(--mono);
    font-size: 10.5px;
    backdrop-filter: blur(8px);
    pointer-events: none;
    z-index: 6;
  }
  [data-hi0-theme="light"] .st-dim-pill {
    background: rgba(255, 255, 255, 0.85);
    border-color: rgba(15, 23, 42, 0.12);
    color: #0f172a;
  }
  .st-fps-pill {
    position: absolute;
    right: 10px;
    bottom: 10px;
    display: none;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(15, 20, 30, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: rgba(241, 245, 249, 0.82);
    font-family: var(--mono);
    font-size: 10.5px;
    backdrop-filter: blur(8px);
    pointer-events: none;
    z-index: 6;
  }
  [data-hi0-theme="light"] .st-fps-pill {
    background: rgba(255, 255, 255, 0.85);
    border-color: rgba(15, 23, 42, 0.12);
    color: #0f172a;
  }
  .st-busy {
    position: absolute;
    left: 10px;
    top: 10px;
    display: none;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.84);
    border: 1px solid rgba(59, 130, 246, 0.45);
    color: #f8fafc;
    font-size: 11px;
    font-weight: 500;
    backdrop-filter: blur(8px);
    z-index: 8;
  }

  /* Right Tabbed Inspector */
  .st-inspector {
    width: 248px;
    flex: 0 0 248px;
    display: flex;
    flex-direction: column;
    background: var(--elev);
    border-left: 1px solid var(--border);
    min-height: 0;
  }
  .st-tabs {
    height: 34px;
    flex: 0 0 34px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    padding: 3px;
    gap: 2px;
    border-bottom: 1px solid var(--border);
    background: var(--elev);
  }
  .st-tab {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--fg-muted);
    font-family: var(--font);
    font-size: 11px;
    font-weight: 500;
    border-radius: 6px;
    cursor: pointer;
  }
  .st-tab:hover { color: var(--fg); }
  .st-tab.active {
    background: var(--bg);
    color: var(--fg);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);
  }
  .st-inspector-body {
    flex: 1 1 0;
    overflow-y: auto;
    padding: 11px 11px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .st-section-label {
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--fg-muted);
    margin-bottom: 4px;
  }
  .st-cards-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .st-preset-card {
    appearance: none;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--fg);
    border-radius: 8px;
    padding: 8px 8px 7px;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-family: var(--font);
  }
  .st-preset-card:hover:not(:disabled) { border-color: rgba(148, 163, 184, 0.5); }
  .st-preset-card.active {
    border-color: var(--accent);
    background: rgba(59, 130, 246, 0.12);
  }
  .st-preset-card:disabled { opacity: 0.45; cursor: not-allowed; }
  .st-preset-name { font-size: 11.5px; font-weight: 600; }
  .st-preset-tag { font-size: 10px; color: var(--fg-muted); }

  .st-swatches-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 2px;
  }
  .st-swatch {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.15);
    cursor: pointer;
    padding: 0;
    position: relative;
    transition: transform 0.12s ease;
  }
  .st-swatch:hover:not(:disabled) { transform: scale(1.08); }
  .st-swatch.active {
    border-color: var(--fg);
    box-shadow: 0 0 0 2px var(--accent);
  }
  .st-swatch:disabled { opacity: 0.45; cursor: not-allowed; }

  .st-metrics-mini {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 6px;
  }
  .st-metric-mini {
    padding: 7px 8px;
    border-radius: 7px;
    background: var(--bg);
    border: 1px solid var(--border);
  }
  .st-metric-mini .metric-label { font-size: 10px; }
  .st-metric-mini .metric-value { font-size: 13px; }

  .st-export-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .st-file-row {
    appearance: none;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 7px;
    background: var(--bg);
    border: 1px solid var(--border);
    color: var(--fg);
    font-family: var(--font);
    font-size: 11px;
    text-align: left;
    cursor: pointer;
  }
  .st-file-row:hover:not(:disabled) {
    border-color: rgba(148, 163, 184, 0.5);
    background: var(--btn-bg);
  }
  .st-file-row:disabled { opacity: 0.55; cursor: default; }
  .st-file-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .st-file-size {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--fg-muted);
  }

  /* Bottom Status Bar */
  .st-statusbar {
    height: 28px;
    flex: 0 0 28px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 10px;
    background: var(--elev);
    border-top: 1px solid var(--border);
    font-size: 11px;
    color: var(--fg-muted);
  }
  .st-status-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .st-status-right {
    font-family: var(--mono);
    font-size: 10.5px;
    flex: 0 0 auto;
    white-space: nowrap;
  }

  /* Media Studio Viewport (studio_media) */
  .st-stage-slot {
    display: none;
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .mv-stage {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    user-select: none;
    background: #0b0d12;
  }
  .mv-canvas {
    width: 100%;
    height: 100%;
    display: block;
    touch-action: none;
  }
  .mv-divider {
    display: none;
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: rgba(255, 255, 255, 0.88);
    box-shadow: 0 0 12px rgba(0, 0, 0, 0.65);
    cursor: col-resize;
    z-index: 6;
    transform: translateX(-0.5px);
  }
  .mv-divider::before {
    content: '';
    position: absolute;
    inset: 0 -10px;
  }
  .mv-handle {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 28px;
    height: 28px;
    border-radius: 999px;
    background: rgba(15, 20, 30, 0.86);
    border: 1.5px solid rgba(255, 255, 255, 0.9);
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(8px);
  }
  .mv-tag {
    display: none;
    position: absolute;
    top: 12px;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(10, 12, 18, 0.72);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: rgba(248, 250, 252, 0.9);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
    backdrop-filter: blur(8px);
    pointer-events: none;
    z-index: 5;
  }
  .mv-tag-before { left: 12px; }
  .mv-tag-after { right: 12px; }
  .mv-hist-wrap {
    display: none;
    position: absolute;
    left: 12px;
    bottom: 12px;
    flex-direction: column;
    gap: 3px;
    padding: 6px 8px 5px;
    border-radius: 8px;
    background: rgba(10, 12, 18, 0.8);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(10px);
    pointer-events: none;
    z-index: 5;
  }
  .mv-hist-head {
    font-family: var(--mono);
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 0.08em;
    color: rgba(148, 163, 184, 0.82);
  }
  .mv-hist-canvas {
    width: 160px;
    height: 56px;
    display: block;
  }
  .mv-meta-pill {
    display: none;
    position: absolute;
    right: 12px;
    bottom: 12px;
    padding: 3px 8px;
    border-radius: 6px;
    background: rgba(10, 12, 18, 0.76);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: rgba(226, 232, 240, 0.85);
    font-family: var(--mono);
    font-size: 10.5px;
    backdrop-filter: blur(8px);
    pointer-events: none;
    z-index: 5;
  }

  /* Data & Financial Studio Viewport (studio_data) */
  .dv-root {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    background: #0c0e14;
    overflow: hidden;
  }
  [data-hi0-theme="light"] .dv-root { background: #f3f5f9; }
  .dv-kpi-strip {
    display: none;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    flex: 0 0 auto;
  }
  .dv-kpi {
    padding: 8px 10px;
    border-radius: 8px;
    background: #12151f;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  [data-hi0-theme="light"] .dv-kpi {
    background: #ffffff;
    border-color: rgba(15, 23, 42, 0.09);
  }
  .dv-kpi-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .dv-kpi-label {
    font-size: 10.5px;
    color: var(--fg-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dv-kpi-delta {
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    padding: 1px 5px;
    border-radius: 4px;
    white-space: nowrap;
  }
  .dv-kpi-delta.pos { color: #34d399; background: rgba(16, 185, 129, 0.14); }
  .dv-kpi-delta.neg { color: #f87171; background: rgba(239, 68, 68, 0.14); }
  .dv-kpi-delta.neu { color: #94a3b8; background: rgba(148, 163, 184, 0.14); }
  .dv-kpi-val {
    font-family: var(--mono);
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    color: var(--fg);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dv-chart-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-radius: 9px;
    background: #12151f;
    border: 1px solid rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  [data-hi0-theme="light"] .dv-chart-pane {
    background: #ffffff;
    border-color: rgba(15, 23, 42, 0.09);
  }
  .dv-chart-head {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px 4px;
  }
  .dv-chart-title {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--fg);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .dv-legend {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .dv-legend-chip {
    appearance: none;
    border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(255, 255, 255, 0.03);
    color: var(--fg);
    font-family: var(--font);
    font-size: 10.5px;
    padding: 2px 7px;
    border-radius: 999px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
  }
  .dv-legend-chip.muted { opacity: 0.38; }
  .dv-legend-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: 0 0 7px;
  }
  .dv-canvas-wrap {
    position: relative;
    flex: 1 1 0;
    min-height: 110px;
  }
  .dv-canvas {
    width: 100%;
    height: 100%;
    display: block;
    cursor: crosshair;
  }
  .dv-tooltip {
    display: none;
    position: absolute;
    min-width: 146px;
    padding: 7px 9px;
    border-radius: 8px;
    background: rgba(10, 13, 20, 0.92);
    border: 1px solid rgba(255, 255, 255, 0.14);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.48);
    backdrop-filter: blur(10px);
    pointer-events: none;
    z-index: 8;
  }
  .dv-tt-head {
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    color: #94a3b8;
    margin-bottom: 5px;
    padding-bottom: 4px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }
  .dv-tt-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 11px;
    line-height: 1.55;
    color: #f1f5f9;
  }
  .dv-tt-name {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: #cbd5e1;
  }
  .dv-tt-val {
    font-family: var(--mono);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .dv-table-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-radius: 9px;
    background: #12151f;
    border: 1px solid rgba(255, 255, 255, 0.08);
    overflow: hidden;
  }
  [data-hi0-theme="light"] .dv-table-pane {
    background: #ffffff;
    border-color: rgba(15, 23, 42, 0.09);
  }
  .dv-table-wrap {
    flex: 1 1 0;
    overflow: auto;
  }
  .dv-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .dv-table th {
    position: sticky;
    top: 0;
    background: #171b28;
    color: var(--fg-muted);
    font-weight: 600;
    font-size: 10.5px;
    text-align: left;
    padding: 6px 10px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
    z-index: 2;
  }
  [data-hi0-theme="light"] .dv-table th {
    background: #f8fafc;
    border-bottom-color: rgba(15, 23, 42, 0.08);
  }
  .dv-table th:hover { color: var(--fg); }
  .dv-table td {
    padding: 5px 10px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.04);
    color: var(--fg);
    white-space: nowrap;
  }
  [data-hi0-theme="light"] .dv-table td {
    border-bottom-color: rgba(15, 23, 42, 0.05);
  }
  .dv-table th.num, .dv-table td.num {
    text-align: right;
    font-family: var(--mono);
  }
  .dv-table td.neg { color: #f87171; }
  .dv-table tbody tr { cursor: pointer; }
  .dv-table tbody tr:hover { background: rgba(255, 255, 255, 0.04); }
  .dv-table tbody tr.selected { background: rgba(59, 130, 246, 0.16); }
</style>
</head>
<body>
<div id="card-root" class="card">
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

<div id="studio-root" class="studio">
  <div class="st-topbar">
    <div class="st-brand">
      <button id="st-btn-outliner" class="st-icon-btn" type="button" title="Toggle Outliner">☰</button>
      <div id="st-title" class="st-title">Hi0 3D Studio</div>
      <span id="st-badge-wrap" class="badge"><span id="st-dot" class="dot"></span><span id="st-badge">Live</span></span>
    </div>
    <div id="st-tools-3d" class="st-tools">
      <div id="st-view-seg" class="st-seg">
        <button id="st-view-3d" class="st-seg-btn active" type="button">3D</button>
        <button id="st-view-render" class="st-seg-btn" type="button">Render</button>
      </div>
      <div class="st-seg">
        <button class="st-seg-btn" data-cam="iso" type="button">Iso</button>
        <button class="st-seg-btn" data-cam="front" type="button">Front</button>
        <button class="st-seg-btn" data-cam="side" type="button">Side</button>
        <button class="st-seg-btn" data-cam="top" type="button">Top</button>
      </div>
      <div class="st-seg">
        <button id="st-shade-studio" class="st-seg-btn active" type="button">PBR</button>
        <button id="st-shade-clay" class="st-seg-btn" type="button">Clay</button>
        <button id="st-shade-wire" class="st-seg-btn" type="button">Wire</button>
      </div>
      <button id="st-btn-spin" class="st-icon-btn" type="button">Spin</button>
    </div>
    <div id="st-tools-media" class="st-tools" style="display:none">
      <div class="st-seg">
        <button class="st-seg-btn active" data-mv-cmp="split" type="button">Split</button>
        <button class="st-seg-btn" data-mv-cmp="after" type="button">Graded</button>
        <button class="st-seg-btn" data-mv-cmp="before" type="button">Original</button>
      </div>
      <button id="st-mv-hold" class="st-icon-btn" type="button" title="Hold to compare original">Hold Orig</button>
      <div class="st-seg">
        <button class="st-seg-btn active" data-mv-crop="off" type="button">Off</button>
        <button class="st-seg-btn" data-mv-crop="thirds" type="button">3×3</button>
        <button class="st-seg-btn" data-mv-crop="16:9" type="button">16:9</button>
        <button class="st-seg-btn" data-mv-crop="4:5" type="button">4:5</button>
        <button class="st-seg-btn" data-mv-crop="1:1" type="button">1:1</button>
      </div>
      <div class="st-seg">
        <button class="st-seg-btn active" data-mv-zoom="fit" type="button">Fit</button>
        <button class="st-seg-btn" data-mv-zoom="100" type="button">100%</button>
        <button class="st-seg-btn" data-mv-zoom="200" type="button">200%</button>
      </div>
      <button id="st-mv-hist" class="st-icon-btn active" type="button">RGB</button>
    </div>
    <div id="st-tools-data" class="st-tools" style="display:none">
      <div class="st-seg">
        <button class="st-seg-btn active" data-dv-view="split" type="button">Split</button>
        <button class="st-seg-btn" data-dv-view="chart" type="button">Chart</button>
        <button class="st-seg-btn" data-dv-view="table" type="button">Table</button>
      </div>
      <div class="st-seg">
        <button class="st-seg-btn active" data-dv-chart="area" type="button">Area</button>
        <button class="st-seg-btn" data-dv-chart="line" type="button">Line</button>
        <button class="st-seg-btn" data-dv-chart="bar" type="button">Bar</button>
        <button class="st-seg-btn" data-dv-chart="stacked_bar" type="button">Stack</button>
      </div>
      <button id="st-dv-ask-ai" class="st-icon-btn" type="button" style="display:none">Ask AI</button>
    </div>
    <div class="st-actions">
      <button id="st-btn-undo" class="st-icon-btn" type="button" title="Undo" disabled>↶</button>
      <button id="st-btn-redo" class="st-icon-btn" type="button" title="Redo" disabled>↷</button>
    </div>
  </div>
  <div class="st-main">
    <aside id="st-outliner" class="st-outliner">
      <div class="st-pane-head">
        <span>Scene</span>
        <span id="st-part-count">0</span>
      </div>
      <div id="st-part-list" class="st-part-list"></div>
      <div class="st-outliner-foot">
        <button id="st-btn-attach-ctx" class="btn" type="button" style="display:none;width:100%;font-size:11px">Attach to Chat</button>
      </div>
    </aside>
    <main class="st-viewport">
      <canvas id="st-canvas" class="st-canvas"></canvas>
      <img id="st-render-img" class="st-render-img" alt="Cycles Render" />
      <canvas id="st-gizmo" class="st-gizmo" title="Click axis to snap camera"></canvas>
      <div id="st-dim-pill" class="st-dim-pill"></div>
      <div id="st-fps-pill" class="st-fps-pill"></div>
      <div id="st-media-stage" class="st-stage-slot"></div>
      <div id="st-data-stage" class="st-stage-slot"></div>
      <div id="st-busy" class="st-busy">Updating</div>
    </main>
    <aside class="st-inspector">
      <div class="st-tabs">
        <button class="st-tab active" data-tab="design" type="button">Design</button>
        <button class="st-tab" data-tab="material" type="button">Material</button>
        <button class="st-tab" data-tab="light" type="button">Light</button>
        <button class="st-tab" data-tab="render" type="button">Export</button>
      </div>
      <div id="st-inspector-body" class="st-inspector-body"></div>
    </aside>
  </div>
  <div class="st-statusbar">
    <div id="st-status-text" class="st-status-text">Ready</div>
    <div id="st-status-right" class="st-status-right"></div>
  </div>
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
