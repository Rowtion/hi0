import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  ExternalLink,
  FileCode2,
  FileJson,
  Lock,
  Palette,
  Terminal,
} from 'lucide-react';
import {
  AppIcon,
  SystemGuideIcon,
  SystemLauncherIcon,
  SystemSettingsIcon,
  SystemStoreIcon,
} from '../AppIcon';
import { Hi0Wordmark } from '../components/Hi0BootLogo';
import { HI0_BRAND_SPEC } from './hi0-brand-spec';
import { SurfaceMaterialLab } from './SurfaceMaterialLab';
import { AgentJsonLdScript, AgentSpecView } from './sections/AgentSpecView';
import { BrandArchitectureSection } from './sections/BrandArchitectureSection';
import {
  BrandEditorialCover,
  BrandHeroHud,
  type BrandThemeMode,
  type BrandViewMode,
} from './sections/BrandHeroHud';
import { BrandStrategySection } from './sections/BrandStrategySection';
import './design-system.css';

const NAV_ITEMS = [
  { id: 'cover', num: '00', label: '封面与云海同览', breadcrumb: '00 封面与云海同览' },
  { id: 'strategy', num: '01', label: '品牌策略与字标', breadcrumb: '01 品牌策略与云海材质' },
  { id: 'architecture', num: '02', label: '生态架构与光影', breadcrumb: '02 标志、生态与光影' },
  { id: 'foundations', num: '03', label: '色彩、字体与图标', breadcrumb: '03 色彩、字体与图标系统' },
  { id: 'system', num: '04', label: '组件、骨架与 SSOT', breadcrumb: '04 组件、OS 骨架与 Agent 接入' },
] as const;

const FIRST_PARTY_APPS = [
  { id: 'files', title: 'Files', kind: 'builtin' as const, installed: true },
  { id: 'foot', title: 'Terminal', kind: 'builtin' as const, installed: true },
  { id: 'celluloid', title: 'Videos', kind: 'builtin' as const, installed: true },
  { id: 'notes', title: 'Notes', kind: 'builtin' as const, installed: true },
  { id: 'preview', title: 'Preview', kind: 'builtin' as const, installed: true },
  { id: 'calculator', title: 'Calculator', kind: 'catalog' as const, installed: true },
  { id: 'webapp-draw-guess', title: '你画我猜', kind: 'webapp' as const, installed: true },
];

const IRIDESCENT_DEMOS = [
  { title: '安静态', desc: '平时仅保留云边或 14% 海面顶光沿，零干扰。' },
  { title: '悬停态', desc: '移入瞬间点亮极细 Switch 2 流光边。' },
  { title: 'Agent 执行态', desc: '仅在操作进行时柔亮灵动岛与当前窗口。' },
] as const;

function readViewModeFromLocation(): BrandViewMode {
  if (typeof window === 'undefined') return 'human';
  const params = new URLSearchParams(window.location.search);
  return params.get('mode') === 'agent' ? 'agent' : 'human';
}

export function DesignSystemShowcase() {
  const mainRef = useRef<HTMLElement | null>(null);
  const [theme, setTheme] = useState<BrandThemeMode>('dark');
  const [viewMode, setViewMode] = useState<BrandViewMode>(() => readViewModeFromLocation());
  const [activeNav, setActiveNav] = useState<string>('cover');
  const [iconSize, setIconSize] = useState<number>(64);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [segDemo, setSegDemo] = useState<'all' | 'create' | 'dev'>('all');
  const [switchDemo, setSwitchDemo] = useState(true);
  const [islandMode, setIslandMode] = useState<'ready' | 'working' | 'human' | 'locked'>('working');

  const foundationsChapter =
    HI0_BRAND_SPEC.chapters.find((c) => c.id === 'foundations') ?? HI0_BRAND_SPEC.chapters[2];
  const systemChapter =
    HI0_BRAND_SPEC.chapters.find((c) => c.id === 'system') ?? HI0_BRAND_SPEC.chapters[3];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    const onPopState = () => {
      setViewMode(readViewModeFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (viewMode !== 'human') return;
    const root = mainRef.current;
    if (!root) return;

    const sections = NAV_ITEMS.map((item) => document.getElementById(item.id)).filter(
      (el): el is HTMLElement => Boolean(el),
    );
    if (sections.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveNav(visible[0].target.id);
        }
      },
      { root, rootMargin: '-14% 0px -65% 0px', threshold: 0.01 },
    );

    sections.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [viewMode]);

  const syncUrlMode = useCallback((next: BrandViewMode) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next === 'agent') {
      url.searchParams.set('mode', 'agent');
    } else {
      url.searchParams.delete('mode');
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  const handleViewModeChange = useCallback(
    (next: BrandViewMode) => {
      setViewMode(next);
      syncUrlMode(next);
      mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [syncUrlMode],
  );

  const scrollTo = useCallback(
    (id: string) => {
      setActiveNav(id);
      if (viewMode !== 'human') {
        setViewMode('human');
        syncUrlMode('human');
        window.requestAnimationFrame(() => {
          window.requestAnimationFrame(() => {
            document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
        return;
      }
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [syncUrlMode, viewMode],
  );

  const copyToken = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedToken(text);
    window.setTimeout(() => setCopiedToken((cur) => (cur === text ? null : cur)), 1400);
  };

  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeNav) ?? NAV_ITEMS[0];
  const activeIslandSpec =
    HI0_BRAND_SPEC.dynamicIslandStates.find((s) => s.id === islandMode) ??
    HI0_BRAND_SPEC.dynamicIslandStates[1];

  return (
    <div className="hig-shell" data-hi0-theme={theme}>
      {/* Always mounted so AI Agents inspecting Human View still discover structured JSON-LD */}
      <AgentJsonLdScript />

      {/* ── Minimal Frameless Sidebar ── */}
      <aside className="hig-sidebar" aria-label="Hi0 品牌与设计指南导航">
        <div className="hig-sidebar__brand">
          <Hi0Wordmark style={{ height: 20, width: 'auto' }} />
          <span className="hig-version-pill">v{HI0_BRAND_SPEC.version}</span>
        </div>

        <nav className="hig-nav" aria-label="章节目录">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="hig-nav__item"
              data-active={viewMode === 'human' && activeNav === item.id}
              onClick={() => scrollTo(item.id)}
            >
              <span className="hig-nav__num">{item.num}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="hig-sidebar__foot">
          <button
            type="button"
            className="hig-foot-link hig-foot-link--btn"
            data-active={viewMode === 'agent'}
            onClick={() => handleViewModeChange(viewMode === 'agent' ? 'human' : 'agent')}
          >
            <span className="hig-foot-link__label">
              <Bot size={13} aria-hidden="true" />
              <span>{viewMode === 'agent' ? '返回人类视图' : 'Agent 规范模式'}</span>
            </span>
            <code className="hig-foot-link__tag">{viewMode === 'agent' ? 'UI' : 'MD'}</code>
          </button>

          <div className="hig-foot-endpoints">
            <a
              className="hig-endpoint-chip"
              href={HI0_BRAND_SPEC.endpoints.markdown}
              target="_blank"
              rel="noreferrer"
            >
              <FileCode2 size={12} aria-hidden="true" />
              <span>/brand.md</span>
            </a>
            <a
              className="hig-endpoint-chip"
              href={HI0_BRAND_SPEC.endpoints.json}
              target="_blank"
              rel="noreferrer"
            >
              <FileJson size={12} aria-hidden="true" />
              <span>/brand.json</span>
            </a>
          </div>

          <a className="hig-foot-link" href="/">
            <span>返回 Hi0 桌面</span>
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>
      </aside>

      {/* ── Main Scrollable Brandbook Canvas ── */}
      <main ref={mainRef} className="hig-main">
        <BrandHeroHud
          viewMode={viewMode}
          onChangeViewMode={handleViewModeChange}
          theme={theme}
          onChangeTheme={setTheme}
          activeBreadcrumb={activeNavMeta.breadcrumb}
          activeChapterId={activeNav}
          onSelectChapter={scrollTo}
        />

        <div className="hig-main__body">
          <div className="hig-container">
            {viewMode === 'agent' ? (
              <AgentSpecView />
            ) : (
              <>
                {/* 00. EDITORIAL COVER + 2×2 TOC + FINALIZED CLOUD & ABYSS SURFACE SHOWCASE */}
                <div id="cover" className="hig-section hig-section--lead">
                  <BrandEditorialCover
                    activeChapterId={activeNav}
                    onSelectChapter={scrollTo}
                  />
                  <SurfaceMaterialLab pageTheme={theme} onSyncPageTheme={setTheme} />
                </div>

                {/* 01. STRATEGY & IDENTITY: TRIAD TABLE + APTOS LOGO SPREAD */}
                <BrandStrategySection id="strategy" chapterNum="01" />

                {/* 02. ECOSYSTEM ARCHITECTURE TREE + CLOUD/ABYSS OPTICAL PHYSICS */}
                <BrandArchitectureSection id="architecture" chapterNum="02" />

                {/* 03. FOUNDATIONS: COLOR, TYPOGRAPHY, RADIUS, IRIDESCENT FOCUS & 11 ICONS */}
                <section id="foundations" className="hig-section bb-section">
                  <div className="bb-chapter-head">
                    <span className="bb-chapter-num">{foundationsChapter.num}</span>
                    <div className="bb-chapter-titles">
                      <h2>{foundationsChapter.title}</h2>
                      <span className="bb-chapter-en">{foundationsChapter.en}</span>
                    </div>
                  </div>

                  {/* Surface Ladder (Cloud & Abyss) */}
                  <div className="hig-dual-surfaces">
                    {(['light', 'dark'] as const).map((m) => (
                      <div key={m} className="hig-surface-board" data-hi0-theme={m}>
                        <div className="hig-surface-board__head">
                          <span className="hig-surface-board__title">
                            <Palette size={14} aria-hidden="true" />
                            <strong>{m === 'light' ? 'Light · 高空云感' : 'Dark · 万米深海'}</strong>
                          </span>
                          <span className="hig-mono">6 Layers</span>
                        </div>
                        <div className="hig-surface-list">
                          {HI0_BRAND_SPEC.surfaceLadder.map((s) => (
                            <button
                              key={s.token}
                              type="button"
                              className="hig-token-row"
                              onClick={() => copyToken(`var(${s.token})`)}
                            >
                              <span
                                className="hig-token-chip"
                                style={{ background: `var(${s.token})` }}
                              />
                              <span className="hig-token-info">
                                <strong>{s.name}</strong>
                                <span>{s.role}</span>
                              </span>
                              <code className="hig-token-hex">
                                {copiedToken === `var(${s.token})` ? (
                                  <span className="hig-copied">
                                    <Check size={12} /> 已复制
                                  </span>
                                ) : m === 'light' ? (
                                  s.light
                                ) : (
                                  s.dark
                                )}
                              </code>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Ink Scale & Signals */}
                  <div className="hig-subgrid-2">
                    <div className="hig-card">
                      <h3 className="hig-h3">文字阶梯 · WCAG AA</h3>
                      <div className="hig-ink-list">
                        {HI0_BRAND_SPEC.inkScale.map((ink) => (
                          <div key={ink.token} className="hig-ink-row">
                            <span
                              className="hig-ink-sample"
                              style={{ color: `var(${ink.token})` }}
                            >
                              Aa 汉字
                            </span>
                            <div className="hig-ink-meta">
                              <strong>{ink.name}</strong>
                              <span>{ink.role}</span>
                            </div>
                            <span className="hig-ratio-pill">{ink.ratio}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="hig-card">
                      <h3 className="hig-h3">语义信号色</h3>
                      <div className="hig-ink-list">
                        {HI0_BRAND_SPEC.signals.map((sig) => (
                          <button
                            key={sig.token}
                            type="button"
                            className="hig-token-row"
                            onClick={() => copyToken(`var(${sig.token})`)}
                          >
                            <span
                              className="hig-signal-swatch"
                              style={{ background: `var(${sig.token})` }}
                            />
                            <span className="hig-token-info">
                              <strong>{sig.name}</strong>
                              <span>{sig.role}</span>
                            </span>
                            <code className="hig-token-hex">
                              {copiedToken === `var(${sig.token})`
                                ? '已复制'
                                : theme === 'light'
                                  ? sig.light
                                  : sig.dark}
                            </code>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Typography */}
                  <div className="bb-subhead">
                    <h3 className="hig-h3">排版与容器开源字体栈</h3>
                    <span className="hig-mono">
                      Linux Container: {HI0_BRAND_SPEC.typography.containerFonts.join(' · ')}
                    </span>
                  </div>

                  <div className="hig-card hig-type-table">
                    {HI0_BRAND_SPEC.typography.specimens.map((t) => (
                      <div key={t.role} className="hig-type-row">
                        <div className="hig-type-meta">
                          <strong>{t.role}</strong>
                          <code>{t.size}</code>
                        </div>
                        <div
                          className="hig-type-sample"
                          style={{
                            fontFamily: t.mono ? 'var(--font-mono)' : 'var(--font-ui)',
                            fontSize:
                              t.role === 'Display'
                                ? '26px'
                                : t.role === 'Section'
                                  ? '20px'
                                  : t.role === 'Title'
                                    ? '16px'
                                    : t.role === 'Body'
                                      ? '14.5px'
                                      : '13px',
                            fontWeight: t.weight,
                          }}
                        >
                          {t.sample}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Radius Scale */}
                  <div className="hig-radius-grid">
                    {HI0_BRAND_SPEC.radiusScale.map((r) => (
                      <div key={r.token} className="hig-radius-card">
                        <div className="hig-radius-box" style={{ borderRadius: r.px }} />
                        <strong>{r.px}</strong>
                        <span>{r.label}</span>
                      </div>
                    ))}
                  </div>

                  {/* Switch 2 Hover-Only Iridescent Focus */}
                  <div className="hig-iridescent-grid">
                    {IRIDESCENT_DEMOS.map((item) => (
                      <button key={item.title} type="button" className="hig-iridescent-card">
                        <span className="hig-iridescent-card__inner">
                          <strong>{item.title}</strong>
                          <span>{item.desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Full 11-Icon Gallery */}
                  <div className="bb-subhead">
                    <h3 className="hig-h3">
                      无底座实心系统图标 · {HI0_BRAND_SPEC.systemIcons.length} Icons
                    </h3>
                    <div className="hig-toolbar-inline">
                      <div className="hig-seg" role="group" aria-label="图标尺寸">
                        {[64, 48, 32, 18].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            className="hig-seg__btn"
                            aria-pressed={iconSize === sz}
                            onClick={() => setIconSize(sz)}
                          >
                            {sz}px
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="hig-btn"
                        aria-pressed={showGrid}
                        onClick={() => setShowGrid((v) => !v)}
                      >
                        光学网格
                      </button>
                    </div>
                  </div>

                  <div className="hig-dual-surfaces">
                    {(['light', 'dark'] as const).map((m) => (
                      <div key={m} className="hig-surface-board" data-hi0-theme={m}>
                        <div className="hig-surface-board__head">
                          <strong>{m === 'light' ? 'Light · 云感' : 'Dark · 深海'}</strong>
                          <span className="hig-mono">
                            {HI0_BRAND_SPEC.systemIcons.length} Icons · {iconSize}px · Zero Base Plate
                          </span>
                        </div>
                        <div className="hig-icon-matrix">
                          <div className="hig-icon-tile">
                            <div
                              className="hig-icon-stage"
                              data-grid={showGrid}
                              style={{ width: iconSize, height: iconSize }}
                            >
                              <SystemLauncherIcon size={iconSize} />
                            </div>
                            <span>Launcher</span>
                          </div>
                          <div className="hig-icon-tile">
                            <div
                              className="hig-icon-stage"
                              data-grid={showGrid}
                              style={{ width: iconSize, height: iconSize }}
                            >
                              <SystemSettingsIcon size={iconSize} />
                            </div>
                            <span>Settings</span>
                          </div>
                          <div className="hig-icon-tile">
                            <div
                              className="hig-icon-stage"
                              data-grid={showGrid}
                              style={{ width: iconSize, height: iconSize }}
                            >
                              <SystemStoreIcon size={iconSize} />
                            </div>
                            <span>Store</span>
                          </div>
                          <div className="hig-icon-tile">
                            <div
                              className="hig-icon-stage"
                              data-grid={showGrid}
                              style={{ width: iconSize, height: iconSize }}
                            >
                              <SystemGuideIcon size={iconSize} />
                            </div>
                            <span>Guide</span>
                          </div>
                          {FIRST_PARTY_APPS.map((app) => (
                            <div key={app.id} className="hig-icon-tile">
                              <div
                                className="hig-icon-stage"
                                data-grid={showGrid}
                                style={{ width: iconSize, height: iconSize }}
                              >
                                <AppIcon app={app} size={iconSize} />
                              </div>
                              <span>{app.title}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* 04. COMPONENTS, 4-STATE DYNAMIC ISLAND, FOOT PTY & SSOT PIPELINE */}
                <section id="system" className="hig-section bb-section">
                  <div className="bb-chapter-head">
                    <span className="bb-chapter-num">{systemChapter.num}</span>
                    <div className="bb-chapter-titles">
                      <h2>{systemChapter.title}</h2>
                      <span className="bb-chapter-en">{systemChapter.en}</span>
                    </div>
                  </div>

                  {/* Standard Controls */}
                  <div className="hig-subgrid-2">
                    <div className="hig-card hig-comp-stack">
                      <h3 className="hig-h3">标准控件</h3>
                      <div className="hig-row-wrap">
                        <button type="button" className="hig-btn hig-btn--primary">
                          主要动作
                        </button>
                        <button type="button" className="hig-btn">
                          次级按钮
                        </button>
                        <button type="button" className="hig-btn hig-btn--ghost">
                          幽灵按钮
                        </button>
                        <button type="button" className="hig-btn hig-btn--danger">
                          危险操作
                        </button>
                      </div>
                      <div className="hig-row-wrap">
                        <div className="hig-seg" role="group" aria-label="演示分段控件">
                          {(
                            [
                              ['all', '全部'],
                              ['create', '创作'],
                              ['dev', '开发'],
                            ] as const
                          ).map(([k, label]) => (
                            <button
                              key={k}
                              type="button"
                              className="hig-seg__btn"
                              aria-pressed={segDemo === k}
                              onClick={() => setSegDemo(k)}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="hig-switch"
                          role="switch"
                          aria-label="实时同步换肤开关"
                          aria-checked={switchDemo}
                          onClick={() => setSwitchDemo((v) => !v)}
                        >
                          <span className="hig-switch__thumb" />
                        </button>
                      </div>
                    </div>

                    <div className="hig-card hig-comp-stack">
                      <h3 className="hig-h3">输入与无边框柔染胶囊</h3>
                      <input
                        className="hig-input"
                        aria-label="搜索示例"
                        placeholder="搜索应用、文件或命令…"
                      />
                      <div className="hig-row-wrap">
                        <span className="hig-status-pill hig-status-pill--ok">在线就绪</span>
                        <span className="hig-status-pill hig-status-pill--busy">实时同步</span>
                        <span className="hig-status-pill hig-status-pill--warn">安全锁定</span>
                        <span className="hig-status-pill hig-status-pill--err">连接中断</span>
                      </div>
                    </div>
                  </div>

                  {/* 4-State Dynamic Island */}
                  <div className="hig-card hig-island-lab">
                    <div className="hig-island-lab__head">
                      <h3 className="hig-h3">灵动岛四态 · Dynamic Island</h3>
                      <div className="hig-seg" role="group" aria-label="灵动岛状态">
                        {HI0_BRAND_SPEC.dynamicIslandStates.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            className="hig-seg__btn"
                            aria-pressed={islandMode === st.id}
                            onClick={() => setIslandMode(st.id)}
                          >
                            {st.label.split('（')[0]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="hig-island-stage">
                      <div className="hig-live-island" data-state={islandMode}>
                        {islandMode === 'ready' ? (
                          <>
                            <span className="hig-dot hig-dot--ok" />
                            <span>Hi0 Ready</span>
                          </>
                        ) : islandMode === 'working' ? (
                          <>
                            <span className="hig-dot hig-dot--busy" />
                            <span>Claude Code · 你画我猜 · 绘制火箭</span>
                            <span className="hig-island-cta">接管</span>
                          </>
                        ) : islandMode === 'human' ? (
                          <>
                            <span className="hig-dot hig-dot--human" />
                            <span>你正在控制 · 闲置 3 秒交回</span>
                          </>
                        ) : (
                          <>
                            <Lock size={12} aria-hidden="true" />
                            <span>安全锁定 · 仅限人工确认</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="bb-island-spec-strip">
                      <div className="bb-island-spec-item">
                        <span>触发条件</span>
                        <strong>{activeIslandSpec.trigger}</strong>
                      </div>
                      <div className="bb-island-spec-item">
                        <span>交回策略</span>
                        <strong>{activeIslandSpec.handback}</strong>
                      </div>
                    </div>
                  </div>

                  {/* 3 Standard OS App Skeletons */}
                  <div className="bb-skeleton-grid">
                    {HI0_BRAND_SPEC.skeletons.map((sk) => (
                      <article key={sk.id} className="hig-card bb-skeleton-card">
                        <div className="bb-skeleton-card__head">
                          <strong>{sk.name}</strong>
                          <span className="hig-mono">{sk.en}</span>
                        </div>
                        <p className="bb-skeleton-card__desc">{sk.structure}</p>
                        <div className="bb-skeleton-card__apps">
                          {sk.apps.map((appName) => (
                            <span key={appName} className="bb-skeleton-pill">
                              {appName}
                            </span>
                          ))}
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Native Foot PTY */}
                  <div className="hig-dual-surfaces">
                    {(['light', 'dark'] as const).map((m) => (
                      <div key={m} className="hig-terminal-showcase" data-hi0-theme={m}>
                        <div className="hig-mini-window__bar">
                          <span className="hig-mini-window__brand">
                            <AppIcon app={FIRST_PARTY_APPS[1]} size={18} />
                            <span>Terminal</span>
                          </span>
                          <span className="hig-mini-window__pill" />
                          <span className="hig-mini-window__ctrl">— □ ×</span>
                        </div>
                        <div className="hig-terminal-showcase__body">
                          <div>
                            <span className="t-blue">shelluser@hi0</span>:
                            <span className="t-dim">~/workspace</span>$ git status --short
                          </div>
                          <div className="t-green"> M packages/design-system/tokens.json</div>
                          <div className="t-green"> M apps/space-console/public/brand.md</div>
                          <div>
                            <span className="t-blue">shelluser@hi0</span>:
                            <span className="t-dim">~/workspace</span>${' '}
                            <span className="t-cursor" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* SSOT 4-Target Pipeline */}
                  <div className="hig-pipeline">
                    <div className="hig-pipe-source">
                      <Terminal size={16} aria-hidden="true" />
                      <div>
                        <strong>{HI0_BRAND_SPEC.endpoints.tokensSource}</strong>
                        <span>云海双生表面 · 色彩 · 字体 · 圆角 · 终端 ANSI 唯一真相源</span>
                      </div>
                    </div>
                    <div className="hig-pipe-targets">
                      {HI0_BRAND_SPEC.ssotTargets.map((target) => (
                        <div key={target.id} className="hig-card">
                          <strong>{target.name}</strong>
                          <code>{target.output}</code>
                          <span className="bb-pipe-role">{target.role}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* Agent Quick-Access Footer */}
            <footer className="hig-footer">
              <div className="bb-footer-meta">
                <strong>Hi0 Design System · HIG v{HI0_BRAND_SPEC.version}</strong>
                <span>Cloud &amp; Abyss · Human + Agent Dual-Readable</span>
              </div>

              <div className="bb-footer-links">
                <a
                  className="hig-btn"
                  href={HI0_BRAND_SPEC.endpoints.markdown}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileCode2 size={12} aria-hidden="true" />
                  <span>/brand.md</span>
                </a>
                <a
                  className="hig-btn"
                  href={HI0_BRAND_SPEC.endpoints.json}
                  target="_blank"
                  rel="noreferrer"
                >
                  <FileJson size={12} aria-hidden="true" />
                  <span>/brand.json</span>
                </a>
                <button
                  type="button"
                  className="hig-copy-cmd"
                  onClick={() => copyToken('pnpm design:build && pnpm design:check')}
                >
                  {copiedToken === 'pnpm design:build && pnpm design:check' ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  <code>pnpm design:build &amp;&amp; pnpm design:check</code>
                </button>
              </div>
            </footer>
          </div>
        </div>
      </main>
    </div>
  );
}
