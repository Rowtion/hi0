import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Trash2,
  X,
} from 'lucide-react';
import type { LiveTracePhase, LiveTracePlan } from '../AgentActivityDrawer';
import { useI18n } from '../i18n';
import { formatMcpToolName, formatTracePhaseTitle } from '../lib/trace-i18n';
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
  stepCount: number;
  elapsedMs: number;
  status: 'ok' | 'error' | 'blocked';
}

interface TraceDetailRecord {
  id: string;
  title: string;
  source?: 'explicit' | 'declared' | 'inferred';
  viewport: { width: number; height: number };
  turns: TraceTurnItem[];
  steps: TraceStepItem[];
}

export interface TraceReplayModalProps {
  open: boolean;
  initialTraceId?: string | null;
  onClose: () => void;
  onExportedOutput?: (savedPath: string) => void;
}

export function TraceReplayModal({
  open,
  initialTraceId,
  onClose,
  onExportedOutput,
}: TraceReplayModalProps) {
  const { locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [traces, setTraces] = useState<TraceSummaryItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialTraceId ?? null);
  const [detail, setDetail] = useState<TraceDetailRecord | null>(null);
  const [selectedTurnId, setSelectedTurnId] = useState<string>('all');
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [excludedSeqs, setExcludedSeqs] = useState<Set<number>>(() => new Set());
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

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
      setPlaying(false);
      onClose();
    };
    dlg.addEventListener('close', onNativeClose);

    // Fallback light-dismiss for browsers without <dialog closedby="any">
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

  useEffect(() => {
    if (!open) return;
    setExportNotice(null);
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

  useEffect(() => {
    if (!open || !selectedId) {
      setDetail(null);
      return;
    }
    setPlaying(false);
    setSelectedTurnId('all');
    setStepIdx(0);
    setExcludedSeqs(new Set());
    void fetch(`/api/traces/${encodeURIComponent(selectedId)}`)
      .then((r) => r.json())
      .then((body: { ok?: boolean; trace?: TraceDetailRecord }) => {
        if (body.ok && body.trace) {
          setDetail(body.trace);
        }
      })
      .catch(() => null);
  }, [open, selectedId]);

  const visibleSteps = useMemo(() => {
    if (!detail) return [];
    if (selectedTurnId === 'all') return detail.steps;
    return detail.steps.filter((s) => s.turnId === selectedTurnId);
  }, [detail, selectedTurnId]);

  useEffect(() => {
    setStepIdx((cur) => Math.min(cur, Math.max(0, visibleSteps.length - 1)));
  }, [visibleSteps.length]);

  useEffect(() => {
    if (!playing || visibleSteps.length <= 1) return;
    const id = window.setInterval(() => {
      setStepIdx((cur) => {
        if (cur >= visibleSteps.length - 1) {
          setPlaying(false);
          return cur;
        }
        return cur + 1;
      });
    }, 950);
    return () => window.clearInterval(id);
  }, [playing, visibleSteps.length]);

  const currentStep = visibleSteps[stepIdx] ?? null;

  // Carry forward the latest captured keyframe at or before stepIdx so headless steps keep desktop context
  const activeFrameFile = useMemo(() => {
    for (let i = stepIdx; i >= 0; i -= 1) {
      const f = visibleSteps[i]?.frameFile;
      if (f) return f;
    }
    return null;
  }, [visibleSteps, stepIdx]);

  const phaseTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of detail?.turns ?? []) {
      for (const p of t.phases ?? []) {
        map.set(`${t.id}:${p.id}`, p.title);
      }
    }
    return map;
  }, [detail]);

  const handleExportHtml = async () => {
    if (!detail || exporting) return;
    setExporting(true);
    setExportNotice(null);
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
        setExportNotice(
          isZh
            ? `已导出可分享回放到 ${body.savedPath}（${body.stepCount ?? 0} 步）`
            : `Exported shareable replay to ${body.savedPath} (${body.stepCount ?? 0} steps)`,
        );
        onExportedOutput?.(body.savedPath);
      }
    } catch {
      // Non-fatal
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = async () => {
    if (!detail) return;
    const delId = detail.id;
    await fetch(`/api/traces/${encodeURIComponent(delId)}`, { method: 'DELETE' }).catch(() => null);
    setTraces((prev) => {
      const next = prev.filter((t) => t.id !== delId);
      setSelectedId(next[0]?.id ?? null);
      return next;
    });
  };

  const toggleExclude = (seq: number) => {
    setExcludedSeqs((prev) => {
      const next = new Set(prev);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });
  };

  return (
    <dialog
      ref={dialogRef}
      className="hi0-trace-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      <div className="hi0-trace-hdr">
        <div className="hi0-trace-hdr__left">
          <Film size={15} aria-hidden="true" />
          <h1 id={titleId} className="hi0-trace-hdr__title">
            {detail?.title || (isZh ? '执行回放与导出' : 'Visual Trace Replay')}
          </h1>
          {detail?.source ? (
            <span className="hi0-trace-hdr__badge">{detail.source}</span>
          ) : null}
        </div>
        <div className="hi0-trace-hdr__actions">
          <button
            type="button"
            className="hi0-trace-btn"
            data-tone="primary"
            disabled={!detail || exporting}
            onClick={() => void handleExportHtml()}
          >
            <Download size={12.5} aria-hidden="true" />
            <span>
              {exporting
                ? isZh
                  ? '导出中…'
                  : 'Exporting…'
                : selectedTurnId !== 'all'
                  ? isZh
                    ? '导出当前对话 HTML'
                    : 'Export Turn HTML'
                  : isZh
                    ? '导出整场 HTML'
                    : 'Export Shareable HTML'}
            </span>
          </button>
          <button
            type="button"
            className="hi0-trace-btn"
            data-tone="danger"
            disabled={!detail}
            aria-label={isZh ? '删除回放' : 'Delete trace'}
            onClick={() => void handleDelete()}
          >
            <Trash2 size={12.5} aria-hidden="true" />
          </button>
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

      {exportNotice ? (
        <div className="hi0-trace-toast" role="status">
          <span>
            <Check size={12} style={{ display: 'inline', marginRight: 5 }} aria-hidden="true" />
            {exportNotice}
          </span>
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
              {isZh ? '还没有录制的执行会话' : 'No recorded sessions yet'}
            </div>
          ) : null}
        </aside>

        {/* Main L2 -> L3 -> L4 Stage */}
        <div className="hi0-trace-main">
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
                  onClick={() => {
                    setSelectedTurnId(turn.id);
                    setStepIdx(0);
                    setPlaying(false);
                  }}
                >
                  <span>#{turn.index}</span>
                  <span>{turn.title}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="hi0-trace-stage-grid">
            <div className="hi0-trace-viewer">
              <div className="hi0-trace-frame-box">
                {detail && activeFrameFile ? (
                  <>
                    <img
                      src={`/api/traces/${encodeURIComponent(detail.id)}/frames/${encodeURIComponent(activeFrameFile)}`}
                      alt={currentStep?.summary || detail.title}
                    />
                    {currentStep?.highlight && detail.viewport.width > 0 ? (
                      <svg
                        viewBox={`0 0 ${detail.viewport.width} ${detail.viewport.height}`}
                        preserveAspectRatio="xMidYMid meet"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
                        aria-hidden="true"
                      >
                        <rect
                          x={currentStep.highlight.x}
                          y={currentStep.highlight.y}
                          width={Math.max(18, currentStep.highlight.width)}
                          height={Math.max(18, currentStep.highlight.height)}
                          rx={6}
                          fill="rgba(24, 104, 196, 0.16)"
                          stroke="#3b8bf6"
                          strokeWidth={2.5}
                        />
                      </svg>
                    ) : null}
                  </>
                ) : (
                  <div className="hi0-trace-frame-empty">
                    {currentStep?.privacySkippedFrame
                      ? isZh
                        ? '敏感操作已自动跳过截帧保护隐私'
                        : 'Keyframe skipped for privacy protection'
                      : isZh
                        ? '本步骤为无头终端/文件操作（无桌面画面变化）'
                        : 'Headless shell/file step (no desktop frame)'}
                  </div>
                )}
              </div>

              <div className="hi0-trace-scrubber">
                <button
                  type="button"
                  className="hi0-trace-btn"
                  disabled={stepIdx <= 0}
                  aria-label={isZh ? '上一步' : 'Previous step'}
                  onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
                >
                  <SkipBack size={12.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="hi0-trace-btn"
                  disabled={visibleSteps.length <= 1}
                  aria-label={playing ? (isZh ? '暂停' : 'Pause') : isZh ? '播放' : 'Play'}
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? <Pause size={12.5} aria-hidden="true" /> : <Play size={12.5} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="hi0-trace-btn"
                  disabled={stepIdx >= visibleSteps.length - 1}
                  aria-label={isZh ? '下一步' : 'Next step'}
                  onClick={() => setStepIdx((i) => Math.min(visibleSteps.length - 1, i + 1))}
                >
                  <SkipForward size={12.5} aria-hidden="true" />
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, visibleSteps.length - 1)}
                  value={stepIdx}
                  onChange={(ev) => {
                    setPlaying(false);
                    setStepIdx(Number(ev.target.value));
                  }}
                />
                <span className="hi0-trace-scrubber__meta">
                  {visibleSteps.length > 0 ? `${stepIdx + 1} / ${visibleSteps.length}` : '0 / 0'}
                </span>
              </div>
            </div>

            {/* L3 -> L4 Curatable Steps Rail */}
            <div className="hi0-trace-steps">
              {visibleSteps.map((st, idx) => {
                const prev = visibleSteps[idx - 1];
                const phaseKey = st.phaseId ? `${st.turnId}:${st.phaseId}` : '';
                const prevKey = prev?.phaseId ? `${prev.turnId}:${prev.phaseId}` : '';
                const phaseLabel = phaseKey && phaseKey !== prevKey ? phaseTitleById.get(phaseKey) : null;
                const isExcluded = excludedSeqs.has(st.seq);
                return (
                  <div key={st.seq}>
                    {phaseLabel ? (
                      <div className="hi0-trace-phase-hdr">
                        <span>{phaseLabel}</span>
                      </div>
                    ) : null}
                    <div
                      className="hi0-trace-step-row"
                      data-active={idx === stepIdx}
                      data-excluded={isExcluded}
                      onClick={() => {
                        setPlaying(false);
                        setStepIdx(idx);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!isExcluded}
                        aria-label={isZh ? `导出包含步骤 ${st.seq}` : `Include step ${st.seq} in export`}
                        onClick={(ev) => ev.stopPropagation()}
                        onChange={() => toggleExclude(st.seq)}
                      />
                      <div className="hi0-trace-step-row__body">
                        <span className="hi0-trace-step-row__title">
                          {formatTracePhaseTitle(st.summary, locale)}
                        </span>
                        <span className="hi0-trace-step-row__sub" title={st.tool}>
                          #{st.seq} · {formatMcpToolName(st.tool, locale)} · {st.elapsedMs}ms
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
