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

const sharedStudioCss = `
  .seg {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid var(--border);
    gap: 2px;
  }
  [data-hi0-theme="light"] .seg { background: rgba(15, 23, 42, 0.05); }
  .seg-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--fg-muted);
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    height: 20px;
    padding: 0 8px;
    border-radius: 5px;
    cursor: pointer;
    white-space: nowrap;
  }
  .seg-btn:hover { color: var(--fg); }
  .seg-btn.active {
    background: var(--bg);
    color: var(--fg);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
  }
  .files-anchor {
    position: relative;
    display: inline-flex;
    align-items: center;
  }
  .files-menu {
    display: none;
    position: absolute;
    right: 0;
    top: calc(100% + 6px);
    min-width: 240px;
    max-width: 320px;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border-radius: 9px;
    background: var(--bar-bg);
    border: 1px solid var(--border);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
    z-index: 40;
  }
  .files-menu-row {
    appearance: none;
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--fg);
    font: inherit;
    font-size: 11.5px;
    text-align: left;
    cursor: pointer;
  }
  .files-menu-row:hover {
    background: var(--btn-bg);
    border-color: var(--border);
  }
  .files-menu-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .files-menu-size {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10px;
    color: var(--fg-muted);
    flex: 0 0 auto;
  }
  .studio-stage {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    width: 100%;
    display: none;
    flex-direction: column;
    background: var(--bg);
    overflow: hidden;
  }
  .studio-frame {
    width: 100%;
    height: 100%;
    border: none;
    display: none;
    background: var(--bg);
  }
  .studio-fallback {
    flex: 1 1 0;
    min-height: 0;
    width: 100%;
    display: none;
    overflow-y: auto;
    padding: 20px 18px 22px;
    align-items: center;
    justify-content: center;
    background:
      linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px),
      var(--bg);
    background-size: 28px 28px;
  }
  [data-hi0-theme="light"] .studio-fallback {
    background:
      linear-gradient(rgba(15, 23, 42, 0.04) 1px, transparent 1px),
      linear-gradient(90deg, rgba(15, 23, 42, 0.04) 1px, transparent 1px),
      var(--stage-bg);
    background-size: 28px 28px;
  }
  .fb-inner {
    width: 100%;
    max-width: 700px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .fb-img-wrap {
    width: 100%;
    border-radius: 14px;
    overflow: hidden;
    border: 1px solid var(--border);
    background: #0b0d12;
    box-shadow: 0 20px 54px rgba(0, 0, 0, 0.28), 0 2px 10px rgba(0, 0, 0, 0.12);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .fb-img-wrap--wakeable { cursor: pointer; }
  .fb-img {
    display: block;
    max-width: 100%;
    max-height: 400px;
    object-fit: contain;
  }
  .fb-ql-caption {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    max-width: min(520px, 100%);
    padding: 6px 16px;
    border-radius: 999px;
    background: var(--bar-bg);
    border: 1px solid var(--border);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  }
  .fb-ql-caption-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--fg);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fb-ql-caption-meta {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--fg-muted);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fb-ql-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: #3b9eff;
    flex: none;
  }
  .fb-ql-dot--sleep { background: var(--warn); }
  .fb-metrics {
    width: 100%;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 8px;
  }
  .fb-metric {
    padding: 9px 11px;
    border-radius: 10px;
    background: var(--bar-bg);
    border: 1px solid var(--border);
  }
  .fb-metric-label { font-size: 11px; color: var(--fg-muted); }
  .fb-metric-val {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 15px;
    font-weight: 600;
    margin-top: 2px;
  }
  .fb-metric-delta { font-size: 10.5px; color: var(--live); margin-top: 2px; }
  .fb-md {
    width: 100%;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--fg);
  }
  .fb-md h2, .fb-md h3 { margin: 8px 0 4px; font-size: 13px; }
  .fb-md p { margin: 4px 0; }
  .fb-md ul { margin: 4px 0; padding-left: 18px; }
  .fb-md code {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11.5px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--btn-bg);
  }
  .fb-md pre {
    padding: 8px 10px;
    border-radius: 7px;
    background: var(--bar-bg);
    border: 1px solid var(--border);
    overflow-x: auto;
  }
  .fb-ql-actions {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 999px;
    background: var(--bar-bg);
    border: 1px solid var(--border);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
  }
  .fb-ql-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: var(--fg);
    border-radius: 999px;
    height: 28px;
    padding: 0 11px;
    font: 550 11.5px/1 var(--font);
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 120ms ease, opacity 120ms ease;
  }
  .fb-ql-btn:hover:not(:disabled) { background: var(--btn-bg); }
  .fb-ql-btn:disabled { opacity: 0.55; cursor: default; }
  .fb-ql-btn--primary {
    background: var(--fg);
    color: var(--bg);
    font-weight: 600;
    padding: 0 13px;
  }
  .fb-ql-btn--primary:hover:not(:disabled) { opacity: 0.9; background: var(--fg); }
`;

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
    flex: 0 0 36px;
    height: 36px;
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
    max-width: 240px;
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
  .win-pill.active { background: var(--btn-bg-hover); color: var(--fg); font-weight: 500; }
  .win-pill.pinned { border-color: var(--live); color: var(--fg); }
  .btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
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
  .btn-icon {
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 6px;
    border-color: transparent;
    background: transparent;
    color: var(--fg-muted);
    transition: background-color 120ms ease, color 120ms ease;
  }
  .btn-icon:hover { background: var(--btn-bg); color: var(--fg); }
  .btn-icon svg { width: 14px; height: 14px; display: block; stroke: currentColor; fill: none; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
  .btn-primary { background: var(--fg); color: var(--bg); border-color: transparent; }
  .btn-primary:hover { filter: brightness(0.92); background: var(--fg); }
  .btn-accent { background: var(--warn); color: #111827; border-color: transparent; font-weight: 600; }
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
  .stage.takeover { box-shadow: inset 0 0 0 2px var(--warn); cursor: default; }
  canvas#screen { width: 100%; height: 100%; object-fit: contain; display: none; }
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
  .handoff-reason { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  #ime-sink { position: absolute; left: -9999px; top: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
  ${sharedStudioCss}
</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div class="bar-left">
      <div id="stage-mode-seg" class="seg" style="display:none">
        <button id="btn-mode-studio" class="seg-btn active" type="button">Studio</button>
        <button id="btn-mode-desktop" class="seg-btn" type="button">Desktop</button>
      </div>
      <span class="status-chip"><span id="status-dot" class="dot"></span><span id="status-label">Idle</span></span>
      <span id="sub-label" class="sub-label" style="display:none"></span>
    </div>
    <div class="bar-right">
      <div id="window-pills" class="window-pills"></div>
      <button id="btn-takeover" class="btn" type="button" style="display:none">Take Over</button>
      <div class="files-anchor">
        <button id="btn-studio-files" class="btn btn-icon" type="button" style="display:none" title="Deliverable files" aria-label="Deliverable files"><svg viewBox="0 0 24 24"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg></button>
        <div id="studio-files-menu" class="files-menu"></div>
      </div>
      <button id="btn-open" class="btn btn-icon" type="button" style="display:none" title="Open in browser" aria-label="Open in browser"><svg viewBox="0 0 24 24"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg></button>
      <button id="btn-studio-close" class="btn btn-icon" type="button" style="display:none" title="Close Studio" aria-label="Close Studio"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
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
  <div id="studio-stage" class="studio-stage">
    <iframe id="studio-frame" class="studio-frame" sandbox="allow-scripts allow-forms allow-downloads" title="Hi0 Deliverable Studio"></iframe>
    <div id="studio-fallback" class="studio-fallback"></div>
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
<title>Hi0 Studio</title>
<style>
  :root {
    --bg: var(--color-background-primary, #111318);
    --bar-bg: var(--color-background-secondary, #161922);
    --fg: var(--color-text-primary, #f4f5f7);
    --fg-muted: var(--color-text-secondary, #9ca3af);
    --border: var(--color-border-primary, rgba(255, 255, 255, 0.1));
    --btn-bg: rgba(255, 255, 255, 0.08);
    --btn-bg-hover: rgba(255, 255, 255, 0.15);
    --live: #22c55e;
    --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif);
  }
  [data-hi0-theme="light"] {
    --bg: var(--color-background-primary, #ffffff);
    --bar-bg: var(--color-background-secondary, #f5f7fa);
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
    background: var(--bg);
    color: var(--fg);
    font-family: var(--font);
    font-size: 12px;
    -webkit-font-smoothing: antialiased;
  }
  .p-shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    background: var(--bg);
    overflow: hidden;
  }
  .bar {
    flex: 0 0 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: var(--bar-bg);
    border-bottom: 1px solid var(--border);
  }
  .bar-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
  .bar-right { display: flex; align-items: center; gap: 2px; min-width: 0; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--fg-muted); flex: 0 0 auto; }
  .dot-live { background: var(--live); box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.18); }
  .dot-offline { background: var(--fg-muted); opacity: 0.5; }
  .p-title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 340px; }
  .p-sub { color: var(--fg-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; }
  .btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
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
  .btn-icon {
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 6px;
    border-color: transparent;
    background: transparent;
    color: var(--fg-muted);
    transition: background-color 120ms ease, color 120ms ease;
  }
  .btn-icon:hover { background: var(--btn-bg); color: var(--fg); }
  .btn-icon svg { width: 14px; height: 14px; display: block; stroke: currentColor; fill: none; stroke-width: 1.75; stroke-linecap: round; stroke-linejoin: round; }
  .p-body { position: relative; width: 100%; display: flex; flex-direction: column; overflow: hidden; }
  ${sharedStudioCss}
  .p-body .studio-fallback {
    flex: 0 0 auto;
    overflow: visible;
    padding: 18px 18px 20px;
  }
  .p-shell.is-closed .bar { border-bottom-color: transparent; }
</style>
</head>
<body>
<div id="present-shell" class="p-shell">
  <div class="bar">
    <div class="bar-left">
      <span id="p-dot" class="dot"></span>
      <div id="p-title" class="p-title">Hi0 Studio</div>
      <span id="p-sub" class="p-sub" style="display:none"></span>
    </div>
    <div class="bar-right">
      <div class="files-anchor">
        <button id="p-btn-files" class="btn btn-icon" type="button" style="display:none" title="Deliverable files" aria-label="Deliverable files"><svg viewBox="0 0 24 24"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg></button>
        <div id="p-files-menu" class="files-menu"></div>
      </div>
      <button id="p-btn-reopen" class="btn btn-icon" type="button" style="display:none" title="Reopen Studio" aria-label="Reopen Studio"><svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg></button>
      <button id="p-btn-open" class="btn btn-icon" type="button" style="display:none" title="Open in browser" aria-label="Open in browser"><svg viewBox="0 0 24 24"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg></button>
      <button id="p-btn-close" class="btn btn-icon" type="button" style="display:none" title="Close Studio" aria-label="Close Studio"><svg viewBox="0 0 24 24"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg></button>
    </div>
  </div>
  <div id="p-body" class="p-body">
    <iframe id="p-frame" class="studio-frame" sandbox="allow-scripts allow-forms allow-downloads" title="Hi0 Deliverable Studio"></iframe>
    <div id="p-fallback" class="studio-fallback"></div>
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
