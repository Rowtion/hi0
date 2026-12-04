import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Menu, Moon, Sun, X } from 'lucide-react';
import tokens from '../../../../packages/design-system/tokens.json';
import { Hi0Wordmark } from '../components/Hi0BootLogo';
import {
  AllComponentsPage,
  AlertPage,
  BadgePage,
  ButtonPage,
  COMPONENT_LIST,
  DialogPage,
  EmptyStatePage,
  InputPage,
  PasswordPage,
  SegmentedPage,
  SelectPage,
  SwitchPage,
  TextareaPage,
  TooltipPage,
} from './pages/ComponentsPages';
import {
  CodeBlock,
  ColorPage,
  IconsPage,
  LayoutPage,
  TypographyPage,
} from './pages/FoundationsPages';
import './design-system.css';

export interface DesignSystemShowcaseProps {
  standalone?: boolean;
}

type ThemeMode = 'light' | 'dark';

interface NavEntry {
  id: string;
  label: string;
  group: string;
}

const NAV_GROUPS: Array<{ group: string; items: Array<{ id: string; label: string }> }> = [
  {
    group: 'Overview',
    items: [{ id: 'overview', label: 'Introduction' }],
  },
  {
    group: 'Foundations',
    items: [
      { id: 'foundations/color', label: 'Color' },
      { id: 'foundations/typography', label: 'Typography' },
      { id: 'foundations/layout', label: 'Layout & Radius' },
      { id: 'foundations/icons', label: 'Icons' },
    ],
  },
  {
    group: 'Components',
    items: [
      { id: 'components', label: 'All Components' },
      ...COMPONENT_LIST.map((c) => ({ id: c.id, label: c.name })),
    ],
  },
  {
    group: 'SDK',
    items: [{ id: 'sdk', label: 'WebApp SDK & Tokens' }],
  },
];

const FLAT_NAV: NavEntry[] = NAV_GROUPS.flatMap((g) =>
  g.items.map((item) => ({ ...item, group: g.group })),
);

function readPageFromHash(): string {
  if (typeof window === 'undefined') return 'overview';
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return 'overview';
  if (raw === 'primitives') return 'components';
  return FLAT_NAV.some((item) => item.id === raw) ? raw : 'overview';
}

function OverviewPage({ onNavigate }: { onNavigate: (id: string) => void }) {
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Hi0 Design System</h1>
        <p>
          Hi0 桌面操作系统的统一设计规范与组件库（v{tokens.meta.version}）。所有色彩、尺寸、圆角与跨端样式均由单一真源 tokens.json 编译生成。
        </p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>System Rules</h2>
          <span className="ds-section__meta">Desktop HIG 2.0</span>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Dimension</th>
                <th>Specification</th>
                <th>Enforcement</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Themes</td>
                <td><code>Cloud</code>（浅色）与 <code>Abyss</code>（深色）双主题同级</td>
                <td><code>pnpm design:check</code> WCAG AA 校验</td>
              </tr>
              <tr>
                <td>Control Heights</td>
                <td><code>sm 28px</code> · <code>md 32px</code> · <code>lg 36px</code></td>
                <td>禁止回归 44/50px Web 触屏高度</td>
              </tr>
              <tr>
                <td>Radii</td>
                <td><code>6px</code> 内嵌 · <code>8px</code> 控件 · <code>12px</code> 面板 · <code>16px</code> 弹窗</td>
                <td>全部原语绑定 <code>--radius-*</code></td>
              </tr>
              <tr>
                <td>UI Entry</td>
                <td><code>apps/space-console/src/ui</code>（12 个官方原语）</td>
                <td>CI 拦截绕过入口或反向依赖业务</td>
              </tr>
              <tr>
                <td>WebApp SDK</td>
                <td><code>/sdk/hi0-app.css</code>（容器内置与 Agent 生成 Web App）</td>
                <td>与宿主机共享 <code>tokens.json</code></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Compiled Targets</h2>
          <span className="ds-section__meta">pnpm design:build</span>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Surface</th>
                <th>Artifact</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Host Console &amp; UI Primitives</td>
                <td><code>apps/space-console/src/styles/generated-tokens.css</code></td>
              </tr>
              <tr>
                <td>Container WebApp SDK</td>
                <td><code>container/configs/hi0-app.css</code> (<code>/sdk/hi0-app.css</code>)</td>
              </tr>
              <tr>
                <td>Container GTK4 / GTK3 / Qt</td>
                <td><code>container/configs/gtk-4.0-*.css</code> · <code>gtk-*.css</code> · <code>qt-*.qss</code></td>
              </tr>
              <tr>
                <td>Container Foot Terminal</td>
                <td><code>container/configs/foot-*.ini</code></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Quick Start</h2>
        </div>
        <div className="ds-dir-grid">
          <button type="button" className="ds-dir-card" onClick={() => onNavigate('foundations/color')}>
            <div className="ds-dir-card__top">
              <strong>Color Tokens</strong>
              <code>22 tokens</code>
            </div>
            <span>Cloud 与 Abyss 语义色板，点击即复制 CSS 变量。</span>
          </button>
          <button type="button" className="ds-dir-card" onClick={() => onNavigate('components/button')}>
            <div className="ds-dir-card__top">
              <strong>12 Primitives</strong>
              <code>src/ui</code>
            </div>
            <span>交互式原语矩阵，覆盖所有尺寸、禁用与错误状态。</span>
          </button>
          <button type="button" className="ds-dir-card" onClick={() => onNavigate('sdk')}>
            <div className="ds-dir-card__top">
              <strong>WebApp SDK</strong>
              <code>/sdk/hi0-app.css</code>
            </div>
            <span>容器内 Web App 一行样式接入，自动跟随系统深浅色。</span>
          </button>
        </div>
      </section>
    </div>
  );
}

function SdkPage() {
  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>WebApp SDK &amp; Tokens</h1>
        <p>容器内内置应用与 Agent 动态生成的 Web App 只需引入一行样式表，即可自动继承 Cloud / Abyss 双主题与桌面控件刻度。</p>
      </header>

      <section className="ds-section">
        <h2>Include Stylesheet</h2>
        <CodeBlock code={`<link rel="stylesheet" href="/sdk/hi0-app.css" />`} />
      </section>

      <section className="ds-section">
        <h2>Available SDK Classes</h2>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Modifiers</th>
                <th>Height / Radius</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>.hi0-btn</code></td>
                <td><code>--primary</code> <code>--ghost</code> <code>--danger</code> <code>--sm</code> <code>--lg</code></td>
                <td><code>28 / 32 / 36px</code> · <code>8px</code></td>
              </tr>
              <tr>
                <td><code>.hi0-input</code> / <code>.hi0-select</code></td>
                <td><code>:focus</code> <code>:disabled</code></td>
                <td><code>32px</code> · <code>8px</code></td>
              </tr>
              <tr>
                <td><code>.hi0-textarea</code></td>
                <td><code>:focus</code> <code>:disabled</code></td>
                <td><code>88px min</code> · <code>8px</code></td>
              </tr>
              <tr>
                <td><code>.hi0-seg</code> / <code>.hi0-seg__btn</code></td>
                <td><code>[aria-pressed="true"]</code></td>
                <td><code>32px</code> · <code>8px / 6px</code></td>
              </tr>
              <tr>
                <td><code>.hi0-badge</code></td>
                <td><code>--info</code> <code>--success</code> <code>--warning</code> <code>--danger</code></td>
                <td><code>22px</code> · <code>pill</code></td>
              </tr>
              <tr>
                <td><code>.hi0-alert</code></td>
                <td><code>--info</code> <code>--success</code> <code>--warning</code> <code>--danger</code></td>
                <td><code>12px</code> radius</td>
              </tr>
              <tr>
                <td><code>.hi0-card</code> / <code>.hi0-empty</code></td>
                <td>—</td>
                <td><code>12px</code> radius</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <h2>Machine-Readable Endpoints</h2>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>Purpose</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><a className="ds-foot-link" href="/tokens.json" target="_blank" rel="noreferrer">/tokens.json</a></td>
                <td>唯一设计变量 JSON 真源</td>
              </tr>
              <tr>
                <td><a className="ds-foot-link" href="/sdk/hi0-app.css" target="_blank" rel="noreferrer">/sdk/hi0-app.css</a></td>
                <td>编译后的容器 WebApp CSS SDK</td>
              </tr>
              <tr>
                <td><a className="ds-foot-link" href="/brand.md" target="_blank" rel="noreferrer">/brand.md</a></td>
                <td>Markdown 规范摘要</td>
              </tr>
              <tr>
                <td><a className="ds-foot-link" href="/brand.json" target="_blank" rel="noreferrer">/brand.json</a></td>
                <td>结构化规范 JSON</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <h2>Maintenance Commands</h2>
        <CodeBlock code={`pnpm design:build && pnpm design:check\npnpm design:site:deploy`} />
      </section>
    </div>
  );
}

export function DesignSystemShowcase({ standalone = false }: DesignSystemShowcaseProps = {}) {
  const mainRef = useRef<HTMLDivElement | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [page, setPage] = useState<string>(() => readPageFromHash());
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    const onHashChange = () => {
      setPage(readPageFromHash());
      mainRef.current?.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = (next: string) => {
    setPage(next);
    setDrawerOpen(false);
    if (typeof window !== 'undefined') {
      const targetHash = next === 'overview' ? '' : `#${next}`;
      if (window.location.hash !== targetHash) {
        window.history.pushState(null, '', targetHash || window.location.pathname);
      }
      mainRef.current?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    }
  };

  const currentNav = FLAT_NAV.find((item) => item.id === page) ?? FLAT_NAV[0];

  const renderPage = () => {
    switch (page) {
      case 'foundations/color':
        return <ColorPage />;
      case 'foundations/typography':
        return <TypographyPage />;
      case 'foundations/layout':
        return <LayoutPage />;
      case 'foundations/icons':
        return <IconsPage />;
      case 'components':
        return <AllComponentsPage onNavigate={navigate} />;
      case 'components/button':
        return <ButtonPage />;
      case 'components/badge':
        return <BadgePage />;
      case 'components/alert':
        return <AlertPage />;
      case 'components/input':
        return <InputPage />;
      case 'components/textarea':
        return <TextareaPage />;
      case 'components/password':
        return <PasswordPage />;
      case 'components/select':
        return <SelectPage />;
      case 'components/switch':
        return <SwitchPage />;
      case 'components/segmented':
        return <SegmentedPage />;
      case 'components/tooltip':
        return <TooltipPage />;
      case 'components/dialog':
        return <DialogPage />;
      case 'components/empty':
        return <EmptyStatePage />;
      case 'sdk':
        return <SdkPage />;
      default:
        return <OverviewPage onNavigate={navigate} />;
    }
  };

  return (
    <div className="ds-shell" data-hi0-theme={theme}>
      {drawerOpen ? <div className="ds-backdrop" onClick={() => setDrawerOpen(false)} /> : null}

      <aside className="ds-sidebar" data-open={drawerOpen} aria-label="Design System Navigation">
        <div className="ds-sidebar__head">
          <a
            className="ds-brand"
            href="#overview"
            onClick={(e) => {
              e.preventDefault();
              navigate('overview');
            }}
          >
            <Hi0Wordmark style={{ height: 18, width: 'auto' }} />
            <span>Design</span>
          </a>
          <span className="ds-version">v{tokens.meta.version}</span>
        </div>

        <nav className="ds-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.group} className="ds-nav-group">
              <span className="ds-nav-group__label">{group.group}</span>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="ds-nav-item"
                  data-active={page === item.id}
                  onClick={() => navigate(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="ds-sidebar__foot">
          <a className="ds-foot-link" href="/tokens.json" target="_blank" rel="noreferrer">
            tokens.json
          </a>
          <a className="ds-foot-link" href="/sdk/hi0-app.css" target="_blank" rel="noreferrer">
            hi0-app.css
          </a>
          {standalone ? (
            <a className="ds-foot-link" href="https://hi0.app" target="_blank" rel="noreferrer">
              hi0.app <ExternalLink size={11} aria-hidden="true" />
            </a>
          ) : (
            <a className="ds-foot-link" href="/">
              Desktop <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </div>
      </aside>

      <div ref={mainRef} className="ds-main">
        <header className="ds-topbar">
          <div className="ds-breadcrumb">
            <button
              type="button"
              className="ds-menu-btn"
              aria-label="Toggle navigation"
              onClick={() => setDrawerOpen((v) => !v)}
            >
              {drawerOpen ? <X size={15} aria-hidden="true" /> : <Menu size={15} aria-hidden="true" />}
            </button>
            <span>{currentNav.group}</span>
            <span>/</span>
            <strong>{currentNav.label}</strong>
          </div>

          <div className="ds-topbar__actions">
            <button
              type="button"
              className="ds-theme-toggle"
              aria-label="Switch theme"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            >
              {theme === 'light' ? (
                <>
                  <Moon size={13} aria-hidden="true" />
                  <span>Abyss</span>
                </>
              ) : (
                <>
                  <Sun size={13} aria-hidden="true" />
                  <span>Cloud</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="ds-content">{renderPage()}</main>
      </div>
    </div>
  );
}
