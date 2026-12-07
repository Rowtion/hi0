import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  ArrowUpRight,
  Check,
  Copy,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Film,
  FolderOpen,
  Info,
  LayoutGrid,
  List,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { LiveActivityEntry, LiveWorkspaceOutput } from '../AgentActivityDrawer';
import type { RuntimeResourcesInfo } from '../chat/SettingsModal';
import { openInFinder, openOnHost } from '../chat/space-types';
import { BUILTIN_AGENT_META, type BuiltinClientId } from '../onboarding/ai-agents';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  formatByteSize,
  formatClockTime,
  formatFullTimestamp,
  galleryCategoryOf,
  normalizeWorkspaceRel,
  parseDelimitedRows,
  resolveEntryOutputs,
  selectRegisteredActivityAgents,
  type ActivityGalleryCategory,
  type ActivityHostClientSummary,
  type ActivityOsUserSummary,
} from './activity-helpers';
import { renderHighlightedCode, renderMarkdownDocument } from './editor-render';
import { classifyWorkspaceFile } from './file-types';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import { OutputsSpatialCanvas } from '../components/OutputsSpatialCanvas';
import { TraceReplayModal } from '../components/TraceReplayModal';
import { useI18n } from '../i18n';
import { formatActivitySummary } from '../lib/activity-summary';
import { formatMcpToolName } from '../lib/trace-i18n';

export interface Hi0ActivityAppProps {
  entries: LiveActivityEntry[];
  recentOutputs: LiveWorkspaceOutput[];
  resources: RuntimeResourcesInfo | null;
  initialTarget?: string | null;
  onOpenOutput: (path: string) => void;
  onOpenInFiles?: (dirPath: string) => void;
}

type StageTab = 'preview' | 'gallery' | 'terminal' | 'env';
type StreamFilter = 'all' | 'running';

function resolveBuiltinMeta(id: string) {
  const key = id.trim().toLowerCase();
  if (key in BUILTIN_AGENT_META) {
    return BUILTIN_AGENT_META[key as BuiltinClientId];
  }
  return null;
}

function AgentBrandMark({
  id,
  color,
  size = 16,
  colored = true,
}: {
  id: string;
  color?: string;
  size?: number;
  colored?: boolean;
}) {
  const key = id.toLowerCase();
  const c = colored && color ? color : 'currentColor';

  if (key === 'all') {
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <rect x="2.2" y="2.2" width="4.4" height="4.4" rx="1.2" />
        <rect x="9.4" y="2.2" width="4.4" height="4.4" rx="1.2" />
        <rect x="2.2" y="9.4" width="4.4" height="4.4" rx="1.2" />
        <rect x="9.4" y="9.4" width="4.4" height="4.4" rx="1.2" />
      </svg>
    );
  }

  const meta = resolveBuiltinMeta(key);
  if (meta) {
    return (
      <img
        src={meta.iconUrl}
        alt=""
        width={size}
        height={size}
        className="hi0-act-agent-icon"
        data-invert={meta.invertIcon ? 'true' : 'false'}
        data-muted={colored ? 'false' : 'true'}
        aria-hidden="true"
      />
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.4" stroke={c} strokeWidth="1.35" />
      <circle cx="8" cy="8" r="2" fill={c} />
    </svg>
  );
}

interface TextPreviewState {
  path: string;
  loading: boolean;
  content: string | null;
  error: string | null;
}

function normalizeCmdSnippet(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(/(\.\.\.|…)+$/, '').trim();
}

function isCommandRedundantWithSummary(summary: string, command?: string): boolean {
  if (!command) return false;
  const s = normalizeCmdSnippet(summary);
  const c = normalizeCmdSnippet(command);
  if (!s || !c) return false;
  return s === c || c.startsWith(s) || s.startsWith(c);
}

function resolveOutputTileTone(name: string, ext: string): {
  tone: 'image' | 'code' | 'data' | 'doc' | 'log';
  badge: string;
} {
  const cleanExt = ext.replace(/^\./, '').toUpperCase();
  if (ACTIVITY_IMAGE_EXTS.has(ext)) {
    return { tone: 'image', badge: cleanExt || 'IMG' };
  }
  if (ext === '.log' || ext === '.out' || ext === '.err') {
    return { tone: 'log', badge: cleanExt || 'LOG' };
  }
  if (ext === '.csv' || ext === '.tsv' || ext === '.parquet' || ext === '.xlsx') {
    return { tone: 'data', badge: cleanExt || 'DATA' };
  }
  if (classifyWorkspaceFile(name).isCode) {
    return { tone: 'code', badge: cleanExt || 'CODE' };
  }
  return { tone: 'doc', badge: cleanExt || 'FILE' };
}

export function Hi0ActivityApp({
  entries,
  recentOutputs,
  resources,
  initialTarget,
  onOpenOutput: _onOpenOutput,
  onOpenInFiles,
}: Hi0ActivityAppProps) {
  const { t, tp, locale } = useI18n();
  const reducedMotion = useReducedMotion() ?? false;
  const [osUsers, setOsUsers] = useState<ActivityOsUserSummary[]>([]);
  const [hostClients, setHostClients] = useState<ActivityHostClientSummary[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('all');
  const [streamCollapsed, setStreamCollapsed] = useState(false);
  const [stageTab, setStageTab] = useState<StageTab>(() =>
    initialTarget && initialTarget !== '__gallery__' ? 'preview' : 'gallery',
  );
  const [galleryCategory, setGalleryCategory] = useState<ActivityGalleryCategory>('all');
  const [galleryView, setGalleryView] = useState<'canvas' | 'grid'>('canvas');
  const [traceReplayOpen, setTraceReplayOpen] = useState(false);
  const [traceReplayId, setTraceReplayId] = useState<string | null>(null);
  const [devPorts, setDevPorts] = useState<
    Array<{ port: number; process: string; alias?: string | null; url: string }>
  >([]);
  const [hostFsInfo, setHostFsInfo] = useState<{
    running: boolean;
    mountpoint: string;
    sessions: Array<{
      sessionId: string;
      client?: string;
      roots: Array<{ name: string; hostPath: string; guestPath: string }>;
    }>;
  } | null>(null);
  const [dockerRelayInfo, setDockerRelayInfo] = useState<{
    enabled: boolean;
    active: boolean;
    guestSocketPath: string;
  } | null>(null);
  const [togglingDocker, setTogglingDocker] = useState(false);
  const isZh = locale.startsWith('zh');
  const [selectedActionId, setSelectedActionId] = useState<string | null>(null);
  const [selectedOutputPath, setSelectedOutputPath] = useState<string | null>(() =>
    initialTarget && initialTarget !== '__gallery__' ? normalizeWorkspaceRel(initialTarget) : null,
  );
  const [infoOpen, setInfoOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [brokenImgPath, setBrokenImgPath] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<TextPreviewState>({
    path: '',
    loading: false,
    content: null,
    error: null,
  });

  // React to external openNativeApp('activity', target) updates
  useEffect(() => {
    if (!initialTarget) return;
    if (initialTarget === '__gallery__') {
      setStageTab('gallery');
      return;
    }
    setSelectedOutputPath(normalizeWorkspaceRel(initialTarget));
    setStageTab('preview');
    setInfoOpen(false);
  }, [initialTarget]);

  // Load registered OS user directory via /api/mcp/clients (same source of truth as Settings → OS Users)
  useEffect(() => {
    let cancelled = false;
    const loadUsers = async () => {
      try {
        const res = await fetch('/api/mcp/clients');
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          clients?: ActivityHostClientSummary[];
          users?: ActivityOsUserSummary[];
        };
        if (!cancelled) {
          if (Array.isArray(data.clients)) setHostClients(data.clients);
          if (Array.isArray(data.users)) setOsUsers(data.users);
        }
      } catch {
        // Ignore transient network errors
      }
    };
    void loadUsers();
    const timer = window.setInterval(() => {
      void loadUsers();
    }, 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Poll Second-OS Dev Bridge status (HostFS /host, Portless devPorts, Docker Relay) when Env tab is open
  useEffect(() => {
    if (stageTab !== 'env') return;
    let cancelled = false;
    const loadBridge = async () => {
      try {
        const [portsRes, hostFsRes, dockerRes] = await Promise.all([
          fetch('/api/dev-ports').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/hostfs/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch('/api/docker-relay/status').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        if (cancelled) return;
        if (portsRes?.ok && Array.isArray(portsRes.ports)) {
          setDevPorts(portsRes.ports);
        }
        if (hostFsRes?.ok) {
          setHostFsInfo({
            running: Boolean(hostFsRes.running),
            mountpoint: String(hostFsRes.mountpoint || '/host'),
            sessions: Array.isArray(hostFsRes.sessions) ? hostFsRes.sessions : [],
          });
        }
        if (dockerRes?.ok) {
          setDockerRelayInfo({
            enabled: Boolean(dockerRes.enabled),
            active: Boolean(dockerRes.active),
            guestSocketPath: String(dockerRes.guestSocketPath || '/run/hi0-docker/docker.sock'),
          });
        }
      } catch {
        // Non-fatal
      }
    };
    void loadBridge();
    const timer = window.setInterval(() => void loadBridge(), 6_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [stageTab]);

  // Only show genuinely registered & connected external OS Users
  const agents = useMemo(
    () => selectRegisteredActivityAgents(osUsers, entries, hostClients),
    [entries, hostClients, osUsers],
  );

  const agentById = useMemo(() => {
    const m = new Map<string, (typeof agents)[number]>();
    for (const a of agents) m.set(a.id, a);
    return m;
  }, [agents]);

  const scopedEntries = useMemo(() => {
    return entries.filter((e) => {
      const uid = e.userId || e.client || 'agent';
      if (selectedUserId && uid !== selectedUserId) return false;
      if (streamFilter === 'running' && e.status !== 'running') return false;
      return true;
    });
  }, [entries, selectedUserId, streamFilter]);

  const fileOutputs = useMemo(
    () => recentOutputs.filter((o) => !o.isDirectory),
    [recentOutputs],
  );

  const scopedOutputs = useMemo(() => {
    return fileOutputs.filter((o) => {
      if (selectedUserId && o.ownerUserId !== selectedUserId) return false;
      if (galleryCategory !== 'all' && galleryCategoryOf(o.name) !== galleryCategory) return false;
      return true;
    });
  }, [fileOutputs, galleryCategory, selectedUserId]);

  const outputByRel = useMemo(() => {
    const m = new Map<string, LiveWorkspaceOutput>();
    for (const o of fileOutputs) {
      m.set(normalizeWorkspaceRel(o.path), o);
    }
    return m;
  }, [fileOutputs]);

  const activeAction = useMemo(() => {
    if (selectedActionId) {
      const hit = scopedEntries.find((e) => e.actionId === selectedActionId);
      if (hit) return hit;
    }
    return scopedEntries[0] ?? entries[0] ?? null;
  }, [entries, scopedEntries, selectedActionId]);

  const activeOutput = useMemo(() => {
    if (!selectedOutputPath) return null;
    const norm = normalizeWorkspaceRel(selectedOutputPath);
    const hit = outputByRel.get(norm);
    if (hit) return hit;
    const name = norm.split('/').pop() || norm;
    return {
      path: norm,
      name,
      area: 'out' as const,
      size: 0,
      mtimeMs: 0,
      isDirectory: false,
    };
  }, [outputByRel, selectedOutputPath]);

  const activeOutputRel = activeOutput ? normalizeWorkspaceRel(activeOutput.path) : '';
  const activeOutputExt = activeOutput ? extOfName(activeOutput.name) : '';
  const activeOutputClass = useMemo(
    () => (activeOutput ? classifyWorkspaceFile(activeOutput.name) : null),
    [activeOutput, locale],
  );
  const isDelimitedTable = activeOutputExt === '.csv' || activeOutputExt === '.tsv';

  // Reset image error state when switching file
  useEffect(() => {
    setBrokenImgPath(null);
  }, [activeOutputRel]);

  // Load text content for markdown / code / plain text / csv / tsv previews
  useEffect(() => {
    if (stageTab !== 'preview' || !activeOutputRel || !activeOutputClass) return;
    if (activeOutputClass.kind !== 'editor' && !isDelimitedTable) return;

    let cancelled = false;
    setTextPreview({ path: activeOutputRel, loading: true, content: null, error: null });

    fetch(`/api/space/text?path=${encodeURIComponent(activeOutputRel)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          content?: string;
          error?: string;
        } | null;
        if (cancelled) return;
        if (!res.ok || !data?.ok) {
          setTextPreview({
            path: activeOutputRel,
            loading: false,
            content: null,
            error: data?.error || t('activity.error.textPreview'),
          });
          return;
        }
        setTextPreview({
          path: activeOutputRel,
          loading: false,
          content: data.content ?? '',
          error: null,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setTextPreview({
            path: activeOutputRel,
            loading: false,
            content: null,
            error: t('activity.error.readFailed'),
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeOutputClass, activeOutputRel, isDelimitedTable, stageTab, t]);

  const selectedAgent = selectedUserId ? agentById.get(selectedUserId) ?? null : null;
  const anyRunning = entries.some((e) => e.status === 'running');

  const memTotalGb = resources ? resources.memoryTotalMb / 1024 : 0;
  const memUsedGb = resources
    ? Math.max(0, (resources.memoryTotalMb - resources.memoryAvailableMb) / 1024)
    : 0;
  const memPct =
    resources && resources.memoryTotalMb > 0
      ? Math.min(100, Math.round(((resources.memoryTotalMb - resources.memoryAvailableMb) / resources.memoryTotalMb) * 100))
      : 0;
  const diskUsedGb = resources ? Math.max(0, resources.diskTotalGb - resources.diskFreeGb) : 0;
  const diskPct =
    resources && resources.diskTotalGb > 0
      ? Math.min(100, Math.round((diskUsedGb / resources.diskTotalGb) * 100))
      : 0;

  function renderMiniThumb(output: LiveWorkspaceOutput): ReactNode {
    const ext = extOfName(output.name);
    const rel = normalizeWorkspaceRel(output.path);
    if (ACTIVITY_IMAGE_EXTS.has(ext)) {
      return (
        <img
          src={`/api/space/file?path=${encodeURIComponent(rel)}`}
          alt={output.name}
          loading="lazy"
          className="hi0-act-thumb__img"
        />
      );
    }
    const cls = classifyWorkspaceFile(output.name);
    if (cls.isCode) return <FileCode2 size={15} strokeWidth={1.6} />;
    if (ext === '.csv' || ext === '.tsv') return <FileSpreadsheet size={15} strokeWidth={1.6} />;
    return <FileText size={15} strokeWidth={1.6} />;
  }

  function renderPreviewStage(): ReactNode {
    if (!activeOutput || !activeOutputRel || !activeOutputClass) {
      return (
        <div className="hi0-act-empty">
          <span>{t('activity.empty.preview')}</span>
          {fileOutputs.length > 0 ? (
            <button
              type="button"
              className="hi0-act-ghost-btn hi0-act-ghost-btn--bordered"
              onClick={() => setStageTab('gallery')}
            >
              <span>{t('activity.tab.gallery')} ({fileOutputs.length})</span>
            </button>
          ) : null}
        </div>
      );
    }

    const fileUrl = `/api/space/file?path=${encodeURIComponent(activeOutputRel)}`;
    const ext = activeOutputExt;

    if (ACTIVITY_IMAGE_EXTS.has(ext)) {
      if (brokenImgPath === activeOutputRel) {
        return (
          <div className="hi0-act-empty hi0-act-empty--file">
            <div className="hi0-act-mono">{activeOutput.name}</div>
            <span>{t('activity.empty.imageUnavailable')}</span>
          </div>
        );
      }
      return (
        <div className="hi0-act-preview-media">
          <div className="hi0-act-figure-head">
            <span className="hi0-act-figure-name">{activeOutput.name}</span>
            <span className="hi0-act-mono hi0-act-muted">
              {activeOutput.size > 0 ? formatByteSize(activeOutput.size) : ''}
            </span>
          </div>
          <img
            src={fileUrl}
            alt={activeOutput.name}
            loading="lazy"
            decoding="async"
            className="hi0-act-preview-img"
            onError={() => setBrokenImgPath(activeOutputRel)}
          />
        </div>
      );
    }

    if (ext === '.pdf') {
      return <iframe title={activeOutput.name} src={fileUrl} className="hi0-act-preview-frame" />;
    }

    if (ext === '.html' || ext === '.htm') {
      return (
        <iframe
          title={activeOutput.name}
          src={fileUrl}
          sandbox="allow-scripts"
          className="hi0-act-preview-frame"
        />
      );
    }

    if (ext === '.mp4' || ext === '.webm' || ext === '.mov') {
      return (
        <div className="hi0-act-preview-media">
          <video src={fileUrl} controls className="hi0-act-preview-img" />
        </div>
      );
    }

    if (ext === '.mp3' || ext === '.wav' || ext === '.ogg' || ext === '.m4a') {
      return (
        <div className="hi0-act-preview-media">
          <audio src={fileUrl} controls />
        </div>
      );
    }

    if (isDelimitedTable) {
      if (textPreview.loading || textPreview.path !== activeOutputRel) {
        return <div className="hi0-act-empty">{t('common.loading')}</div>;
      }
      if (textPreview.error !== null) {
        return <div className="hi0-act-empty">{textPreview.error}</div>;
      }
      const rows = parseDelimitedRows(textPreview.content ?? '', ext === '.tsv' ? '\t' : ',', 100);
      if (rows.length === 0) {
        return <div className="hi0-act-empty">{t('activity.empty.table')}</div>;
      }
      const [header, ...body] = rows;
      const isNumericCell = (val: string) => /^-?\d+(\.\d+)?([eE][+-]?\d+)?%?$/.test(val.trim());
      return (
        <div className="hi0-act-table-wrap">
          <div className="hi0-act-figure-head" style={{ maxWidth: 'none', marginBottom: 10 }}>
            <span className="hi0-act-figure-name">{activeOutput.name}</span>
            <span className="hi0-act-mono hi0-act-muted">
              {tp('activity.table.rows', body.length)} · {header.length} 列
            </span>
          </div>
          <div className="hi0-act-table-scroll">
            <table className="hi0-act-table">
              <thead>
                <tr>
                  <th className="hi0-act-table__idx">#</th>
                  {header.map((col, i) => (
                    <th key={i}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri}>
                    <td className="hi0-act-table__idx">{ri + 1}</td>
                    {header.map((_, ci) => {
                      const val = r[ci] ?? '';
                      return (
                        <td
                          key={ci}
                          className={isNumericCell(val) ? 'hi0-act-table__num' : undefined}
                          title={val.length > 28 ? val : undefined}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    if (activeOutputClass.kind === 'editor') {
      if (textPreview.loading || textPreview.path !== activeOutputRel) {
        return <div className="hi0-act-empty">{t('common.loading')}</div>;
      }
      if (textPreview.error !== null) {
        return <div className="hi0-act-empty">{textPreview.error}</div>;
      }
      const text = textPreview.content ?? '';
      if (activeOutputClass.isMarkdown) {
        return (
          <article className="hi0-act-doc hi0-ed-md-body">
            {renderMarkdownDocument(text)}
          </article>
        );
      }
      const lines = text.split('\n');
      return (
        <div className="hi0-act-code">
          {lines.slice(0, 400).map((line, idx) => (
            <div className="hi0-act-code__line" key={idx}>
              <span className="hi0-act-code__ln">{idx + 1}</span>
              <span className="hi0-act-code__src">
                {renderHighlightedCode(line || ' ', activeOutputClass.language)}
              </span>
            </div>
          ))}
        </div>
      );
    }

    const parentDir = activeOutputRel.includes('/')
      ? activeOutputRel.slice(0, activeOutputRel.lastIndexOf('/'))
      : '';

    return (
      <div className="hi0-act-empty hi0-act-empty--file">
        <div className="hi0-act-mono">{activeOutput.name}</div>
        <div className="hi0-act-empty__actions">
          {onOpenInFiles ? (
            <button
              type="button"
              className="hi0-act-ghost-btn"
              onClick={() => onOpenInFiles(parentDir)}
            >
              <FolderOpen size={13} />
              <span>{t('activity.revealInFiles')}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="hi0-act-ghost-btn"
            onClick={() => void openInFinder(activeOutputRel)}
          >
            <ArrowUpRight size={13} />
            <span>{t('activity.revealInFinder')}</span>
          </button>
        </div>
      </div>
    );
  }

  function renderTerminalStage(): ReactNode {
    if (!activeAction) {
      return <div className="hi0-act-empty">{t('activity.empty.terminal')}</div>;
    }
    const localizedSummary = formatActivitySummary(activeAction, locale);
    const cmdLine = activeAction.command || `${activeAction.tool} · ${localizedSummary}`;
    const ownerName = activeAction.userDisplayName || activeAction.client || 'Agent';
    return (
      <div className="hi0-act-term">
        <div className="hi0-act-term__head">
          <span className="hi0-act-term__cmd" title={cmdLine}>
            $ {cmdLine}
          </span>
          <div className="hi0-act-term__meta">
            <span title={formatFullTimestamp(activeAction.startedAt)}>
              {ownerName}
              {activeAction.startedAt ? ` · ${formatClockTime(activeAction.startedAt, true)}` : ''}
            </span>
            {activeAction.command ? (
              <button
                type="button"
                className="hi0-act-icon-btn"
                title={t('activity.copyCommand')}
                onClick={() => {
                  void navigator.clipboard?.writeText(activeAction.command || '').catch(() => null);
                  setCopiedCmd(true);
                  window.setTimeout(() => setCopiedCmd(false), 1500);
                }}
              >
                {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
              </button>
            ) : null}
          </div>
        </div>
        <pre className="hi0-act-term__body">
          {activeAction.outputTail || activeAction.errorMessage || localizedSummary}
          {activeAction.status === 'running' ? <span className="hi0-act-cursor" /> : null}
        </pre>
      </div>
    );
  }

  function renderGalleryStage(): ReactNode {
    const categories: ReadonlyArray<{ id: ActivityGalleryCategory; label: string }> = [
      { id: 'all', label: t('activity.gallery.all') },
      { id: 'image', label: t('activity.gallery.image') },
      { id: 'doc', label: t('activity.gallery.doc') },
      { id: 'data', label: t('activity.gallery.data') },
      { id: 'code', label: t('activity.gallery.code') },
    ];
    return (
      <div className="hi0-act-gallery-wrap" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div
          className="hi0-act-gallery-bar"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className="hi0-act-filter-chip"
                data-active={galleryCategory === cat.id}
                onClick={() => setGalleryCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <LayoutGroup id="hi0-act-gallery-view">
            <div className="hi0-act-tabs">
              {(
                [
                  { id: 'canvas', label: isZh ? '空间画布' : 'Canvas', Icon: LayoutGrid },
                  { id: 'grid', label: isZh ? '列表' : 'List', Icon: List },
                ] as const
              ).map(({ id, label, Icon }) => {
                const isActive = galleryView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    className="hi0-act-text-tab"
                    data-active={isActive}
                    onClick={() => setGalleryView(id)}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="hi0-act-gallery-view-thumb"
                        className="hi0-act-text-tab__thumb"
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                        }
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="hi0-act-text-tab__label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Icon size={11.5} aria-hidden="true" />
                      <span>{label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>
        {scopedOutputs.length === 0 ? (
          <div className="hi0-act-empty">{t('activity.gallery.empty')}</div>
        ) : galleryView === 'canvas' ? (
          <div style={{ position: 'relative', flex: 1, minHeight: 0, minWidth: 0, width: '100%', overflow: 'hidden' }}>
            <OutputsSpatialCanvas
              outputs={scopedOutputs}
              onOpenOutput={(p) => {
                setSelectedOutputPath(normalizeWorkspaceRel(p));
                setStageTab('preview');
                setInfoOpen(false);
              }}
              onOpenTraceReplay={(tid) => {
                setTraceReplayId(tid ?? null);
                setTraceReplayOpen(true);
              }}
            />
          </div>
        ) : (
          <div className="hi0-output-list" role="list">
            {scopedOutputs.map((out) => {
              const rel = normalizeWorkspaceRel(out.path);
              const ext = extOfName(out.name);
              const visual = resolveOutputTileTone(out.name, ext);
              return (
                <div
                  key={out.path}
                  role="listitem"
                  className="hi0-output-row"
                  data-selected={activeOutputRel === rel}
                >
                  <button
                    type="button"
                    className="hi0-output-row__main"
                    onClick={() => {
                      setSelectedOutputPath(rel);
                      setStageTab('preview');
                      setInfoOpen(false);
                    }}
                  >
                    <span className="hi0-output-row__icon" data-tone={visual.tone} aria-hidden="true">
                      {visual.tone === 'image' ? (
                        <FileImage size={15} strokeWidth={1.7} />
                      ) : visual.tone === 'code' ? (
                        <FileCode2 size={15} strokeWidth={1.7} />
                      ) : visual.tone === 'data' ? (
                        <FileSpreadsheet size={15} strokeWidth={1.7} />
                      ) : (
                        <FileText size={15} strokeWidth={1.7} />
                      )}
                    </span>
                    <span className="hi0-output-row__info">
                      <span className="hi0-output-row__name" title={out.name}>
                        {out.name}
                      </span>
                      <span className="hi0-output-row__path" title={`/workspace/${rel}`}>
                        {rel}
                      </span>
                    </span>
                    <span className="hi0-output-row__badge" data-tone={visual.tone}>
                      {visual.badge}
                    </span>
                    <span className="hi0-output-row__owner">
                      {out.ownerDisplayName || out.area}
                    </span>
                    <span className="hi0-output-row__size">
                      {formatByteSize(out.size)}
                    </span>
                    {out.mtimeMs > 0 ? (
                      <span className="hi0-output-row__time" title={formatFullTimestamp(out.mtimeMs)}>
                        {formatClockTime(out.mtimeMs)}
                      </span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="hi0-output-row__finder"
                    title={t('activity.revealInFinder')}
                    aria-label={t('activity.revealInFinder')}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void openInFinder(rel);
                    }}
                  >
                    <FolderOpen size={13.5} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function renderEnvStage(): ReactNode {
    return (
      <div className="hi0-act-env">
        <div>
          <div className="hi0-act-env__title">{t('activity.env.title')}</div>
          <div className="hi0-act-env__list">
            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">{t('activity.env.memory')}</div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {resources ? `${memUsedGb.toFixed(1)} / ${memTotalGb.toFixed(1)} GB` : t('activity.env.waiting')}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <div className="hi0-act-meter">
                  <div className="hi0-act-meter__fill" style={{ width: `${memPct}%` }} />
                </div>
                <span className="hi0-act-mono">{resources ? `${memPct}%` : '—'}</span>
              </div>
            </div>

            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">{t('activity.env.cpu')}</div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {resources ? tp('activity.env.cpuCores', resources.cpuCores) : '—'}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <span className="hi0-act-mono">{resources ? `${resources.cpuCores} vCPU` : '—'}</span>
              </div>
            </div>

            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">{t('activity.env.disk')}</div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {resources ? `${diskUsedGb.toFixed(1)} / ${resources.diskTotalGb.toFixed(1)} GB` : '—'}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <div className="hi0-act-meter">
                  <div className="hi0-act-meter__fill" style={{ width: `${diskPct}%` }} />
                </div>
                <span className="hi0-act-mono">{resources ? `${diskPct}%` : '—'}</span>
              </div>
            </div>
          </div>
        </div>

        <div>
          <div className="hi0-act-env__title">{t('activity.env.connectedAgents')}</div>
          {agents.length === 0 ? (
            <div className="hi0-act-env__empty">{t('activity.env.noAgents')}</div>
          ) : (
            <div className="hi0-act-env__list">
              {agents.map((a) => (
                <div className="hi0-act-env__row" key={a.id}>
                  <div>
                    <div className="hi0-act-env__name">
                      <AgentBrandMark id={a.id} color={a.color} size={15} colored />
                      <span>{a.name}</span>
                    </div>
                    <div className="hi0-act-env__desc hi0-act-mono">
                      {a.homeDir ? `/workspace/${normalizeWorkspaceRel(a.homeDir)}` : `/workspace/users/${a.id}`}
                    </div>
                  </div>
                  <div className="hi0-act-env__right">
                    <span className="hi0-act-mono hi0-act-muted" title={formatFullTimestamp(a.lastSeenAt)}>
                      {a.lastSeenAt > 0 ? formatClockTime(a.lastSeenAt) : tp('activity.env.actionCount', a.actionCount)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Second-OS Dev Bridge: HostFS /host Roots, Portless Dev Ports, Docker Socket Relay */}
        <div>
          <div className="hi0-act-env__title">
            {isZh ? 'Second-OS 开发桥接' : 'Second-OS Dev Bridge'}
          </div>
          <div className="hi0-act-env__list">
            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">
                  {isZh ? 'HostFS 动态工作区 (/host)' : 'HostFS Harness Roots (/host)'}
                </div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {hostFsInfo && hostFsInfo.sessions.length > 0
                    ? hostFsInfo.sessions
                        .flatMap((s) => s.roots.map((r) => `${r.guestPath} → ${r.hostPath}`))
                        .slice(0, 3)
                        .join(' · ')
                    : isZh
                      ? '外部 Agent 连接后自动零重启挂载工作目录'
                      : 'Auto-mounted with zero restart when external agents connect'}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <span className="hi0-act-trust-tag">
                  {hostFsInfo?.running
                    ? isZh
                      ? 'FUSE 运行中'
                      : 'FUSE Active'
                    : isZh
                      ? '按需待命'
                      : 'On Demand'}
                </span>
              </div>
            </div>

            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">
                  {isZh ? 'Portless 开发端口 (*.hi0.localhost)' : 'Portless Dev Ports (*.hi0.localhost)'}
                </div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {devPorts.length > 0 ? (
                    <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
                      {devPorts.map((dp) => (
                        <a
                          key={dp.port}
                          href={dp.url}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: 'var(--hi0-accent, #1868c4)', textDecoration: 'none' }}
                        >
                          {dp.alias || dp.port} ({dp.process || 'http'}) ↗
                        </a>
                      ))}
                    </span>
                  ) : isZh ? (
                    '容器内启动 Web 服务后自动暴露'
                  ) : (
                    'Auto-exposed when guest web servers listen'
                  )}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <span className="hi0-act-mono hi0-act-muted">
                  {devPorts.length > 0 ? `${devPorts.length} active` : '0'}
                </span>
              </div>
            </div>

            <div className="hi0-act-env__row">
              <div>
                <div className="hi0-act-env__name">
                  {isZh ? '宿主机 Docker 代理' : 'Host Docker Socket Relay'}
                </div>
                <div className="hi0-act-env__desc hi0-act-mono">
                  {dockerRelayInfo?.guestSocketPath || '/run/hi0-docker/docker.sock'}
                </div>
              </div>
              <div className="hi0-act-env__right">
                <button
                  type="button"
                  className="hi0-act-filter-chip"
                  data-active={Boolean(dockerRelayInfo?.enabled)}
                  disabled={togglingDocker || !dockerRelayInfo}
                  onClick={async () => {
                    if (!dockerRelayInfo || togglingDocker) return;
                    setTogglingDocker(true);
                    try {
                      const res = await fetch('/api/docker-relay/toggle', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ enabled: !dockerRelayInfo.enabled }),
                      });
                      const body = (await res.json()) as {
                        ok?: boolean;
                        enabled?: boolean;
                        active?: boolean;
                        guestSocketPath?: string;
                      };
                      if (body.ok) {
                        setDockerRelayInfo({
                          enabled: Boolean(body.enabled),
                          active: Boolean(body.active),
                          guestSocketPath: String(body.guestSocketPath || dockerRelayInfo.guestSocketPath),
                        });
                      }
                    } finally {
                      setTogglingDocker(false);
                    }
                  }}
                >
                  {dockerRelayInfo?.enabled
                    ? isZh
                      ? '已开启'
                      : 'Enabled'
                    : isZh
                      ? '已关闭'
                      : 'Off'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppWelcomeGate appId="activity">
    <div className="hi0-act" data-collapsed={streamCollapsed}>
      {/* 1. Left Rail — Borderless Official Agent Icons at Top */}
      <aside className="hi0-act-rail" aria-label={t('activity.rail.aria')}>
        <button
          type="button"
          className="hi0-act-rail__btn"
          data-selected={selectedUserId === null}
          title={t('activity.rail.allAgents')}
          aria-label={t('activity.rail.allAgents')}
          onClick={() => setSelectedUserId(null)}
        >
          <AgentBrandMark id="all" size={16} colored={false} />
        </button>

        {agents.length > 0 ? <div className="hi0-act-rail__sep" /> : null}

        {agents.map((a) => {
          const sel = selectedUserId === a.id;
          return (
            <button
              key={a.id}
              type="button"
              className="hi0-act-rail__btn"
              data-selected={sel}
              title={a.name}
              onClick={() => setSelectedUserId(sel ? null : a.id)}
            >
              <AgentBrandMark id={a.id} color={a.color} size={17} colored={sel || a.working} />
              {a.working ? <span className="hi0-act-rail__pip" aria-hidden="true" /> : null}
            </button>
          );
        })}

        <div className="hi0-act-rail__spacer" />

        <button
          type="button"
          className="hi0-act-rail__quota"
          data-selected={stageTab === 'env'}
          title={
            resources
              ? t('activity.rail.envWithMem', {
                  used: memUsedGb.toFixed(1),
                  total: memTotalGb.toFixed(1),
                })
              : t('activity.env.title')
          }
          onClick={() => setStageTab('env')}
        >
          <span>{resources ? `${Math.round(memTotalGb)}G` : 'OS'}</span>
          <span className="hi0-act-rail__track">
            <span className="hi0-act-rail__fill" style={{ width: `${memPct}%` }} />
          </span>
        </button>
      </aside>

      {/* 2. Center Stream Column — Flat Typographic Feed */}
      <section className="hi0-act-stream" aria-label={t('activity.stream.aria')}>
        <div className="hi0-act-head">
          <div className="hi0-act-scope">
            {selectedAgent ? (
              <>
                <AgentBrandMark id={selectedAgent.id} color={selectedAgent.color} size={15} colored />
                <span>{selectedAgent.name}</span>
              </>
            ) : (
              <span>{t('activity.stream.allActivity')}</span>
            )}
          </div>
          <LayoutGroup id="hi0-act-stream-filter">
            <div className="hi0-act-tabs">
              {(['all', 'running'] as const).map((tabKey) => {
                const isActive = streamFilter === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    className="hi0-act-text-tab"
                    data-active={isActive}
                    onClick={() => setStreamFilter(tabKey)}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="hi0-act-filter-thumb"
                        className="hi0-act-text-tab__thumb"
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                        }
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="hi0-act-text-tab__label">
                      {tabKey === 'all' ? t('common.all') : t('activity.stream.running')}
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>

        <div className="hi0-act-feed">
          {scopedEntries.length === 0 ? (
            <div className="hi0-act-empty">
              {streamFilter === 'running' ? t('activity.stream.emptyRunning') : t('activity.stream.emptyAll')}
            </div>
          ) : (
            scopedEntries.map((entry) => {
              const uid = entry.userId || entry.client || 'agent';
              const agent = agentById.get(uid);
              const name = entry.userDisplayName || agent?.name || entry.client || 'Agent';
              const color = entry.userColor || agent?.color || '#4c95f5';
              const outs = resolveEntryOutputs(entry, outputByRel);
              const timeLabel = formatClockTime(entry.startedAt);
              const timeTitle = formatFullTimestamp(entry.startedAt);
              const isSelected = activeAction?.actionId === entry.actionId;

              return (
                <div
                  key={entry.actionId}
                  className="hi0-act-entry"
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  data-selected={isSelected}
                  onClick={() => {
                    setSelectedActionId(entry.actionId);
                    if (outs.length > 0 && stageTab !== 'terminal') {
                      setSelectedOutputPath(normalizeWorkspaceRel(outs[0].path));
                      setStageTab('preview');
                    } else if (outs.length === 0) {
                      setStageTab('terminal');
                    }
                  }}
                  onKeyDown={(ev) => {
                    if (ev.target !== ev.currentTarget) return;
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      setSelectedActionId(entry.actionId);
                      if (outs.length > 0 && stageTab !== 'terminal') {
                        setSelectedOutputPath(normalizeWorkspaceRel(outs[0].path));
                        setStageTab('preview');
                      } else if (outs.length === 0) {
                        setStageTab('terminal');
                      }
                    }
                  }}
                >
                  <div className="hi0-act-entry__head">
                    <span className="hi0-act-entry__agent">
                      <AgentBrandMark id={uid} color={color} size={14} colored />
                      <span>{name}</span>
                    </span>
                    <span className="hi0-act-entry__tool" title={entry.tool}>
                      {formatMcpToolName(entry.tool, locale)}
                    </span>
                    <span className="hi0-act-entry__time" title={timeTitle}>
                      {entry.status === 'running' ? (
                        <span className="hi0-act-spinner" aria-hidden="true" />
                      ) : entry.status === 'error' ? (
                        <span className="hi0-act-dot hi0-act-dot--danger" aria-hidden="true" />
                      ) : null}
                      <span>{timeLabel}</span>
                    </span>
                  </div>

                  {(() => {
                    const localizedSummary = formatActivitySummary(entry, locale);
                    const redundantCmd = isCommandRedundantWithSummary(localizedSummary, entry.command);
                    return (
                      <>
                        {!redundantCmd ? (
                          <div className="hi0-act-entry__text">{localizedSummary}</div>
                        ) : null}
                        {entry.command ? (
                          <div className="hi0-act-entry__cmd" title={entry.command}>
                            {entry.command}
                          </div>
                        ) : null}
                      </>
                    );
                  })()}

                  {outs.length > 0 ? (
                    <div className="hi0-act-entry__thumbs">
                      {outs.map((o) => {
                        const rel = normalizeWorkspaceRel(o.path);
                        return (
                          <button
                            key={o.path}
                            type="button"
                            className="hi0-act-thumb"
                            data-active={stageTab === 'preview' && activeOutputRel === rel}
                            onClick={(ev) => {
                              ev.stopPropagation();
                              setSelectedOutputPath(rel);
                              setStageTab('preview');
                              setInfoOpen(false);
                            }}
                          >
                            <span className="hi0-act-thumb__mini">{renderMiniThumb(o)}</span>
                            <span className="hi0-act-thumb__meta">
                              <span className="hi0-act-thumb__name">{o.name}</span>
                              {o.size > 0 ? (
                                <span className="hi0-act-thumb__size">{formatByteSize(o.size)}</span>
                              ) : null}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        <div className="hi0-act-foot">
          <span className="hi0-act-mono">{tp('activity.foot.entries', scopedEntries.length)}</span>
          <span className="hi0-act-mono">
            {resources
              ? `${memUsedGb.toFixed(1)} / ${memTotalGb.toFixed(1)} GB`
              : tp('activity.foot.outputs', fileOutputs.length)}
          </span>
        </div>
      </section>

      {/* 3. Right Stage — Edge-to-Edge Canvas */}
      <main className="hi0-act-stage">
        <div className="hi0-act-head hi0-act-head--stage">
          <div className="hi0-act-stage-left">
            <LayoutGroup id="hi0-act-stage-tabs">
              <div className="hi0-act-stage-nav">
                {(
                  [
                    { id: 'preview', label: t('activity.tab.preview') },
                    { id: 'gallery', label: t('activity.tab.gallery') },
                    { id: 'terminal', label: t('activity.tab.terminal') },
                    { id: 'env', label: t('activity.tab.env') },
                  ] as const
                ).map((tab) => {
                  const isActive = stageTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      className="hi0-act-text-tab"
                      data-active={isActive}
                      onClick={() => {
                        setStageTab(tab.id);
                        setInfoOpen(false);
                      }}
                    >
                      {isActive ? (
                        <motion.span
                          layoutId="hi0-act-stage-thumb"
                          className="hi0-act-text-tab__thumb"
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                          }
                          aria-hidden="true"
                        />
                      ) : null}
                      <span className="hi0-act-text-tab__label">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </LayoutGroup>
            {anyRunning ? (
              <span className="hi0-act-live" data-live="true">
                <span className="hi0-act-dot hi0-act-dot--ok" />
                <span>{t('activity.status.live')}</span>
              </span>
            ) : null}
          </div>

          <div className="hi0-act-stage-actions">
            <button
              type="button"
              className={streamCollapsed ? 'hi0-act-ghost-btn' : 'hi0-act-icon-btn'}
              title={isZh ? '查看执行回放与导出' : 'Open Visual Trace Replay'}
              aria-label={isZh ? '查看执行回放与导出' : 'Open Visual Trace Replay'}
              onClick={() => {
                setTraceReplayId(null);
                setTraceReplayOpen(true);
              }}
            >
              <Film size={13.5} aria-hidden="true" />
              {streamCollapsed ? <span>{isZh ? '回放' : 'Traces'}</span> : null}
            </button>
            <button
              type="button"
              className="hi0-act-icon-btn"
              data-active={streamCollapsed}
              title={streamCollapsed ? t('activity.stage.showStream') : t('activity.stage.focusPreview')}
              onClick={() => setStreamCollapsed((v) => !v)}
            >
              {streamCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
            </button>
            {stageTab === 'preview' && activeOutputRel ? (
              <button
                type="button"
                className="hi0-act-ghost-btn"
                title={t('activity.stage.openTitle', { name: activeOutput?.name ?? activeOutputRel })}
                onClick={() => void openOnHost(activeOutputRel)}
              >
                <span>{t('activity.stage.openOnDevice')}</span>
                <ArrowUpRight size={13} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="hi0-act-stage-body" data-tab={stageTab}>
          {stageTab === 'preview'
            ? renderPreviewStage()
            : stageTab === 'gallery'
              ? renderGalleryStage()
              : stageTab === 'terminal'
                ? renderTerminalStage()
                : renderEnvStage()}
        </div>

        {stageTab === 'preview' && activeOutput && activeOutputRel ? (
          <>
            <button
              type="button"
              className="hi0-act-info-btn"
              title={t('activity.stage.fileInfo')}
              aria-label={t('activity.stage.fileInfo')}
              onClick={() => setInfoOpen((v) => !v)}
            >
              <Info size={13} />
            </button>
            {infoOpen ? (
              <div className="hi0-act-info-pop">
                <div className="hi0-act-mono hi0-act-info-pop__path">/workspace/{activeOutputRel}</div>
                <div className="hi0-act-muted">
                  {activeOutput.ownerDisplayName || activeOutput.area}
                  {activeOutput.size > 0 ? ` · ${formatByteSize(activeOutput.size)}` : ''}
                  {activeOutput.mtimeMs > 0 ? ` · ${formatClockTime(activeOutput.mtimeMs, true)}` : ''}
                </div>
                <button
                  type="button"
                  className="hi0-act-ghost-btn"
                  style={{ alignSelf: 'flex-start', paddingLeft: 0, marginTop: 2 }}
                  onClick={() => void openInFinder(activeOutputRel)}
                >
                  <FolderOpen size={12.5} />
                  <span>{t('activity.revealInFinder')}</span>
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </main>
    </div>
    <TraceReplayModal
      open={traceReplayOpen}
      initialTraceId={traceReplayId}
      onClose={() => setTraceReplayOpen(false)}
    />
    </AppWelcomeGate>
  );
}
