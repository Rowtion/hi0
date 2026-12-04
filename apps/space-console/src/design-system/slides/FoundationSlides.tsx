import { useState } from 'react';
import tokens from '../../../../../packages/design-system/tokens.json';
import { contrastRatio, hexToRgbString, SlideFrame } from './SlideFrame';

export type ThemeMode = 'light' | 'dark';

export function Slide08FoundationsDivider() {
  return (
    <SlideFrame page="08" section="SECTION 02" tagline="FOUNDATIONS" variant="divider">
      <div className="bb-divider">
        <span className="bb-divider-index">02</span>
        <h2 className="bb-divider-title">
          <span className="bb-ink">Foundations</span>{' '}
          <span className="bb-muted">&amp; Tokens</span>
        </h2>
        <p className="bb-divider-list">
          09 CLOUD × ABYSS SURFACES &nbsp;/&nbsp; 10 DIGITAL COLORS &nbsp;/&nbsp; 11 TYPOGRAPHY &amp; GEOMETRY
        </p>
      </div>
    </SlideFrame>
  );
}

export function Slide09SurfaceSystem() {
  const planes: Array<{ mode: ThemeMode; code: string; name: string; subtitle: string }> = [
    { mode: 'light', code: 'A', name: 'CLOUD', subtitle: 'LIGHT PAPER · DEFAULT' },
    { mode: 'dark', code: 'B', name: 'ABYSS', subtitle: 'DEEP OBSIDIAN · NIGHT' },
  ];

  return (
    <SlideFrame page="09" section="FOUNDATIONS" tagline="DUAL-THEME SURFACES">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Cloud</span> <span className="bb-muted">× Abyss Surfaces</span>
        </h2>
      </div>

      <div className="bb-surface-split">
        {planes.map(({ mode, code, name, subtitle }) => {
          const t = tokens.themes[mode];
          const primaryRatio = contrastRatio(t.ink.primary, t.surface.canvas).toFixed(1);
          const secondaryRatio = contrastRatio(t.ink.secondary, t.surface.card).toFixed(1);
          const accentRatio = contrastRatio(t.accent.on, t.accent.base).toFixed(1);

          return (
            <div
              key={mode}
              className={`bb-surface-plane bb-surface-plane--${mode}`}
              style={{
                background: t.surface.canvas,
                color: t.ink.primary,
                borderColor: t.border.strong,
              }}
            >
              <div className="bb-surface-plane__head" style={{ borderColor: t.border.default }}>
                <span>
                  {code} / {name}
                </span>
                <span style={{ color: t.ink.tertiary }}>{subtitle}</span>
              </div>

              <div className="bb-surface-stack">
                <div
                  className="bb-layer"
                  style={{ background: t.surface.chrome, borderColor: t.border.default }}
                >
                  <div className="bb-layer-meta">
                    <span>CHROME</span>
                    <span>{t.surface.chrome}</span>
                  </div>
                  <div
                    className="bb-layer"
                    style={{ background: t.surface.sidebar, borderColor: t.border.default }}
                  >
                    <div className="bb-layer-meta">
                      <span>SIDEBAR</span>
                      <span>{t.surface.sidebar}</span>
                    </div>
                    <div
                      className="bb-layer"
                      style={{ background: t.surface.card, borderColor: t.border.strong }}
                    >
                      <div className="bb-layer-meta">
                        <span>CARD</span>
                        <span>{t.surface.card}</span>
                      </div>
                      <div className="bb-layer-controls">
                        <span
                          className="bb-layer-chip"
                          style={{
                            background: t.surface.control,
                            borderColor: t.border.strong,
                            color: t.ink.primary,
                          }}
                        >
                          CONTROL · {t.surface.control}
                        </span>
                        <span
                          className="bb-layer-chip"
                          style={{
                            background: t.accent.base,
                            borderColor: t.accent.base,
                            color: t.accent.on,
                          }}
                        >
                          ACCENT · {t.accent.base}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bb-surface-plane__foot" style={{ borderColor: t.border.default, color: t.ink.secondary }}>
                <span>CANVAS {t.surface.canvas}</span>
                <span>INK {primaryRatio}:1 · SUB {secondaryRatio}:1 · ACC {accentRatio}:1</span>
              </div>
            </div>
          );
        })}
      </div>
    </SlideFrame>
  );
}

interface ColorEntry {
  name: string;
  token: string;
  value: string;
}

function resolveTextOnSwatch(color: string, fallbackLight: string, fallbackDark: string): string {
  if (!color.startsWith('#') || color.length !== 7) return fallbackDark;
  const onDark = contrastRatio('#FFFFFF', color);
  const onLight = contrastRatio('#0F1A26', color);
  return onDark >= onLight ? fallbackLight : fallbackDark;
}

export function Slide10DigitalColors({ theme }: { theme: ThemeMode }) {
  const [copied, setCopied] = useState<string | null>(null);
  const t = tokens.themes[theme];

  const rows: Array<{ code: string; label: string; items: ColorEntry[] }> = [
    {
      code: 'A',
      label: 'INK',
      items: [
        { name: 'Strong', token: '--ink-strong', value: t.ink.strong },
        { name: 'Primary', token: '--ink-primary', value: t.ink.primary },
        { name: 'Secondary', token: '--ink-secondary', value: t.ink.secondary },
        { name: 'Tertiary', token: '--ink-tertiary', value: t.ink.tertiary },
      ],
    },
    {
      code: 'B',
      label: 'SURFACE',
      items: [
        { name: 'Canvas', token: '--surface-canvas', value: t.surface.canvas },
        { name: 'Chrome', token: '--surface-chrome', value: t.surface.chrome },
        { name: 'Sunken', token: '--surface-sunken', value: t.surface.sunken },
        { name: 'Card', token: '--surface-card', value: t.surface.card },
      ],
    },
    {
      code: 'C',
      label: 'ACCENT',
      items: [
        { name: 'Accent Base', token: '--hi0-accent', value: t.accent.base },
        { name: 'Accent Hover', token: '--hi0-accent-hover', value: t.accent.hover },
        { name: 'Accent Soft', token: '--hi0-accent-soft', value: t.accent.soft },
      ],
    },
    {
      code: 'D',
      label: 'SIGNAL',
      items: [
        { name: 'Success', token: '--signal-success', value: t.signal.success },
        { name: 'Warning', token: '--signal-warning', value: t.signal.warning },
        { name: 'Danger', token: '--signal-danger', value: t.signal.danger },
        { name: 'Calm', token: '--signal-calm', value: t.signal.calm },
      ],
    },
  ];

  const copyColor = (entry: ColorEntry) => {
    void navigator.clipboard?.writeText(entry.value).catch(() => {});
    setCopied(entry.token);
    window.setTimeout(() => {
      setCopied((prev) => (prev === entry.token ? null : prev));
    }, 1100);
  };

  return (
    <SlideFrame
      page="10"
      section="FOUNDATIONS"
      tagline={`DIGITAL COLORS · ${theme === 'light' ? 'CLOUD LIGHT' : 'ABYSS DARK'} · CLICK TO COPY`}
    >
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Digital</span>{' '}
          <span className="bb-muted">Colors ({theme === 'light' ? 'Cloud' : 'Abyss'})</span>
        </h2>
      </div>

      <div className="bb-color-rows">
        {rows.map((row) => (
          <div key={row.code} className="bb-color-row">
            <div className="bb-color-row__label">
              <span>{row.code} / {row.label}</span>
            </div>
            <div
              className="bb-color-row__swatches"
              style={{ gridTemplateColumns: `repeat(${row.items.length}, minmax(0, 1fr))` }}
            >
              {row.items.map((item) => {
                const isHex = item.value.startsWith('#');
                const fg = isHex
                  ? resolveTextOnSwatch(item.value, '#FFFFFF', '#0B121B')
                  : theme === 'dark'
                    ? '#F2F5F9'
                    : '#0B121B';
                const isCopied = copied === item.token;
                return (
                  <button
                    key={item.token}
                    type="button"
                    className="bb-swatch"
                    style={{ background: item.value, color: fg }}
                    onClick={() => copyColor(item)}
                    title={`Copy ${item.value} (${item.token})`}
                  >
                    <span className="bb-swatch__top">
                      <span>{item.name}</span>
                      <span>{isCopied ? 'COPIED' : item.token}</span>
                    </span>
                    <span className="bb-swatch__bottom">
                      <strong>{item.value}</strong>
                      {isHex ? <span>RGB {hexToRgbString(item.value)}</span> : null}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </SlideFrame>
  );
}

export function Slide11TypographyAndGeometry() {
  const typeScale = [
    { key: 'SECTION', size: tokens.typography.scale.section, lh: tokens.typography.leading.tight, sample: 'System Preferences', weight: 600 },
    { key: 'TITLE', size: tokens.typography.scale.title, lh: tokens.typography.leading.tight, sample: 'Workspace Isolation', weight: 600 },
    { key: 'BODY', size: tokens.typography.scale.body, lh: tokens.typography.leading.body, sample: 'Native 120 FPS desktop runtime via Wayland and CDP.', weight: 400 },
    { key: 'CONTROL', size: tokens.typography.scale.control, lh: tokens.typography.leading.ui, sample: 'Apply Changes · Connect Local Space', weight: 500 },
    { key: 'CAPTION', size: tokens.typography.scale.caption, lh: tokens.typography.leading.ui, sample: '12px secondary label · WCAG AA >= 4.5:1', weight: 400 },
    { key: 'MONO', size: tokens.typography.scale.eyebrow, lh: tokens.typography.leading.ui, sample: 'hi0-runtime --port 17700 --theme cloud', weight: 500, mono: true },
  ];

  const radii = [
    { key: 'XS', val: tokens.radius.xs, use: 'Inline / Track' },
    { key: 'SM', val: tokens.radius.sm, use: 'Controls' },
    { key: 'MD', val: tokens.radius.md, use: 'Panels / Cards' },
    { key: 'LG', val: tokens.radius.lg, use: 'Dialogs' },
  ];

  return (
    <SlideFrame page="11" section="FOUNDATIONS" tagline="TYPOGRAPHY & GEOMETRY">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Typography</span> <span className="bb-muted">&amp; Desktop Geometry</span>
        </h2>
      </div>

      <div className="bb-two-col">
        <div className="bb-panel">
          <div className="bb-panel-head">
            <span className="bb-spec-key">A / TYPE HIERARCHY</span>
            <span className="bb-mono-muted">SF PRO · PINGFANG SC · SF MONO</span>
          </div>
          <div className="bb-type-list">
            {typeScale.map((row) => (
              <div key={row.key} className="bb-type-row">
                <div className="bb-type-meta">
                  <span>{row.key}</span>
                  <span>{row.size} / {row.lh}</span>
                </div>
                <div
                  className={row.mono ? 'bb-type-sample bb-type-sample--mono' : 'bb-type-sample'}
                  style={{ fontSize: row.size, lineHeight: row.lh, fontWeight: row.weight }}
                >
                  {row.sample}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bb-panel bb-panel--stack">
          <div className="bb-subpanel">
            <div className="bb-panel-head">
              <span className="bb-spec-key">B / CONTROL HEIGHTS</span>
              <span className="bb-mono-muted">DESKTOP HIG 2.0</span>
            </div>
            <div className="bb-height-bars">
              {(['sm', 'md', 'lg'] as const).map((sz) => (
                <div key={sz} className="bb-height-item">
                  <div className="bb-height-bar" style={{ height: tokens.control.height[sz] }}>
                    <span>{sz.toUpperCase()} · {tokens.control.height[sz]}</span>
                  </div>
                </div>
              ))}
              <div className="bb-height-item">
                <div className="bb-height-bar bb-height-bar--banned" style={{ height: '44px' }}>
                  <span>× 44 / 50px WEB TOUCH BANNED</span>
                </div>
              </div>
            </div>
          </div>

          <div className="bb-subpanel">
            <div className="bb-panel-head">
              <span className="bb-spec-key">C / CORNER RADII &amp; CHROME</span>
              <span className="bb-mono-muted">OS GEOMETRY</span>
            </div>
            <div className="bb-radii-grid">
              {radii.map((r) => (
                <div key={r.key} className="bb-radius-card">
                  <div className="bb-radius-box" style={{ borderRadius: r.val }} />
                  <div className="bb-radius-info">
                    <strong>{r.val}</strong>
                    <span>{r.use}</span>
                  </div>
                </div>
              ))}
            </div>
            <div className="bb-chrome-metrics">
              <span>TITLEBAR <strong>{tokens.layout.titlebarHeight}</strong></span>
              <span>TOOLBAR <strong>{tokens.layout.toolbarHeight}</strong></span>
              <span>SIDEBAR <strong>{tokens.layout.sidebarWidth}</strong></span>
            </div>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}
