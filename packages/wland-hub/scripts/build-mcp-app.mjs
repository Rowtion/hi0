#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..');
const entryFile = join(pkgRoot, 'mcp-app-ui', 'live-desktop.ts');
const outHtmlFile = join(pkgRoot, 'dist', 'mcp-app-live.html');

const bundled = await build({
  entryPoints: [entryFile],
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

const jsCode = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Hi0 Computer</title>
<style>
  :root {
    --bg: var(--color-background-primary, #ffffff);
    --bg-elev: var(--color-background-secondary, #f5f5f7);
    --fg: var(--color-text-primary, #111318);
    --fg-muted: var(--color-text-secondary, #636978);
    --border: var(--color-border-primary, rgba(17, 19, 24, 0.12));
    --accent: #0a84ff;
    --warn: #d97706;
    --live: #16a34a;
    --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif);
  }
  [data-theme="dark"] {
    --bg: var(--color-background-primary, #111318);
    --bg-elev: var(--color-background-secondary, #1a1d24);
    --fg: var(--color-text-primary, #f4f5f7);
    --fg-muted: var(--color-text-secondary, #9ca3af);
    --border: var(--color-border-primary, rgba(255, 255, 255, 0.12));
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--font);
    font-size: 12px;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .shell {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 360px;
    background: var(--bg);
  }
  .bar {
    height: 38px;
    flex: 0 0 38px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 0 10px;
    background: var(--bg-elev);
    border-bottom: 1px solid var(--border);
  }
  .bar-left, .bar-right {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .status-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 600;
    white-space: nowrap;
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--fg-muted);
    flex: 0 0 auto;
  }
  .dot-live { background: var(--live); }
  .dot-takeover { background: var(--warn); box-shadow: 0 0 0 3px rgba(217, 119, 6, 0.22); }
  .dot-awaiting { background: var(--warn); animation: pulse 1.3s ease-in-out infinite; }
  .dot-paused { background: #64748b; }
  .dot-offline { background: var(--fg-muted); opacity: 0.55; }
  @keyframes pulse {
    0%, 100% { opacity: 1; transform: scale(1); }
    50% { opacity: 0.45; transform: scale(0.85); }
  }
  .sub-label {
    color: var(--fg-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 240px;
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
    background: var(--bg);
    color: var(--fg);
    font-weight: 500;
  }
  .btn {
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 24px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--fg);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn:hover { filter: brightness(0.96); }
  .btn-primary {
    background: var(--fg);
    color: var(--bg);
    border-color: transparent;
  }
  .btn-accent {
    background: var(--warn);
    color: #ffffff;
    border-color: transparent;
  }
  .stage {
    position: relative;
    flex: 1 1 auto;
    min-height: 320px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #0d1016;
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
    display: block;
  }
  .empty-state {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(255, 255, 255, 0.55);
    font-size: 13px;
    font-weight: 500;
    pointer-events: none;
  }
  .handoff-bar {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    display: none;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 10px;
    background: rgba(17, 19, 24, 0.88);
    color: #f8fafc;
    border: 1px solid rgba(255, 255, 255, 0.14);
    backdrop-filter: blur(10px);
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
      <button id="btn-handoff-takeover" class="btn btn-accent" type="button">Hand Back</button>
    </div>
    <input id="ime-sink" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" aria-hidden="true" />
  </div>
</div>
<script>${jsCode}</script>
</body>
</html>
`;

mkdirSync(dirname(outHtmlFile), { recursive: true });
writeFileSync(outHtmlFile, html, 'utf8');
console.log(`Built MCP App bundle: ${outHtmlFile} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);
