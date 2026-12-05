import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Hand,
  Image as ImageIcon,
  Layers,
  Monitor,
  Palette,
  Play,
  Plug,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { BUILTIN_AGENT_META, type BuiltinClientId } from '../onboarding/ai-agents';
import type { LiveActivityEntry } from '../AgentActivityDrawer';
import {
  buildDemoUnifiedPrompt,
  getDemoLiveScenarios,
  type DemoDirectorState,
  type DemoLiveScenarioCard,
  type DemoLiveScenarioId,
} from './demo-helpers';
import './demo-welcome.css';

export type DemoWelcomeTab = 'replays' | 'connect';

export interface DemoWelcomeWindowProps {
  open: boolean;
  activeTab: DemoWelcomeTab;
  onTabChange: (tab: DemoWelcomeTab) => void;
  onClose: () => void;
  demoMcpUrl: string | null;
  demoDirectorState: DemoDirectorState | null;
  activityEntries: readonly LiveActivityEntry[];
  recentMcpClients: ReadonlyArray<{ name: string; lastSeenAt: number }>;
  onRunReplay: (id: DemoLiveScenarioId) => void;
}

const MARQUEE_ROW_1: readonly BuiltinClientId[] = [
  'claude-code',
  'codex',
  'antigravity',
  'cursor',
  'claude-desktop',
  'windsurf',
  'opencode',
  'openclaw',
  'vscode',
];

const MARQUEE_ROW_2: readonly BuiltinClientId[] = [
  'gemini-cli',
  'cline',
  'kiro',
  'kimi-code',
  'trae',
  'workbuddy',
  'codebuddy',
  'qoder',
  'qwen-code',
  'dsh',
];

const INTERNAL_DEMO_CLIENT_IDS = new Set([
  '',
  'admin',
  'hi0-demo',
  'hi0 demo agent',
  'hi0-builtin',
  'hi0',
]);

function isExternalAgentName(raw: string | undefined): boolean {
  if (!raw) return false;
  return !INTERNAL_DEMO_CLIENT_IDS.has(raw.trim().toLowerCase());
}

function renderScenarioIcon(icon: DemoLiveScenarioCard['icon']) {
  switch (icon) {
    case 'palette':
      return <Palette size={16} aria-hidden="true" />;
    case 'image':
      return <ImageIcon size={16} aria-hidden="true" />;
    case 'chart':
      return <BarChart3 size={16} aria-hidden="true" />;
    case 'code':
      return <Code2 size={16} aria-hidden="true" />;
  }
}

function AgentOrbMarqueeCompact() {
  const rows: ReadonlyArray<{ id: string; dir: 'left' | 'right'; duration: string; ids: readonly BuiltinClientId[] }> = [
    { id: 'r1', dir: 'left', duration: '38s', ids: MARQUEE_ROW_1 },
    { id: 'r2', dir: 'right', duration: '44s', ids: MARQUEE_ROW_2 },
  ];

  return (
    <div className="hi0-dw-marquee" aria-hidden="true">
      {rows.map((row) => (
        <div key={row.id} className="hi0-dw-marquee__viewport">
          <div
            className={`hi0-dw-marquee__track hi0-dw-marquee__track--${row.dir}`}
            style={{ ['--dw-orb-duration' as string]: row.duration }}
          >
            {[0, 1].map((dup) => (
              <div key={dup} className="hi0-dw-marquee__group">
                {row.ids.map((id) => {
                  const meta = BUILTIN_AGENT_META[id];
                  return (
                    <div key={`${dup}-${id}`} className="hi0-dw-orb-item">
                      <span className={`hi0-dw-orb ${meta.avClass}`}>
                        <img
                          src={meta.iconUrl}
                          alt=""
                          className={
                            meta.invertIcon
                              ? 'hi0-dw-orb-icon hi0-dw-orb-icon--invert'
                              : 'hi0-dw-orb-icon'
                          }
                          draggable={false}
                        />
                      </span>
                      <span className="hi0-dw-orb-label">{meta.name}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function DemoWelcomeWindow({
  open,
  activeTab,
  onTabChange,
  onClose,
  demoMcpUrl,
  demoDirectorState,
  activityEntries,
  recentMcpClients,
  onRunReplay,
}: DemoWelcomeWindowProps) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  const scenarios = useMemo(() => getDemoLiveScenarios(locale), [locale]);
  const completedSet = useMemo(
    () => new Set<DemoLiveScenarioId>(demoDirectorState?.completedIds ?? []),
    [demoDirectorState?.completedIds],
  );

  const unifiedPrompt = useMemo(
    () => buildDemoUnifiedPrompt(demoMcpUrl, locale),
    [demoMcpUrl, locale],
  );

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const autoClosedForClientRef = useRef<string | null>(null);

  // Detect any real external AI agent that connected & called tools on this live container
  const connectedExternalAgent = useMemo(() => {
    for (const ent of activityEntries) {
      const candidate = (ent.userDisplayName || ent.client || ent.userId || '').trim();
      if (isExternalAgentName(candidate) && isExternalAgentName(ent.userId)) {
        return { name: candidate, active: ent.status === 'running' };
      }
    }
    for (const c of recentMcpClients) {
      const name = (c.name || '').trim();
      if (isExternalAgentName(name)) {
        return { name, active: false };
      }
    }
    return null;
  }, [activityEntries, recentMcpClients]);

  // Auto-minimize once when a real external agent starts running on the desktop
  useEffect(() => {
    if (!open || !connectedExternalAgent) return;
    if (autoClosedForClientRef.current === connectedExternalAgent.name) return;
    if (!connectedExternalAgent.active) return;
    autoClosedForClientRef.current = connectedExternalAgent.name;
    const timer = window.setTimeout(() => {
      onClose();
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [open, connectedExternalAgent, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleCopyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(unifiedPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2600);
    } catch {
      // Fallback copy via textarea
      const ta = document.createElement('textarea');
      ta.value = unifiedPrompt;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedPrompt(true);
        window.setTimeout(() => setCopiedPrompt(false), 2600);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }, [unifiedPrompt]);

  const handleCopyUrl = useCallback(async () => {
    const url = (demoMcpUrl || '').trim();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      // Ignore clipboard failures
    }
  }, [demoMcpUrl]);

  if (!open) return null;

  return (
    <div className="hi0-dw-layer" role="dialog" aria-modal="false" aria-label="Hi0 Online Demo">
      <div
        className="hi0-dw-window"
        style={
          dragOffset.x !== 0 || dragOffset.y !== 0
            ? { transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)` }
            : undefined
        }
      >
        {/* Native-style draggable window titlebar */}
        <header
          className="hi0-dw-titlebar"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragStateRef.current = {
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              originX: dragOffset.x,
              originY: dragOffset.y,
            };
          }}
          onPointerMove={(e) => {
            const st = dragStateRef.current;
            if (!st || st.pointerId !== e.pointerId) return;
            const dx = Math.max(-360, Math.min(360, st.originX + (e.clientX - st.startX)));
            const dy = Math.max(-180, Math.min(220, st.originY + (e.clientY - st.startY)));
            setDragOffset({ x: dx, y: dy });
          }}
          onPointerUp={(e) => {
            if (dragStateRef.current?.pointerId === e.pointerId) {
              dragStateRef.current = null;
            }
          }}
        >
          <div className="hi0-dw-lights">
            <button
              type="button"
              className="hi0-dw-light hi0-dw-light--close"
              aria-label={isZh ? '关闭窗口' : 'Close window'}
              title={isZh ? '关闭窗口' : 'Close'}
              onClick={onClose}
            />
            <button
              type="button"
              className="hi0-dw-light hi0-dw-light--min"
              aria-label={isZh ? '收起窗口' : 'Minimize window'}
              title={isZh ? '收起' : 'Minimize'}
              onClick={onClose}
            />
          </div>

          <div className="hi0-dw-tabs" role="tablist" aria-label={isZh ? '演示模式切换' : 'Demo guide tabs'}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'replays'}
              className="hi0-dw-tab"
              data-active={activeTab === 'replays'}
              onClick={() => onTabChange('replays')}
            >
              <Play size={11.5} aria-hidden="true" />
              <span>{isZh ? '认识 Hi0 · 实时演示' : 'Overview & Replays'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'connect'}
              className="hi0-dw-tab"
              data-active={activeTab === 'connect'}
              onClick={() => onTabChange('connect')}
            >
              <Plug size={11.5} aria-hidden="true" />
              <span>{isZh ? '接入我的 AI' : 'Connect Your AI'}</span>
              {connectedExternalAgent ? <span className="hi0-dw-tab__dot" aria-hidden="true" /> : null}
            </button>
          </div>

          <span className="hi0-dw-title-spacer" aria-hidden="true" />
        </header>

        {/* Window Body */}
        <div className="hi0-dw-body">
          {activeTab === 'replays' ? (
            <div className="hi0-dw-pane" data-pane="replays">
              <div className="hi0-dw-hero">
                <h1 className="hi0-dw-title">
                  {isZh ? '给任意 AI Agent 的真实 Linux 桌面' : 'Real Linux Desktop for Any AI Agent'}
                </h1>
                <p className="hi0-dw-sub">
                  {isZh
                    ? '你正在浏览器里直连一台真实容器内的 Wayland 桌面：真实软件、双通道控制、随时人机接管。'
                    : 'You are connected live to a real Wayland Linux desktop in this container — real apps, semantic control, instant takeover.'}
                </p>
                <div className="hi0-dw-chips">
                  <span className="hi0-dw-chip">
                    <Monitor size={12} aria-hidden="true" />
                    <span>{isZh ? '真 GIMP · LibreOffice · VS Code' : 'Real GIMP · LibreOffice · VS Code'}</span>
                  </span>
                  <span className="hi0-dw-chip">
                    <Layers size={12} aria-hidden="true" />
                    <span>Wayland + CDP + AT-SPI2</span>
                  </span>
                  <span className="hi0-dw-chip">
                    <Hand size={12} aria-hidden="true" />
                    <span>{isZh ? '随时点击 Take Over 接管' : 'Instant Human Takeover'}</span>
                  </span>
                </div>
              </div>

              <div className="hi0-dw-section">
                <div className="hi0-dw-section-head">
                  <span className="hi0-dw-section-title">
                    {isZh ? '4 个可观看的实时演示（脚本回放）' : '4 Watchable Live Replays'}
                  </span>
                  <span className="hi0-dw-honest-badge">
                    {isZh
                      ? '真软件实时运行 · 非视频 · 可随时接管'
                      : 'Scripted on real apps · Not a video · Take Over anytime'}
                  </span>
                </div>

                <div className="hi0-dw-grid">
                  {scenarios.map((sc) => {
                    const done = completedSet.has(sc.id);
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        className="hi0-dw-card"
                        data-done={done ? 'true' : undefined}
                        onClick={() => {
                          onClose();
                          onRunReplay(sc.id);
                        }}
                      >
                        <span
                          className="hi0-dw-card__icon"
                          style={{
                            color: sc.accent,
                            background: `${sc.accent}1a`,
                            borderColor: `${sc.accent}33`,
                          }}
                        >
                          {renderScenarioIcon(sc.icon)}
                        </span>
                        <span className="hi0-dw-card__copy">
                          <span className="hi0-dw-card__title-row">
                            <span className="hi0-dw-card__title">{sc.title}</span>
                            <span className="hi0-dw-card__tag">{sc.tag}</span>
                          </span>
                          <span className="hi0-dw-card__sub">{sc.subtitle}</span>
                        </span>
                        <span className="hi0-dw-card__play" aria-hidden="true">
                          {done ? <CheckCircle2 size={14} className="hi0-dw-done-ico" /> : <Play size={12.5} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="hi0-dw-cta-bar">
                <div className="hi0-dw-cta-copy">
                  <span className="hi0-dw-cta-title">
                    {isZh ? '想让自己的 AI 亲手接管这台桌面？' : 'Want your own AI to drive this live desktop?'}
                  </span>
                  <span className="hi0-dw-cta-sub">
                    {isZh
                      ? '无需安装任何本地软件，复制一段提示词粘贴给你的 AI 即可实时运行。'
                      : 'No install needed — copy one prompt and paste it to your AI agent.'}
                  </span>
                </div>
                <button
                  type="button"
                  className="hi0-dw-primary-btn"
                  onClick={() => onTabChange('connect')}
                >
                  <span>{isZh ? '接入我的 AI' : 'Connect Your AI'}</span>
                  <ArrowRight size={13.5} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <div className="hi0-dw-pane" data-pane="connect">
              <div className="hi0-dw-connect-head">
                <h1 className="hi0-dw-title">
                  {isZh ? '让你的 AI 亲手接管这台桌面' : 'Let Your Own AI Drive This Desktop'}
                </h1>
                <p className="hi0-dw-sub">
                  {isZh
                    ? '支持 Claude Code、Codex、Cursor、Antigravity、OpenClaw 等任意 Agent — 复制下方统一提示词直接发给它，连上后它会自动在桌面执行首秀任务。'
                    : 'Works with Claude Code, Codex, Cursor, Antigravity, OpenClaw & any MCP agent — copy one prompt below, paste it to your AI, and watch it act live.'}
                </p>
              </div>

              <AgentOrbMarqueeCompact />

              <div className="hi0-dw-prompt-card">
                <div className="hi0-dw-prompt-top">
                  <span className="hi0-dw-prompt-label">
                    {isZh ? '统一自接入 + 首秀任务提示词' : 'One-Click Connect & Live Task Prompt'}
                  </span>
                  {demoMcpUrl ? (
                    <button
                      type="button"
                      className="hi0-dw-url-copy"
                      onClick={() => void handleCopyUrl()}
                    >
                      {copiedUrl ? <Check size={11.5} aria-hidden="true" /> : <Copy size={11.5} aria-hidden="true" />}
                      <span>
                        {copiedUrl
                          ? isZh
                            ? '已复制 MCP 地址'
                            : 'MCP URL Copied'
                          : isZh
                            ? '仅复制 MCP 地址'
                            : 'Copy MCP URL'}
                      </span>
                    </button>
                  ) : null}
                </div>

                <pre className="hi0-dw-prompt-preview">{unifiedPrompt}</pre>

                <div className="hi0-dw-prompt-actions">
                  <button
                    type="button"
                    className="hi0-dw-primary-btn hi0-dw-primary-btn--wide"
                    onClick={() => void handleCopyPrompt()}
                  >
                    {copiedPrompt ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    <span>
                      {copiedPrompt
                        ? isZh
                          ? '已复制！直接粘贴发给你的 AI'
                          : 'Copied! Paste Directly to Your AI'
                        : isZh
                          ? '一键复制给你的 AI'
                          : 'Copy Prompt for Your AI'}
                    </span>
                  </button>
                </div>
              </div>

              <div
                className="hi0-dw-status-bar"
                data-connected={connectedExternalAgent ? 'true' : 'false'}
                role="status"
                aria-live="polite"
              >
                {connectedExternalAgent ? (
                  <>
                    <span className="hi0-dw-status-left">
                      <CheckCircle2 size={14} className="hi0-dw-done-ico" aria-hidden="true" />
                      <span>
                        {isZh
                          ? `已接入 ${connectedExternalAgent.name} — 正在桌面实时执行！`
                          : `Connected: ${connectedExternalAgent.name} — live on your desktop!`}
                      </span>
                    </span>
                    <button type="button" className="hi0-dw-watch-btn" onClick={onClose}>
                      {isZh ? '切回桌面观看' : 'Watch on Desktop'}
                    </button>
                  </>
                ) : (
                  <span className="hi0-dw-status-left">
                    <span className="hi0-dw-pulse-dot" aria-hidden="true" />
                    <span>
                      {isZh
                        ? '正在监听外部 Agent 接入… 粘贴提示词后，你的 AI 会自动出现在顶部灵动岛并开始画画'
                        : 'Listening for your AI agent… Once pasted, it will appear in the Dynamic Island and start acting live'}
                    </span>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
