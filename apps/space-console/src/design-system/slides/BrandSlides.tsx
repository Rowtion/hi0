import tokens from '../../../../../packages/design-system/tokens.json';
import { Hi0Wordmark } from '../../components/Hi0BootLogo';
import { Hi0AppMark, SlideFrame } from './SlideFrame';

export function Slide01Cover() {
  return (
    <SlideFrame page="01" section="HI0 BRANDBOOK" tagline={`EDITION v${tokens.meta.version}`} variant="cover">
      <div className="bb-cover">
        <div className="bb-cover-top">
          <Hi0Wordmark className="bb-cover-logo" />
        </div>

        <div className="bb-cover-bottom">
          <h1 className="bb-display-title">
            <span className="bb-ink">Hi0</span>{' '}
            <span className="bb-muted">Guidelines</span>
          </h1>
          <div className="bb-cover-meta">
            <span>BRAND MARK · CLOUD &amp; ABYSS · 12 PRIMITIVES · WEBAPP SDK</span>
            <span>SINGLE SOURCE: tokens.json</span>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide02Manifesto() {
  return (
    <SlideFrame page="02" section="IDENTITY" tagline="DESIGN PRINCIPLES">
      <div className="bb-manifesto">
        <p className="bb-manifesto-text">
          <span className="bb-ink">Hi0</span>{' '}
          <span className="bb-muted">is a</span>{' '}
          <span className="bb-ink">universal agent app runtime</span>{' '}
          <span className="bb-muted">engineered with</span>{' '}
          <span className="bb-ink">desktop clarity, dual-theme honesty,</span>{' '}
          <span className="bb-muted">and</span>{' '}
          <span className="bb-ink">zero visual noise.</span>
        </p>

        <div className="bb-manifesto-foot">
          <div className="bb-manifesto-col">
            <span className="bb-spec-key">A / DUAL THEME</span>
            <span className="bb-spec-val">
              Cloud (Light) &amp; Abyss (Dark) share one token schema across Host Console, WebApp SDK, GTK, Qt, and Foot.
            </span>
          </div>
          <div className="bb-manifesto-col">
            <span className="bb-spec-key">B / DESKTOP DENSITY</span>
            <span className="bb-spec-val">
              28 / 32 / 36px control heights, 8 / 12 / 16px radii, 12 canonical primitives. No web-touch bloat.
            </span>
          </div>
          <div className="bb-manifesto-col">
            <span className="bb-spec-key">C / ZERO CLICHÉ</span>
            <span className="bb-spec-val">
              Layout and hierarchy explain function. No redundant copy, no fake glass blur, no decorative sparkle icons.
            </span>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide03BrandDivider() {
  return (
    <SlideFrame page="03" section="SECTION 01" tagline="BRAND MARK" variant="divider">
      <div className="bb-divider">
        <span className="bb-divider-index">01</span>
        <h2 className="bb-divider-title">
          <span className="bb-ink">Brand</span>{' '}
          <span className="bb-muted">Mark</span>
        </h2>
        <p className="bb-divider-list">
          04 VERSIONS &nbsp;/&nbsp; 05 COLOR PALETTE &nbsp;/&nbsp; 06 CLEARSPACE &amp; SIZE &nbsp;/&nbsp; 07 PROHIBITED USAGE
        </p>
      </div>
    </SlideFrame>
  );
}

export function Slide04LogoVersions() {
  return (
    <SlideFrame page="04" section="BRAND MARK" tagline="VERSIONS">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Logo</span> <span className="bb-muted">Versions</span>
        </h2>
      </div>

      <div className="bb-spec-rows">
        <div className="bb-spec-row">
          <div className="bb-spec-label">
            <span className="bb-spec-key">A / WORDMARK</span>
            <p className="bb-spec-desc">
              Primary horizontal mark for headers, boot splash, documentation, and product surfaces. Geometric{' '}
              <span style={{ whiteSpace: 'nowrap' }}>H&#8209;i&#8209;0</span> vector.
            </p>
          </div>
          <div className="bb-spec-stage">
            <Hi0Wordmark className="bb-stage-wordmark" />
          </div>
        </div>

        <div className="bb-spec-row">
          <div className="bb-spec-label">
            <span className="bb-spec-key">B / APP MARK</span>
            <p className="bb-spec-desc">
              64×64 squircle container (25% corner ratio) reserved for macOS Dock, window chrome, favicon, and small square slots.
            </p>
          </div>
          <div className="bb-spec-stage bb-spec-stage--pair">
            <Hi0AppMark tone="light" className="bb-stage-appmark" />
            <Hi0AppMark tone="dark" className="bb-stage-appmark" />
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide05LogoPalette() {
  return (
    <SlideFrame page="05" section="BRAND MARK" tagline="COLOR PALETTE">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Logo</span> <span className="bb-muted">Color Palette</span>
        </h2>
      </div>

      <div className="bb-palette-split">
        <div className="bb-contrast-tile bb-contrast-tile--light">
          <div className="bb-contrast-tile__head">
            <span>A / CLOUD INK</span>
            <span>#1B1E25 ON #FFFFFF</span>
          </div>
          <div className="bb-contrast-tile__center">
            <Hi0Wordmark className="bb-tile-wordmark" />
          </div>
          <div className="bb-contrast-tile__foot">
            <span>HEX #1B1E25 · RGB 27, 30, 37</span>
            <span>RATIO 16.5:1</span>
          </div>
        </div>

        <div className="bb-contrast-tile bb-contrast-tile--dark">
          <div className="bb-contrast-tile__head">
            <span>B / ABYSS INK</span>
            <span>#EFF2F7 ON #070A0E</span>
          </div>
          <div className="bb-contrast-tile__center">
            <Hi0Wordmark className="bb-tile-wordmark" />
          </div>
          <div className="bb-contrast-tile__foot">
            <span>HEX #EFF2F7 · RGB 239, 242, 247</span>
            <span>RATIO 17.6:1</span>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide06ClearspaceAndSize() {
  return (
    <SlideFrame page="06" section="BRAND MARK" tagline="CLEARSPACE & SCALE">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Clearspace</span> <span className="bb-muted">&amp; Minimum Size</span>
        </h2>
      </div>

      <div className="bb-two-col">
        <div className="bb-panel">
          <div className="bb-panel-head">
            <span className="bb-spec-key">A / SAFE ZONE (1u = i-DOT DIAMETER)</span>
            <span className="bb-mono-muted">MINIMUM MARGIN ALL SIDES</span>
          </div>
          <div className="bb-clearspace-box">
            <div className="bb-clearspace-frame">
              <span className="bb-dim bb-dim--top">1u</span>
              <span className="bb-dim bb-dim--bottom">1u</span>
              <span className="bb-dim bb-dim--left">1u</span>
              <span className="bb-dim bb-dim--right">1u</span>
              <div className="bb-clearspace-inner">
                <Hi0Wordmark className="bb-clearspace-logo" />
              </div>
            </div>
            <div className="bb-clearspace-legend">
              <span className="bb-unit-dot" aria-hidden="true" />
              <span>1u = i-dot diameter (27 / 134 height) · maintain 1u clearance on all 4 sides</span>
            </div>
          </div>
        </div>

        <div className="bb-panel">
          <div className="bb-panel-head">
            <span className="bb-spec-key">B / DIGITAL SIZE LADDER</span>
            <span className="bb-mono-muted">MIN HEIGHT 16PX</span>
          </div>
          <div className="bb-size-ladder">
            {[
              { px: 44, status: 'ok', note: 'HERO / SPLASH' },
              { px: 32, status: 'ok', note: 'PANEL HEADER' },
              { px: 24, status: 'ok', note: 'NAVIGATION BAR' },
              { px: 16, status: 'ok', note: 'MINIMUM LEGAL' },
            ].map((row) => (
              <div key={row.px} className="bb-ladder-row">
                <span className="bb-ladder-px">{row.px}px</span>
                <div className="bb-ladder-sample">
                  <Hi0Wordmark style={{ height: `${row.px}px`, width: 'auto', display: 'block' }} />
                </div>
                <span className="bb-ladder-note">{row.note}</span>
              </div>
            ))}
            <div className="bb-ladder-row bb-ladder-row--banned">
              <span className="bb-ladder-px bb-ladder-px--danger">12 / 8px</span>
              <div className="bb-ladder-sample bb-ladder-sample--banned">
                <Hi0Wordmark style={{ height: '12px', width: 'auto', display: 'block', opacity: 0.7 }} />
                <Hi0Wordmark style={{ height: '8px', width: 'auto', display: 'block', opacity: 0.55 }} />
              </div>
              <span className="bb-ladder-note bb-ladder-note--danger">× PROHIBITED</span>
            </div>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide07ProhibitedUsage() {
  const cases = [
    {
      code: 'A',
      label: 'DO NOT RECOLOR',
      render: <Hi0Wordmark className="bb-dont-logo" style={{ color: '#22C55E' }} />,
    },
    {
      code: 'B',
      label: 'DO NOT STRETCH',
      render: <Hi0Wordmark className="bb-dont-logo" style={{ transform: 'scaleX(1.48) scaleY(0.76)' }} />,
    },
    {
      code: 'C',
      label: 'DO NOT ROTATE',
      render: <Hi0Wordmark className="bb-dont-logo" style={{ transform: 'rotate(-16deg)' }} />,
    },
    {
      code: 'D',
      label: 'DO NOT ADD SHADOW',
      render: (
        <Hi0Wordmark
          className="bb-dont-logo"
          style={{ filter: 'drop-shadow(0 8px 10px rgba(24, 104, 196, 0.55))' }}
        />
      ),
    },
    {
      code: 'E',
      label: 'DO NOT APPLY GRADIENT',
      render: (
        <div className="bb-dont-gradient-wrap">
          <Hi0Wordmark className="bb-dont-logo" style={{ color: '#9B6BFF' }} />
        </div>
      ),
    },
    {
      code: 'F',
      label: 'DO NOT OUTLINE',
      render: (
        <svg viewBox="44 26 239 134" className="bb-dont-logo" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="3.2">
            <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
            <rect x="160" y="72" width="24" height="76" rx="12" />
            <circle cx="172" cy="48.5" r="13.5" />
            <path d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z" />
          </g>
        </svg>
      ),
    },
    {
      code: 'G',
      label: 'DO NOT LOW CONTRAST',
      render: <Hi0Wordmark className="bb-dont-logo" style={{ opacity: 0.16 }} />,
    },
    {
      code: 'H',
      label: 'NO AI CLICHÉ DECORATION',
      render: (
        <div className="bb-dont-cliche">
          <Hi0Wordmark className="bb-dont-logo" />
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ color: '#A855F7' }}>
            <path d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z" />
          </svg>
        </div>
      ),
    },
  ];

  return (
    <SlideFrame page="07" section="BRAND MARK" tagline="PROHIBITED USAGE">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Prohibited</span> <span className="bb-muted">Usage</span>
        </h2>
      </div>

      <div className="bb-dont-grid">
        {cases.map((item) => (
          <div key={item.code} className="bb-dont-cell">
            <div className="bb-dont-cell__top">
              <span className="bb-dont-code">
                {item.code} / {item.label}
              </span>
              <span className="bb-dont-x" aria-hidden="true">×</span>
            </div>
            <div className="bb-dont-cell__stage">{item.render}</div>
          </div>
        ))}
      </div>
    </SlideFrame>
  );
}
