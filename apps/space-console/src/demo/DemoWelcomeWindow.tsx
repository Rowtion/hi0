import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Film,
  Globe,
  Minus,
  Plug,
  X,
} from 'lucide-react';
import { useI18n, type LocaleId } from '../i18n';
import { BUILTIN_AGENT_META, type BuiltinClientId } from '../onboarding/ai-agents';
import type { LiveActivityEntry } from '../AgentActivityDrawer';
import {
  buildDemoUnifiedPrompt,
  type DemoDirectorState,
  type DemoLiveScenarioId,
} from './demo-helpers';
import './demo-welcome.css';

export type DemoWelcomeTab = 'connect' | 'runs';

interface DemoShowcaseRun {
  id: 'vscode-ide-loop' | 'web-research' | 'calc-modeling' | 'inkscape-diagram';
  titleEn: string;
  titleZh: string;
  badgeEn: string;
  badgeZh: string;
  apps: string;
  prompt: string;
  videoUrl: string;
  posterUrl: string;
}

const DEMO_SHOWCASE_RUNS: readonly DemoShowcaseRun[] = [
  {
    id: 'vscode-ide-loop',
    titleEn: 'VS Code + Browser',
    titleZh: 'VS Code 联调',
    badgeEn: '92 MCP steps · IDE + Browser · 35s',
    badgeZh: '92 步 MCP · IDE + 浏览器 · 35s',
    apps: 'VS Code · Terminal · Chromium',
    prompt:
      "Open /workspace/pulse-metrics in Hi0's VS Code on the left half of the desktop and run its local server (server.py on port 4173) so you can open http://127.0.0.1:4173 in Chromium on the right half side by side. First click the region filter buttons in Chromium to reproduce the broken filtering, wrong P95 latency, and overlapping KPI cards, and run the unit tests in VS Code's integrated terminal to confirm the failures. Then edit metrics.py and static/styles.css directly inside VS Code's editor to fix all bugs, save, reload Chromium to verify the clean layout and region filters live, and re-run the unit tests in VS Code's integrated terminal so all tests pass green.",
    videoUrl: 'https://hi0.app/media/demo-vscode-ide-loop.mp4',
    posterUrl: 'https://hi0.app/media/demo-vscode-ide-loop-poster.jpg',
  },
  {
    id: 'web-research',
    titleEn: 'Browser Research',
    titleZh: '浏览器调研',
    badgeEn: '57 MCP steps · 0 shell · 34s',
    badgeZh: '57 步 MCP · 0 Shell · 34s',
    apps: 'Chromium · GitHub Trending',
    prompt:
      "Use Hi0's Chromium browser directly (no curl or API calls) to browse GitHub Trending, filter by TypeScript for this week, click into the top 3 repositories to inspect their stars, licenses, recent activity, and READMEs in the browser, then open a polished interactive comparison page of those 3 projects in a new Chromium tab for me to review.",
    videoUrl: 'https://hi0.app/media/demo-web-research.mp4',
    posterUrl: 'https://hi0.app/media/demo-web-research-poster.jpg',
  },
  {
    id: 'calc-modeling',
    titleEn: 'Calc Pointer',
    titleZh: 'Calc 指针建模',
    badgeEn: '101 MCP steps · 45 pointer ops · 39s',
    badgeZh: '101 步 MCP · 45 次指针 · 39s',
    apps: 'LibreOffice Calc · Direct Pointer',
    prompt:
      "Use Hi0's LibreOffice Calc directly (no Python or script generation) to build a polished Q1–Q4 SaaS channel revenue model: type the 4 channels and quarterly figures into the sheet, enter real SUM, growth-rate, and share formulas and drag/fill them across rows, format headers and currency/percentage cells via the toolbar, drag-select the data range to insert a clean chart positioned neatly beside or below the table, and finish by editing one Q4 figure so I can watch the formulas and chart update live.",
    videoUrl: 'https://hi0.app/media/demo-calc-modeling.mp4',
    posterUrl: 'https://hi0.app/media/demo-calc-modeling-poster.jpg',
  },
  {
    id: 'inkscape-diagram',
    titleEn: 'Inkscape Vector',
    titleZh: 'Inkscape 架构图',
    badgeEn: '423 MCP steps · 241 pointer ops · 39s',
    badgeZh: '423 步 MCP · 241 次指针 · 39s',
    apps: 'Inkscape 1.4 · Pure GUI Canvas',
    prompt:
      'Use Hi0\'s Inkscape GUI directly (no Python, shell, or manual SVG file editing) to design a clean, publication-grade "Local AI Agent Runtime" architecture diagram on the canvas: draw a bold header title, create 4 crisp color-coded rounded cards (MCP Client, Hub & Input Lock, Wayland Compositor, Isolated GUI Apps) with clear labels, connect them with neat arrows using Inkscape\'s drawing tools, drag-select and align the layout cleanly with balanced spacing, and export the finished diagram as a PNG.',
    videoUrl: 'https://hi0.app/media/demo-inkscape-diagram.mp4',
    posterUrl: 'https://hi0.app/media/demo-inkscape-diagram-poster.jpg',
  },
] as const;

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
  activityEntries,
  recentMcpClients,
}: DemoWelcomeWindowProps) {
  const { locale, setLocale, locales } = useI18n();
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  const [langOpen, setLangOpen] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<DemoShowcaseRun['id']>('vscode-ide-loop');
  const [copiedRunPrompt, setCopiedRunPrompt] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const activeRun =
    DEMO_SHOWCASE_RUNS.find((item) => item.id === selectedRunId) ?? DEMO_SHOWCASE_RUNS[0];

  const localeBadge = useMemo(() => {
    if (locale === 'zh-Hans') return '简';
    if (locale === 'zh-Hant') return '繁';
    if (locale === 'pt-BR') return 'PT';
    return locale.toUpperCase().slice(0, 2);
  }, [locale]);

  useEffect(() => {
    if (!langOpen) return;
    const onDown = (e: PointerEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [langOpen]);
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

  const handleCopyRunPrompt = useCallback(async (promptText: string) => {
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedRunPrompt(true);
      window.setTimeout(() => setCopiedRunPrompt(false), 2200);
    } catch {
      // Ignore clipboard failures
    }
  }, []);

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
            if ((e.target as HTMLElement).closest('button, .hi0-dw-lang-wrap')) return;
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
          <div className="hi0-dw-brand">
            <span className="hi0-dw-brand-dot" aria-hidden="true" />
            <span className="hi0-dw-brand-name">Hi0</span>
          </div>

          <div className="hi0-dw-tabs" role="tablist" aria-label={isZh ? '视图切换' : 'Views'}>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'connect'}
              className="hi0-dw-tab"
              data-active={activeTab === 'connect' ? 'true' : undefined}
              onClick={() => onTabChange('connect')}
            >
              <Plug size={12.5} aria-hidden="true" />
              <span>{isZh ? '接入我的 AI' : 'Connect AI'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'runs'}
              className="hi0-dw-tab"
              data-active={activeTab === 'runs' ? 'true' : undefined}
              onClick={() => onTabChange('runs')}
            >
              <Film size={12.5} aria-hidden="true" />
              <span>{isZh ? '真实实跑' : 'Real Runs'}</span>
            </button>
          </div>

          <div className="hi0-dw-win-right">
            <div ref={langMenuRef} className="hi0-dw-lang-wrap">
              <button
                type="button"
                className="hi0-dw-lang-btn"
                aria-label={isZh ? '切换语言' : 'Switch language'}
                aria-haspopup="menu"
                aria-expanded={langOpen}
                onClick={() => setLangOpen((prev) => !prev)}
              >
                <Globe size={13.5} aria-hidden="true" />
                <span>{localeBadge}</span>
              </button>
              {langOpen ? (
                <div className="hi0-dw-lang-menu" role="menu" aria-label={isZh ? '语言列表' : 'Languages'}>
                  {locales.map((opt) => {
                    const active = opt.id === locale;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        className="hi0-dw-lang-item"
                        data-active={active ? 'true' : undefined}
                        onClick={() => {
                          setLangOpen(false);
                          void setLocale(opt.id as LocaleId, { persist: true });
                        }}
                      >
                        <span>{opt.autonym}</span>
                        {active ? <Check size={12.5} aria-hidden="true" /> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
            <div className="hi0-dw-win-controls">
              <button
                type="button"
                className="hi0-dw-win-btn"
                aria-label={isZh ? '收起窗口' : 'Minimize'}
                title={isZh ? '收起' : 'Minimize'}
                onClick={onClose}
              >
                <Minus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="hi0-dw-win-btn hi0-dw-win-btn--close"
                aria-label={isZh ? '关闭窗口' : 'Close'}
                title={isZh ? '关闭' : 'Close'}
                onClick={onClose}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Window Body */}
        <div className="hi0-dw-body">
          {activeTab === 'runs' ? (
            <div className="hi0-dw-pane" data-pane="runs">
              <div className="hi0-dw-runs-head">
                <div>
                  <h1 className="hi0-dw-title">
                    {isZh ? '零脚本真实桌面实操' : 'Real Zero-Script Agent Runs'}
                  </h1>
                  <p className="hi0-dw-sub">
                    {isZh
                      ? '干净外部 Agent 接到一句原话后全程在真软件内完成，0 次 Shell 偷懒。'
                      : 'Executed end-to-end inside real desktop apps from one prompt — 0 shell shortcuts.'}
                  </p>
                </div>
                <div className="hi0-dw-run-switch" role="tablist">
                  {DEMO_SHOWCASE_RUNS.map((run) => {
                    const selected = run.id === activeRun.id;
                    return (
                      <button
                        key={run.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        className="hi0-dw-run-pill"
                        data-active={selected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedRunId(run.id);
                          setCopiedRunPrompt(false);
                        }}
                      >
                        {isZh ? run.titleZh : run.titleEn}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="hi0-dw-run-stage">
                <video
                  key={activeRun.id}
                  className="hi0-dw-run-video"
                  src={activeRun.videoUrl}
                  poster={activeRun.posterUrl}
                  autoPlay
                  muted
                  loop
                  controls
                  playsInline
                  preload="metadata"
                />
              </div>

              <div className="hi0-dw-run-foot">
                <div className="hi0-dw-run-meta">
                  <strong>{activeRun.apps}</strong>
                  <span>·</span>
                  <span>{isZh ? activeRun.badgeZh : activeRun.badgeEn}</span>
                </div>
                <div className="hi0-dw-run-actions">
                  <button
                    type="button"
                    className="hi0-dw-watch-btn"
                    onClick={() => void handleCopyRunPrompt(activeRun.prompt)}
                  >
                    {copiedRunPrompt ? <Check size={12.5} aria-hidden="true" /> : <Copy size={12.5} aria-hidden="true" />}
                    <span>
                      {copiedRunPrompt
                        ? isZh
                          ? '已复制原话'
                          : 'Copied'
                        : isZh
                          ? '复制提示词'
                          : 'Copy Prompt'}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="hi0-dw-primary-btn"
                    onClick={() => onTabChange('connect')}
                  >
                    <Plug size={12.5} aria-hidden="true" />
                    <span>{isZh ? '接入 AI 亲自跑' : 'Connect AI to Try'}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="hi0-dw-pane" data-pane="connect">
            <div className="hi0-dw-connect-head">
              <h1 className="hi0-dw-title">
                {isZh ? '接入你的 AI' : 'Connect Your AI'}
              </h1>
              <p className="hi0-dw-sub">
                {isZh
                  ? '复制提示词发给任意 Agent，直接在隔离的 120 FPS 桌面实时运行。'
                  : 'Paste this prompt into any agent to run live on this isolated 120 FPS desktop.'}
              </p>
            </div>

            <AgentOrbMarqueeCompact />

            <div className="hi0-dw-prompt-card">
              <div className="hi0-dw-prompt-top">
                <span className="hi0-dw-prompt-label">
                  {isZh ? '统一自接入提示词' : 'One-Click MCP Connect Prompt'}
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
                <>
                  <span className="hi0-dw-status-left">
                    <span className="hi0-dw-pulse-dot" aria-hidden="true" />
                    <span>
                      {isZh
                        ? '等待外部 AI 接入… 或直接关闭窗口试用桌面'
                        : 'Listening for your AI… or close to explore the desktop'}
                    </span>
                  </span>
                  <button type="button" className="hi0-dw-watch-btn" onClick={onClose}>
                    {isZh ? '进入桌面' : 'Explore Desktop'}
                  </button>
                </>
              )}
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
