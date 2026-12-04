import type { CSSProperties, ReactNode } from 'react';
import tokens from '../../../../../packages/design-system/tokens.json';

export interface SlideMeta {
  index: number;
  page: string;
  slug: string;
  section: string;
  group: string;
  title: string;
}

export interface SlideFrameProps {
  page: string;
  section: string;
  tagline?: string;
  variant?: 'standard' | 'cover' | 'divider';
  children: ReactNode;
}

export function hexToRgbString(hex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const n = parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `${r}, ${g}, ${b}`;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lum = (hex: string) => {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = lum(hexA);
  const l2 = lum(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * Canonical Hi0 64×64 squircle App Mark (matches public/favicon.svg 1:1).
 */
export function Hi0AppMark({
  tone = 'light',
  className,
  style,
}: {
  tone?: 'light' | 'dark';
  className?: string;
  style?: CSSProperties;
}) {
  const bg = tone === 'dark' ? '#0B0E13' : '#FFFFFF';
  const fg = tone === 'dark' ? '#EFF2F7' : '#1B1E25';
  const stroke = tone === 'dark' ? 'rgba(196, 226, 248, 0.16)' : 'rgba(27, 30, 37, 0.14)';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      role="img"
      aria-label="Hi0 App Mark"
      className={className}
      style={style}
    >
      <rect width="64" height="64" rx="16" fill={bg} />
      <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15.25" stroke={stroke} strokeWidth="1.5" />
      <g transform="translate(-0.7 13.46) scale(0.2)" fill={fg}>
        <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
        <rect x="160" y="72" width="24" height="76" rx="12" />
        <circle cx="172" cy="48.5" r="13.5" />
        <path
          fillRule="evenodd"
          d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z"
        />
      </g>
    </svg>
  );
}

/**
 * Whisper-quiet architectural Swiss line underlay used only on Cover & Divider slides.
 */
export function ArchitecturalGridBackdrop({ variant = 'cover' }: { variant?: 'cover' | 'divider' }) {
  return (
    <svg
      className="bb-backdrop-svg"
      viewBox="0 0 1600 900"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {/* Subtle vertical drafting columns */}
      <g className="bb-grid-lines" stroke="currentColor" strokeWidth="1">
        {Array.from({ length: 15 }, (_, idx) => {
          const x = 100 * (idx + 1);
          return <line key={x} x1={x} y1="0" x2={x} y2="900" />;
        })}
        <line x1="0" y1="300" x2="1600" y2="300" />
        <line x1="0" y1="600" x2="1600" y2="600" />
      </g>
      {/* Geometric construction circles referencing Hi0 '0' & 'i' dot */}
      <g
        className={variant === 'cover' ? 'bb-grid-arcs bb-grid-arcs--cover' : 'bb-grid-arcs'}
        stroke="currentColor"
        strokeWidth="1"
        fill="none"
      >
        {variant === 'cover' ? (
          <>
            <circle cx="1180" cy="430" r="290" />
            <circle cx="1180" cy="430" r="165" />
            <circle cx="810" cy="230" r="42" />
            <line x1="700" y1="430" x2="1560" y2="430" strokeDasharray="4 6" />
            <line x1="1180" y1="60" x2="1180" y2="820" strokeDasharray="4 6" />
          </>
        ) : (
          <>
            <circle cx="1260" cy="450" r="340" />
            <circle cx="1260" cy="450" r="190" />
            <line x1="900" y1="450" x2="1600" y2="450" strokeDasharray="4 6" />
          </>
        )}
      </g>
    </svg>
  );
}

export function SlideFrame({
  page,
  section,
  tagline = 'UNIVERSAL AGENT APP RUNTIME · HIG 2.0',
  variant = 'standard',
  children,
}: SlideFrameProps) {
  return (
    <article className={`bb-slide bb-slide--${variant}`} aria-label={`${page} ${section}`}>
      {variant !== 'standard' ? <ArchitecturalGridBackdrop variant={variant} /> : null}

      <header className="bb-slide-head">
        <span className="bb-meta-tag">
          <span className="bb-meta-slash">//</span> {section}
        </span>
        <span className="bb-meta-tag bb-meta-tag--muted">
          <span className="bb-meta-slash">///</span> {tagline}
        </span>
      </header>

      <div className="bb-slide-body">{children}</div>

      <footer className="bb-slide-foot">
        <span className="bb-meta-tag">
          <strong className="bb-page-num">{page}</strong>
          <span className="bb-meta-slash"> //</span>
          <span className="bb-meta-muted"> HI0 BRAND &amp; INTERFACE GUIDELINES v{tokens.meta.version}</span>
        </span>
        <span className="bb-meta-tag bb-meta-tag--muted">©2026 HI0</span>
      </footer>
    </article>
  );
}
