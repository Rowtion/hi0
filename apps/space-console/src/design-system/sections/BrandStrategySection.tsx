import { useState } from 'react';
import { Check, Copy, Download, Grid } from 'lucide-react';
import { Hi0Wordmark } from '../../components/Hi0BootLogo';
import { HI0_BRAND_SPEC, HI0_WORDMARK_SVG } from '../hi0-brand-spec';

export interface BrandStrategySectionProps {
  id?: string;
  chapterNum?: string;
}

const H_PATH_D =
  'M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z';

const ZERO_PATH_D =
  'M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z';

export function BrandStrategySection({
  id = 'strategy',
  chapterNum = '01',
}: BrandStrategySectionProps) {
  const [copiedSvg, setCopiedSvg] = useState(false);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [showConstruction, setShowConstruction] = useState(true);

  const chapter = HI0_BRAND_SPEC.chapters.find((c) => c.id === 'strategy') ?? HI0_BRAND_SPEC.chapters[0];

  const handleCopySvg = () => {
    void navigator.clipboard?.writeText(HI0_WORDMARK_SVG);
    setCopiedSvg(true);
    window.setTimeout(() => setCopiedSvg(false), 1600);
  };

  const handleDownloadSvg = () => {
    const blob = new Blob([`${HI0_WORDMARK_SVG}\n`], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'hi0-logo.svg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleCopyHex = (hex: string) => {
    void navigator.clipboard?.writeText(hex);
    setCopiedHex(hex);
    window.setTimeout(() => setCopiedHex((cur) => (cur === hex ? null : cur)), 1400);
  };

  return (
    <section id={id} className="hig-section bb-section">
      <div className="bb-chapter-head">
        <span className="bb-chapter-num">{chapterNum}</span>
        <div className="bb-chapter-titles">
          <h2>{chapter.title}</h2>
          <span className="bb-chapter-en">{chapter.en}</span>
        </div>
      </div>

      {/* 1. GitHub 2026-inspired Brand Attribute Triad Table */}
      <div className="bb-triad-wrap">
        <table className="bb-triad-table">
          <thead>
            <tr>
              <th scope="col">特质 Trait</th>
              <th scope="col">文案 Copy</th>
              <th scope="col">界面 Design</th>
              <th scope="col">Agent 行为 Agency</th>
            </tr>
          </thead>
          <tbody>
            {HI0_BRAND_SPEC.attributes.map((attr) => (
              <tr key={attr.id}>
                <th scope="row" className="bb-triad__trait">
                  <strong>{attr.name}</strong>
                  <span className="bb-triad__en">{attr.en}</span>
                  <p className="bb-triad__summary">{attr.summary}</p>
                </th>
                <td className="bb-triad__cell">{attr.copy}</td>
                <td className="bb-triad__cell">{attr.design}</td>
                <td className="bb-triad__cell">{attr.agentBehavior}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* 2. Aptos-inspired Asymmetric Logo Construction Spread */}
      <div className="bb-logo-spread">
        <div className="bb-logo-spread__meta">
          <h3 className="hig-h3">Hi0 几何字标</h3>

          <dl className="bb-spec-dl">
            <div className="bb-spec-dl__row">
              <dt>ViewBox</dt>
              <dd><code>{HI0_BRAND_SPEC.wordmark.viewBox}</code></dd>
            </div>
            <div className="bb-spec-dl__row">
              <dt>安全留白</dt>
              <dd>{HI0_BRAND_SPEC.wordmark.clearspace}</dd>
            </div>
            <div className="bb-spec-dl__row">
              <dt>最小高度</dt>
              <dd><code>{HI0_BRAND_SPEC.wordmark.minHeightPx}px</code></dd>
            </div>
            <div className="bb-spec-dl__row">
              <dt>光学超调</dt>
              <dd>{HI0_BRAND_SPEC.wordmark.overshoot}</dd>
            </div>
          </dl>

          <div className="bb-logo-actions">
            <button
              type="button"
              className="hig-btn hig-btn--primary"
              onClick={handleCopySvg}
            >
              {copiedSvg ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedSvg ? '已复制 SVG' : '复制 SVG'}</span>
            </button>
            <button
              type="button"
              className="hig-btn"
              onClick={handleDownloadSvg}
            >
              <Download size={13} aria-hidden="true" />
              <span>下载 SVG</span>
            </button>
          </div>
        </div>

        <div className="bb-logo-spread__stage">
          <button
            type="button"
            className="hig-btn bb-logo-spread__toggle"
            aria-pressed={showConstruction}
            onClick={() => setShowConstruction((v) => !v)}
          >
            <Grid size={12} aria-hidden="true" />
            <span>{showConstruction ? '构造网格' : '纯净字标'}</span>
          </button>

          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 380 196"
            className="bb-logo-blueprint"
            role="img"
            aria-label="Hi0 几何字标构造与 +2.2% 光学超调示意"
          >
            {showConstruction ? (
              <g aria-hidden="true">
                {/* Safe-zone outer dashed boundary (0.5x clearspace around glyph box) */}
                <rect
                  x="16"
                  y="12"
                  width="348"
                  height="172"
                  rx="8"
                  fill="none"
                  className="bb-grid-safe"
                  strokeDasharray="4 4"
                />

                {/* Cap height & baseline guides for H (y=38 to y=148, height=110) */}
                <line x1="16" y1="38" x2="364" y2="38" className="bb-grid-line" />
                <line x1="16" y1="148" x2="364" y2="148" className="bb-grid-line" />

                {/* Vertical glyph alignment guides */}
                <line x1="52" y1="12" x2="52" y2="184" className="bb-grid-line" />
                <line x1="144" y1="12" x2="144" y2="184" className="bb-grid-line" />
                <line x1="172" y1="12" x2="172" y2="184" className="bb-grid-line" />
                <line x1="200" y1="12" x2="200" y2="184" className="bb-grid-line" />
                <line x1="275" y1="12" x2="275" y2="184" className="bb-grid-line" />

                {/* +2.2% optical overshoot guides on 0 (y=35.6 top, y=150.4 bottom) */}
                <line x1="194" y1="35.6" x2="356" y2="35.6" className="bb-grid-overshoot" />
                <line x1="194" y1="150.4" x2="356" y2="150.4" className="bb-grid-overshoot" />

                {/* Callout labels */}
                <text x="24" y="27" className="bb-grid-label">0.5× SAFE</text>
                <text x="356" y="30" textAnchor="end" className="bb-grid-label bb-grid-label--accent">+2.2% OVERSHOOT</text>
                <text x="356" y="165" textAnchor="end" className="bb-grid-label bb-grid-label--accent">+2.2% OVERSHOOT</text>
                <text x="172" y="27" textAnchor="middle" className="bb-grid-label">r=13.5</text>
                <text x="24" y="96" className="bb-grid-label">110</text>
              </g>
            ) : null}

            {/* Canonical Hi0 wordmark paths (1:1 with docs/design/brand/hi0-logo.svg) */}
            <g className="bb-grid-mark" fill="currentColor">
              <path d={H_PATH_D} />
              <rect x="160" y="72" width="24" height="76" rx="12" />
              <circle cx="172" cy="48.5" r="13.5" />
              <path fillRule="evenodd" d={ZERO_PATH_D} />
            </g>
          </svg>
        </div>
      </div>

      {/* 3. Standard Color Lockups */}
      <div className="hig-logo-grid bb-lockup-grid">
        {HI0_BRAND_SPEC.wordmark.lockups.map((lockup) => (
          <div key={lockup.id} className={`hig-logo-card hig-logo-card--${lockup.id} bb-lockup-card`}>
            <div
              className="hig-logo-safebox bb-lockup-stage"
              style={{ background: lockup.background }}
            >
              <Hi0Wordmark style={{ height: 36, width: 'auto', color: lockup.ink }} />
            </div>
            <div className="hig-logo-card__meta bb-lockup-meta">
              <div>
                <strong>{lockup.name}</strong>
                <span>{lockup.usage}</span>
              </div>
              <button
                type="button"
                className="bb-lockup-copy"
                onClick={() => handleCopyHex(lockup.ink)}
                title={`复制字标色 ${lockup.ink}`}
              >
                {copiedHex === lockup.ink ? (
                  <span className="hig-copied"><Check size={11} /> 已复制</span>
                ) : (
                  <code>{lockup.ink}</code>
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
