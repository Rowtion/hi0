/**
 * Hi0 Studio Kit — Universal Deliverable Studio Design Grammar & Control Catalog.
 *
 * Served locally by Hi0 Hub under `/api/mcp-app-proxy/frame/<token>/__hi0/studio.css`
 * and `/__hi0/studio.js` (zero external CDN, 100% offline-safe inside opaque-origin
 * MCP App iframes).
 *
 * Design DNA: continues Hi0's SpaceQuickLookOverlay aesthetics — matte monochrome stage,
 * subtle architectural grid, rounded floating frosted-glass capsules (`999px` pills),
 * hairline borders, tabular-nums readouts, and an unmistakable 3-zone spatial grammar:
 *   1. Stage (Left / Main)        — 100% creative freedom for the deliverable itself
 *   2. Inspector Rail (Right)     — 3–6 standardized controls (`segmented`, `slider`,
 *                                   `swatches`, `toggle`, `select`, `metrics`)
 *   3. Action Dock (Bottom-Right) — one unmistakable Primary CTA + concise 1-line status
 */

export const HI0_STUDIO_KIT_CSS = `/* Hi0 Studio Kit v1 — Quick Look Capsule Grammar */
:root {
  --hi0-bg: #0b0c10;
  --hi0-stage: #0e1015;
  --hi0-surface: rgba(20, 22, 28, 0.92);
  --hi0-surface-solid: #14161c;
  --hi0-capsule: rgba(22, 24, 31, 0.84);
  --hi0-capsule-hover: rgba(34, 38, 48, 0.94);
  --hi0-sunken: rgba(255, 255, 255, 0.05);
  --hi0-fg: #f4f5f7;
  --hi0-muted: #98a0ae;
  --hi0-faint: #676f7d;
  --hi0-border: rgba(255, 255, 255, 0.1);
  --hi0-border-subtle: rgba(255, 255, 255, 0.065);
  --hi0-grid: rgba(255, 255, 255, 0.035);
  --hi0-track: rgba(255, 255, 255, 0.2);
  --hi0-cta-bg: #f4f5f7;
  --hi0-cta-fg: #0d0f14;
  --hi0-accent: #3b9eff;
  --hi0-ok: #22c55e;
  --hi0-warn: #f59e0b;
  --hi0-err: #ef4444;
  --hi0-shadow-stage: 0 20px 54px rgba(0, 0, 0, 0.36), 0 2px 10px rgba(0, 0, 0, 0.18);
  --hi0-shadow-pill: 0 8px 26px rgba(0, 0, 0, 0.28), 0 1px 4px rgba(0, 0, 0, 0.14);
  --hi0-font: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif;
  --hi0-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  color-scheme: dark;
}

:root[data-theme="light"] {
  --hi0-bg: #f2f3f6;
  --hi0-stage: #eceef2;
  --hi0-surface: rgba(255, 255, 255, 0.94);
  --hi0-surface-solid: #ffffff;
  --hi0-capsule: rgba(255, 255, 255, 0.88);
  --hi0-capsule-hover: rgba(244, 245, 248, 0.98);
  --hi0-sunken: rgba(17, 19, 24, 0.055);
  --hi0-fg: #111318;
  --hi0-muted: #525866;
  --hi0-faint: #848b99;
  --hi0-border: rgba(17, 19, 24, 0.1);
  --hi0-border-subtle: rgba(17, 19, 24, 0.065);
  --hi0-grid: rgba(17, 19, 24, 0.04);
  --hi0-track: rgba(17, 19, 24, 0.16);
  --hi0-cta-bg: #111318;
  --hi0-cta-fg: #ffffff;
  --hi0-shadow-stage: 0 20px 54px rgba(17, 19, 24, 0.14), 0 2px 10px rgba(17, 19, 24, 0.06);
  --hi0-shadow-pill: 0 8px 24px rgba(17, 19, 24, 0.1), 0 1px 4px rgba(17, 19, 24, 0.05);
  color-scheme: light;
}

*, *::before, *::after { box-sizing: border-box; }

html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  height: 100%;
  background: var(--hi0-bg);
  color: var(--hi0-fg);
  font-family: var(--hi0-font);
  font-size: 13px;
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  overflow: hidden;
}

.hi0-studio {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(232px, 31%, 272px);
  width: 100%;
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  background: var(--hi0-bg);
  overflow: hidden;
}

/* ---------- 1. Left / Main Stage (canvas artboard OR full-bleed) ---------- */
.hi0-stage {
  position: relative;
  min-width: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 16px 20px 20px;
  gap: 12px;
  overflow: hidden;
  background:
    radial-gradient(ellipse 70% 55% at 50% 42%, color-mix(in srgb, var(--hi0-accent) 6%, transparent), transparent 72%),
    linear-gradient(var(--hi0-grid) 1px, transparent 1px),
    linear-gradient(90deg, var(--hi0-grid) 1px, transparent 1px),
    var(--hi0-stage);
  background-size: auto, 28px 28px, 28px 28px, auto;
}

.hi0-stage[data-stage-mode="bleed"] {
  padding: 0;
  gap: 0;
  background: var(--hi0-bg);
}

.hi0-stage-topbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 0;
  z-index: 12;
}

.hi0-stage[data-stage-mode="bleed"] .hi0-stage-topbar {
  position: absolute;
  top: 12px;
  left: 12px;
  right: 12px;
}

.hi0-stage-history {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--hi0-capsule);
  border: 1px solid var(--hi0-border);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--hi0-shadow-pill);
}

.hi0-stage-history button {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--hi0-fg);
  width: 26px;
  height: 24px;
  padding: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 120ms ease, opacity 120ms ease;
}

.hi0-stage-history button:hover:not(:disabled) { background: var(--hi0-sunken); }
.hi0-stage-history button:disabled { opacity: 0.28; cursor: default; }
.hi0-stage-history svg {
  width: 13px;
  height: 13px;
  display: block;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.hi0-stage-canvas {
  position: relative;
  flex: 1 1 0;
  width: 100%;
  min-width: 0;
  min-height: 0;
  container-type: size;
  display: flex;
  align-items: center;
  justify-content: center;
}

.hi0-stage[data-stage-mode="bleed"] .hi0-stage-canvas > * {
  width: 100%;
  height: 100%;
}

.hi0-stage-frame {
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid var(--hi0-border);
  box-shadow: var(--hi0-shadow-stage);
  background: var(--hi0-surface-solid);
  max-width: 100%;
  max-height: 100%;
}

/* Floating view-switcher capsule (sits cleanly in stage topbar, never covers artwork) */
.hi0-stage-views {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 999px;
  background: var(--hi0-capsule);
  border: 1px solid var(--hi0-border);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--hi0-shadow-pill);
}

.hi0-stage-views button {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--hi0-muted);
  font: 550 11.5px/1 var(--hi0-font);
  height: 24px;
  padding: 0 11px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 140ms ease, color 140ms ease;
}

.hi0-stage-views button:hover { color: var(--hi0-fg); }

.hi0-stage-views button[aria-pressed="true"] {
  background: var(--hi0-cta-bg);
  color: var(--hi0-cta-fg);
}

/* Bottom-center floating Quick Look caption pill */
.hi0-caption {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  z-index: 12;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  max-width: min(520px, calc(100% - 32px));
  padding: 6px 15px;
  border-radius: 999px;
  background: var(--hi0-capsule);
  border: 1px solid var(--hi0-border);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  box-shadow: var(--hi0-shadow-pill);
  pointer-events: none;
}

.hi0-caption-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--hi0-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.hi0-caption-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: var(--hi0-mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--hi0-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

.hi0-caption-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--hi0-accent);
  flex: none;
}

/* ---------- 2. Right Inspector Rail ---------- */
.hi0-rail {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--hi0-surface);
  border-left: 1px solid var(--hi0-border);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.hi0-rail-hdr {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 13px 16px 11px;
  border-bottom: 1px solid var(--hi0-border-subtle);
}

.hi0-rail-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.hi0-rail-glyph {
  width: 14px;
  height: 14px;
  border-radius: 3.5px;
  border: 1.3px solid var(--hi0-fg);
  position: relative;
  flex: none;
  opacity: 0.9;
}

.hi0-rail-glyph::after {
  content: "";
  position: absolute;
  left: 3.8px;
  top: 2.8px;
  width: 1.6px;
  height: 6.4px;
  border-radius: 1px;
  background: var(--hi0-fg);
}

.hi0-rail-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--hi0-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hi0-rail-badge {
  font-family: var(--hi0-mono);
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--hi0-muted);
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--hi0-sunken);
  border: 1px solid var(--hi0-border-subtle);
  flex: none;
}

.hi0-controls {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 14px 10px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.hi0-field {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.hi0-field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.hi0-label {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 550;
  color: var(--hi0-muted);
}

.hi0-readout {
  font-family: var(--hi0-mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--hi0-fg);
  font-weight: 500;
}

/* Primitive 1: Segmented capsule */
.hi0-seg {
  display: flex;
  padding: 2px;
  border-radius: 999px;
  background: var(--hi0-sunken);
  border: 1px solid var(--hi0-border-subtle);
  gap: 2px;
}

.hi0-seg button {
  flex: 1 1 0;
  min-width: 0;
  appearance: none;
  border: none;
  background: transparent;
  color: var(--hi0-muted);
  font: 550 11.5px/1 var(--hi0-font);
  height: 28px;
  padding: 0 8px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color 140ms ease, color 140ms ease;
}

.hi0-seg button:hover { color: var(--hi0-fg); }

.hi0-seg button[aria-pressed="true"] {
  background: var(--hi0-cta-bg);
  color: var(--hi0-cta-fg);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.22);
}

/* Primitive 2: Slider */
.hi0-range {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 2px;
  border-radius: 999px;
  background: var(--hi0-track);
  outline: none;
  margin: 7px 0 3px;
  cursor: pointer;
}

.hi0-range::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: var(--hi0-fg);
  border: 2px solid var(--hi0-surface-solid);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  transition: transform 110ms ease;
}

.hi0-range::-webkit-slider-thumb:hover { transform: scale(1.14); }
.hi0-range::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: var(--hi0-fg);
  border: 2px solid var(--hi0-surface-solid);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}

.hi0-range-bounds {
  display: flex;
  justify-content: space-between;
  font-family: var(--hi0-mono);
  font-size: 10px;
  color: var(--hi0-faint);
}

/* Primitive 3: Swatches */
.hi0-swatches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.hi0-swatch {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  padding: 0;
  border: 1px solid rgba(127, 127, 127, 0.45);
  background: var(--sw-color, var(--hi0-accent));
  cursor: pointer;
  transition: transform 110ms ease, outline-color 110ms ease;
}

.hi0-swatch:hover { transform: scale(1.1); }
.hi0-swatch[aria-pressed="true"] {
  outline: 2px solid var(--hi0-fg);
  outline-offset: 2px;
}

.hi0-color-pick {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.hi0-color-pick::-webkit-color-swatch-wrapper { padding: 0; }
.hi0-color-pick::-webkit-color-swatch {
  border-radius: 999px;
  border: 1px solid rgba(127, 127, 127, 0.45);
}

/* Primitive 4: Toggle switch */
.hi0-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid var(--hi0-border);
  background: var(--hi0-sunken);
  padding: 0;
  cursor: pointer;
  flex: none;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.hi0-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  background: var(--hi0-muted);
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), background-color 150ms ease;
}

.hi0-switch[aria-checked="true"] {
  background: var(--hi0-cta-bg);
  border-color: var(--hi0-cta-bg);
}

.hi0-switch[aria-checked="true"]::after {
  transform: translateX(16px);
  background: var(--hi0-cta-fg);
}

/* Primitive 5: Select */
.hi0-select {
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid var(--hi0-border);
  background: var(--hi0-sunken);
  color: var(--hi0-fg);
  font: 500 12px var(--hi0-font);
  outline: none;
  cursor: pointer;
}

.hi0-select:focus { border-color: var(--hi0-fg); }

/* Primitive 6: Metrics grid */
.hi0-metrics {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(76px, 1fr));
  gap: 6px;
}

.hi0-metric {
  padding: 8px 9px;
  border-radius: 10px;
  background: var(--hi0-sunken);
  border: 1px solid var(--hi0-border-subtle);
  min-width: 0;
}

.hi0-metric-k {
  font-family: var(--hi0-mono);
  font-size: 9.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--hi0-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hi0-metric-v {
  margin-top: 2px;
  font-family: var(--hi0-mono);
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--hi0-fg);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hi0-metric-d {
  margin-top: 1px;
  font-family: var(--hi0-mono);
  font-size: 10px;
  color: var(--hi0-ok);
}

/* ---------- 3. Sticky Action Dock ---------- */
.hi0-dock {
  flex: 0 0 auto;
  padding: 10px 14px 12px;
  border-top: 1px solid var(--hi0-border-subtle);
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.hi0-btn-primary {
  appearance: none;
  width: 100%;
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  border: none;
  background: var(--hi0-cta-bg);
  color: var(--hi0-cta-fg);
  font: 600 12.5px/1 var(--hi0-font);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: opacity 130ms ease, transform 110ms ease;
}

.hi0-btn-primary:hover:not(:disabled) { opacity: 0.9; }
.hi0-btn-primary:active:not(:disabled) { transform: scale(0.98); }
.hi0-btn-primary:disabled { opacity: 0.45; cursor: progress; }

.hi0-btn-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--hi0-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--hi0-accent) 28%, transparent);
}

.hi0-dock-secondary {
  display: flex;
  align-items: center;
  gap: 6px;
}

.hi0-btn-secondary {
  appearance: none;
  flex: 1 1 0;
  height: 29px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--hi0-border);
  background: var(--hi0-sunken);
  color: var(--hi0-fg);
  font: 550 11.5px/1 var(--hi0-font);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  transition: background-color 120ms ease;
}

.hi0-btn-secondary:hover:not(:disabled) { background: var(--hi0-capsule-hover); }
.hi0-btn-secondary:disabled { opacity: 0.45; cursor: default; }

.hi0-status {
  margin: 0;
  min-height: 16px;
  font-family: var(--hi0-mono);
  font-size: 10.5px;
  line-height: 1.4;
  color: var(--hi0-muted);
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.hi0-status[data-tone="ok"] { color: var(--hi0-ok); }
.hi0-status[data-tone="err"] { color: var(--hi0-err); }

/* Responsive stack for narrow inline cards */
@media (max-width: 600px) {
  .hi0-studio {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(250px, 1fr) auto;
  }
  .hi0-stage { padding: 14px 14px 16px; }
  .hi0-rail {
    border-left: 0;
    border-top: 1px solid var(--hi0-border);
    max-height: 46vh;
  }
  .hi0-controls { padding: 12px 14px 10px; gap: 12px; }
  .hi0-dock { padding: 10px 14px 12px; }
}
`;

export const HI0_STUDIO_KIT_JS = `/* Hi0 Studio Kit v1 — Declarative Shell & Control Catalog */
(function () {
  if (window.hi0 && window.hi0.kit && window.hi0.kit.__v === 1) return;

  function applyTheme(t) {
    document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
  }
  applyTheme(window.hi0 && window.hi0.theme ? window.hi0.theme : 'dark');
  if (window.hi0 && typeof window.hi0.onThemeChange === 'function') {
    window.hi0.onThemeChange(applyTheme);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function mount(rootOrSelector, spec) {
    var root = typeof rootOrSelector === 'string'
      ? document.querySelector(rootOrSelector)
      : (rootOrSelector || document.body);
    if (!root) throw new Error('hi0.kit.mount: mount root not found');
    spec = spec || {};

    var state = {};
    var controls = Array.isArray(spec.controls) ? spec.controls : [];
    for (var i = 0; i < controls.length; i++) {
      var c = controls[i];
      if (c && c.id && c.value !== undefined) state[c.id] = c.value;
    }
    if (spec.initialState && typeof spec.initialState === 'object') {
      Object.assign(state, spec.initialState);
    }

    root.innerHTML = '';
    if (root !== document.body && root.style) {
      root.style.width = '100%';
      root.style.height = '100%';
    }
    var studio = el('div', 'hi0-studio');

    // 1. Stage ('canvas' artboard for bounded deliverables vs 'bleed' for full-viewport 3D/charts/media)
    var stage = el('section', 'hi0-stage');
    stage.dataset.stageMode = spec.stageMode === 'bleed' ? 'bleed' : 'canvas';

    var stageViewButtons = {};
    var activeStageView = spec.stageView || (Array.isArray(spec.stageViews) && spec.stageViews[0] ? spec.stageViews[0].value : '');
    var isStandalone = Boolean(
      (window.hi0 && window.hi0.isStandalone) ||
      (function () { try { return window.parent === window; } catch (_) { return false; } })()
    );
    var hasStageViews = Array.isArray(spec.stageViews) && spec.stageViews.length > 0;
    var standaloneUndoBtn = null;
    var standaloneRedoBtn = null;
    if (hasStageViews || isStandalone) {
      var topbar = el('div', 'hi0-stage-topbar');
      if (hasStageViews) {
        var viewBar = el('div', 'hi0-stage-views');
        spec.stageViews.forEach(function (v) {
          var b = el('button', '', v.label || v.value);
          b.type = 'button';
          b.setAttribute('aria-pressed', v.value === activeStageView ? 'true' : 'false');
          b.addEventListener('click', function () {
            if (v.value === activeStageView) return;
            if (historyCommitTimer !== null) commitHistoryNow();
            setStageView(v.value, true, true);
          });
          stageViewButtons[v.value] = b;
          viewBar.appendChild(b);
        });
        topbar.appendChild(viewBar);
      }
      if (isStandalone) {
        var histBar = el('div', 'hi0-stage-history');
        standaloneUndoBtn = el('button', '');
        standaloneUndoBtn.type = 'button';
        standaloneUndoBtn.disabled = true;
        standaloneUndoBtn.title = 'Undo (⌘Z)';
        standaloneUndoBtn.setAttribute('aria-label', 'Undo');
        standaloneUndoBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/></svg>';
        standaloneUndoBtn.addEventListener('click', function () { undo(); });
        standaloneRedoBtn = el('button', '');
        standaloneRedoBtn.type = 'button';
        standaloneRedoBtn.disabled = true;
        standaloneRedoBtn.title = 'Redo (⇧⌘Z)';
        standaloneRedoBtn.setAttribute('aria-label', 'Redo');
        standaloneRedoBtn.innerHTML = '<svg viewBox="0 0 24 24"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13"/></svg>';
        standaloneRedoBtn.addEventListener('click', function () { redo(); });
        histBar.appendChild(standaloneUndoBtn);
        histBar.appendChild(standaloneRedoBtn);
        topbar.appendChild(histBar);
      }
      stage.appendChild(topbar);
    }

    var stageCanvas = el('div', 'hi0-stage-canvas');
    stage.appendChild(stageCanvas);

    var captionWrap = el('div', 'hi0-caption');
    var captionTitle = el('div', 'hi0-caption-title');
    var captionMeta = el('div', 'hi0-caption-meta');
    var captionDot = el('span', 'hi0-caption-dot');
    var captionMetaText = el('span');
    captionMeta.appendChild(captionDot);
    captionMeta.appendChild(captionMetaText);
    captionWrap.appendChild(captionTitle);
    captionWrap.appendChild(captionMeta);
    captionWrap.style.display = 'none';
    stage.appendChild(captionWrap);

    function setCaption(title, meta) {
      var hasAny = Boolean((title && String(title).trim()) || (meta && String(meta).trim()));
      captionWrap.style.display = hasAny ? 'inline-flex' : 'none';
      captionTitle.textContent = title || '';
      captionTitle.style.display = title ? 'block' : 'none';
      captionMetaText.textContent = meta || '';
      captionMeta.style.display = meta ? 'inline-flex' : 'none';
    }
    if (spec.caption) {
      setCaption(spec.caption.title, spec.caption.meta);
    }

    // 2. Inspector Rail
    var rail = el('aside', 'hi0-rail');
    if (spec.title || spec.badge) {
      var hdr = el('div', 'hi0-rail-hdr');
      var brand = el('div', 'hi0-rail-brand');
      brand.appendChild(el('span', 'hi0-rail-glyph'));
      brand.appendChild(el('span', 'hi0-rail-title', spec.title || 'Hi0 Studio'));
      hdr.appendChild(brand);
      if (spec.badge) hdr.appendChild(el('span', 'hi0-rail-badge', spec.badge));
      rail.appendChild(hdr);
    }

    var ctrlWrap = el('div', 'hi0-controls');
    var syncFns = {};
    var metricsWrap = null;

    // Built-in Undo/Redo history stack (tracks state + stageView with slider drag coalescing)
    var MAX_HISTORY = 50;
    var undoStack = [];
    var redoStack = [];
    var historyCommitTimer = null;

    function cloneSnapshot() {
      return { state: Object.assign({}, state), stageView: activeStageView };
    }
    function snapshotsEqual(a, b) {
      if (!a || !b || a.stageView !== b.stageView) return false;
      var ak = Object.keys(a.state);
      var bk = Object.keys(b.state);
      if (ak.length !== bk.length) return false;
      for (var j = 0; j < ak.length; j++) {
        if (a.state[ak[j]] !== b.state[ak[j]]) return false;
      }
      return true;
    }
    var committedSnapshot = cloneSnapshot();

    function syncHistoryUI() {
      var canUndo = undoStack.length > 0;
      var canRedo = redoStack.length > 0;
      if (standaloneUndoBtn) standaloneUndoBtn.disabled = !canUndo;
      if (standaloneRedoBtn) standaloneRedoBtn.disabled = !canRedo;
      if (window.hi0 && typeof window.hi0.setHistoryState === 'function') {
        window.hi0.setHistoryState({ supported: true, canUndo: canUndo, canRedo: canRedo });
      }
    }

    function commitHistoryNow() {
      if (historyCommitTimer !== null) {
        clearTimeout(historyCommitTimer);
        historyCommitTimer = null;
      }
      var cur = cloneSnapshot();
      if (snapshotsEqual(cur, committedSnapshot)) return;
      undoStack.push(committedSnapshot);
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
      committedSnapshot = cur;
      syncHistoryUI();
    }

    function scheduleHistoryCommit() {
      if (historyCommitTimer !== null) clearTimeout(historyCommitTimer);
      historyCommitTimer = setTimeout(commitHistoryNow, 320);
    }

    function applySnapshot(snap) {
      if (!snap) return;
      Object.keys(snap.state).forEach(function (k) {
        state[k] = snap.state[k];
        if (syncFns[k]) syncFns[k](snap.state[k]);
      });
      var viewChanged = snap.stageView !== activeStageView;
      if (viewChanged) {
        setStageView(snap.stageView, true, false);
      }
      emitChange(null);
    }

    function undo() {
      commitHistoryNow();
      if (undoStack.length === 0) return false;
      var prev = undoStack.pop();
      redoStack.push(committedSnapshot);
      committedSnapshot = prev;
      applySnapshot(prev);
      syncHistoryUI();
      return true;
    }

    function redo() {
      commitHistoryNow();
      if (redoStack.length === 0) return false;
      var next = redoStack.pop();
      undoStack.push(committedSnapshot);
      committedSnapshot = next;
      applySnapshot(next);
      syncHistoryUI();
      return true;
    }

    function emitChange(changedKey) {
      if (typeof spec.onChange === 'function') {
        spec.onChange(Object.assign({}, state), changedKey, api);
      }
    }

    function renderMetrics(items) {
      if (!metricsWrap) return;
      metricsWrap.innerHTML = '';
      (items || []).slice(0, 6).forEach(function (m) {
        var tile = el('div', 'hi0-metric');
        tile.appendChild(el('div', 'hi0-metric-k', m.label || ''));
        tile.appendChild(el('div', 'hi0-metric-v', m.value != null ? String(m.value) : '—'));
        if (m.delta) tile.appendChild(el('div', 'hi0-metric-d', m.delta));
        metricsWrap.appendChild(tile);
      });
    }

    controls.forEach(function (c) {
      if (!c || !c.type) return;

      if (c.type === 'metrics') {
        metricsWrap = el('div', 'hi0-metrics');
        renderMetrics(c.items || []);
        ctrlWrap.appendChild(metricsWrap);
        return;
      }

      var field = el('div', 'hi0-field');

      if (c.type === 'segmented') {
        if (c.label) {
          var lbl = el('div', 'hi0-label', c.label);
          field.appendChild(lbl);
        }
        var seg = el('div', 'hi0-seg');
        var btns = [];
        (c.options || []).forEach(function (opt) {
          var val = typeof opt === 'object' ? opt.value : opt;
          var label = typeof opt === 'object' ? (opt.label || opt.value) : String(opt);
          var b = el('button', '', label);
          b.type = 'button';
          b.dataset.value = String(val);
          b.addEventListener('click', function () {
            if (state[c.id] === val) return;
            if (historyCommitTimer !== null) commitHistoryNow();
            state[c.id] = val;
            syncFns[c.id] && syncFns[c.id](val);
            commitHistoryNow();
            emitChange(c.id);
          });
          btns.push({ val: val, btn: b });
          seg.appendChild(b);
        });
        syncFns[c.id] = function (v) {
          btns.forEach(function (item) {
            item.btn.setAttribute('aria-pressed', item.val === v ? 'true' : 'false');
          });
        };
        syncFns[c.id](state[c.id]);
        field.appendChild(seg);
      } else if (c.type === 'slider') {
        var sLbl = el('label', 'hi0-label');
        sLbl.appendChild(el('span', '', c.label || c.id));
        var readout = el('span', 'hi0-readout');
        sLbl.appendChild(readout);
        var input = document.createElement('input');
        input.type = 'range';
        input.className = 'hi0-range';
        input.min = c.min != null ? String(c.min) : '0';
        input.max = c.max != null ? String(c.max) : '100';
        input.step = c.step != null ? String(c.step) : '1';
        var fmt = function (v) {
          if (typeof c.format === 'function') return String(c.format(v));
          return c.unit ? String(v) + ' ' + c.unit : String(v);
        };
        syncFns[c.id] = function (v) {
          input.value = String(v != null ? v : input.min);
          readout.textContent = fmt(Number(input.value));
        };
        input.addEventListener('input', function () {
          var v = Number(input.value);
          state[c.id] = v;
          readout.textContent = fmt(v);
          scheduleHistoryCommit();
          emitChange(c.id);
        });
        input.addEventListener('change', function () {
          commitHistoryNow();
        });
        syncFns[c.id](state[c.id]);
        field.appendChild(sLbl);
        field.appendChild(input);
        if (c.minLabel || c.maxLabel) {
          var bounds = el('div', 'hi0-range-bounds');
          bounds.appendChild(el('span', '', c.minLabel || ''));
          bounds.appendChild(el('span', '', c.maxLabel || ''));
          field.appendChild(bounds);
        }
      } else if (c.type === 'swatches') {
        var swLbl = el('div', 'hi0-label');
        swLbl.appendChild(el('span', '', c.label || c.id));
        var swReadout = el('span', 'hi0-readout');
        swLbl.appendChild(swReadout);
        var swWrap = el('div', 'hi0-swatches');
        var swBtns = [];
        (c.options || []).forEach(function (opt) {
          var color = typeof opt === 'object' ? opt.value : opt;
          var label = typeof opt === 'object' ? (opt.label || color) : color;
          var b = el('button', 'hi0-swatch');
          b.type = 'button';
          b.title = label;
          b.setAttribute('aria-label', label);
          b.style.setProperty('--sw-color', color);
          b.addEventListener('click', function () {
            if (String(state[c.id] || '').toLowerCase() === String(color).toLowerCase()) return;
            if (historyCommitTimer !== null) commitHistoryNow();
            state[c.id] = color;
            syncFns[c.id] && syncFns[c.id](color);
            commitHistoryNow();
            emitChange(c.id);
          });
          swBtns.push({ color: String(color).toLowerCase(), btn: b });
          swWrap.appendChild(b);
        });
        var picker = null;
        if (c.allowCustom !== false) {
          picker = document.createElement('input');
          picker.type = 'color';
          picker.className = 'hi0-color-pick';
          picker.setAttribute('aria-label', (c.label || c.id) + ' custom');
          picker.addEventListener('input', function () {
            var val = picker.value.toUpperCase();
            state[c.id] = val;
            syncFns[c.id] && syncFns[c.id](val);
            scheduleHistoryCommit();
            emitChange(c.id);
          });
          picker.addEventListener('change', function () {
            commitHistoryNow();
          });
          swWrap.appendChild(picker);
        }
        syncFns[c.id] = function (v) {
          var norm = String(v || '').toLowerCase();
          swReadout.textContent = String(v || '').toUpperCase();
          if (c.accent !== false && /^#[0-9a-f]{6}$/i.test(norm)) {
            document.documentElement.style.setProperty('--hi0-accent', norm);
          }
          swBtns.forEach(function (item) {
            item.btn.setAttribute('aria-pressed', item.color === norm ? 'true' : 'false');
          });
          if (picker && /^#[0-9a-f]{6}$/i.test(norm)) picker.value = norm;
        };
        syncFns[c.id](state[c.id]);
        field.appendChild(swLbl);
        field.appendChild(swWrap);
      } else if (c.type === 'toggle') {
        var row = el('div', 'hi0-field-row');
        row.appendChild(el('span', 'hi0-label', c.label || c.id));
        var sw = el('button', 'hi0-switch');
        sw.type = 'button';
        sw.setAttribute('role', 'switch');
        syncFns[c.id] = function (v) {
          sw.setAttribute('aria-checked', v ? 'true' : 'false');
        };
        sw.addEventListener('click', function () {
          if (historyCommitTimer !== null) commitHistoryNow();
          state[c.id] = !state[c.id];
          syncFns[c.id](state[c.id]);
          commitHistoryNow();
          emitChange(c.id);
        });
        syncFns[c.id](Boolean(state[c.id]));
        row.appendChild(sw);
        field.appendChild(row);
      } else if (c.type === 'select') {
        if (c.label) field.appendChild(el('label', 'hi0-label', c.label));
        var sel = document.createElement('select');
        sel.className = 'hi0-select';
        (c.options || []).forEach(function (opt) {
          var val = typeof opt === 'object' ? opt.value : opt;
          var label = typeof opt === 'object' ? (opt.label || opt.value) : String(opt);
          var o = document.createElement('option');
          o.value = String(val);
          o.textContent = label;
          sel.appendChild(o);
        });
        syncFns[c.id] = function (v) {
          if (v != null) sel.value = String(v);
        };
        sel.addEventListener('change', function () {
          if (historyCommitTimer !== null) commitHistoryNow();
          state[c.id] = sel.value;
          commitHistoryNow();
          emitChange(c.id);
        });
        syncFns[c.id](state[c.id]);
        field.appendChild(sel);
      }

      ctrlWrap.appendChild(field);
    });

    rail.appendChild(ctrlWrap);

    // 3. Sticky Action Dock
    var dock = el('div', 'hi0-dock');
    var actionBtns = {};
    var actions = Array.isArray(spec.actions) ? spec.actions : [];
    var primary = actions.find(function (a) { return a && a.primary; }) || actions[0];
    var secondaries = actions.filter(function (a) { return a && a !== primary; });

    function bindAction(btn, act) {
      actionBtns[act.id] = btn;
      btn.addEventListener('click', function () {
        if (typeof spec.onAction === 'function') {
          spec.onAction(act.id, Object.assign({}, state), api);
        }
      });
    }

    if (primary) {
      var pBtn = el('button', 'hi0-btn-primary');
      pBtn.type = 'button';
      pBtn.appendChild(el('span', 'hi0-btn-dot'));
      pBtn.appendChild(el('span', '', primary.label || primary.id));
      bindAction(pBtn, primary);
      dock.appendChild(pBtn);
    }

    if (secondaries.length > 0) {
      var sRow = el('div', 'hi0-dock-secondary');
      secondaries.slice(0, 3).forEach(function (act) {
        var sBtn = el('button', 'hi0-btn-secondary', act.label || act.id);
        sBtn.type = 'button';
        bindAction(sBtn, act);
        sRow.appendChild(sBtn);
      });
      dock.appendChild(sRow);
    }

    var statusEl = el('p', 'hi0-status', spec.status || '');
    dock.appendChild(statusEl);
    rail.appendChild(dock);

    studio.appendChild(stage);
    studio.appendChild(rail);
    root.appendChild(studio);

    function setStageView(val, notify, recordHistory) {
      activeStageView = val;
      Object.keys(stageViewButtons).forEach(function (k) {
        stageViewButtons[k].setAttribute('aria-pressed', k === val ? 'true' : 'false');
      });
      if (recordHistory) commitHistoryNow();
      if (notify && typeof spec.onStageView === 'function') {
        spec.onStageView(val, Object.assign({}, state), api);
      }
    }

    var api = {
      stageEl: stageCanvas,
      studioEl: studio,
      getState: function () { return Object.assign({}, state); },
      setState: function (patch, notify) {
        if (!patch || typeof patch !== 'object') return;
        Object.keys(patch).forEach(function (k) {
          state[k] = patch[k];
          if (syncFns[k]) syncFns[k](patch[k]);
        });
        commitHistoryNow();
        if (notify) emitChange(null);
      },
      undo: undo,
      redo: redo,
      canUndo: function () { return undoStack.length > 0; },
      canRedo: function () { return redoStack.length > 0; },
      pushHistory: commitHistoryNow,
      getStageView: function () { return activeStageView; },
      setStageView: function (val) { setStageView(val, false, false); },
      setCaption: setCaption,
      setMetrics: renderMetrics,
      setStatus: function (text, tone) {
        statusEl.textContent = text || '';
        if (tone) statusEl.dataset.tone = tone;
        else delete statusEl.dataset.tone;
      },
      setBusy: function (actionId, busy) {
        var b = actionBtns[actionId];
        if (b) b.disabled = Boolean(busy);
      },
    };

    if (window.hi0 && typeof window.hi0.onCommand === 'function') {
      window.hi0.onCommand(function (cmd) {
        if (cmd === 'undo') undo();
        else if (cmd === 'redo') redo();
      });
    }
    window.addEventListener('keydown', function (e) {
      var tag = e.target && e.target.tagName ? String(e.target.tagName).toUpperCase() : '';
      if (tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'color')) return;
      var mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      var key = String(e.key || '').toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undo()) e.preventDefault();
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey && e.ctrlKey)) {
        if (redo()) e.preventDefault();
      }
    });
    syncHistoryUI();

    return api;
  }

  window.hi0 = window.hi0 || {};
  window.hi0.kit = { __v: 1, mount: mount };
})();
`;
