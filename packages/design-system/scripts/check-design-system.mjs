#!/usr/bin/env node
/**
 * Hi0 Design System Automated Quality Gate (`pnpm design:check`)
 *
 * Verifies:
 *   1. All foreground/background pairs in tokens.json meet WCAG AA (>= 4.5:1 for text, >= 3.0:1 for large/UI).
 *   2. Generated runtime targets (Console, GTK4, GTK3, Qt, Foot, WebApp SDK) exist and match tokens.json (zero drift).
 *   3. First-party icons in AppIcon.tsx follow borderless Switch 2 sculpted grammar (no Hi0IconPlate base plate).
 *   4. Built-in WebApps (draw_guess.html) load /sdk/hi0-app.css AFTER fallback tokens, and Foot configs remain Foot 1.21-safe.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(__dirname, '..');
const repoRoot = resolve(pkgRoot, '..', '..');
const tokens = JSON.parse(readFileSync(resolve(pkgRoot, 'tokens.json'), 'utf8'));

function parseHex(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const failures = [];
const warnings = [];

// 1. WCAG Contrast Verification across both themes
for (const mode of ['light', 'dark']) {
  const t = tokens.themes[mode];
  const checks = [
    ['ink.primary on surface.canvas', t.ink.primary, t.surface.canvas, 4.5],
    ['ink.primary on surface.card', t.ink.primary, t.surface.card, 4.5],
    ['ink.primary on surface.sidebar', t.ink.primary, t.surface.sidebar, 4.5],
    ['ink.secondary on surface.canvas', t.ink.secondary, t.surface.canvas, 4.5],
    ['ink.secondary on surface.card', t.ink.secondary, t.surface.card, 4.5],
    ['ink.tertiary on surface.canvas', t.ink.tertiary, t.surface.canvas, 4.5],
    ['ink.tertiary on surface.sunken', t.ink.tertiary, t.surface.sunken, 4.5],
    ['accent.on on accent.base', t.accent.on, t.accent.base, 4.5],
    ['terminal.foreground on terminal.background', t.terminal.foreground, t.terminal.background, 7.0],
  ];

  for (const [label, fg, bg, min] of checks) {
    const ratio = contrastRatio(fg, bg);
    if (ratio < min) {
      failures.push(`[WCAG ${mode}] ${label} (${fg} on ${bg}) = ${ratio.toFixed(2)}:1 < ${min}:1`);
    }
  }
}

// 2. Verify all generated artifacts exist and match version header
const expectedOutputs = [
  'apps/space-console/src/styles/generated-tokens.css',
  'container/configs/gtk-4.0-light.css',
  'container/configs/gtk-4.0-dark.css',
  'container/configs/gtk-4.0.css',
  'container/configs/gtk-light.css',
  'container/configs/gtk-dark.css',
  'container/configs/gtk.css',
  'container/configs/qt-light.qss',
  'container/configs/qt-dark.qss',
  'container/configs/qt.qss',
  'container/configs/foot-light.ini',
  'container/configs/foot-dark.ini',
  'container/configs/foot.ini',
  'container/configs/hi0-app.css',
];

for (const rel of expectedOutputs) {
  const full = resolve(repoRoot, rel);
  if (!existsSync(full)) {
    failures.push(`[MISSING ARTIFACT] ${rel} (run pnpm design:build)`);
  } else {
    const text = readFileSync(full, 'utf8');
    if (!text.includes(`Hi0 Design System v${tokens.meta.version}`)) {
      failures.push(`[STALE ARTIFACT] ${rel} does not match tokens.json v${tokens.meta.version}`);
    }
  }
}

// 3. Verify AppIcon.tsx uses borderless Switch 2 minimalist icon grammar (no forced base plate)
const appIconPath = resolve(repoRoot, 'apps/space-console/src/AppIcon.tsx');
if (existsSync(appIconPath)) {
  const src = readFileSync(appIconPath, 'utf8');
  if (src.includes('Hi0IconPlate')) {
    failures.push('[ICONS] apps/space-console/src/AppIcon.tsx must not wrap system icons in Hi0IconPlate');
  }
}

// 4. Verify WebApp SDK exports [data-theme] overrides, --hi0-rim, and --hi0-radius-xl
const sdkCssPath = resolve(repoRoot, 'container/configs/hi0-app.css');
if (existsSync(sdkCssPath)) {
  const sdkCss = readFileSync(sdkCssPath, 'utf8');
  for (const needle of [':root[data-theme="dark"]', ':root[data-theme="light"]', '--hi0-rim:', '--hi0-radius-xl:']) {
    if (!sdkCss.includes(needle)) {
      failures.push(`[WEBAPP SDK] container/configs/hi0-app.css missing required token/selector: ${needle}`);
    }
  }
}

// 5. Verify draw_guess.html loads /sdk/hi0-app.css AFTER any fallback token <style> block
const drawGuessPath = resolve(repoRoot, 'container/draw_guess.html');
if (existsSync(drawGuessPath)) {
  const html = readFileSync(drawGuessPath, 'utf8');
  const sdkLinkIdx = html.indexOf('/sdk/hi0-app.css');
  if (sdkLinkIdx === -1) {
    failures.push('[WEBAPP] container/draw_guess.html must load /sdk/hi0-app.css');
  } else {
    const afterSdk = html.slice(sdkLinkIdx);
    const styleBlocksAfterSdk = [...afterSdk.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
    for (const match of styleBlocksAfterSdk) {
      if (/--hi0-canvas\s*:/.test(match[1])) {
        failures.push('[WEBAPP] container/draw_guess.html must not declare fallback --hi0-* tokens after /sdk/hi0-app.css');
        break;
      }
    }
  }
}

// 6. Verify Foot configs remain Debian Trixie Foot 1.21.0 compatible ([colors] only; no [colors2] crash)
for (const rel of ['container/configs/foot-light.ini', 'container/configs/foot-dark.ini', 'container/configs/foot.ini']) {
  const full = resolve(repoRoot, rel);
  if (existsSync(full)) {
    const ini = readFileSync(full, 'utf8');
    if (!/^\[colors\]$/m.test(ini)) {
      failures.push(`[FOOT] ${rel} missing required [colors] section`);
    }
    if (/^\[colors2\]$/m.test(ini) || /^initial-color-theme\s*=/m.test(ini)) {
      failures.push(`[FOOT] ${rel} contains unsupported Foot 1.23+ directive ([colors2] / initial-color-theme) that breaks Debian Trixie Foot 1.21.0`);
    }
  }
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`  ! ${w}`);
}

if (failures.length > 0) {
  console.error('Hi0 Design System check FAILED:');
  for (const f of failures) console.error(`  ✗ ${f}`);
  process.exit(1);
}

console.log(`✓ Hi0 Design System v${tokens.meta.version}: WCAG AA contrast + ${expectedOutputs.length} compiled targets verified.`);
