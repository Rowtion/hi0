import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import tokens from '../../../../../packages/design-system/tokens.json';
import {
  AppIcon,
  SystemGuideIcon,
  SystemLauncherIcon,
  SystemSettingsIcon,
  SystemStoreIcon,
} from '../../AppIcon';
import { SegmentedControl } from '../../ui';

const FIRST_PARTY_APPS = [
  { id: 'files', title: 'Files', kind: 'builtin' as const, installed: true },
  { id: 'foot', title: 'Terminal', kind: 'builtin' as const, installed: true },
  { id: 'celluloid', title: 'Videos', kind: 'builtin' as const, installed: true },
  { id: 'notes', title: 'Notes', kind: 'builtin' as const, installed: true },
  { id: 'preview', title: 'Preview', kind: 'builtin' as const, installed: true },
  { id: 'calculator', title: 'Calculator', kind: 'catalog' as const, installed: true },
  { id: 'webapp-draw-guess', title: 'Draw & Guess', kind: 'webapp' as const, installed: true },
];

function TokenCopyButton({
  token,
  copied,
  onCopy,
}: {
  token: string;
  copied: string | null;
  onCopy: (text: string) => void;
}) {
  return (
    <button type="button" className="ds-token-btn" onClick={() => onCopy(token)} title={`Copy ${token}`}>
      <span>{token}</span>
      {copied === token ? <Check size={12} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
    </button>
  );
}

export function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ds-code-wrap">
      <pre className="ds-code">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        className="ds-copy-btn"
        aria-label="Copy code"
        onClick={() => {
          void navigator.clipboard?.writeText(code);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1400);
        }}
      >
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      </button>
    </div>
  );
}

export function ColorPage() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(text);
    window.setTimeout(() => setCopied((cur) => (cur === text ? null : cur)), 1400);
  };

  const L = tokens.themes.light;
  const D = tokens.themes.dark;

  const surfaceRows = [
    ['--hi0-canvas', L.surface.canvas, D.surface.canvas, '应用工作区底色'],
    ['--hi0-chrome', L.surface.chrome, D.surface.chrome, '窗口标题栏与工具栏'],
    ['--hi0-sidebar', L.surface.sidebar, D.surface.sidebar, '左侧导航栏'],
    ['--hi0-sunken', L.surface.sunken, D.surface.sunken, '凹槽、禁用态、分段底座'],
    ['--hi0-card', L.surface.card, D.surface.card, '主内容卡片与阅读表面'],
    ['--hi0-control', L.surface.control, D.surface.control, '按钮、输入框默认表面'],
    ['--hi0-control-hover', L.surface.controlHover, D.surface.controlHover, '控件悬停态'],
    ['--hi0-control-active', L.surface.controlActive, D.surface.controlActive, '控件按下与激活态'],
    ['--hi0-overlay', L.surface.overlay, D.surface.overlay, '菜单、Tooltip、Dialog 浮层'],
  ] as const;

  const inkBorderRows = [
    ['--hi0-ink-strong', L.ink.strong, D.ink.strong, '标题与强强调文字'],
    ['--hi0-ink', L.ink.primary, D.ink.primary, '默认正文与控件文字'],
    ['--hi0-ink-secondary', L.ink.secondary, D.ink.secondary, '次级标签与辅助说明'],
    ['--hi0-ink-tertiary', L.ink.tertiary, D.ink.tertiary, '弱元信息与占位符'],
    ['--hi0-border-subtle', L.border.subtle, D.border.subtle, '极细内部分隔'],
    ['--hi0-border', L.border.default, D.border.default, '默认控件与卡片描边'],
    ['--hi0-border-strong', L.border.strong, D.border.strong, '悬停边界与浮层外框'],
  ] as const;

  const semanticRows = [
    ['--hi0-accent', L.accent.base, D.accent.base, '主按钮、焦点框、选中态'],
    ['--hi0-accent-hover', L.accent.hover, D.accent.hover, '主按钮悬停'],
    ['--hi0-accent-soft', L.accent.soft, D.accent.soft, '信息提示底色与焦点柔环'],
    ['--hi0-success', L.signal.success, D.signal.success, '在线与完成状态'],
    ['--hi0-warning', L.signal.warning, D.signal.warning, '锁定与风险提醒'],
    ['--hi0-danger', L.signal.danger, D.signal.danger, '错误与不可逆危险操作'],
  ] as const;

  const renderTable = (rows: ReadonlyArray<readonly [string, string, string, string]>) => (
    <div className="ds-table-wrap">
      <table className="ds-table">
        <thead>
          <tr>
            <th>Token</th>
            <th>Light (Cloud)</th>
            <th>Dark (Abyss)</th>
            <th>Usage</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, light, dark, usage]) => (
            <tr key={name}>
              <td>
                <TokenCopyButton token={name} copied={copied} onCopy={copy} />
              </td>
              <td>
                <span className="ds-swatch-cell">
                  <span className="ds-swatch-dot" style={{ background: light }} />
                  {light}
                </span>
              </td>
              <td>
                <span className="ds-swatch-cell">
                  <span className="ds-swatch-dot" style={{ background: dark }} />
                  {dark}
                </span>
              </td>
              <td>{usage}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Color</h1>
        <p>所有颜色由 packages/design-system/tokens.json 编译生成，浅色（Cloud）与深色（Abyss）共用同一语义变量，文本对比度均通过 WCAG AA 校验。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Surfaces</h2>
          <span className="ds-section__meta">9 semantic layers</span>
        </div>
        {renderTable(surfaceRows)}
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Ink &amp; Borders</h2>
          <span className="ds-section__meta">WCAG AA &ge; 4.5:1</span>
        </div>
        {renderTable(inkBorderRows)}
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Accent &amp; Signals</h2>
          <span className="ds-section__meta">Interactive &amp; status</span>
        </div>
        {renderTable(semanticRows)}
      </section>
    </div>
  );
}

export function TypographyPage() {
  const scaleRows = [
    ['--text-eyebrow', tokens.typography.scale.eyebrow, '分组标题、极小标签', 600],
    ['--text-caption', tokens.typography.scale.caption, 'Badge、Tooltip、校验提示', 500],
    ['--text-control', tokens.typography.scale.control, 'Button、Input、Select、菜单项（默认桌面控件字号）', 500],
    ['--text-small', tokens.typography.scale.small, '大号按钮、卡片标题、次级正文', 500],
    ['--text-body', tokens.typography.scale.body, '阅读正文与对话消息', 400],
    ['--text-title', tokens.typography.scale.title, '弹窗与区块标题', 600],
    ['--text-section', tokens.typography.scale.section, '一级页面标题', 600],
  ] as const;

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Typography</h1>
        <p>完全使用系统原生字体栈（macOS SF Pro / PingFang、Windows Segoe UI / YaHei、Linux Noto CJK），不依赖在线字体。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Type Scale</h2>
          <span className="ds-section__meta">11px – 22px</span>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Size</th>
                <th>Sample</th>
              </tr>
            </thead>
            <tbody>
              {scaleRows.map(([token, size, sample, weight]) => (
                <tr key={token}>
                  <td><code>{token}</code></td>
                  <td><code>{size}</code></td>
                  <td style={{ fontSize: size, fontWeight: weight, color: 'var(--hi0-ink-strong)' }}>
                    {sample}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Font Families</h2>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Stack</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>--font-ui</code></td>
                <td style={{ fontSize: 12, color: 'var(--hi0-ink-secondary)' }}>{tokens.typography.fontUi}</td>
              </tr>
              <tr>
                <td><code>--font-mono</code></td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--hi0-ink-secondary)' }}>
                  {tokens.typography.fontMono}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function LayoutPage() {
  const spaces = Object.entries(tokens.space);
  const radii = [
    ['--radius-xs', tokens.radius.xs, '内嵌胶囊 / 菜单项'],
    ['--radius-sm', tokens.radius.sm, 'Button / Input / Select'],
    ['--radius-md', tokens.radius.md, 'Card / Alert / Dropdown'],
    ['--radius-lg', tokens.radius.lg, 'Dialog 弹窗'],
    ['--radius-xl', tokens.radius.xl, '大容器面板'],
  ] as const;

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Layout, Spacing &amp; Radius</h1>
        <p>桌面级紧凑尺寸刻度。所有交互原语严格遵循 28 / 32 / 36px 高度与 6 / 8 / 12 / 16px 圆角阶梯。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Desktop Control Heights</h2>
          <span className="ds-section__meta">tokens.control.height</span>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Size</th>
                <th>Token</th>
                <th>Value</th>
                <th>Usage</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>sm</code></td>
                <td><code>--hi0-control-h-sm</code></td>
                <td><code>{tokens.control.height.sm}</code></td>
                <td>紧凑按钮、下拉菜单项、Switch 行高、弹窗关闭键</td>
              </tr>
              <tr>
                <td><code>md</code></td>
                <td><code>--hi0-control-h-md</code></td>
                <td><code>{tokens.control.height.md}</code></td>
                <td>默认按钮、Input、PasswordField、Select 触发器、SegmentedControl</td>
              </tr>
              <tr>
                <td><code>lg</code></td>
                <td><code>--hi0-control-h-lg</code></td>
                <td><code>{tokens.control.height.lg}</code></td>
                <td>引导页或主确认区的大号按钮</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Border Radius</h2>
        </div>
        <div className="ds-radius-grid">
          {radii.map(([token, val, label]) => (
            <div key={token} className="ds-radius-box" style={{ borderRadius: val }}>
              <strong>{val}</strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>Spacing Scale</h2>
          <span className="ds-section__meta">4px base unit</span>
        </div>
        <div className="ds-table-wrap">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Token</th>
                <th>Value</th>
                <th>Scale</th>
              </tr>
            </thead>
            <tbody>
              {spaces.map(([k, val]) => (
                <tr key={k}>
                  <td><code>--space-{k}</code></td>
                  <td><code>{val}</code></td>
                  <td>
                    <div className="ds-bar" style={{ width: val }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function IconsPage() {
  const [size, setSize] = useState('48');
  const px = Number(size);

  return (
    <div className="ds-page">
      <header className="ds-page-head">
        <h1>Icons</h1>
        <p>第一方系统图标采用无底板（Borderless）轮廓绘制，UI 图标统一使用 Lucide，禁用廉价 AI 装饰图标。</p>
      </header>

      <section className="ds-section">
        <div className="ds-section__head">
          <h2>First-Party System Icons</h2>
          <SegmentedControl
            label="图标尺寸"
            value={size}
            onValueChange={setSize}
            options={[
              { value: '24', label: '24px' },
              { value: '36', label: '36px' },
              { value: '48', label: '48px' },
              { value: '64', label: '64px' },
            ]}
          />
        </div>

        <div className="ds-stage">
          <div className="ds-icon-grid">
            <div className="ds-icon-cell">
              <SystemLauncherIcon size={px} />
              <span>Launcher</span>
            </div>
            <div className="ds-icon-cell">
              <SystemSettingsIcon size={px} />
              <span>Settings</span>
            </div>
            <div className="ds-icon-cell">
              <SystemStoreIcon size={px} />
              <span>Store</span>
            </div>
            <div className="ds-icon-cell">
              <SystemGuideIcon size={px} />
              <span>Guide</span>
            </div>
            {FIRST_PARTY_APPS.map((app) => (
              <div key={app.id} className="ds-icon-cell">
                <AppIcon app={app} size={px} />
                <span>{app.title}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
