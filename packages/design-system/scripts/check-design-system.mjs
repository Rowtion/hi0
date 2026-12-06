#!/usr/bin/env node
/**
 * Hi0 Design System Automated Quality Gate (`pnpm design:check`)
 *
 * Verifies:
 *   1. All foreground/background pairs in tokens.json meet WCAG AA (>= 4.5:1 for text, >= 3.0:1 for large/UI).
 *   2. Generated runtime targets (Console, GTK4, GTK3, Qt, Foot, WebApp SDK) exist and match tokens.json (zero drift).
 *   3. First-party icons in AppIcon.tsx follow borderless Switch 2 sculpted grammar (no Hi0IconPlate base plate).
 *   4. Built-in Canvas (canvas.html) loads /sdk/hi0-app.css AFTER fallback tokens, and Foot configs remain Foot 1.21-safe.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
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

// 4. Verify WebApp SDK & Console generated tokens match tokens.json control heights and required selectors
const consoleTokensPath = resolve(repoRoot, 'apps/space-console/src/styles/generated-tokens.css');
if (existsSync(consoleTokensPath)) {
  const consoleCss = readFileSync(consoleTokensPath, 'utf8');
  for (const [k, v] of Object.entries(tokens.control?.height || {})) {
    const decl = `--control-height-${k}: ${v};`;
    if (!consoleCss.includes(decl)) {
      failures.push(`[TOKENS DRIFT] apps/space-console/src/styles/generated-tokens.css missing "${decl}" (run pnpm design:build)`);
    }
  }
}

const sdkCssPath = resolve(repoRoot, 'container/configs/hi0-app.css');
if (existsSync(sdkCssPath)) {
  const sdkCss = readFileSync(sdkCssPath, 'utf8');
  for (const needle of [
    ':root[data-theme="dark"]',
    ':root[data-theme="light"]',
    '--hi0-rim:',
    '--hi0-radius-xl:',
    `--hi0-control-h-sm: ${tokens.control?.height?.sm || '28px'};`,
    `--hi0-control-h-md: ${tokens.control?.height?.md || '32px'};`,
    `--hi0-control-h-lg: ${tokens.control?.height?.lg || '36px'};`,
    '.hi0-btn',
    '.hi0-badge',
    '.hi0-alert',
  ]) {
    if (!sdkCss.includes(needle)) {
      failures.push(`[WEBAPP SDK] container/configs/hi0-app.css missing required token/selector: ${needle}`);
    }
  }
}

// 5. Verify built-in Canvas loads /sdk/hi0-app.css AFTER any fallback token <style> block
for (const rel of ['container/canvas.html', 'container/draw_guess.html']) {
  const builtinHtmlPath = resolve(repoRoot, rel);
  if (!existsSync(builtinHtmlPath)) continue;
  const html = readFileSync(builtinHtmlPath, 'utf8');
  const sdkLinkIdx = html.indexOf('/sdk/hi0-app.css');
  if (sdkLinkIdx === -1) {
    failures.push(`[WEBAPP] ${rel} must load /sdk/hi0-app.css`);
  } else {
    const afterSdk = html.slice(sdkLinkIdx);
    const styleBlocksAfterSdk = [...afterSdk.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)];
    for (const match of styleBlocksAfterSdk) {
      if (/--hi0-canvas\s*:/.test(match[1])) {
        failures.push(`[WEBAPP] ${rel} must not declare fallback --hi0-* tokens after /sdk/hi0-app.css`);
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

// 7. Verify Hi0 Official UI Primitives entry boundary, zero business coupling, no Sparkles cliché, and HIG 2.0 CSS hygiene
function walkFiles(dir, exts, out = []) {
  if (!existsSync(dir)) return out;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === 'dist' || ent.name === '.git') continue;
    const full = resolve(dir, ent.name);
    if (ent.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => ent.name.endsWith(ext))) out.push(full);
  }
  return out;
}

const consoleSrcRoot = resolve(repoRoot, 'apps/space-console/src');
const uiEntryPath = resolve(consoleSrcRoot, 'ui/index.tsx');
const requiredOfficialExports = [
  'Button',
  'Badge',
  'Alert',
  'Input',
  'Textarea',
  'PasswordField',
  'Select',
  'Switch',
  'SegmentedControl',
  'Tooltip',
  'Dialog',
  'DialogContent',
  'EmptyState',
  'motionTokens',
];

if (!existsSync(uiEntryPath)) {
  failures.push('[UI ENTRY] apps/space-console/src/ui/index.tsx is missing');
} else {
  const entrySrc = readFileSync(uiEntryPath, 'utf8');
  for (const sym of requiredOfficialExports) {
    const exportRe = new RegExp(`export\\s+(?:(?:function|const)\\s+|\\{[^}]*)\\b${sym}\\b`);
    if (!exportRe.test(entrySrc)) {
      failures.push(`[UI ENTRY] apps/space-console/src/ui/index.tsx missing official export: ${sym}`);
    }
  }
}

if (!existsSync(resolve(consoleSrcRoot, 'vendor/arc/LICENSE'))) {
  failures.push('[LICENSE] apps/space-console/src/vendor/arc/LICENSE must be preserved for THIRD_PARTY_NOTICES.md');
}

const consoleTsFiles = walkFiles(consoleSrcRoot, ['.ts', '.tsx']);
const internalImportRe = /(?:import|export)[\s\S]*?from\s+['"]([^'"]*(?:components\/arc|vendor\/arc)[^'"]*)['"]/g;
const businessCouplingRe = /from\s+['"][^'"]*(?:\/chat\/|\/space\/|\/native-apps\/|\/onboarding\/|\/i18n\b|\/App\b)[^'"]*['"]/;

for (const full of consoleTsFiles) {
  const relPath = relative(repoRoot, full).replace(/\\/g, '/');
  const src = readFileSync(full, 'utf8');
  const isUiInternal =
    relPath.startsWith('apps/space-console/src/ui/') ||
    relPath.startsWith('apps/space-console/src/components/arc/') ||
    relPath.startsWith('apps/space-console/src/vendor/arc/');

  if (!isUiInternal) {
    for (const match of src.matchAll(internalImportRe)) {
      failures.push(
        `[UI BOUNDARY] ${relPath} imports internal primitive path "${match[1]}". Import from "src/ui" instead.`,
      );
    }
  } else if (
    relPath.startsWith('apps/space-console/src/components/arc/') ||
    relPath.startsWith('apps/space-console/src/vendor/arc/')
  ) {
    if (businessCouplingRe.test(src)) {
      failures.push(`[UI ISOLATION] ${relPath} must not depend on product business modules`);
    }
  }

  if (/import\s*\{[^}]*\bSparkles\b|<Sparkles\b/.test(src)) {
    failures.push(`[ICON POLICY] ${relPath} uses banned AI cliché icon "Sparkles"`);
  }
}

const primitiveCssFiles = [
  ...walkFiles(resolve(consoleSrcRoot, 'components/arc'), ['.css']),
  ...walkFiles(resolve(consoleSrcRoot, 'vendor/arc'), ['.css']),
];
for (const full of primitiveCssFiles) {
  const relPath = relative(repoRoot, full).replace(/\\/g, '/');
  const css = readFileSync(full, 'utf8');
  if (/background(?:-color)?\s*:\s*var\(--foreground\)/.test(css)) {
    failures.push(`[HIG 2.0 CSS] ${relPath} uses legacy inverted background: var(--foreground)`);
  }
  if (/--control-height-(?:sm|md|lg)\s*:\s*(?:2\.25rem|2\.75rem|3\.125rem|44px|50px)/.test(css)) {
    failures.push(`[HIG 2.0 CSS] ${relPath} declares legacy web touch control height`);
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

console.log(
  `✓ Hi0 Design System v${tokens.meta.version}: WCAG AA contrast + ${expectedOutputs.length} compiled targets + 12 official UI primitives boundary verified.`,
);
