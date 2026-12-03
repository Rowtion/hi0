import { useId, useState } from 'react';
import { AppWindow, Check, Copy, Cpu, Layers, Plug } from 'lucide-react';
import { HI0_BRAND_SPEC, type EcosystemNode, type OpticalRule } from '../hi0-brand-spec';

export interface BrandArchitectureSectionProps {
  id?: string;
  chapterNum?: string;
}

const LAYER_LABELS: Record<EcosystemNode['layer'], string> = {
  core: 'CORE',
  surface: 'SURFACE',
  runtime: 'RUNTIME',
  protocol: 'PROTOCOL',
};

function renderNodeIcon(id: string) {
  switch (id) {
    case 'hi-space':
      return <Layers size={15} aria-hidden="true" />;
    case 'app-runtime':
      return <Cpu size={15} aria-hidden="true" />;
    case 'mcp-protocol':
      return <Plug size={15} aria-hidden="true" />;
    default:
      return <AppWindow size={15} aria-hidden="true" />;
  }
}

function OpticalPhysicsCard({ rule }: { rule: OpticalRule }) {
  const uid = useId().replace(/:/g, '');
  const [copied, setCopied] = useState(false);
  const isLight = rule.mode === 'light';

  const handleCopyCss = () => {
    void navigator.clipboard?.writeText(rule.cssSnippet);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <article className="bb-optical-card" data-optical-mode={rule.mode}>
      <header className="bb-optical-card__head">
        <div className="bb-optical-card__title">
          <strong>{rule.name}</strong>
          <p className="bb-optical-metaphor">{rule.metaphor}</p>
        </div>
        <button type="button" className="hig-btn" onClick={handleCopyCss}>
          {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          <span>{copied ? '已复制 CSS' : '复制 CSS'}</span>
        </button>
      </header>

      {/* Light Geometry Schematic SVG */}
      <div className="bb-optical-diagram" data-optical-mode={rule.mode}>
        {isLight ? (
          <svg
            viewBox="0 0 360 124"
            role="img"
            aria-label="亮色云感大气漫射光影几何图"
            className="bb-optical-svg"
          >
            <defs>
              <linearGradient id={`cloud-ray-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1868C4" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#1868C4" stopOpacity="0" />
              </linearGradient>
              <filter id={`cloud-drop-${uid}`} x="-20%" y="-20%" width="140%" height="180%">
                <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#1A3045" floodOpacity="0.14" />
              </filter>
            </defs>
            {/* Skylight diffused cone */}
            <polygon points="108,8 252,8 286,44 74,44" fill={`url(#cloud-ray-${uid})`} />
            <text x="180" y="21" textAnchor="middle" className="bb-opt-label">SKYLINE DIFFUSED LIGHT</text>
            {/* Cloud paper surface */}
            <rect
              x="76"
              y="44"
              width="208"
              height="48"
              rx="14"
              fill="#FFFFFF"
              stroke="rgba(26,48,69,0.12)"
              strokeWidth="1"
              filter={`url(#cloud-drop-${uid})`}
            />
            {/* Top 90% white rim highlight */}
            <line x1="92" y1="45" x2="268" y2="45" stroke="#FFFFFF" strokeWidth="1.5" />
            <text x="180" y="65" textAnchor="middle" className="bb-opt-title">#FFFFFF Cloud Paper</text>
            <text x="180" y="81" textAnchor="middle" className="bb-opt-sub">3.5% Edge · Dual Cool Shadow</text>
            <text x="180" y="114" textAnchor="middle" className="bb-opt-label">CANVAS #F2F5F9</text>
          </svg>
        ) : (
          <svg
            viewBox="0 0 360 124"
            role="img"
            aria-label="暗色深海 14% 顶光沿几何图"
            className="bb-optical-svg"
          >
            <defs>
              <linearGradient id={`abyss-ray-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#C4E2F8" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#C4E2F8" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={`abyss-surf-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0C1016" />
                <stop offset="100%" stopColor="#080A0E" />
              </linearGradient>
              <linearGradient id={`abyss-rim-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="rgba(196,226,248,0.45)" />
                <stop offset="35%" stopColor="rgba(196,226,248,0.12)" />
                <stop offset="100%" stopColor="rgba(255,255,255,0.04)" />
              </linearGradient>
            </defs>
            {/* Downwelling lunar light */}
            <polygon points="124,8 236,8 278,44 82,44" fill={`url(#abyss-ray-${uid})`} />
            <text x="180" y="21" textAnchor="middle" className="bb-opt-label bb-opt-label--dark">
              DOWNWELLING 14% TOP RIM
            </text>
            {/* Pitch occlusion shadow */}
            <rect x="82" y="54" width="196" height="44" rx="14" fill="rgba(0,0,0,0.85)" />
            {/* Obsidian surface */}
            <rect
              x="76"
              y="44"
              width="208"
              height="48"
              rx="14"
              fill={`url(#abyss-surf-${uid})`}
              stroke={`url(#abyss-rim-${uid})`}
              strokeWidth="1.2"
            />
            <line x1="94" y1="45" x2="266" y2="45" stroke="rgba(196,226,248,0.68)" strokeWidth="1.2" />
            <text x="180" y="65" textAnchor="middle" className="bb-opt-title bb-opt-title--dark">
              #0C1016 → #080A0E Obsidian
            </text>
            <text x="180" y="81" textAnchor="middle" className="bb-opt-sub bb-opt-sub--dark">
              Side Fade 4.5% → 2% · Pitch Occlusion
            </text>
            <text x="180" y="114" textAnchor="middle" className="bb-opt-label bb-opt-label--dark">
              CANVAS #05070A
            </text>
          </svg>
        )}
      </div>

      {/* 3 Elevation Tiers (low / air / high) */}
      <div className="bb-elevation-row" data-optical-mode={rule.mode}>
        {(
          [
            { tier: 'low', label: 'Low', desc: '静置卡片' },
            { tier: 'air', label: 'Air', desc: '悬浮浮层' },
            { tier: 'high', label: 'High', desc: '悬停抬升' },
          ] as const
        ).map((item) => (
          <div key={item.tier} className="bb-elevation-tile" data-tier={item.tier}>
            <strong>{item.label}</strong>
            <span>{item.desc}</span>
          </div>
        ))}
      </div>

      {/* Exact Optical Spec Rows */}
      <dl className="bb-optical-specs">
        <div className="bb-optical-spec-row">
          <dt>Canvas</dt>
          <dd><code>{rule.canvas}</code></dd>
        </div>
        <div className="bb-optical-spec-row">
          <dt>Surface</dt>
          <dd><code>{rule.surface}</code></dd>
        </div>
        <div className="bb-optical-spec-row">
          <dt>Edge</dt>
          <dd><code>{rule.edge}</code></dd>
        </div>
        <div className="bb-optical-spec-row">
          <dt>Hover</dt>
          <dd>{rule.hoverPhysics}</dd>
        </div>
      </dl>

      <pre className="bb-optical-code"><code>{rule.cssSnippet}</code></pre>
    </article>
  );
}

export function BrandArchitectureSection({
  id = 'architecture',
  chapterNum = '02',
}: BrandArchitectureSectionProps) {
  const chapter = HI0_BRAND_SPEC.chapters.find((c) => c.id === 'architecture') ?? HI0_BRAND_SPEC.chapters[1];
  const rootNode = HI0_BRAND_SPEC.ecosystem.find((n) => n.id === 'hi0-os') ?? HI0_BRAND_SPEC.ecosystem[0];
  const branchNodes = HI0_BRAND_SPEC.ecosystem.filter((n) => n.id !== rootNode.id);

  return (
    <section id={id} className="hig-section bb-section">
      <div className="bb-chapter-head">
        <span className="bb-chapter-num">{chapterNum}</span>
        <div className="bb-chapter-titles">
          <h2>{chapter.title}</h2>
          <span className="bb-chapter-en">{chapter.en}</span>
        </div>
      </div>

      {/* 1. SoundID-inspired Ecosystem Architecture Tree */}
      <div className="bb-eco-panel" role="region" aria-label="Hi0 OS 生态架构树">
        <div className="bb-eco-root">
          <span className="bb-eco-root__badge">{LAYER_LABELS[rootNode.layer]}</span>
          <strong className="bb-eco-root__title">{rootNode.title}</strong>
          <span className="bb-eco-root__sub">{rootNode.subtitle}</span>
        </div>

        {/* Geometric orthogonal bus connector (desktop 4-branch split) */}
        <svg
          className="bb-eco-connector"
          viewBox="0 0 800 44"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M 400 0 L 400 22" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 100 22 L 700 22" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 100 22 L 100 42" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 300 22 L 300 42" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 500 22 L 500 42" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M 700 22 L 700 42" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="100" cy="42" r="2.5" fill="currentColor" />
          <circle cx="300" cy="42" r="2.5" fill="currentColor" />
          <circle cx="500" cy="42" r="2.5" fill="currentColor" />
          <circle cx="700" cy="42" r="2.5" fill="currentColor" />
        </svg>

        <div className="bb-eco-grid">
          {branchNodes.map((node) => (
            <article key={node.id} className="bb-eco-node" data-layer={node.layer}>
              <div className="bb-eco-node__head">
                <span className="bb-eco-node__icon">{renderNodeIcon(node.id)}</span>
                <span className="bb-eco-node__layer">{LAYER_LABELS[node.layer]}</span>
              </div>
              <strong className="bb-eco-node__title">{node.title}</strong>
              <p className="bb-eco-node__sub">{node.subtitle}</p>
              {node.children && node.children.length > 0 ? (
                <ul className="bb-eco-node__leaves">
                  {node.children.map((leaf) => (
                    <li key={leaf} className="bb-eco-leaf">{leaf}</li>
                  ))}
                </ul>
              ) : null}
            </article>
          ))}
        </div>
      </div>

      {/* 2. OPPO-inspired Cloud Light & Abyss Downwelling Rim Physics */}
      <div className="bb-subhead">
        <h3 className="hig-h3">云海光影法则 · Optical Physics</h3>
      </div>
      <div className="bb-optics-grid">
        <OpticalPhysicsCard rule={HI0_BRAND_SPEC.opticalRules.light} />
        <OpticalPhysicsCard rule={HI0_BRAND_SPEC.opticalRules.dark} />
      </div>
    </section>
  );
}
