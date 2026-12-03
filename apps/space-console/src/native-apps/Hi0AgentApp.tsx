import {
  Blocks,
  Brain,
  Clock,
  FileText,
  Folder,
  FolderOpen,
  PanelRight,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LiveWorkspaceOutput } from '../AgentActivityDrawer';
import { AgentAvatar } from '../chat/AgentAvatar';
import { AgentComposer } from '../chat/AgentComposer';
import { AgentMessageList } from '../chat/AgentMessageList';
import { AgentSettingsSection } from '../chat/AgentSettingsSection';
import type { AgentAttachment, SystemAgentController } from '../chat/useSystemAgent';
import { ZeroMemoryPanel } from './ZeroMemoryPanel';
import { ZeroOnboardingFlow } from './ZeroOnboardingFlow';
import { useI18n, type MessageKey } from '../i18n';

export type AgentAppRoute =
  | { type: 'home' }
  | { type: 'daily' }
  | { type: 'thread'; id: string }
  | { type: 'memory' }
  | { type: 'schedules' }
  | { type: 'plugins' }
  | { type: 'settings' };

interface ReminderItem {
  id: string;
  title: string;
  prompt: string;
  enabled: boolean;
  schedule: { kind: 'once'; runAt: string } | { kind: 'interval'; everyMinutes: number };
  nextRunAt: string | null;
}

interface SkillItem {
  id: string;
  name: string;
  description: string;
  path: string;
}

interface McpServerItem {
  id: string;
  name: string;
  transport: 'http' | 'stdio';
  url?: string;
  command?: string;
  enabled: boolean;
  toolCount?: number;
}

interface HiNudgeEntry {
  id: string;
  scopeKey: string;
  agentName: string;
  createdAt: string;
}

export interface Hi0AgentAppProps {
  controller: SystemAgentController;
  requestedRoute?: { route: AgentAppRoute; seq: number } | null;
  recentOutputs?: LiveWorkspaceOutput[];
  onOpenSettings: () => void;
  onOpenOutput?: (path: string) => void;
}

const HOME_CHIP_KEYS: readonly MessageKey[] = [
  'agentApp.chip.home1',
  'agentApp.chip.home2',
  'agentApp.chip.home3',
];
const THREAD_CHIP_KEYS: readonly MessageKey[] = [
  'agentApp.chip.thread1',
  'agentApp.chip.thread2',
  'agentApp.chip.thread3',
];

export function Hi0AgentApp({
  controller,
  requestedRoute = null,
  recentOutputs = [],
  onOpenSettings,
  onOpenOutput,
}: Hi0AgentAppProps) {
  const { t, tp } = useI18n();
  const [route, setRoute] = useState<AgentAppRoute>({ type: 'home' });
  const [targetSpaceId, setTargetSpaceId] = useState<string>('sp-research');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [homeDraft, setHomeDraft] = useState('');
  const [homeAttachments, setHomeAttachments] = useState<AgentAttachment[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [hiNudges, setHiNudges] = useState<HiNudgeEntry[]>([]);

  // Utility tabs real backend state
  const [replayOnboarding, setReplayOnboarding] = useState(false);
  const [reflectModelDraft, setReflectModelDraft] = useState('');
  const [reflectSavedNotice, setReflectSavedNotice] = useState<string | null>(null);

  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [mcpServers, setMcpServers] = useState<McpServerItem[]>([]);
  const [pluginFilter, setPluginFilter] = useState<'all' | 'Skill' | 'MCP'>('all');

  const streamRef = useRef<HTMLDivElement>(null);
  const streamInnerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastReqSeqRef = useRef(0);
  const nudgeSeqRef = useRef(0);
  const shouldPinBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);

  const {
    status,
    onboarding,
    onboardingLoaded,
    memoryReflectModel,
    memoryRevision,
    dailyMessages,
    dailyPreviewText,
    dailyDraft,
    setDailyDraft,
    dailyAttachments,
    addDailyAttachment,
    removeDailyAttachment,
    spaces,
    threads,
    threadMessagesById,
    threadPreviewById,
    threadDraftById,
    setThreadDraft,
    threadAttachmentsById,
    addThreadAttachment,
    removeThreadAttachment,
    sendError,
    loadThread,
    createThread,
    uploadFile,
    sendDailyMessage,
    sendThreadMessage,
    triggerHiTap,
    cancelTurn,
    markDailyRead,
    completeOnboarding,
    undoMemoryReceipt,
    saveMemoryReflectModel,
  } = controller;

  useEffect(() => {
    setReflectModelDraft(memoryReflectModel);
  }, [memoryReflectModel]);

  useEffect(() => {
    if (spaces.length > 0 && !spaces.some((s) => s.id === targetSpaceId)) {
      setTargetSpaceId(spaces[0].id);
    }
  }, [spaces, targetSpaceId]);

  useEffect(() => {
    if (!requestedRoute || requestedRoute.seq === lastReqSeqRef.current) return;
    lastReqSeqRef.current = requestedRoute.seq;
    setRoute(requestedRoute.route);
    if (requestedRoute.route.type === 'thread') {
      void loadThread(requestedRoute.route.id);
    }
  }, [requestedRoute, loadThread]);

  useEffect(() => {
    if (route.type === 'daily') {
      void markDailyRead(true);
    } else if (route.type === 'thread') {
      void loadThread(route.id);
    } else if (route.type === 'schedules') {
      void fetch('/api/agent/reminders')
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { ok?: boolean; reminders?: ReminderItem[] } | null) => {
          if (body?.ok && Array.isArray(body.reminders)) {
            setReminders(body.reminders);
          }
        })
        .catch(() => null);
    } else if (route.type === 'plugins') {
      void Promise.all([
        fetch('/api/agent/skills').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/api/agent/mcp').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      ]).then(([sk, mcp]) => {
        if (sk?.ok && Array.isArray(sk.skills)) setSkills(sk.skills);
        if (mcp?.ok && Array.isArray(mcp.servers)) setMcpServers(mcp.servers);
      });
    }
  }, [route, loadThread, markDailyRead]);

  const activeThreadSummary = useMemo(
    () => (route.type === 'thread' ? threads.find((t) => t.id === route.id) ?? null : null),
    [route, threads],
  );

  const activeThreadSpace = useMemo(
    () => (activeThreadSummary ? spaces.find((s) => s.id === activeThreadSummary.spaceId) ?? null : null),
    [activeThreadSummary, spaces],
  );

  const activeThreadMessages = useMemo(
    () => (route.type === 'thread' ? (threadMessagesById[route.id] ?? []) : []),
    [route, threadMessagesById],
  );

  const activeThreadArtifacts = useMemo(() => {
    const map = new Map<string, AgentAttachment>();
    for (const msg of activeThreadMessages) {
      for (const att of msg.attachments ?? []) {
        map.set(att.relPath || att.id, att);
      }
    }
    return Array.from(map.values());
  }, [activeThreadMessages]);

  const pinStreamToBottom = useCallback(() => {
    const el = streamRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
  }, []);

  useLayoutEffect(() => {
    if (route.type !== 'daily' && route.type !== 'thread') return;
    shouldPinBottomRef.current = true;
    pinStreamToBottom();
    const rafId = window.requestAnimationFrame(() => {
      if (shouldPinBottomRef.current) pinStreamToBottom();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    route,
    dailyMessages.length,
    dailyPreviewText,
    hiNudges.length,
    activeThreadMessages.length,
    threadPreviewById,
    pinStreamToBottom,
  ]);

  useEffect(() => {
    if (route.type !== 'daily' && route.type !== 'thread') return;
    const scroller = streamRef.current;
    const inner = streamInnerRef.current;
    if (!scroller || !inner) return;

    const handleScroll = () => {
      const currentTop = scroller.scrollTop;
      const distFromBottom = scroller.scrollHeight - currentTop - scroller.clientHeight;
      if (distFromBottom <= 48) {
        shouldPinBottomRef.current = true;
      } else if (currentTop < lastScrollTopRef.current - 2) {
        shouldPinBottomRef.current = false;
      }
      lastScrollTopRef.current = currentTop;
    };

    const handleMediaLoad = () => {
      if (shouldPinBottomRef.current) pinStreamToBottom();
    };

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    scroller.addEventListener('load', handleMediaLoad, true);

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (shouldPinBottomRef.current) pinStreamToBottom();
          })
        : null;
    observer?.observe(inner);

    return () => {
      scroller.removeEventListener('scroll', handleScroll);
      scroller.removeEventListener('load', handleMediaLoad, true);
      observer?.disconnect();
    };
  }, [route, pinStreamToBottom]);

  const dailyNudges = useMemo(
    () => hiNudges.filter((n) => n.scopeKey === 'daily'),
    [hiNudges],
  );

  const activeThreadNudges = useMemo(
    () => (route.type === 'thread' ? hiNudges.filter((n) => n.scopeKey === route.id) : []),
    [route, hiNudges],
  );

  const homeChips = useMemo(() => HOME_CHIP_KEYS.map((k) => t(k)), [t]);
  const threadChips = useMemo(() => THREAD_CHIP_KEYS.map((k) => t(k)), [t]);

  const dailyPreviewLine = useMemo(() => {
    const last = dailyMessages[dailyMessages.length - 1];
    if (!last) {
      const lastNudge = dailyNudges[dailyNudges.length - 1];
      return lastNudge ? t('agentApp.nudge', { name: lastNudge.agentName }) : t('agentApp.noMessages');
    }
    if (last.echoThread) return `${last.echoThread.title} · ${last.echoThread.summary}`;
    return last.content.replace(/\s+/g, ' ').trim();
  }, [dailyMessages, dailyNudges, t]);

  const agentName = status.name?.trim() || 'Zero';

  const handleStartFromHome = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? homeDraft).trim();
      const atts = overrideText !== undefined ? [] : homeAttachments;
      if (!text && atts.length === 0) return;

      const title = (text || atts[0]?.name || t('agentApp.newThreadFallback')).slice(0, 18);
      const created = await createThread(targetSpaceId, title);
      if (!created) {
        setLocalError(t('agentApp.error.createThread'));
        return;
      }
      if (overrideText === undefined) {
        setHomeDraft('');
        setHomeAttachments([]);
      }
      setRoute({ type: 'thread', id: created.id });
      await sendThreadMessage(created.id, text, atts);
    },
    [
      homeDraft,
      homeAttachments,
      targetSpaceId,
      createThread,
      sendThreadMessage,
      t,
    ],
  );

  const handleSaveReflectModel = useCallback(async () => {
    const ok = await saveMemoryReflectModel(reflectModelDraft);
    if (ok) {
      setReflectSavedNotice(t('agentApp.saved'));
      window.setTimeout(() => setReflectSavedNotice(null), 1800);
    }
  }, [reflectModelDraft, saveMemoryReflectModel, t]);

  const handleToggleReminder = useCallback(async (item: ReminderItem) => {
    const res = await fetch('/api/agent/reminders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
    }).catch(() => null);
    if (res?.ok) {
      const body = (await res.json()) as { reminders?: ReminderItem[] };
      if (Array.isArray(body.reminders)) setReminders(body.reminders);
    }
  }, []);

  const handleToggleMcp = useCallback(async (srv: McpServerItem) => {
    const res = await fetch('/api/agent/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: srv.id, enabled: !srv.enabled }),
    }).catch(() => null);
    if (res?.ok) {
      const body = (await res.json()) as { servers?: McpServerItem[] };
      if (Array.isArray(body.servers)) setMcpServers(body.servers);
    }
  }, []);

  const busy = status.state === 'thinking' || status.state === 'acting';
  const isUtilityRoute =
    route.type === 'memory' ||
    route.type === 'schedules' ||
    route.type === 'plugins' ||
    route.type === 'settings';

  const currentSpace = spaces.find((s) => s.id === targetSpaceId) ?? spaces[0];
  const latestThread = threads[0] ?? null;
  const latestOutput = recentOutputs[0] ?? null;

  const composerValue =
    route.type === 'daily'
      ? dailyDraft
      : route.type === 'thread'
        ? (threadDraftById[route.id] ?? '')
        : homeDraft;

  const composerAttachments =
    route.type === 'daily'
      ? dailyAttachments
      : route.type === 'thread'
        ? (threadAttachmentsById[route.id] ?? [])
        : homeAttachments;

  const showOnboarding = (onboardingLoaded && !onboarding.completed) || replayOnboarding;

  if (showOnboarding) {
    return (
      <div className="hi0-agent-app hi0-agent-app--onboarding">
        <ZeroOnboardingFlow
          initialName={agentName}
          initialNickname={onboarding.userNickname}
          initialAvatarUrl={status.avatarUrl}
          configured={status.configured}
          onOpenSettings={() => {
            setReplayOnboarding(false);
            setRoute({ type: 'settings' });
          }}
          onComplete={async (res) => {
            const ok = await completeOnboarding(res);
            if (ok) {
              setReplayOnboarding(false);
              setRoute({ type: 'home' });
            }
            return ok;
          }}
        />
      </div>
    );
  }

  return (
    <div className="hi0-agent-app">
      {/* Left Hi0 Navigation Split View Sidebar */}
      <aside className="hi0-agent-app__sidebar">
        {/* Prominent Standalone Daily Mainline Card (100% live-synced with Entry 1) */}
        <button
          type="button"
          className="hi0-daily-hero"
          data-active={route.type === 'daily'}
          onClick={() => {
            setDrawerOpen(false);
            setRoute({ type: 'daily' });
          }}
        >
          <span className="hi0-daily-hero__avatar">
            <AgentAvatar src={status.avatarUrl} />
            <span className="hi0-daily-hero__dot" aria-hidden="true" />
          </span>
          <span className="hi0-daily-hero__meta">
            <span className="hi0-daily-hero__top">
              <span className="hi0-daily-hero__title">{t('agentApp.dailyTitle')}</span>
            </span>
            <span className="hi0-daily-hero__preview">{dailyPreviewLine}</span>
          </span>
        </button>

        <div className="hi0-ag-divider" />

        {/* Spaces & Project Threads */}
        <div className="hi0-ag-sec-head">
          <span className="hi0-ag-sec-label">{t('agentApp.spacesHeading')}</span>
          <div className="hi0-ag-sec-actions">
            <button
              type="button"
              className="hi0-ag-icon-btn"
              data-active={searchOpen}
              title={t('agentApp.searchThreads')}
              aria-label={t('agentApp.searchThreads')}
              onClick={() => {
                setSearchOpen((v) => !v);
                setSearchQuery('');
              }}
            >
              <Search size={13.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hi0-ag-icon-btn"
              title={t('agentApp.newThread')}
              aria-label={t('agentApp.newThread')}
              onClick={() => {
                setDrawerOpen(false);
                setRoute({ type: 'home' });
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            >
              <Plus size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        {searchOpen ? (
          <div className="hi0-ag-search">
            <input
              type="search"
              aria-label={t('agentApp.searchPlaceholder')}
              placeholder={t('agentApp.searchPlaceholder')}
              value={searchQuery}
              onChange={(ev) => setSearchQuery(ev.target.value)}
            />
          </div>
        ) : null}

        <div className="hi0-ag-spaces">
          {spaces.map((sp) => {
            const q = searchQuery.trim().toLowerCase();
            const spaceThreads = threads.filter(
              (th) =>
                th.spaceId === sp.id &&
                (!q || th.title.toLowerCase().includes(q) || sp.name.toLowerCase().includes(q)),
            );
            if (q && spaceThreads.length === 0) return null;

            return (
              <div key={sp.id}>
                <div className="hi0-ag-space-head">
                  <span className="hi0-ag-space-left">
                    <Folder size={13.5} aria-hidden="true" />
                    <span className="hi0-ag-space-name">{sp.name}</span>
                  </span>
                  <button
                    type="button"
                    className="hi0-ag-space-add"
                    title={t('agentApp.newThreadInSpaceTitle', { name: sp.name })}
                    aria-label={t('agentApp.newThreadInSpaceAria', { name: sp.name })}
                    onClick={() => {
                      setTargetSpaceId(sp.id);
                      setDrawerOpen(false);
                      setRoute({ type: 'home' });
                      requestAnimationFrame(() => inputRef.current?.focus());
                    }}
                  >
                    <Plus size={12.5} aria-hidden="true" />
                  </button>
                </div>
                <div className="hi0-ag-threads">
                  {spaceThreads.length === 0 ? (
                    <div className="hi0-ag-thread-empty">{t('agentApp.emptyThreads')}</div>
                  ) : (
                    spaceThreads.map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        className="hi0-ag-thread-btn"
                        data-active={route.type === 'thread' && route.id === th.id}
                        onClick={() => setRoute({ type: 'thread', id: th.id })}
                      >
                        <span className="hi0-ag-thread-title">{th.title}</span>
                        {th.unread ? <span className="hi0-ag-thread-dot" /> : null}
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* 4-Entry Expandable Icon Footer (Icon-only until clicked; click again returns to Home) */}
        <div className="hi0-ag-footer" role="tablist" aria-label={t('agentApp.footerAria')}>
          {(
            [
              { id: 'memory', label: t('agentApp.nav.memory'), icon: Brain },
              { id: 'schedules', label: t('agentApp.nav.schedules'), icon: Clock },
              { id: 'plugins', label: t('agentApp.nav.plugins'), icon: Blocks },
              { id: 'settings', label: t('agentApp.nav.settings'), icon: Settings },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = route.type === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className="hi0-ag-foot-btn"
                data-active={active}
                title={tab.label}
                aria-label={tab.label}
                aria-selected={active}
                onClick={() => {
                  setDrawerOpen(false);
                  setRoute((curr) => (curr.type === tab.id ? { type: 'home' } : { type: tab.id }));
                }}
              >
                <Icon size={14.5} aria-hidden="true" />
                <span className="hi0-ag-foot-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Center Matte Canvas */}
      <main className="hi0-agent-app__main">
        <div className="hi0-ag-topbar" data-minimal={route.type === 'home'}>
          <div className="hi0-ag-title-wrap">
            {route.type === 'daily' ? (
              <>
                <span className="hi0-ag-title">{t('agentApp.dailyTitle')}</span>
                <span className="hi0-ag-online">
                  <span className="hi0-ag-online__dot" />
                  <span>{busy ? t('agentApp.status.replying') : t('agentApp.status.online')}</span>
                </span>
              </>
            ) : route.type === 'thread' && activeThreadSummary ? (
              <>
                <span className="hi0-ag-crumb">{activeThreadSpace?.name ?? t('agentApp.spacesHeading')}</span>
                <span className="hi0-ag-crumb">/</span>
                <span className="hi0-ag-title">{activeThreadSummary.title}</span>
              </>
            ) : route.type === 'memory' ? (
              <span className="hi0-ag-title">{t('agentApp.nav.memory')}</span>
            ) : route.type === 'schedules' ? (
              <span className="hi0-ag-title">{t('agentApp.nav.schedules')}</span>
            ) : route.type === 'plugins' ? (
              <span className="hi0-ag-title">{t('agentApp.nav.plugins')}</span>
            ) : route.type === 'settings' ? (
              <span className="hi0-ag-title">{t('agentApp.nav.settings')}</span>
            ) : null}
          </div>

          <div>
            {route.type === 'thread' ? (
              <button
                type="button"
                className="hi0-ag-icon-btn"
                data-active={drawerOpen}
                title={t('agentApp.artifactsTitle')}
                aria-label={t('agentApp.artifactsTitle')}
                onClick={() => setDrawerOpen((v) => !v)}
              >
                <PanelRight size={15} aria-hidden="true" />
              </button>
            ) : route.type === 'plugins' ? (
              <div className="hi0-ag-seg" role="tablist" aria-label={t('agentApp.pluginsFilterAria')}>
                {(['all', 'Skill', 'MCP'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    data-on={pluginFilter === f}
                    onClick={() => setPluginFilter(f)}
                  >
                    {f === 'all' ? t('common.all') : f === 'Skill' ? 'Skills' : 'MCP'}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        <div ref={streamRef} className="hi0-ag-stream">
          <div ref={streamInnerRef} className="hi0-ag-stream-inner">
            {route.type === 'home' ? (
              <div className="hi0-ag-home">
                <div className="hi0-ag-hero">
                  <span className="hi0-ag-hero__avatar">
                    <AgentAvatar src={status.avatarUrl} />
                  </span>
                  <div className="hi0-ag-hero__identity">
                    <h1>{agentName}</h1>
                    <span className="hi0-ag-online">
                      <span className="hi0-ag-online__dot" />
                      <span>{busy ? t('agentApp.status.replying') : t('agentApp.status.online')}</span>
                    </span>
                  </div>
                </div>

                <div className="hi0-ag-moment-grid">
                  <button
                    type="button"
                    className="hi0-ag-moment-card"
                    onClick={() => void handleStartFromHome(t('agentApp.home.card1Prompt'))}
                  >
                    <div className="hi0-ag-moment-head">
                      <span>{t('agentApp.home.card1Head')}</span>
                    </div>
                    <div className="hi0-ag-moment-body">
                      {t('agentApp.home.card1Body')}
                    </div>
                    <div className="hi0-ag-moment-foot">
                      <span />
                      <span className="hi0-ag-moment-cta">{t('agentApp.home.card1Cta')}</span>
                    </div>
                  </button>

                  {latestThread ? (
                    <button
                      type="button"
                      className="hi0-ag-moment-card"
                      onClick={() => setRoute({ type: 'thread', id: latestThread.id })}
                    >
                      <div className="hi0-ag-moment-head">
                        <span>{t('agentApp.home.continueThreadHead')}</span>
                      </div>
                      <div className="hi0-ag-moment-body">
                        {latestThread.title}
                        {latestThread.lastPreview ? ` · ${latestThread.lastPreview}` : ''}
                      </div>
                      <div className="hi0-ag-moment-foot">
                        <span>{tp('agentApp.home.messageCount', latestThread.messageCount)}</span>
                        <span className="hi0-ag-moment-cta">{t('agentApp.home.continueCta')}</span>
                      </div>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="hi0-ag-moment-card"
                      onClick={() => void handleStartFromHome(t('agentApp.home.organizePrompt'))}
                    >
                      <div className="hi0-ag-moment-head">
                        <span>{t('agentApp.home.organizeHead')}</span>
                      </div>
                      <div className="hi0-ag-moment-body">
                        {t('agentApp.home.organizeBody')}
                      </div>
                      <div className="hi0-ag-moment-foot">
                        <span />
                        <span className="hi0-ag-moment-cta">{t('agentApp.home.organizeCta')}</span>
                      </div>
                    </button>
                  )}

                  {latestOutput ? (
                    <button
                      type="button"
                      className="hi0-ag-moment-card"
                      onClick={() => onOpenOutput?.(latestOutput.path)}
                    >
                      <div className="hi0-ag-moment-head">
                        <span>{t('agentApp.home.recentOutputHead')}</span>
                      </div>
                      <div className="hi0-ag-moment-body">{latestOutput.name}</div>
                      <div className="hi0-ag-moment-foot">
                        <span title={latestOutput.path}>
                          {latestOutput.path.replace(/^\/workspace\//, '')}
                        </span>
                        <span className="hi0-ag-moment-cta">{t('agentApp.home.openCta')}</span>
                      </div>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="hi0-ag-moment-card"
                      onClick={() => setRoute({ type: 'daily' })}
                    >
                      <div className="hi0-ag-moment-head">
                        <span>{t('agentApp.dailyTitle')}</span>
                        <span className="hi0-ag-online">
                          <span className="hi0-ag-online__dot" />
                          <span>{busy ? t('agentApp.status.replying') : t('agentApp.status.online')}</span>
                        </span>
                      </div>
                      <div className="hi0-ag-moment-body">{dailyPreviewLine}</div>
                      <div className="hi0-ag-moment-foot">
                        <span />
                        <span className="hi0-ag-moment-cta">{t('agentApp.home.enterChatCta')}</span>
                      </div>
                    </button>
                  )}
                </div>
              </div>
            ) : route.type === 'daily' ? (
              <>
                <AgentMessageList
                  messages={dailyMessages}
                  previewText={dailyPreviewText}
                  status={status}
                  onOpenSettings={() => setRoute({ type: 'settings' })}
                  onOpenThread={(tid) => setRoute({ type: 'thread', id: tid })}
                  onUndoMemoryReceipt={undoMemoryReceipt}
                  onRevealError={setLocalError}
                />
                {dailyNudges.map((nudge) => (
                  <div key={nudge.id} className="hi0-ag-nudge" role="status">
                    <span>{t('agentApp.nudge', { name: nudge.agentName })}</span>
                  </div>
                ))}
              </>
            ) : route.type === 'thread' ? (
              <>
                <AgentMessageList
                  messages={activeThreadMessages}
                  previewText={threadPreviewById[route.id] ?? ''}
                  status={status}
                  onOpenSettings={() => setRoute({ type: 'settings' })}
                  onOpenThread={(tid) => setRoute({ type: 'thread', id: tid })}
                  onUndoMemoryReceipt={undoMemoryReceipt}
                  onRevealError={setLocalError}
                />
                {activeThreadNudges.map((nudge) => (
                  <div key={nudge.id} className="hi0-ag-nudge" role="status">
                    <span>{t('agentApp.nudge', { name: nudge.agentName })}</span>
                  </div>
                ))}
              </>
            ) : route.type === 'memory' ? (
              <ZeroMemoryPanel
                agentName={agentName}
                spaces={spaces}
                memoryRevision={memoryRevision}
                onUndoReceipt={undoMemoryReceipt}
              />
            ) : route.type === 'schedules' ? (
              <div className="hi0-ag-list">
                {reminders.length === 0 ? (
                  <div className="hi0-ag-card">
                    <div className="hi0-ag-card__title">{t('agentApp.schedules.empty')}</div>
                  </div>
                ) : (
                  reminders.map((rem) => (
                    <div key={rem.id} className="hi0-ag-card">
                      <div>
                        <div className="hi0-ag-card__title">{rem.title || t('agentApp.schedules.untitled')}</div>
                        <div className="hi0-ag-card__meta">
                          {rem.schedule.kind === 'interval'
                            ? t('agentApp.schedules.everyMinutes', { count: rem.schedule.everyMinutes })
                            : t('agentApp.schedules.runAt', { time: rem.schedule.runAt })}
                          {rem.prompt ? ` · ${rem.prompt}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="hi0-ag-switch"
                        data-on={rem.enabled}
                        aria-label={t('agentApp.schedules.toggleAria', { title: rem.title })}
                        onClick={() => void handleToggleReminder(rem)}
                      />
                    </div>
                  ))
                )}
              </div>
            ) : route.type === 'plugins' ? (
              <div className="hi0-ag-list">
                {(pluginFilter === 'all' || pluginFilter === 'Skill') &&
                  skills.map((sk) => (
                    <div key={sk.id} className="hi0-ag-card">
                      <div>
                        <div className="hi0-ag-card__title">
                          {sk.name}
                          <span className="hi0-ag-tag" data-kind="Skill">
                            Skill
                          </span>
                        </div>
                        <div className="hi0-ag-card__meta">{sk.description || sk.path}</div>
                      </div>
                    </div>
                  ))}
                {(pluginFilter === 'all' || pluginFilter === 'MCP') &&
                  mcpServers.map((srv) => (
                    <div key={srv.id} className="hi0-ag-card">
                      <div>
                        <div className="hi0-ag-card__title">
                          {srv.name}
                          <span className="hi0-ag-tag" data-kind="MCP">
                            MCP
                          </span>
                        </div>
                        <div className="hi0-ag-card__meta">
                          {srv.transport === 'http' ? srv.url : srv.command}
                          {typeof srv.toolCount === 'number'
                            ? ` · ${tp('agentApp.plugins.toolCount', srv.toolCount)}`
                            : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="hi0-ag-switch"
                        data-on={srv.enabled}
                        aria-label={t('agentApp.plugins.toggleAria', { name: srv.name })}
                        onClick={() => void handleToggleMcp(srv)}
                      />
                    </div>
                  ))}
                {skills.length === 0 && mcpServers.length === 0 ? (
                  <div className="hi0-ag-card">
                    <div className="hi0-ag-card__title">{t('agentApp.plugins.empty')}</div>
                    <button type="button" className="hi0-ag-primary-btn" onClick={onOpenSettings}>
                      {t('agentApp.plugins.manageConnections')}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : route.type === 'settings' ? (
              <div className="hi0-ag-list">
                <div className="hi0-ag-settings-embed arc-ui">
                  <AgentSettingsSection
                    settingsOpen={route.type === 'settings'}
                    onChanged={() => {
                      void controller.refreshState();
                    }}
                  />
                </div>

                <div className="hi0-ag-card hi0-ag-card--col">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div>
                      <div className="hi0-ag-card__title">{t('agentApp.settings.reflectTitle')}</div>
                      <div className="hi0-ag-card__meta">
                        {t('agentApp.settings.reflectMeta')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="hi0-ag-primary-btn"
                      onClick={() => void handleSaveReflectModel()}
                    >
                      {reflectSavedNotice ?? t('common.save')}
                    </button>
                  </div>
                  <input
                    type="text"
                    className="hi0-mem-input"
                    aria-label={t('agentApp.settings.reflectAria')}
                    placeholder={t('agentApp.settings.reflectPlaceholder')}
                    value={reflectModelDraft}
                    onChange={(ev) => setReflectModelDraft(ev.target.value)}
                  />
                </div>

                <div className="hi0-ag-card">
                  <div>
                    <div className="hi0-ag-card__title">{t('agentApp.settings.onboardingTitle')}</div>
                    <div className="hi0-ag-card__meta">{t('agentApp.settings.onboardingMeta')}</div>
                  </div>
                  <button
                    type="button"
                    className="hi0-mem-btn-ghost"
                    onClick={() => setReplayOnboarding(true)}
                  >
                    {t('agentApp.settings.reopen')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Unified Above-Composer Hi Tap + Quick Chips & Matte Composer */}
        {!isUtilityRoute ? (
          <div className="hi0-ag-composer-dock">
            <AgentComposer
              inputRef={inputRef}
              value={composerValue}
              onChange={(next) => {
                if (route.type === 'daily') setDailyDraft(next);
                else if (route.type === 'thread') setThreadDraft(route.id, next);
                else setHomeDraft(next);
              }}
              onSubmit={() => {
                setLocalError(null);
                if (route.type === 'daily') {
                  void sendDailyMessage(undefined, { dialogOpen: true });
                } else if (route.type === 'thread') {
                  void sendThreadMessage(route.id);
                } else {
                  void handleStartFromHome();
                }
              }}
              onHiTap={() => {
                setLocalError(null);
                shouldPinBottomRef.current = true;
                const scopeKey = route.type === 'thread' ? route.id : 'daily';
                nudgeSeqRef.current += 1;
                setHiNudges((prev) => [
                  ...prev,
                  {
                    id: `hi-nudge-${Date.now()}-${nudgeSeqRef.current}`,
                    scopeKey,
                    agentName,
                    createdAt: new Date().toISOString(),
                  },
                ]);
                if (route.type !== 'thread' && route.type !== 'daily') {
                  setRoute({ type: 'daily' });
                }
                void triggerHiTap({ dialogOpen: true });
              }}
              quickChips={route.type === 'thread' ? threadChips : homeChips}
              onQuickChip={(text) => {
                setLocalError(null);
                if (route.type === 'daily') {
                  void sendDailyMessage(text, { dialogOpen: true });
                } else if (route.type === 'thread') {
                  void sendThreadMessage(route.id, text);
                } else {
                  void handleStartFromHome(text);
                }
              }}
              attachments={composerAttachments}
              onUploadFile={async (file) => {
                const att = await uploadFile(file);
                if (!att) return;
                if (route.type === 'daily') addDailyAttachment(att);
                else if (route.type === 'thread') addThreadAttachment(route.id, att);
                else setHomeAttachments((prev) => [...prev, att]);
              }}
              onRemoveAttachment={(id) => {
                if (route.type === 'daily') removeDailyAttachment(id);
                else if (route.type === 'thread') removeThreadAttachment(route.id, id);
                else setHomeAttachments((prev) => prev.filter((a) => a.id !== id));
              }}
              busy={busy}
              queuedCount={status.queuedCount}
              onCancel={() => void cancelTurn()}
              placeholder={
                route.type === 'daily'
                  ? t('agentApp.composer.dailyPlaceholder', { name: agentName })
                  : route.type === 'thread' && activeThreadSummary
                    ? t('agentApp.composer.threadPlaceholder', { title: activeThreadSummary.title })
                    : t('agentApp.composer.homePlaceholder', {
                        space: currentSpace?.name ?? t('agentApp.spacesHeading'),
                      })
              }
              contextSlot={
                route.type === 'home' && currentSpace ? (
                  <button
                    type="button"
                    className="hi0-ag-ctx-pill"
                    title={t('agentApp.composer.switchSpaceTitle')}
                    onClick={() => {
                      const idx = spaces.findIndex((s) => s.id === currentSpace.id);
                      const next = spaces[(idx + 1) % spaces.length];
                      if (next) setTargetSpaceId(next.id);
                    }}
                  >
                    <FolderOpen size={12.5} aria-hidden="true" />
                    <span>{t('agentApp.composer.spaceBadge', { name: currentSpace.name })}</span>
                  </button>
                ) : null
              }
              errorText={localError ?? sendError}
            />
          </div>
        ) : null}
      </main>

      {/* Optional Right Artifacts Drawer for Active Thread */}
      {route.type === 'thread' && drawerOpen ? (
        <aside className="hi0-ag-drawer" aria-label={t('agentApp.artifactsTitle')}>
          <div className="hi0-ag-drawer__head">
            <span>{t('agentApp.artifactsTitle')}</span>
            <button
              type="button"
              className="hi0-ag-icon-btn"
              title={t('agentApp.drawer.collapse')}
              aria-label={t('agentApp.drawer.collapseAria')}
              onClick={() => setDrawerOpen(false)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <div className="hi0-ag-drawer__body">
            {activeThreadArtifacts.length === 0 ? (
              <div className="hi0-ag-thread-empty">{t('agentApp.drawer.empty')}</div>
            ) : (
              activeThreadArtifacts.map((att) => (
                <button
                  key={att.id}
                  type="button"
                  className="hi0-ag-art-card"
                  onClick={() => onOpenOutput?.(att.relPath)}
                >
                  <span className="hi0-ag-art-name">
                    <FileText size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 5 }} />
                    {att.name}
                  </span>
                  <span className="hi0-ag-art-meta">{att.relPath}</span>
                </button>
              ))
            )}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
