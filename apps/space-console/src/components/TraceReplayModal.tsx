import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileCode2,
  FileDiff,
  FileText,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  Package,
  RotateCcw,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { LiveTracePhase, LiveTracePlan } from '../AgentActivityDrawer';
import { openInFinder } from '../chat/space-types';
import { useI18n } from '../i18n';
import { formatMcpToolName, formatTracePhaseTitle } from '../lib/trace-i18n';
import { normalizeWorkspaceRel } from '../native-apps/activity-helpers';
import './trace-replay.css';

interface TraceSummaryItem {
  id: string;
  title: string;
  source?: 'explicit' | 'declared' | 'inferred';
  updatedAt: number;
  turnCount: number;
  stepCount: number;
  frameCount: number;
  clients: string[];
  outputs?: string[];
  active: boolean;
}

interface TraceStepItem {
  seq: number;
  turnId: string;
  phaseId?: string;
  client: string;
  tool: string;
  summary: string;
  command?: string;
  outputTail?: string;
  errorMessage?: string;
  savedPath?: string;
  workspaceDiff?: string[];
  status: 'ok' | 'error' | 'blocked';
  elapsedMs: number;
  frameFile?: string;
  privacySkippedFrame?: boolean;
  highlight?: { x: number; y: number; width: number; height: number };
}

interface TraceTurnItem {
  id: string;
  index: number;
  title: string;
  source?: 'explicit' | 'declared' | 'inferred';
  plan?: LiveTracePlan;
  phases?: LiveTracePhase[];
  outputs?: string[];
  stepCount: number;
  elapsedMs: number;
  status: 'ok' | 'error' | 'blocked';
}

interface TraceDetailRecord {
  id: string;
  title: string;
  source?: 'explicit' | 'declared' | 'inferred';
  viewport: { width: number; height: number };
  outputs?: string[];
  totalExecMs?: number;
  wallClockMs?: number;
  turns: TraceTurnItem[];
  steps: TraceStepItem[];
}

interface ShadowSnapshotFileStat {
  path: string;
  status: 'A' | 'M' | 'D' | 'R';
  additions: number;
  deletions: number;
  binary: boolean;
}

interface ShadowSnapshotCommit {
  commit: string;
  parentCommit: string | null;
  traceId: string | null;
  turnId: string | null;
  agent: string | null;
  kind: 'baseline' | 'turn' | 'rollback' | 'checkpoint';
  subject: string;
  timestamp: number;
  files: ShadowSnapshotFileStat[];
}

interface ShadowDiffPayload {
  ok: boolean;
  fromCommit: string;
  toCommit: string;
  files: ShadowSnapshotFileStat[];
  patch: string;
  truncated: boolean;
}

type SurfaceTab = 'narrative' | 'diff' | 'outputs';

export interface TraceReplayModalProps {
  open: boolean;
  initialTraceId?: string | null;
  initialTurnId?: string | null;
  onClose: () => void;
  onExportedOutput?: (savedPath: string) => void;
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${m}m ${rem}s`;
}

export function TraceReplayModal({
  open,
  initialTraceId,
  initialTurnId,
  onClose,
  onExportedOutput,
}: TraceReplayModalProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [traces, setTraces] = useState<TraceSummaryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialTraceId ?? null);
  const [detail, setDetail] = useState<TraceDetailRecord | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string>(initialTurnId ?? 'all');
  const [surfaceTab, setSurfaceTab] = useState<SurfaceTab>('narrative');
  const [selectedStepSeq, setSelectedStepSeq] = useState<number | null>(null);
  const [collapsedPhases, setCollapsedPhases] = useState<Set<string>>(() => new Set());
  const [excludedSeqs, setExcludedSeqs] = useState<Set<number>>(() => new Set());

  // Shadow Git snapshot + diff + rollback state
  const [snapshots, setSnapshots] = useState<ShadowSnapshotCommit[]>([]);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [diffPayload, setDiffPayload] = useState<ShadowDiffPayload | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [confirmRollbackCommit, setConfirmRollbackCommit] = useState<string | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone?: 'success' | 'warning' } | null>(null);

  // Sync native <dialog> showModal() / close() + Safari light-dismiss fallback
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const onNativeClose = () => {
      onClose();
    };
    dlg.addEventListener('close', onNativeClose);

    let cleanupFallback: (() => void) | undefined;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (ev: PointerEvent) => {
        const r = dlg.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      const onDown = (ev: PointerEvent) => {
        pressedOutside = isOutside(ev);
      };
      const onUp = (ev: PointerEvent) => {
        if (pressedOutside && isOutside(ev)) dlg.close();
        pressedOutside = false;
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      cleanupFallback = () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dlg.removeEventListener('close', onNativeClose);
      cleanupFallback?.();
    };
  }, [onClose]);

  // Fetch session list
  useEffect(() => {
    if (!open) return;
    setToast(null);
    setConfirmRollbackCommit(null);
    void fetch('/api/traces')
      .then((r) => r.json())
      .then((body: { ok?: boolean; traces?: TraceSummaryItem[] }) => {
        if (!body.ok || !Array.isArray(body.traces)) return;
        setTraces(body.traces);
        setSelectedId((cur) => {
          if (initialTraceId && body.traces!.some((t) => t.id === initialTraceId)) {
            return initialTraceId;
          }
          if (cur && body.traces!.some((t) => t.id === cur)) return cur;
          return body.traces![0]?.id ?? null;
        });
      })
      .catch(() => null);
  }, [open, initialTraceId]);

  // Fetch trace detail + Shadow Git snapshots
  const loadTraceAndSnapshots = useCallback(
    (traceId: string, preferredTurnId?: string | null) => {
      setSelectedTurnId(preferredTurnId || 'all');
      setSelectedStepSeq(null);
      setExcludedSeqs(new Set());
      setCollapsedPhases(new Set());
      setSelectedDiffFile(null);
      setDiffPayload(null);
      setConfirmRollbackCommit(null);

      void fetch(`/api/traces/${encodeURIComponent(traceId)}`)
        .then((r) => r.json())
        .then((body: { ok?: boolean; trace?: TraceDetailRecord }) => {
          if (body.ok && body.trace) {
            setDetail(body.trace);
            if (
              preferredTurnId &&
              body.trace.turns.some((t) => t.id === preferredTurnId)
            ) {
              setSelectedTurnId(preferredTurnId);
            }
          }
        })
        .catch(() => null);

      void fetch(`/api/traces/${encodeURIComponent(traceId)}/snapshots`)
        .then((r) => r.json())
        .then((body: { ok?: boolean; snapshots?: ShadowSnapshotCommit[] }) => {
          if (body.ok && Array.isArray(body.snapshots)) {
            setSnapshots(body.snapshots);
          } else {
            setSnapshots([]);
          }
        })
        .catch(() => setSnapshots([]));
    },
    [],
  );

  useEffect(() => {
    if (!open || !selectedId) {
      setDetail(null);
      setSnapshots([]);
      return;
    }
    loadTraceAndSnapshots(
      selectedId,
      selectedId === initialTraceId ? initialTurnId : null,
    );
  }, [open, selectedId, initialTraceId, initialTurnId, loadTraceAndSnapshots]);

  const visibleSteps = useMemo(() => {
    if (!detail) return [];
    if (selectedTurnId === 'all') return detail.steps;
    return detail.steps.filter((s) => s.turnId === selectedTurnId);
  }, [detail, selectedTurnId]);

  // Keep a valid selected step for the evidence inspector
  useEffect(() => {
    if (visibleSteps.length === 0) {
      setSelectedStepSeq(null);
      return;
    }
    setSelectedStepSeq((cur) => {
      if (cur !== null && visibleSteps.some((s) => s.seq === cur)) return cur;
      // Prefer latest step with an output, frame, or error so inspector is immediately informative
      const preferred =
        [...visibleSteps].reverse().find((s) => s.status !== 'ok' || s.frameFile || s.workspaceDiff?.length) ??
        visibleSteps[visibleSteps.length - 1];
      return preferred?.seq ?? visibleSteps[0].seq;
    });
  }, [visibleSteps]);

  const selectedStep = useMemo(
    () => visibleSteps.find((s) => s.seq === selectedStepSeq) ?? visibleSteps[0] ?? null,
    [visibleSteps, selectedStepSeq],
  );

  // Carry forward latest visual frame at or before selectedStep for desktop context
  const activeFrameFile = useMemo(() => {
    if (!selectedStep) return null;
    const idx = visibleSteps.findIndex((s) => s.seq === selectedStep.seq);
    for (let i = idx; i >= 0; i -= 1) {
      const f = visibleSteps[i]?.frameFile;
      if (f) return f;
    }
    return null;
  }, [visibleSteps, selectedStep]);

  // Resolve the active Shadow Git snapshot range for the current Trace or Turn
  const activeSnapshotRange = useMemo(() => {
    if (snapshots.length === 0) return null;
    const turnScoped =
      selectedTurnId === 'all'
        ? snapshots
        : snapshots.filter((s) => s.turnId === selectedTurnId);
    const list = turnScoped.length > 0 ? turnScoped : snapshots;
    const newest = list[0];
    const oldest = list[list.length - 1];
    if (!newest || !oldest?.parentCommit) return null;
    return {
      fromCommit: oldest.parentCommit,
      toCommit: newest.commit,
      commits: list,
      rollbackTarget: oldest.parentCommit,
    };
  }, [snapshots, selectedTurnId]);

  // Fetch line-level Shadow Git diff when viewing the Diff tab or when snapshot range changes
  useEffect(() => {
    if (!open || !detail || !activeSnapshotRange) {
      setDiffPayload(null);
      return;
    }
    let cancelled = false;
    setDiffLoading(true);
    const params = new URLSearchParams({
      from: activeSnapshotRange.fromCommit,
      to: activeSnapshotRange.toCommit,
    });
    if (selectedDiffFile) params.set('file', selectedDiffFile);

    void fetch(`/api/traces/${encodeURIComponent(detail.id)}/diff?${params.toString()}`)
      .then((r) => r.json())
      .then((body: ShadowDiffPayload) => {
        if (cancelled) return;
        if (body.ok) setDiffPayload(body);
        else setDiffPayload(null);
      })
      .catch(() => {
        if (!cancelled) setDiffPayload(null);
      })
      .finally(() => {
        if (!cancelled) setDiffLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, detail, activeSnapshotRange, selectedDiffFile]);

  // Aggregated audit metrics + deliverables for the current scope (Session or Turn)
  const scopeStats = useMemo(() => {
    let elapsedMs = 0;
    let errorCount = 0;
    let blockedCount = 0;
    let privacySkipped = 0;
    const outputSet = new Set<string>();
    for (const s of visibleSteps) {
      elapsedMs += s.elapsedMs || 0;
      if (s.status === 'error') errorCount += 1;
      if (s.status === 'blocked') blockedCount += 1;
      if (s.privacySkippedFrame) privacySkipped += 1;
      if (s.savedPath) outputSet.add(normalizeWorkspaceRel(s.savedPath));
      if (s.workspaceDiff) {
        for (const p of s.workspaceDiff) outputSet.add(normalizeWorkspaceRel(p));
      }
    }
    if (diffPayload?.files) {
      for (const f of diffPayload.files) outputSet.add(normalizeWorkspaceRel(f.path));
    }
    const outputs = Array.from(outputSet).filter(Boolean);
    const totalAdd = (diffPayload?.files ?? []).reduce((sum, f) => sum + f.additions, 0);
    const totalDel = (diffPayload?.files ?? []).reduce((sum, f) => sum + f.deletions, 0);
    return {
      elapsedMs,
      errorCount,
      blockedCount,
      privacySkipped,
      outputs,
      totalAdd,
      totalDel,
    };
  }, [visibleSteps, diffPayload]);

  // Group visibleSteps into semantic L3 phases
  const phaseGroups = useMemo(() => {
    const phaseMeta = new Map<string, LiveTracePhase>();
    for (const t of detail?.turns ?? []) {
      for (const p of t.phases ?? []) {
        phaseMeta.set(`${t.id}:${p.id}`, p);
      }
    }
    const groups: Array<{
      key: string;
      title: string;
      status: 'ok' | 'error' | 'blocked';
      elapsedMs: number;
      steps: TraceStepItem[];
      outputs: string[];
    }> = [];
    for (const s of visibleSteps) {
      const key = `${s.turnId}:${s.phaseId || 'phase_default'}`;
      let g = groups[groups.length - 1];
      if (!g || g.key !== key) {
        const meta = phaseMeta.get(key);
        g = {
          key,
          title: meta ? formatTracePhaseTitle(meta.title, locale) : s.summary,
          status: 'ok',
          elapsedMs: 0,
          steps: [],
          outputs: [],
        };
        groups.push(g);
      }
      g.steps.push(s);
      g.elapsedMs += s.elapsedMs || 0;
      if (s.status === 'blocked') g.status = 'blocked';
      else if (s.status === 'error' && g.status !== 'blocked') g.status = 'error';
      if (s.savedPath) {
        const rel = normalizeWorkspaceRel(s.savedPath);
        if (rel && !g.outputs.includes(rel)) g.outputs.push(rel);
      }
      if (s.workspaceDiff) {
        for (const p of s.workspaceDiff) {
          const rel = normalizeWorkspaceRel(p);
          if (rel && !g.outputs.includes(rel)) g.outputs.push(rel);
        }
      }
    }
    return groups;
  }, [detail, visibleSteps, locale]);

  const handleExportHtml = async () => {
    if (!detail || exporting) return;
    setExporting(true);
    setToast(null);
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(detail.id)}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: 'html',
          saveToOut: true,
          ...(selectedTurnId !== 'all' ? { turnId: selectedTurnId } : {}),
          excludeSeqs: Array.from(excludedSeqs),
        }),
      });
      const body = (await res.json()) as { ok?: boolean; savedPath?: string; stepCount?: number };
      if (body.ok && body.savedPath) {
        setToast({
          tone: 'success',
          text: isZh
            ? `已导出可分享报告到 ${body.savedPath}（${body.stepCount ?? 0} 步）`
            : `Exported shareable trace to ${body.savedPath} (${body.stepCount ?? 0} steps)`,
        });
        onExportedOutput?.(body.savedPath);
      }
    } catch {
      // Ignore transient error
    } finally {
      setExporting(false);
    }
  };

  const handleRollback = async (targetCommit: string) => {
    if (!detail || rollingBack) return;
    setRollingBack(true);
    setConfirmRollbackCommit(null);
    setToast(null);
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(detail.id)}/rollback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetCommit,
          reason: `Rollback ${detail.title}`,
        }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        restoredFiles?: string[];
        removedFiles?: string[];
        error?: string;
      };
      if (body.ok) {
        const restored = body.restoredFiles?.length ?? 0;
        const removed = body.removedFiles?.length ?? 0;
        setToast({
          tone: 'success',
          text: isZh
            ? `已安全回退工作区（还原 ${restored} 个文件，移除 ${removed} 个新增文件，原状态已自动留存快照）`
            : `Rolled back safely (${restored} restored, ${removed} removed; safety checkpoint saved)`,
        });
        loadTraceAndSnapshots(detail.id, selectedTurnId === 'all' ? null : selectedTurnId);
      } else {
        setToast({
          tone: 'warning',
          text: body.error || (isZh ? '回退失败' : 'Rollback failed'),
        });
      }
    } catch {
      setToast({
        tone: 'warning',
        text: isZh ? '回退请求失败' : 'Rollback request failed',
      });
    } finally {
      setRollingBack(false);
    }
  };

  const handleDeleteTrace = async () => {
    if (!detail) return;
    await fetch(`/api/traces/${encodeURIComponent(detail.id)}`, { method: 'DELETE' }).catch(() => null);
    setTraces((prev) => {
      const next = prev.filter((t) => t.id !== detail.id);
      setSelectedId(next[0]?.id ?? null);
      return next;
    });
  };

  const diffLines = useMemo(() => {
    if (!diffPayload?.patch) return [];
    return diffPayload.patch.split(/\r?\n/);
  }, [diffPayload]);

  return (
    <dialog
      ref={dialogRef}
      className="hi0-trace-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="hi0-trace-hdr">
        <div className="hi0-trace-hdr__left">
          <GitBranch size={15} aria-hidden="true" />
          <h2 id={titleId} className="hi0-trace-hdr__title">
            {detail?.title || (isZh ? 'Space Traces · 变更与执行审查' : 'Space Traces · Run Review')}
          </h2>
          {detail ? (
            <span className="hi0-trace-hdr__badge">
              {isZh
                ? `${detail.turns.length} 轮 · ${visibleSteps.length} 步`
                : `${detail.turns.length} turns · ${visibleSteps.length} steps`}
            </span>
          ) : null}
        </div>
        <div className="hi0-trace-hdr__actions">
          <button
            type="button"
            className="hi0-trace-btn"
            data-tone="primary"
            disabled={!detail || exporting || visibleSteps.length === 0}
            onClick={() => void handleExportHtml()}
          >
            <Download size={12.5} aria-hidden="true" />
            <span>{exporting ? (isZh ? '导出中…' : 'Exporting…') : isZh ? '导出报告' : 'Export'}</span>
          </button>
          {detail ? (
            <button
              type="button"
              className="hi0-trace-btn"
              data-tone="danger"
              title={isZh ? '删除该 Trace 记录' : 'Delete trace'}
              onClick={() => void handleDeleteTrace()}
            >
              <Trash2 size={12.5} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            className="hi0-trace-btn"
            aria-label={isZh ? '关闭' : 'Close'}
            onClick={() => dialogRef.current?.close()}
          >
            <X size={13.5} aria-hidden="true" />
          </button>
        </div>
      </div>

      {toast ? (
        <div className="hi0-trace-toast" data-tone={toast.tone} role="status">
          <span>
            <Check size={12} style={{ display: 'inline', marginRight: 5 }} aria-hidden="true" />
            {toast.text}
          </span>
          <button
            type="button"
            className="hi0-trace-btn"
            style={{ height: 22, padding: '0 6px' }}
            onClick={() => setToast(null)}
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      <div className="hi0-trace-body">
        {/* L1 Sessions Sidebar */}
        <aside className="hi0-trace-sidebar">
          <div className="hi0-trace-sidebar__label">
            {isZh ? `会话记录 (${traces.length})` : `Sessions (${traces.length})`}
          </div>
          {traces.map((tr) => (
            <button
              key={tr.id}
              type="button"
              className="hi0-trace-session-card"
              data-active={tr.id === selectedId}
              onClick={() => setSelectedId(tr.id)}
            >
              <span className="hi0-trace-session-card__title">{tr.title}</span>
              <span className="hi0-trace-session-card__meta">
                <span>{tr.clients.join(', ') || 'Agent'}</span>
                <span>·</span>
                <span>
                  {isZh
                    ? `${tr.turnCount} 轮 / ${tr.stepCount} 步`
                    : `${tr.turnCount} turns · ${tr.stepCount} steps`}
                </span>
              </span>
            </button>
          ))}
          {traces.length === 0 ? (
            <div style={{ padding: 12, fontSize: 12, color: 'var(--hi0-ink-tertiary)' }}>
              {isZh ? '还没有录制的 Agent 会话' : 'No recorded agent sessions yet'}
            </div>
          ) : null}
        </aside>

        {/* Main Traces Commit Surface */}
        <div className="hi0-trace-main">
          {/* L2 Turns Bar */}
          {detail && detail.turns.length > 0 ? (
            <div className="hi0-trace-turns-bar" role="tablist" aria-label={isZh ? '对话轮次' : 'Turns'}>
              <button
                type="button"
                role="tab"
                aria-selected={selectedTurnId === 'all'}
                className="hi0-trace-turn-pill"
                data-active={selectedTurnId === 'all'}
                onClick={() => setSelectedTurnId('all')}
              >
                {isZh ? `全部 (${detail.turns.length} 轮)` : `All (${detail.turns.length})`}
              </button>
              {detail.turns.map((turn) => (
                <button
                  key={turn.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedTurnId === turn.id}
                  className="hi0-trace-turn-pill"
                  data-active={selectedTurnId === turn.id}
                  onClick={() => setSelectedTurnId(turn.id)}
                >
                  <span>#{turn.index}</span>
                  <span>{turn.title}</span>
                </button>
              ))}
            </div>
          ) : null}

          {/* Commit Surface Summary Bar: Audit metrics + Shadow Git Rollback + Surface Sub-Tabs */}
          {detail ? (
            <div className="hi0-trace-surface-bar">
              <div className="hi0-trace-surface-left">
                <LayoutGroup id="hi0-trace-surface-tabs">
                  <div className="hi0-trace-subtabs" role="tablist">
                    {(
                      [
                        { id: 'narrative', icon: Layers, label: isZh ? '轨迹与现场' : 'Narrative' },
                        {
                          id: 'diff',
                          icon: FileDiff,
                          label:
                            diffPayload && diffPayload.files.length > 0
                              ? `${isZh ? '变更 Diff' : 'Diff'} (${diffPayload.files.length})`
                              : isZh
                                ? '变更 Diff'
                                : 'Diff',
                        },
                        {
                          id: 'outputs',
                          icon: Package,
                          label:
                            scopeStats.outputs.length > 0
                              ? `${isZh ? '交付产物' : 'Outputs'} (${scopeStats.outputs.length})`
                              : isZh
                                ? '交付产物'
                                : 'Outputs',
                        },
                      ] as const
                    ).map((tab) => {
                      const Icon = tab.icon;
                      const active = surfaceTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className="hi0-trace-subtab"
                          data-active={active}
                          onClick={() => setSurfaceTab(tab.id)}
                        >
                          {active ? (
                            <motion.span
                              layoutId="hi0-trace-subtab-thumb"
                              className="hi0-trace-subtab__thumb"
                              transition={
                                reducedMotion
                                  ? { duration: 0 }
                                  : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                              }
                              aria-hidden="true"
                            />
                          ) : null}
                          <span className="hi0-trace-subtab__label">
                            <Icon size={12} aria-hidden="true" />
                            <span>{tab.label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>

                <div className="hi0-trace-audit-chips">
                  <span className="hi0-trace-audit-chip">
                    {formatDuration(scopeStats.elapsedMs)}
                  </span>
                  {diffPayload && (scopeStats.totalAdd > 0 || scopeStats.totalDel > 0) ? (
                    <span className="hi0-trace-audit-chip hi0-trace-audit-chip--diff">
                      <span className="hi0-diff-add">+{scopeStats.totalAdd}</span>
                      <span className="hi0-diff-del">-{scopeStats.totalDel}</span>
                    </span>
                  ) : null}
                  {scopeStats.blockedCount > 0 ? (
                    <span className="hi0-trace-audit-chip" data-tone="warning">
                      <ShieldAlert size={11.5} aria-hidden="true" />
                      <span>{isZh ? `拦截/接管 ${scopeStats.blockedCount}` : `Blocked ${scopeStats.blockedCount}`}</span>
                    </span>
                  ) : null}
                  {scopeStats.errorCount > 0 ? (
                    <span className="hi0-trace-audit-chip" data-tone="danger">
                      <AlertTriangle size={11.5} aria-hidden="true" />
                      <span>{isZh ? `报错 ${scopeStats.errorCount}` : `Errors ${scopeStats.errorCount}`}</span>
                    </span>
                  ) : null}
                </div>
              </div>

              {activeSnapshotRange ? (
                <div className="hi0-trace-rollback-wrap">
                  <span className="hi0-trace-commit-sha" title={activeSnapshotRange.toCommit}>
                    <GitCommitHorizontal size={12.5} aria-hidden="true" />
                    <span>{activeSnapshotRange.toCommit.slice(0, 7)}</span>
                  </span>
                  {confirmRollbackCommit === activeSnapshotRange.rollbackTarget ? (
                    <>
                      <button
                        type="button"
                        className="hi0-trace-btn"
                        data-tone="danger"
                        disabled={rollingBack}
                        onClick={() => void handleRollback(activeSnapshotRange.rollbackTarget)}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        <span>{rollingBack ? (isZh ? '回退中…' : 'Restoring…') : isZh ? '确认回退' : 'Confirm'}</span>
                      </button>
                      <button
                        type="button"
                        className="hi0-trace-btn"
                        disabled={rollingBack}
                        onClick={() => setConfirmRollbackCommit(null)}
                      >
                        {isZh ? '取消' : 'Cancel'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="hi0-trace-btn"
                      title={
                        isZh
                          ? '将工作区回退到此轮执行前的快照（会自动留存当前状态检查点）'
                          : 'Restore workspace to before this turn (saves a safety checkpoint first)'
                      }
                      onClick={() => setConfirmRollbackCommit(activeSnapshotRange.rollbackTarget)}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      <span>{isZh ? '回退至此轮前' : 'Rollback'}</span>
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Tab 1: Narrative Phases + Step Evidence Inspector */}
          {surfaceTab === 'narrative' ? (
            <div className="hi0-trace-stage-grid hi0-trace-stage-grid--surface">
              {/* Left: Collapsible L3 Phases -> L4 Steps */}
              <div className="hi0-trace-phases-col">
                {phaseGroups.map((group) => {
                  const isCollapsed = collapsedPhases.has(group.key);
                  return (
                    <section key={group.key} className="hi0-trace-phase-card">
                      <button
                        type="button"
                        className="hi0-trace-phase-card__head"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedPhases((prev) => {
                            const next = new Set(prev);
                            if (next.has(group.key)) next.delete(group.key);
                            else next.add(group.key);
                            return next;
                          })
                        }
                      >
                        {isCollapsed ? (
                          <ChevronRight size={13} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={13} aria-hidden="true" />
                        )}
                        <span className="hi0-trace-status-dot" data-status={group.status} aria-hidden="true" />
                        <span className="hi0-trace-phase-card__title">{group.title}</span>
                        <span className="hi0-trace-phase-card__meta">
                          {group.steps.length} {isZh ? '步' : 'steps'} · {formatDuration(group.elapsedMs)}
                        </span>
                      </button>

                      {!isCollapsed ? (
                        <div className="hi0-trace-phase-card__steps">
                          {group.steps.map((s) => {
                            const isSelected = selectedStep?.seq === s.seq;
                            const isExcluded = excludedSeqs.has(s.seq);
                            return (
                              <div
                                key={s.seq}
                                className="hi0-trace-step-row"
                                data-active={isSelected}
                                data-excluded={isExcluded}
                                onClick={() => setSelectedStepSeq(s.seq)}
                              >
                                <input
                                  type="checkbox"
                                  checked={!isExcluded}
                                  aria-label={isZh ? `导出包含第 ${s.seq} 步` : `Include step ${s.seq}`}
                                  onClick={(ev) => ev.stopPropagation()}
                                  onChange={() =>
                                    setExcludedSeqs((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(s.seq)) next.delete(s.seq);
                                      else next.add(s.seq);
                                      return next;
                                    })
                                  }
                                />
                                <div className="hi0-trace-step-row__body">
                                  <div className="hi0-trace-step-row__title">{s.summary}</div>
                                  <div className="hi0-trace-step-row__sub">
                                    #{s.seq} · {formatMcpToolName(s.tool, locale)} · {formatDuration(s.elapsedMs)}
                                    {s.workspaceDiff?.length
                                      ? ` · ${s.workspaceDiff.length} ${isZh ? '文件变更' : 'files'}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </section>
                  );
                })}
                {phaseGroups.length === 0 ? (
                  <div className="hi0-trace-empty-pane">
                    {isZh ? '暂无执行步骤' : 'No steps recorded'}
                  </div>
                ) : null}
              </div>

              {/* Right: Step Evidence Inspector (Command / Output Tail / Changed Files / On-demand Frame) */}
              <div className="hi0-trace-inspector">
                {selectedStep ? (
                  <>
                    <div className="hi0-trace-inspector__head">
                      <span className="hi0-trace-status-dot" data-status={selectedStep.status} />
                      <strong className="hi0-trace-inspector__title">{selectedStep.summary}</strong>
                      <span className="hi0-trace-scrubber__meta">
                        #{selectedStep.seq} · {formatMcpToolName(selectedStep.tool, locale)} ·{' '}
                        {formatDuration(selectedStep.elapsedMs)}
                      </span>
                    </div>

                    {selectedStep.command ? (
                      <div className="hi0-trace-evidence-block">
                        <div className="hi0-trace-evidence-label">
                          <Terminal size={12} aria-hidden="true" />
                          <span>{isZh ? '执行命令' : 'Command'}</span>
                        </div>
                        <pre className="hi0-trace-code-box">$ {selectedStep.command}</pre>
                      </div>
                    ) : null}

                    {selectedStep.errorMessage ? (
                      <div className="hi0-trace-evidence-block" data-tone="danger">
                        <div className="hi0-trace-evidence-label">
                          <AlertTriangle size={12} aria-hidden="true" />
                          <span>{isZh ? '错误信息' : 'Error'}</span>
                        </div>
                        <pre className="hi0-trace-code-box">{selectedStep.errorMessage}</pre>
                      </div>
                    ) : null}

                    {selectedStep.outputTail ? (
                      <div className="hi0-trace-evidence-block">
                        <div className="hi0-trace-evidence-label">
                          <FileText size={12} aria-hidden="true" />
                          <span>{isZh ? '输出日志' : 'Output'}</span>
                        </div>
                        <pre className="hi0-trace-code-box hi0-trace-code-box--scroll">
                          {selectedStep.outputTail}
                        </pre>
                      </div>
                    ) : null}

                    {selectedStep.workspaceDiff && selectedStep.workspaceDiff.length > 0 ? (
                      <div className="hi0-trace-evidence-block">
                        <div className="hi0-trace-evidence-label">
                          <FileCode2 size={12} aria-hidden="true" />
                          <span>{isZh ? '本步改动文件' : 'Modified files'}</span>
                        </div>
                        <div className="hi0-trace-file-chips">
                          {selectedStep.workspaceDiff.map((p) => {
                            const rel = normalizeWorkspaceRel(p);
                            return (
                              <button
                                key={p}
                                type="button"
                                className="hi0-trace-file-chip"
                                title={isZh ? '在 Finder 中显示' : 'Reveal in Finder'}
                                onClick={() => void openInFinder(rel)}
                              >
                                <FolderOpen size={11.5} aria-hidden="true" />
                                <span>{rel}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {/* On-demand Desktop Evidence Snapshot */}
                    {detail && activeFrameFile ? (
                      <div className="hi0-trace-evidence-block hi0-trace-evidence-block--frame">
                        <div className="hi0-trace-evidence-label">
                          <span>{isZh ? '桌面现场快照' : 'Desktop snapshot'}</span>
                        </div>
                        <div className="hi0-trace-frame-box hi0-trace-frame-box--evidence">
                          <img
                            src={`/api/traces/${encodeURIComponent(detail.id)}/frames/${encodeURIComponent(activeFrameFile)}`}
                            alt={selectedStep.summary}
                          />
                          {selectedStep.highlight && detail.viewport.width > 0 ? (
                            <svg
                              viewBox={`0 0 ${detail.viewport.width} ${detail.viewport.height}`}
                              preserveAspectRatio="xMidYMid meet"
                              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                              aria-hidden="true"
                            >
                              <rect
                                x={selectedStep.highlight.x}
                                y={selectedStep.highlight.y}
                                width={Math.max(18, selectedStep.highlight.width)}
                                height={Math.max(18, selectedStep.highlight.height)}
                                rx={6}
                                fill="rgba(24, 104, 196, 0.16)"
                                stroke="#3b8bf6"
                                strokeWidth={2.5}
                              />
                            </svg>
                          ) : null}
                        </div>
                      </div>
                    ) : selectedStep.privacySkippedFrame ? (
                      <div className="hi0-trace-privacy-note">
                        <ShieldAlert size={13} aria-hidden="true" />
                        <span>
                          {isZh ? '敏感步骤已自动跳过截帧保护隐私' : 'Snapshot skipped automatically for privacy'}
                        </span>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="hi0-trace-empty-pane">
                    {isZh ? '在左侧选择任意步骤查看详情' : 'Select any step on the left to inspect evidence'}
                  </div>
                )}
              </div>
            </div>
          ) : surfaceTab === 'diff' ? (
            /* Tab 2: Real Shadow Git Line-Level Diff Viewer */
            <div className="hi0-trace-diff-view">
              {diffLoading ? (
                <div className="hi0-trace-empty-pane">{isZh ? '正在读取影子 Git 变更…' : 'Loading workspace diff…'}</div>
              ) : diffPayload && diffPayload.files.length > 0 ? (
                <div className="hi0-trace-diff-grid">
                  <aside className="hi0-trace-diff-files">
                    <button
                      type="button"
                      className="hi0-trace-diff-file"
                      data-active={selectedDiffFile === null}
                      onClick={() => setSelectedDiffFile(null)}
                    >
                      <span>{isZh ? `全部变更 (${diffPayload.files.length})` : `All files (${diffPayload.files.length})`}</span>
                    </button>
                    {diffPayload.files.map((f) => (
                      <button
                        key={f.path}
                        type="button"
                        className="hi0-trace-diff-file"
                        data-active={selectedDiffFile === f.path}
                        onClick={() => setSelectedDiffFile(f.path)}
                      >
                        <span className="hi0-trace-diff-badge" data-status={f.status}>
                          {f.status}
                        </span>
                        <span className="hi0-trace-diff-file__path" title={f.path}>
                          {f.path}
                        </span>
                        {!f.binary ? (
                          <span className="hi0-trace-diff-file__stat">
                            {f.additions > 0 ? <span className="hi0-diff-add">+{f.additions}</span> : null}
                            {f.deletions > 0 ? <span className="hi0-diff-del">-{f.deletions}</span> : null}
                          </span>
                        ) : (
                          <span className="hi0-trace-diff-file__stat">BIN</span>
                        )}
                      </button>
                    ))}
                  </aside>
                  <div className="hi0-trace-diff-patch">
                    {diffLines.length > 0 ? (
                      <pre className="hi0-trace-patch-pre">
                        {diffLines.map((line, i) => {
                          const tone =
                            line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git')
                              ? 'meta'
                              : line.startsWith('@@')
                                ? 'hunk'
                                : line.startsWith('+')
                                  ? 'add'
                                  : line.startsWith('-')
                                    ? 'del'
                                    : 'ctx';
                          return (
                            <span key={i} className="hi0-trace-patch-line" data-tone={tone}>
                              {line}
                            </span>
                          );
                        })}
                      </pre>
                    ) : (
                      <div className="hi0-trace-empty-pane">
                        {isZh ? '仅包含二进制文件变更' : 'Binary file changes only'}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="hi0-trace-empty-pane">
                  {isZh
                    ? '该会话尚未产生影子 Git 文件快照（从新任务起每次文件修改将自动记录真实行级 Diff 与回滚点）'
                    : 'No Shadow Git snapshot for this run yet. New runs automatically record line-level diffs and rollback points.'}
                </div>
              )}
            </div>
          ) : (
            /* Tab 3: Deliverables List */
            <div className="hi0-trace-outputs-view">
              {scopeStats.outputs.length > 0 ? (
                <ul className="hi0-trace-outputs-list">
                  {scopeStats.outputs.map((rel) => {
                    const name = rel.split('/').pop() || rel;
                    return (
                      <li key={rel} className="hi0-trace-output-item">
                        <FileText size={14} aria-hidden="true" />
                        <div className="hi0-trace-output-item__meta">
                          <span className="hi0-trace-output-item__name">{name}</span>
                          <span className="hi0-trace-output-item__path">/workspace/{rel}</span>
                        </div>
                        <button
                          type="button"
                          className="hi0-trace-btn"
                          onClick={() => void openInFinder(rel)}
                        >
                          <FolderOpen size={12.5} aria-hidden="true" />
                          <span>Finder</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="hi0-trace-empty-pane">
                  {isZh ? '本轮未产生新的空间文件产物' : 'No workspace files produced in this turn'}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
