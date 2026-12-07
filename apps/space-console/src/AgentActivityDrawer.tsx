import { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActionTier,
  ActivityHighlightKind,
  ActivityHighlightPoint,
  ActivitySummaryI18n,
  ControlState,
  ErrorCode,
} from '@hi0/protocol';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileArchive,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Hand,
  LoaderCircle,
  Lock,
  LockOpen,
  Maximize2,
  Play,
  ScrollText,
  Square,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { ArcBadge, ArcButton, ArcSegmentedControl } from './ui/arc';
import { openInFinder } from './chat/space-types';
import { MacScrollArea } from './components/MacScrollArea';
import { t, useI18n, type LocaleId, type MessageKey } from './i18n';
import { formatActivitySummary } from './lib/activity-summary';
import { BUILTIN_AGENT_META, type BuiltinClientId } from './onboarding/ai-agents';
import {
  StarterPlaybookSheet,
  type ConnectedExternalClient,
} from './onboarding/StarterPlaybookSheet';
import type { DemoDirectorState, DemoLiveScenarioId } from './demo/demo-helpers';

export interface LiveActivityHighlight {
  actionId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  space: 'viewport_logical';
  kind?: ActivityHighlightKind;
  from?: ActivityHighlightPoint;
  to?: ActivityHighlightPoint;
  points?: ActivityHighlightPoint[];
  durationMs?: number;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  tier?: ActionTier;
  tool?: string;
  summary?: string;
  summaryI18n?: ActivitySummaryI18n;
}

export interface LiveActivityEntry {
  actionId: string;
  client: string;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  tier: ActionTier;
  tool: string;
  summary: string;
  summaryI18n?: ActivitySummaryI18n;
  command?: string;
  cwd?: string;
  savedPath?: string;
  strokeCount?: number;
  status: 'running' | 'ok' | 'error' | 'blocked';
  startedAt: number;
  finishedAt?: number;
  elapsedMs?: number;
  exitCode?: number;
  errorCode?: ErrorCode;
  errorMessage?: string;
  outputTail: string;
  workspaceDiff?: string[];
  highlight?: LiveActivityHighlight;
}

export interface LiveWorkspaceOutput {
  path: string;
  name: string;
  area: 'out' | 'downloads' | 'user';
  size: number;
  mtimeMs: number;
  isDirectory: boolean;
  ownerUserId?: string;
  ownerDisplayName?: string;
  ownerColor?: string;
}

export interface BlockedAgentNotice {
  actionId: string;
  client: string;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  tool: string;
  summary: string;
  summaryI18n?: ActivitySummaryI18n;
  at: number;
}

export interface AgentActivityDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  requestedTab?: { tab: 'stream' | 'outputs'; seq: number } | null;
  controlState: ControlState;
  controlLocked?: boolean;
  agentStageActive?: boolean;
  entries: LiveActivityEntry[];
  recentOutputs: LiveWorkspaceOutput[];
  unseenOutputsCount?: number;
  recentClientCount: number;
  blockedNotice: BlockedAgentNotice | null;
  onDismissBlocked: () => void;
  onClearActivity: () => void;
  onHandback: () => void;
  onTakeover: () => void;
  onLockHuman: () => void;
  onUnlockHuman?: () => void;
  onOpenOutput: (path: string) => void;
  onViewOutputs?: () => void;
  onExpandWindow?: (initialView?: 'stream' | 'gallery') => void;
  shellRunsCount?: number;
  runningShellCount?: number;
  onOpenShellWindow?: () => void;
  /** L1 First-Run Starter Playbook attached seamlessly beneath Dynamic Island */
  demoMode?: boolean;
  demoDirectorState?: DemoDirectorState | null;
  onRunDemoScenario?: (id: DemoLiveScenarioId) => void;
  onDemoUnsupported?: (reason?: string) => void;
  starterActive?: boolean;
  starterOpen?: boolean;
  connectedClients?: ConnectedExternalClient[];
  onStarterOpenChange?: (open: boolean) => void;
  onStarterDismiss?: () => void;
  onOpenConnectAgents?: () => void;
  onOpenGuide?: () => void;
}

const DRAWER_STREAM_PREVIEW_LIMIT = 8;
const DRAWER_IMAGE_PREVIEW_LIMIT = 6;
const DRAWER_FILE_PREVIEW_LIMIT = 6;

type ArtifactCategory = 'all' | 'images' | 'docs' | 'data' | 'code' | 'media' | 'logs' | 'other';

const ARTIFACT_CATEGORIES: ReadonlyArray<{ id: ArtifactCategory; labelKey: MessageKey }> = [
  { id: 'all', labelKey: 'drawer.category.all' },
  { id: 'images', labelKey: 'drawer.category.images' },
  { id: 'docs', labelKey: 'drawer.category.docs' },
  { id: 'data', labelKey: 'drawer.category.data' },
  { id: 'code', labelKey: 'drawer.category.code' },
  { id: 'media', labelKey: 'drawer.category.media' },
  { id: 'logs', labelKey: 'drawer.category.logs' },
  { id: 'other', labelKey: 'drawer.category.other' },
];

interface TimelineGroup {
  key: string;
  lead: LiveActivityEntry;
  items: LiveActivityEntry[];
  totalElapsedMs: number;
  totalStrokes: number;
  summary: string;
}

const FOLDABLE_TOOLS = new Set(['ui_observe', 'ui_pointer', 'ui_act', 'app_list']);

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min}m ${rem}s`;
}

function formatClockTime(ts: number, locale?: LocaleId): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return hm;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return t('drawer.time.yesterday', { time: hm }, locale);
  }
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}

function formatFullTimestamp(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function classifyArtifact(name: string): Exclude<ArtifactCategory, 'all'> {
  const lower = name.toLowerCase();
  if (/\.(png|jpg|jpeg|webp|gif|svg|bmp|ico|tif|tiff|avif)$/i.test(lower)) return 'images';
  if (/\.(md|markdown|html|htm|pdf|docx|doc|txt|rtf|pptx|odt)$/i.test(lower)) return 'docs';
  if (/\.(csv|tsv|json|jsonl|xlsx|xls|parquet|rds|h5ad|xml|sqlite|db|feather)$/i.test(lower)) return 'data';
  if (/\.(py|r|sh|bash|zsh|js|mjs|cjs|ts|tsx|jsx|css|scss|sql|yaml|yml|toml|ipynb|go|rs|java|c|cpp|h|hpp)$/i.test(lower)) {
    return 'code';
  }
  if (/\.(mp4|webm|mov|mkv|avi|mp3|wav|flac|m4a|ogg)$/i.test(lower)) return 'media';
  if (/\.(log|out|err)$/i.test(lower)) return 'logs';
  return 'other';
}

function isImagePath(name: string): boolean {
  return classifyArtifact(name) === 'images';
}

function spaceThumbUrl(wsPath: string, mtimeMs?: number): string {
  const rel = wsPath.replace(/^\/workspace\/?/, '');
  const t = mtimeMs ? `&t=${mtimeMs}` : '';
  return `/api/space/thumb?path=${encodeURIComponent(rel)}&w=360${t}`;
}

function outputIcon(name: string) {
  const cat = classifyArtifact(name);
  if (cat === 'images') return <FileImage size={13} aria-hidden="true" />;
  if (cat === 'code') return <FileCode2 size={13} aria-hidden="true" />;
  if (cat === 'data') return <FileSpreadsheet size={13} aria-hidden="true" />;
  if (cat === 'media') return <Film size={13} aria-hidden="true" />;
  if (cat === 'logs') return <ScrollText size={13} aria-hidden="true" />;
  if (cat === 'other') return <FileArchive size={13} aria-hidden="true" />;
  return <FileText size={13} aria-hidden="true" />;
}

function resolveUserMeta(entry: Pick<LiveActivityEntry, 'userId' | 'userDisplayName' | 'userColor' | 'client'>): {
  id: string;
  label: string;
  color: string;
} {
  const id = entry.userId || entry.client || 'admin';
  const label = entry.userDisplayName || entry.client || 'Hi0 Admin';
  const color = entry.userColor || '#64748b';
  return { id, label, color };
}

function AgentPillIcon({
  userId,
  color,
  size = 13,
}: {
  userId?: string;
  color?: string;
  size?: number;
}) {
  const key = (userId || '').trim().toLowerCase();
  const meta = key in BUILTIN_AGENT_META ? BUILTIN_AGENT_META[key as BuiltinClientId] : null;
  if (meta) {
    return (
      <img
        src={meta.iconUrl}
        alt=""
        width={size}
        height={size}
        className="hi0-island__agent-icon"
        data-invert={meta.invertIcon ? 'true' : 'false'}
        aria-hidden="true"
      />
    );
  }
  return (
    <span
      className="hi0-user-pill__dot"
      style={{ backgroundColor: color || '#64748b' }}
      aria-hidden="true"
    />
  );
}

function groupTimelineEntries(entries: LiveActivityEntry[], locale?: LocaleId): TimelineGroup[] {
  const groups: TimelineGroup[] = [];
  for (const ent of entries) {
    const prev = groups[groups.length - 1];
    const entUser = ent.userId || ent.client;
    const prevUser = prev ? prev.lead.userId || prev.lead.client : null;
    const canMerge =
      prev &&
      ent.status === 'ok' &&
      prev.lead.status === 'ok' &&
      entUser === prevUser &&
      ent.tool === prev.lead.tool &&
      FOLDABLE_TOOLS.has(ent.tool) &&
      !ent.savedPath &&
      !prev.lead.savedPath &&
      !(ent.workspaceDiff && ent.workspaceDiff.length > 0) &&
      !(prev.lead.workspaceDiff && prev.lead.workspaceDiff.length > 0);

    if (canMerge) {
      prev.items.push(ent);
      prev.totalElapsedMs += ent.elapsedMs ?? 0;
      prev.totalStrokes += ent.strokeCount ?? 0;
      if (ent.tool === 'ui_pointer' && prev.totalStrokes > 0) {
        prev.summary = t(
          'drawer.group.canvasDraw',
          { strokes: prev.totalStrokes, count: prev.items.length },
          locale,
        );
      } else if (ent.tool === 'ui_observe') {
        prev.summary = t('drawer.group.observe', { count: prev.items.length }, locale);
      } else if (ent.tool === 'ui_act') {
        prev.summary = t('drawer.group.interact', { count: prev.items.length }, locale);
      } else if (ent.tool === 'app_list') {
        prev.summary = t('drawer.group.inspectWindows', { count: prev.items.length }, locale);
      } else {
        prev.summary = `${formatActivitySummary(prev.lead, locale)} ×${prev.items.length}`;
      }
    } else {
      groups.push({
        key: ent.actionId,
        lead: ent,
        items: [ent],
        totalElapsedMs: ent.elapsedMs ?? 0,
        totalStrokes: ent.strokeCount ?? 0,
        summary: formatActivitySummary(ent, locale),
      });
    }
  }
  return groups;
}

export function AgentActivityDrawer({
  open,
  onOpenChange,
  requestedTab,
  controlState,
  controlLocked = false,
  agentStageActive = false,
  entries,
  recentOutputs,
  unseenOutputsCount = 0,
  recentClientCount,
  blockedNotice,
  onDismissBlocked,
  onClearActivity,
  onHandback,
  onTakeover,
  onLockHuman,
  onUnlockHuman,
  onOpenOutput,
  onViewOutputs,
  onExpandWindow,
  shellRunsCount = 0,
  runningShellCount = 0,
  onOpenShellWindow,
  demoMode = false,
  demoDirectorState = null,
  onRunDemoScenario,
  onDemoUnsupported,
  starterActive = false,
  starterOpen = false,
  connectedClients = [],
  onStarterOpenChange,
  onStarterDismiss,
  onOpenConnectAgents,
  onOpenGuide,
}: AgentActivityDrawerProps) {
  const { t, tp, locale } = useI18n();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'stream' | 'outputs'>('stream');
  const [outputsMounted, setOutputsMounted] = useState(false);
  const [userFilter, setUserFilter] = useState<string>('all');

  useEffect(() => {
    if (requestedTab) {
      startTransition(() => {
        setActiveTab(requestedTab.tab);
      });
      if (requestedTab.tab === 'outputs') {
        setOutputsMounted(true);
      }
    }
  }, [requestedTab]);

  useEffect(() => {
    if (open && activeTab === 'outputs') {
      setOutputsMounted(true);
      onViewOutputs?.();
    }
  }, [open, activeTab, recentOutputs, onViewOutputs]);
  const [outputFilter, setOutputFilter] = useState<ArtifactCategory>('all');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const islandRef = useRef<HTMLDivElement>(null);

  const runningEntry = useMemo(
    () => entries.find((e) => e.status === 'running') ?? null,
    [entries],
  );

  useEffect(() => {
    if (!runningEntry) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [runningEntry]);

  const isBlocked = Boolean(blockedNotice && controlState === 'HUMAN_TAKEOVER');
  const isAgentMode = controlState === 'AGENT_CONTROL';
  const isLockedMode =
    (controlState === 'HUMAN_TAKEOVER' && controlLocked) || controlState === 'AWAITING_HUMAN';
  const isTemporaryHuman = controlState === 'HUMAN_TAKEOVER' && !controlLocked;

  const islandState: 'blocked' | 'working' | 'locked' | 'human' | 'ready' = isBlocked
    ? 'blocked'
    : runningEntry || isAgentMode
      ? 'working'
      : isLockedMode
        ? 'locked'
        : isTemporaryHuman
          ? 'human'
          : 'ready';

  const starterMode =
    starterActive &&
    !agentStageActive &&
    !runningEntry &&
    !isAgentMode &&
    !isBlocked;
  const effectiveOpen = starterMode ? starterOpen : open;

  // Collapse expanded Dynamic Island on outside click or Escape
  useEffect(() => {
    if (!effectiveOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Node ? ev.target : null;
      if (islandRef.current && target && islandRef.current.contains(target)) return;
      if (starterMode) {
        onStarterOpenChange?.(false);
      } else {
        onOpenChange(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (starterMode) {
          onStarterOpenChange?.(false);
        } else {
          onOpenChange(false);
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [effectiveOpen, starterMode, onOpenChange, onStarterOpenChange]);

  const knownUsers = useMemo(() => {
    const map = new Map<string, { id: string; label: string; color: string }>();
    for (const ent of entries) {
      const u = resolveUserMeta(ent);
      if (!map.has(u.id)) map.set(u.id, u);
    }
    for (const file of recentOutputs) {
      if (file.ownerUserId && !map.has(file.ownerUserId)) {
        map.set(file.ownerUserId, {
          id: file.ownerUserId,
          label: file.ownerDisplayName || file.ownerUserId,
          color: file.ownerColor || '#64748b',
        });
      }
    }
    return Array.from(map.values());
  }, [entries, recentOutputs]);

  useEffect(() => {
    if (userFilter !== 'all' && !knownUsers.some((u) => u.id === userFilter)) {
      setUserFilter('all');
    }
  }, [knownUsers, userFilter]);

  const visibleEntries = useMemo(() => {
    if (userFilter === 'all') return entries;
    return entries.filter((e) => (e.userId || e.client || 'admin') === userFilter);
  }, [entries, userFilter]);

  const timelineGroups = useMemo(
    () => groupTimelineEntries(visibleEntries, locale).slice(0, 30),
    [visibleEntries, locale],
  );

  const latestChangedPaths = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const ent of entries) {
      for (const p of ent.workspaceDiff ?? []) {
        if (!seen.has(p)) {
          seen.add(p);
          list.push(p);
        }
      }
    }
    return list;
  }, [entries]);

  const userScopedOutputs = useMemo(() => {
    if (userFilter === 'all') return recentOutputs;
    return recentOutputs.filter((f) => f.ownerUserId === userFilter);
  }, [recentOutputs, userFilter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ArtifactCategory, number> = {
      all: userScopedOutputs.length,
      images: 0,
      docs: 0,
      data: 0,
      code: 0,
      media: 0,
      logs: 0,
      other: 0,
    };
    for (const f of userScopedOutputs) {
      counts[classifyArtifact(f.name)] += 1;
    }
    return counts;
  }, [userScopedOutputs]);

  const filteredOutputs = useMemo(() => {
    if (outputFilter === 'all') return userScopedOutputs;
    return userScopedOutputs.filter((f) => classifyArtifact(f.name) === outputFilter);
  }, [userScopedOutputs, outputFilter]);

  const imageOutputs = useMemo(
    () => filteredOutputs.filter((f) => isImagePath(f.name)),
    [filteredOutputs],
  );
  const fileOutputs = useMemo(
    () => filteredOutputs.filter((f) => !isImagePath(f.name)),
    [filteredOutputs],
  );

  const okStepCount = useMemo(
    () => visibleEntries.filter((e) => e.status === 'ok').length,
    [visibleEntries],
  );

  function handleCopyCommand(cmd: string) {
    void navigator.clipboard?.writeText(cmd).catch(() => null);
    setCopiedCmd(cmd);
    window.setTimeout(() => {
      setCopiedCmd((cur) => (cur === cmd ? null : cur));
    }, 1500);
  }

  const pillUser = runningEntry
    ? resolveUserMeta(runningEntry)
    : entries[0]
      ? resolveUserMeta(entries[0])
      : { id: 'admin', label: recentClientCount > 0 ? 'Agent' : 'Hi0', color: '#14b8a6' };

  if (islandState === 'ready' && entries.length === 0 && !agentStageActive && !open && !starterMode) {
    return null;
  }

  return (
    <div
      ref={islandRef}
      className="hi0-island arc-ui"
      data-state={islandState}
      data-open={effectiveOpen}
      data-starter={starterMode}
      data-running={Boolean(runningEntry) || isAgentMode}
      data-blocked={isBlocked}
      data-agent-mode={isAgentMode}
      role="region"
      aria-label={t('drawer.islandAria')}
      onWheel={(ev) => ev.stopPropagation()}
    >
      <span className="hi0-island__rim" aria-hidden="true" />

      {/* Top Pill Bar */}
      <div className="hi0-island__bar">
        {isBlocked && blockedNotice ? (
          <>
            <span className="hi0-island__dot" data-tone="amber" aria-hidden="true" />
            <button
              type="button"
              className="hi0-island__trigger"
              onClick={() => onOpenChange(!open)}
            >
              <span className="hi0-user-pill">
                <AgentPillIcon
                  userId={blockedNotice.userId || blockedNotice.client}
                  color={blockedNotice.userColor || '#f59e0b'}
                  size={13}
                />
                <span>{blockedNotice.userDisplayName || blockedNotice.client}</span>
              </span>
              <span className="hi0-island__summary">
                {t('drawer.requestSummary', { summary: formatActivitySummary(blockedNotice, locale) })}
              </span>
            </button>
            <div className="hi0-island__actions">
              <ArcButton
                type="button"
                size="sm"
                variant="secondary"
                className="hi0-island__arc-btn hi0-island__btn--allow"
                onClick={() => {
                  onDismissBlocked();
                  (onUnlockHuman ?? onHandback)();
                }}
              >
                <LockOpen size={11} aria-hidden="true" />
                <span>{t('drawer.action.unlock')}</span>
              </ArcButton>
              <button
                type="button"
                className="hi0-island__icon-btn"
                aria-label={t('drawer.action.dismissRequestAria')}
                onClick={onDismissBlocked}
              >
                <X size={13} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="hi0-island__trigger"
              aria-expanded={effectiveOpen}
              onClick={() => {
                if (starterMode) {
                  onStarterOpenChange?.(!starterOpen);
                } else {
                  onOpenChange(!open);
                }
              }}
            >
              {runningEntry ? (
                <>
                  <LoaderCircle size={13} className="hi0-spin hi0-island__accent" aria-hidden="true" />
                  <span className="hi0-user-pill">
                    <AgentPillIcon userId={pillUser.id} color={pillUser.color} size={13} />
                    <span>{pillUser.label}</span>
                  </span>
                  <span className="hi0-island__summary">{formatActivitySummary(runningEntry, locale)}</span>
                  <span className="hi0-island__elapsed">
                    {formatDuration(nowTick - runningEntry.startedAt)}
                  </span>
                </>
              ) : starterMode ? (
                <>
                  <span
                    className="hi0-island__dot"
                    data-tone="ready"
                    data-active={false}
                    aria-hidden="true"
                  />
                  <span className="hi0-island__summary">{t('tour.l1.islandPill')}</span>
                </>
              ) : isLockedMode ? (
                <>
                  {controlState === 'AWAITING_HUMAN' ? (
                    <Hand size={13} className="hi0-island__state-icon" data-tone="amber" aria-hidden="true" />
                  ) : (
                    <Lock size={12.5} className="hi0-island__state-icon" data-tone="amber" aria-hidden="true" />
                  )}
                  <span className="hi0-island__summary">
                    {controlState === 'AWAITING_HUMAN'
                      ? t('desktop.control.awaitingHuman')
                      : t('drawer.state.locked')}
                  </span>
                </>
              ) : isTemporaryHuman ? (
                <>
                  <span
                    className="hi0-island__dot"
                    data-tone="idle"
                    data-active={false}
                    aria-hidden="true"
                  />
                  <span className="hi0-island__summary">{t('drawer.state.ready')}</span>
                  {unseenOutputsCount > 0 ? (
                    <span className="hi0-island__meta">
                      {tp('drawer.meta.outputs', unseenOutputsCount)}
                    </span>
                  ) : null}
                </>
              ) : (
                <>
                  {entries.length > 0 ? (
                    <>
                      <span className="hi0-user-pill">
                        <AgentPillIcon userId={pillUser.id} color={pillUser.color} size={13} />
                        <span>{pillUser.label}</span>
                      </span>
                      <span className="hi0-island__summary">
                        {agentStageActive
                          ? t('drawer.state.managing')
                          : formatActivitySummary(entries[0], locale) || t('drawer.state.ready')}
                      </span>
                      <span className="hi0-island__meta">
                        {tp('drawer.meta.steps', entries.length)}
                        {unseenOutputsCount > 0
                          ? ` · ${tp('drawer.meta.outputs', unseenOutputsCount)}`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <span
                        className="hi0-island__dot"
                        data-tone={isAgentMode || starterMode ? 'ready' : 'idle'}
                        data-active={isAgentMode}
                        aria-hidden="true"
                      />
                      <span className="hi0-island__summary">
                        {starterMode
                          ? t('tour.l1.islandPill')
                          : agentStageActive
                            ? t('drawer.state.agentManaging')
                            : t('drawer.state.hi0Ready')}
                      </span>
                    </>
                  )}
                </>
              )}
              <ChevronDown
                size={13}
                className="hi0-island__chevron"
                data-open={effectiveOpen}
                aria-hidden="true"
              />
            </button>

            {starterMode ? null : (
            <div className="hi0-island__actions">
              {(runningShellCount > 0 || shellRunsCount > 0) && onOpenShellWindow ? (
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="hi0-island__arc-btn hi0-island__btn--subtle hi0-island__btn--shell"
                  onClick={onOpenShellWindow}
                  title={t('apps.shell')}
                >
                  {runningShellCount > 0 ? <span className="hi0-island__shell-dot" aria-hidden="true" /> : null}
                  <Terminal size={11} aria-hidden="true" />
                  {runningShellCount > 0 ? <span>{runningShellCount}</span> : null}
                </ArcButton>
              ) : null}
              {isAgentMode || Boolean(runningEntry) ? (
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="hi0-island__arc-btn hi0-island__btn--takeover"
                  onClick={onTakeover}
                >
                  <Square size={9.5} fill="currentColor" aria-hidden="true" />
                  <span>{t('drawer.action.stop')}</span>
                </ArcButton>
              ) : controlState === 'AWAITING_HUMAN' ? (
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="hi0-island__arc-btn hi0-island__btn--allow"
                  onClick={onHandback}
                >
                  <Play size={11} aria-hidden="true" />
                  <span>{t('drawer.action.handback')}</span>
                </ArcButton>
              ) : isLockedMode ? (
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="hi0-island__arc-btn hi0-island__btn--allow"
                  onClick={() => (onUnlockHuman ?? onHandback)()}
                >
                  <LockOpen size={11} aria-hidden="true" />
                  <span>{t('drawer.action.unlock')}</span>
                </ArcButton>
              ) : (
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="hi0-island__arc-btn hi0-island__btn--subtle"
                  onClick={onLockHuman}
                  title={t('drawer.action.lockTitle')}
                >
                  <Lock size={10.5} aria-hidden="true" />
                  <span>{t('drawer.action.lock')}</span>
                </ArcButton>
              )}
            </div>
            )}
          </>
        )}
      </div>

      {/* Smoothly Animated Expanded Sheet */}
      <div className="hi0-island__sheet-anim" data-open={effectiveOpen} aria-hidden={!effectiveOpen}>
        <div className="hi0-island__sheet-inner">
          {starterMode ? (
            <StarterPlaybookSheet
              demoMode={demoMode}
              demoDirectorState={demoDirectorState}
              onRunDemoScenario={onRunDemoScenario}
              onDemoUnsupported={onDemoUnsupported}
              connectedClients={connectedClients}
              hasAnyConnectedClient={connectedClients.length > 0 || recentClientCount > 0}
              onCollapse={() => onStarterOpenChange?.(false)}
              onDismiss={() => onStarterDismiss?.()}
              onOpenConnectAgents={() => {
                onStarterOpenChange?.(false);
                onOpenConnectAgents?.();
              }}
              onOpenGuide={() => {
                onStarterOpenChange?.(false);
                onOpenGuide?.();
              }}
            />
          ) : (
          <div className="hi0-island__sheet">
            <div className="hi0-island__sheet-top">
              <ArcSegmentedControl
                label={t('drawer.viewSwitchAria')}
                className="hi0-island__seg"
                value={activeTab}
                onValueChange={(next) => {
                  startTransition(() => {
                    setActiveTab(next as 'stream' | 'outputs');
                  });
                }}
                options={[
                  {
                    value: 'stream',
                    label:
                      visibleEntries.length > 0
                        ? t('drawer.tab.streamCount', { count: visibleEntries.length })
                        : t('drawer.tab.stream'),
                  },
                  {
                    value: 'outputs',
                    label:
                      unseenOutputsCount > 0
                        ? t('drawer.tab.outputsCount', { count: unseenOutputsCount })
                        : t('drawer.tab.outputs'),
                  },
                ]}
              />

              <div className="hi0-island__sheet-actions">
                {entries.length > 0 ? (
                  <ArcButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="hi0-island__arc-clear"
                    onClick={() => {
                      setExpandedKey(null);
                      onClearActivity();
                    }}
                  >
                    {t('common.clear')}
                  </ArcButton>
                ) : null}
                {onExpandWindow ? (
                  <ArcButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="hi0-island__arc-clear"
                    title={t('drawer.action.expandTitle')}
                    onClick={() => onExpandWindow(activeTab === 'outputs' ? 'gallery' : 'stream')}
                  >
                    <Maximize2 size={11.5} aria-hidden="true" />
                    <span>{t('drawer.action.expand')}</span>
                  </ArcButton>
                ) : null}
              </div>
            </div>

            {knownUsers.length > 1 ? (
              <div className="hi0-island__user-filters" role="group" aria-label={t('drawer.filterByUserAria')}>
                <button
                  type="button"
                  className="hi0-runcard__chip"
                  data-active={userFilter === 'all'}
                  onClick={() => setUserFilter('all')}
                >
                  {t('common.all')}
                </button>
                {knownUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="hi0-runcard__chip hi0-runcard__chip--user"
                    data-active={userFilter === u.id}
                    onClick={() => setUserFilter(u.id)}
                  >
                    <AgentPillIcon userId={u.id} color={u.color} size={12} />
                    <span>{u.label}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="hi0-island__stream-only" hidden={activeTab !== 'stream'}>
              {timelineGroups.length > 0 ? (
                <MacScrollArea
                  className="hi0-island__timeline-scroll"
                  onWheel={(ev) => ev.stopPropagation()}
                >
                  <ul className="hi0-activity-list hi0-island__timeline-full">
                    {timelineGroups.slice(0, DRAWER_STREAM_PREVIEW_LIMIT).map((group) => {
                      const item = group.lead;
                      const user = resolveUserMeta(item);
                      const isExpanded =
                        expandedKey === group.key || item.status === 'error' || item.status === 'blocked';
                      const timeLabel = formatClockTime(item.startedAt, locale);
                      const timeTitle = formatFullTimestamp(item.startedAt);
                      const hasDetail =
                        group.items.length > 1 ||
                        Boolean(item.savedPath) ||
                        Boolean(item.errorMessage) ||
                        Boolean(item.command) ||
                        Boolean(item.workspaceDiff && item.workspaceDiff.length > 0);

                      return (
                        <li key={group.key} className="hi0-flow-row" data-expanded={isExpanded}>
                          <button
                            type="button"
                            className="hi0-activity-item"
                            data-selected={expandedKey === group.key}
                            data-status={item.status}
                            onClick={() =>
                              setExpandedKey((cur) => (cur === group.key ? null : group.key))
                            }
                          >
                            <span className="hi0-activity-item__icon">
                              {item.status === 'running' ? (
                                <LoaderCircle size={12} className="hi0-spin" aria-hidden="true" />
                              ) : item.status === 'ok' ? (
                                <CheckCircle2 size={12} aria-hidden="true" />
                              ) : (
                                <XCircle size={12} aria-hidden="true" />
                              )}
                            </span>
                            <span className="hi0-user-pill hi0-user-pill--compact">
                              <AgentPillIcon userId={user.id} color={user.color} size={12} />
                              <span>{user.label}</span>
                            </span>
                            <span className="hi0-activity-item__summary">{group.summary}</span>
                            {item.workspaceDiff && item.workspaceDiff.length > 0 ? (
                              <ArcBadge size="sm" tone="success">
                                {tp('drawer.meta.filesAdded', item.workspaceDiff.length)}
                              </ArcBadge>
                            ) : null}
                            <span className="hi0-activity-item__elapsed" title={timeTitle}>
                              {timeLabel}
                            </span>
                            {hasDetail ? (
                              <ChevronRight
                                size={12}
                                className="hi0-flow-row__chev"
                                data-open={isExpanded}
                                aria-hidden="true"
                              />
                            ) : null}
                          </button>

                          {isExpanded && hasDetail ? (
                            <div className="hi0-flow-detail">
                              {item.savedPath && isImagePath(item.savedPath) ? (
                                <button
                                  type="button"
                                  className="hi0-flow-detail__thumb-btn"
                                  onClick={() => {
                                    onOpenChange(false);
                                    onOpenOutput(item.savedPath!);
                                  }}
                                >
                                  <img
                                    src={spaceThumbUrl(item.savedPath)}
                                    alt={item.savedPath}
                                    className="hi0-flow-detail__thumb"
                                    loading="lazy"
                                  />
                                  <span className="hi0-flow-detail__path">{item.savedPath}</span>
                                </button>
                              ) : null}

                              {item.workspaceDiff && item.workspaceDiff.length > 0 ? (
                                <div className="hi0-flow-detail__files">
                                  {item.workspaceDiff.slice(0, 6).map((p) => (
                                    <button
                                      key={p}
                                      type="button"
                                      className="hi0-flow-detail__file-chip"
                                      onClick={() => {
                                        onOpenChange(false);
                                        onOpenOutput(p);
                                      }}
                                    >
                                      {outputIcon(p)}
                                      <span>{p.split('/').pop() || p}</span>
                                    </button>
                                  ))}
                                </div>
                              ) : null}

                              {item.errorMessage ? (
                                <div className="hi0-flow-detail__err">{item.errorMessage}</div>
                              ) : null}

                              {item.command ? (
                                <div className="hi0-runcard__cmd-row">
                                  <code className="hi0-runcard__cmd-code">{item.command}</code>
                                  <button
                                    type="button"
                                    className="hi0-runcard__copy-btn"
                                    aria-label={t('drawer.action.copyCommandAria')}
                                    onClick={() => handleCopyCommand(item.command!)}
                                  >
                                    {copiedCmd === item.command ? (
                                      <Check size={11} aria-hidden="true" />
                                    ) : (
                                      <Copy size={11} aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              ) : null}

                              {group.items.length > 1 ? (
                                <ul className="hi0-flow-detail__sublist">
                                  {group.items.slice(0, 8).map((sub) => (
                                    <li key={sub.actionId} className="hi0-flow-detail__subitem">
                                      <span>{formatActivitySummary(sub, locale)}</span>
                                      <span
                                        className="hi0-activity-item__elapsed"
                                        title={formatFullTimestamp(sub.startedAt)}
                                      >
                                        {formatClockTime(sub.startedAt, locale)}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  {onExpandWindow &&
                  (timelineGroups.length > DRAWER_STREAM_PREVIEW_LIMIT || timelineGroups.length >= 3) ? (
                    <button
                      type="button"
                      className="hi0-island__expand-more"
                      onClick={() => onExpandWindow('stream')}
                    >
                      <span>
                        {timelineGroups.length > DRAWER_STREAM_PREVIEW_LIMIT
                          ? tp(
                              'drawer.expandMoreStream',
                              timelineGroups.length - DRAWER_STREAM_PREVIEW_LIMIT,
                            )
                          : t('drawer.expandStream')}
                      </span>
                      <Maximize2 size={12} aria-hidden="true" />
                    </button>
                  ) : null}
                </MacScrollArea>
                ) : (
                  <div className="hi0-island__empty">{t('drawer.emptyStream')}</div>
                )}
              </div>

            {outputsMounted ? (
              <div className="hi0-island__outputs-wrap" hidden={activeTab !== 'outputs'}>
                {(visibleEntries.length > 0 || userScopedOutputs.length > 0) ? (
                  <div className="hi0-runcard__bar">
                    {visibleEntries.length > 0 ? (
                      <div className="hi0-runcard__stats">
                        <span>{tp('drawer.meta.steps', visibleEntries.length)}</span>
                        <span className="hi0-runcard__sep">·</span>
                        <span>{t('drawer.meta.succeeded', { count: okStepCount })}</span>
                        <span className="hi0-runcard__sep">·</span>
                        <span>{tp('drawer.meta.outputs', userScopedOutputs.length)}</span>
                      </div>
                    ) : null}
                    <div className="hi0-runcard__filters" role="group" aria-label={t('drawer.artifactCategoryAria')}>
                      {ARTIFACT_CATEGORIES.map((cat) => {
                        const count = categoryCounts[cat.id];
                        const isEmpty = cat.id !== 'all' && count === 0;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            className="hi0-runcard__chip"
                            data-active={outputFilter === cat.id}
                            data-empty={isEmpty}
                            disabled={isEmpty}
                            onClick={() => {
                              startTransition(() => setOutputFilter(cat.id));
                            }}
                          >
                            {t(cat.labelKey)} {count}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {filteredOutputs.length > 0 ? (
                  <MacScrollArea
                    className="hi0-outputs-scroll"
                    onWheel={(ev) => ev.stopPropagation()}
                  >
                    <div className="hi0-outputs-body">
                    {imageOutputs.length > 0 ? (
                      <div className="hi0-outputs-gallery" aria-label={t('drawer.imageGalleryAria')}>
                        {imageOutputs.slice(0, DRAWER_IMAGE_PREVIEW_LIMIT).map((file) => {
                          const isFresh = latestChangedPaths.includes(file.path);
                          return (
                            <button
                              key={file.path}
                              type="button"
                              className="hi0-output-thumb-card"
                              data-fresh={isFresh}
                              title={t('drawer.openInHi0Title', { path: file.path })}
                              onClick={() => {
                                onOpenChange(false);
                                onOpenOutput(file.path);
                              }}
                            >
                              <div className="hi0-output-thumb-card__media">
                                <img
                                  src={spaceThumbUrl(file.path, file.mtimeMs)}
                                  alt={file.name}
                                  loading="lazy"
                                  decoding="async"
                                  onLoad={(ev) => {
                                    ev.currentTarget.dataset.loaded = 'true';
                                  }}
                                />
                              </div>
                              <div className="hi0-output-thumb-card__meta">
                                {file.ownerColor ? (
                                  <span
                                    className="hi0-user-pill__dot"
                                    style={{ backgroundColor: file.ownerColor }}
                                    title={file.ownerDisplayName}
                                    aria-hidden="true"
                                  />
                                ) : null}
                                <span className="hi0-output-thumb-card__name">{file.name}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {fileOutputs.length > 0 ? (
                      <ul className="hi0-activity-outputs hi0-island__outputs-list">
                        {fileOutputs.slice(0, DRAWER_FILE_PREVIEW_LIMIT).map((file) => {
                          const isFresh = latestChangedPaths.includes(file.path);
                          const relForFinder = file.path.replace(/^\/workspace\/?/, '');
                          return (
                            <li key={file.path} className="hi0-activity-output" data-fresh={isFresh}>
                              <button
                                type="button"
                                className="hi0-activity-output__open"
                                title={t('drawer.openInHi0Title', { path: file.path })}
                                onClick={() => {
                                  onOpenChange(false);
                                  onOpenOutput(file.path);
                                }}
                              >
                                {outputIcon(file.name)}
                                <span className="hi0-activity-output__name">{file.name}</span>
                                {file.ownerDisplayName ? (
                                  <span className="hi0-user-pill hi0-user-pill--micro">
                                    <span
                                      className="hi0-user-pill__dot"
                                      style={{ backgroundColor: file.ownerColor || '#64748b' }}
                                      aria-hidden="true"
                                    />
                                    <span>{file.ownerDisplayName}</span>
                                  </span>
                                ) : null}
                                <span className="hi0-activity-output__size">{formatBytes(file.size)}</span>
                                <ExternalLink size={12} className="hi0-activity-output__ext" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="hi0-activity-output__finder"
                                title={t('drawer.revealInFinder')}
                                aria-label={t('drawer.revealInFinderAria', { name: file.name })}
                                onClick={() => void openInFinder(relForFinder)}
                              >
                                <FolderOpen size={13} aria-hidden="true" />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    ) : null}

                    {(() => {
                      const shownCount =
                        Math.min(imageOutputs.length, DRAWER_IMAGE_PREVIEW_LIMIT) +
                        Math.min(fileOutputs.length, DRAWER_FILE_PREVIEW_LIMIT);
                      const hiddenCount = Math.max(0, filteredOutputs.length - shownCount);
                      if (!onExpandWindow || (hiddenCount === 0 && filteredOutputs.length < 3)) {
                        return null;
                      }
                      return (
                        <button
                          type="button"
                          className="hi0-island__expand-more"
                          onClick={() => onExpandWindow('gallery')}
                        >
                          <span>
                            {hiddenCount > 0
                              ? tp('drawer.expandMoreOutputs', hiddenCount)
                              : t('drawer.expandOutputs')}
                          </span>
                          <Maximize2 size={12} aria-hidden="true" />
                        </button>
                      );
                    })()}
                    </div>
                  </MacScrollArea>
                ) : (
                  <div className="hi0-island__empty">{t('drawer.emptyOutputs')}</div>
                )}
              </div>
            ) : null}
          </div>
          )}
        </div>
      </div>
    </div>
  );
}
