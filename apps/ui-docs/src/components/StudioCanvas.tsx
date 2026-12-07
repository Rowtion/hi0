import * as React from 'react';
import {
  Check,
  Code2,
  Copy,
  Crosshair,
  FileText,
  Hash,
  Moon,
  PanelLeft,
  Sun,
} from 'lucide-react';
import { Hi0Mark } from './Hi0Mark';

export interface StudioPropDoc {
  name: string;
  type: string;
  defaultVal: string;
  desc: string;
}

export interface StudioCanvasProps {
  id: string;
  title: string;
  subtitle: string;
  badge?: string;
  code: string;
  hint?: string;
  propsDocs?: readonly StudioPropDoc[];
  controls?: React.ReactNode;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSidebar: () => void;
  onBackOverview: () => void;
  children: React.ReactNode;
}

interface AnatomyBox {
  key: string;
  label: string;
  top: number;
  left: number;
  width: number;
  height: number;
}

type SplitPanelMode = 'none' | 'docs' | 'code';

export function StudioCanvas({
  id,
  title,
  subtitle,
  badge,
  code,
  hint,
  propsDocs,
  controls,
  theme,
  onToggleTheme,
  onOpenSidebar,
  onBackOverview,
  children,
}: StudioCanvasProps) {
  const [panel, setPanel] = React.useState<SplitPanelMode>('none');
  const [inspect, setInspect] = React.useState(false);
  const [anatomy, setAnatomy] = React.useState(false);
  const [copiedCmd, setCopiedCmd] = React.useState(false);
  const importLine = `import { ${title} } from '@hi0/ui';`;
  const [copiedCode, setCopiedCode] = React.useState(false);
  const [boxes, setBoxes] = React.useState<AnatomyBox[]>([]);
  const [hoverDim, setHoverDim] = React.useState<string | null>(null);
  const targetRef = React.useRef<HTMLDivElement | null>(null);

  // Reset split/overlays when navigating to another component
  React.useEffect(() => {
    setAnatomy(false);
    setHoverDim(null);
  }, [id]);

  // Measure live DOM slots when Anatomy (#) is toggled on
  React.useEffect(() => {
    if (!anatomy) {
      setBoxes([]);
      return;
    }

    const measure = () => {
      const root = targetRef.current;
      if (!root) return;
      const rootChild = root.firstElementChild as HTMLElement | null;
      if (!rootChild) return;

      const measured: AnatomyBox[] = [];
      const r0 = rootChild.getBoundingClientRect();
      if (r0.width > 0 && r0.height > 0) {
        measured.push({
          key: 'root',
          label: `root · ${Math.round(r0.width)}×${Math.round(r0.height)}px`,
          top: r0.top,
          left: r0.left,
          width: r0.width,
          height: r0.height,
        });
      }

      const interesting = rootChild.querySelectorAll<HTMLElement>(
        'button, input, textarea, [role="slider"], [role="progressbar"], [role="tablist"], [role="toolbar"], .hui-island, .hui-window__bar',
      );
      let count = 0;
      interesting.forEach((el, idx) => {
        if (count >= 4) return;
        const rect = el.getBoundingClientRect();
        if (rect.width < 12 || rect.height < 12) return;
        if (Math.abs(rect.width - r0.width) < 4 && Math.abs(rect.height - r0.height) < 4) return;
        const tag = el.getAttribute('role') || el.tagName.toLowerCase();
        measured.push({
          key: `part-${idx}`,
          label: `${tag} · ${Math.round(rect.width)}×${Math.round(rect.height)}`,
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
        count += 1;
      });
      setBoxes(measured);
    };

    measure();
    window.addEventListener('resize', measure);
    const timer = window.setInterval(measure, 350);
    return () => {
      window.removeEventListener('resize', measure);
      window.clearInterval(timer);
    };
  }, [anatomy, panel]);

  // Studio keyboard shortcuts: I (inspect), # (anatomy), Esc (clear overlays)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable;
      if (e.key === 'Escape') {
        if (inspect) setInspect(false);
        else if (anatomy) setAnatomy(false);
        else if (panel !== 'none') setPanel('none');
        return;
      }
      if (editing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'i' || e.key === 'I') setInspect((v) => !v);
      if (e.key === '#') setAnatomy((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspect, anatomy, panel]);

  const copyText = async (txt: string, which: 'cmd' | 'code') => {
    try {
      await navigator.clipboard.writeText(txt);
      if (which === 'cmd') {
        setCopiedCmd(true);
        window.setTimeout(() => setCopiedCmd(false), 1400);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1400);
      }
    } catch {
      // Ignore clipboard errors
    }
  };

  const rulerX = React.useMemo(() => Array.from({ length: 48 }, (_, i) => (i + 1) * 32), []);
  const rulerY = React.useMemo(() => Array.from({ length: 32 }, (_, i) => (i + 1) * 32), []);

  const handleStageMove = (e: React.MouseEvent) => {
    if (!inspect) return;
    const el = e.target as HTMLElement | null;
    if (!el || el === targetRef.current) {
      setHoverDim(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setHoverDim(`${el.tagName.toLowerCase()} · ${Math.round(r.width)} × ${Math.round(r.height)} px`);
  };

  return (
    <div className="st-studio">
      {/* Figma-Style 32px Pixel Rulers when Inspect is active */}
      {inspect ? (
        <>
          <div className="st-ruler-top" aria-hidden="true">
            {rulerX.map((px) => (
              <span key={px} className="st-ruler-tick-x" style={{ left: px }}>
                {px}
              </span>
            ))}
          </div>
          <div className="st-ruler-left" aria-hidden="true">
            {rulerY.map((px) => (
              <span key={px} className="st-ruler-tick-y" style={{ top: px - 22 }}>
                {px}
              </span>
            ))}
          </div>
          <div className="st-inspect-badge">
            {hoverDim ?? 'Inspector active · Hover elements or press Esc'}
          </div>
        </>
      ) : null}

      {/* Anatomy Blueprint Bounding Boxes (#) */}
      {anatomy && boxes.length > 0 ? (
        <div className="st-anatomy-layer" aria-hidden="true">
          {boxes.map((b, idx) => (
            <div
              key={b.key}
              className="st-anatomy-box"
              style={{ top: b.top, left: b.left, width: b.width, height: b.height }}
            >
              <span
                className="st-anatomy-tag"
                style={idx > 0 ? { top: 'auto', bottom: -21, left: idx % 2 === 0 ? 'auto' : 0, right: idx % 2 === 0 ? 0 : 'auto' } : undefined}
              >
                {b.label}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Top-Left Studio Controls */}
      <div className="st-studio__tl" style={inspect ? { top: 30, left: 36 } : undefined}>
        <button
          type="button"
          className="st-nav-pill st-holo"
          aria-label="Components (⌘B)"
          title="Components (⌘B)"
          onClick={onOpenSidebar}
        >
          <PanelLeft size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="st-brand-anchor st-brand-anchor--pill st-holo"
          aria-label="Back to all components"
          onClick={onBackOverview}
        >
          <Hi0Mark height={20} />
          <span className="st-brand__sep">/</span>
          <span className="st-brand__crumb">{title}</span>
        </button>
      </div>

      {/* Top-Right Floating Pill Toolbar */}
      <div className="st-studio__tr" style={inspect ? { top: 30 } : undefined}>
        <button
          type="button"
          className="st-icon-btn"
          data-active={panel === 'docs'}
          aria-label="Toggle docs and props"
          title="Docs & Props"
          onClick={() => setPanel((p) => (p === 'docs' ? 'none' : 'docs'))}
        >
          <FileText size={14} aria-hidden="true" />
          <span className="st-hide-sm">Docs</span>
        </button>

        <button
          type="button"
          className="st-icon-btn"
          data-active={panel === 'code'}
          aria-label="Toggle source code"
          title="Code"
          onClick={() => setPanel((p) => (p === 'code' ? 'none' : 'code'))}
        >
          <Code2 size={14} aria-hidden="true" />
          <span className="st-hide-sm">Code</span>
        </button>

        <button
          type="button"
          className="st-icon-btn"
          data-active={anatomy}
          aria-label="Toggle anatomy overlay (#)"
          title="Anatomy (#)"
          onClick={() => setAnatomy((v) => !v)}
        >
          <Hash size={14} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="st-icon-btn"
          aria-label="Toggle theme (T)"
          title="Switch Cloud / Abyss (T)"
          onClick={onToggleTheme}
        >
          {theme === 'light' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
        </button>
      </div>

      {/* Center Full-Bleed Live Studio Canvas */}
      <main
        className={['st-studio__canvas', inspect ? 'st-studio__canvas--grid' : ''].filter(Boolean).join(' ')}
        onMouseMove={handleStageMove}
      >
        <div className="st-stage-box">
          <div ref={targetRef} className="st-stage-target">
            {children}
          </div>

          {controls ? <div className="st-stage-controls">{controls}</div> : null}
        </div>
      </main>

      {/* Right Split Drawer (Docs & Props OR Code) */}
      {panel !== 'none' ? (
        <aside className="st-split-panel" aria-label={panel === 'docs' ? 'Component documentation' : 'Usage code'}>
          <div className="st-split-panel__head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h1 className="st-split-panel__title">{title}</h1>
              {badge ? <span className="docs-meta-pill">{badge}</span> : null}
            </div>
            <p className="st-split-panel__lead">{subtitle}</p>
          </div>

          {panel === 'code' ? (
            <div className="st-panel-card">
              <div className="st-panel-card__head">
                <span>{id}.tsx</span>
                <button
                  type="button"
                  className="st-icon-btn"
                  onClick={() => copyText(code, 'code')}
                  aria-label="Copy code"
                >
                  {copiedCode ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                  <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="st-code">
                <code>{code}</code>
              </pre>
            </div>
          ) : (
            <>
              <div className="st-panel-card">
                <div className="st-panel-card__head">
                  <span>Import</span>
                  <button
                    type="button"
                    className="st-icon-btn"
                    onClick={() => copyText(code, 'code')}
                    aria-label="Copy usage snippet"
                  >
                    {copiedCode ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="st-code">
                  <code>{code}</code>
                </pre>
              </div>

              {propsDocs && propsDocs.length > 0 ? (
                <div className="st-panel-card">
                  <div className="st-panel-card__head">
                    <span>Props</span>
                    <span>{propsDocs.length}</span>
                  </div>
                  <table className="docs-table">
                    <thead>
                      <tr>
                        <th>Prop</th>
                        <th>Type</th>
                        <th>Default</th>
                      </tr>
                    </thead>
                    <tbody>
                      {propsDocs.map((p) => (
                        <tr key={p.name}>
                          <td>
                            <code className="docs-code-inline">{p.name}</code>
                            <div style={{ marginTop: 3, fontSize: 11 }}>{p.desc}</div>
                          </td>
                          <td>
                            <code className="docs-code-inline">{p.type}</code>
                          </td>
                          <td>
                            <code className="docs-code-inline">{p.defaultVal}</code>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </aside>
      ) : null}

      {/* Bottom Floating Studio Dock */}
      <div className="st-dock" role="toolbar" aria-label="Studio tools">
        <button
          type="button"
          className="st-dock__cmd"
          onClick={() => copyText(importLine, 'cmd')}
          title="Copy import"
        >
          <span className="st-dock__cmd-text">{importLine}</span>
          {copiedCmd ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="st-icon-btn"
          data-active={inspect}
          aria-label="Toggle pixel ruler inspector (I)"
          title="Inspect (I)"
          onClick={() => setInspect((v) => !v)}
        >
          <Crosshair size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
