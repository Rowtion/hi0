import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, OctagonX, Terminal } from 'lucide-react';
import { useI18n } from '../i18n';
import './hi0-shell.css';

export type LiveShellRunStatus = 'running' | 'completed' | 'failed' | 'cancelled';

export interface LiveShellRun {
  runId: string;
  actionId: string;
  jobId?: string;
  client: string;
  userId?: string;
  userDisplayName?: string;
  userColor?: string;
  command: string;
  cwd: string;
  background: boolean;
  status: LiveShellRunStatus;
  startedAt: number;
  finishedAt: number | null;
  exitCode: number | null;
  output: string;
  logPath?: string | null;
}

export interface Hi0ShellAppProps {
  runs: LiveShellRun[];
  selectedRunId?: string | null;
  autoOpen: boolean;
  onAutoOpenChange: (next: boolean) => void;
  onCancelRun: (runId: string) => Promise<void> | void;
}

type ShellFilter = 'all' | 'running' | 'background';

interface AnsiSpan {
  text: string;
  color?: string;
  bold?: boolean;
}

const ANSI_COLOR_MAP: Record<number, string> = {
  30: '#6e7681',
  31: '#ff7b72',
  32: '#3fb950',
  33: '#d29922',
  34: '#58a6ff',
  35: '#bc8cff',
  36: '#39c5cf',
  37: '#e6edf3',
  90: '#8b949e',
  91: '#ffa198',
  92: '#56d364',
  93: '#e3b341',
  94: '#79c0ff',
  95: '#d2a8ff',
  96: '#56d4dd',
  97: '#ffffff',
};

const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;
const ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_OTHER_RE = /\x1b\[[0-9;?]*[A-LN-Za-z]/g;

function parseAnsiSpans(input: string): AnsiSpan[] {
  if (!input) return [];
  const cleaned = input.replace(ANSI_OSC_RE, '').replace(ANSI_OTHER_RE, '');
  const spans: AnsiSpan[] = [];
  let lastIdx = 0;
  let color: string | undefined;
  let bold = false;
  let match: RegExpExecArray | null;
  ANSI_SGR_RE.lastIndex = 0;

  while ((match = ANSI_SGR_RE.exec(cleaned)) !== null) {
    if (match.index > lastIdx) {
      spans.push({ text: cleaned.slice(lastIdx, match.index), color, bold });
    }
    const codes = (match[1] || '0')
      .split(';')
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isFinite(n));
    for (const code of codes) {
      if (code === 0) {
        color = undefined;
        bold = false;
      } else if (code === 1) {
        bold = true;
      } else if (code === 22) {
        bold = false;
      } else if (code === 39) {
        color = undefined;
      } else if (ANSI_COLOR_MAP[code]) {
        color = ANSI_COLOR_MAP[code];
      }
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < cleaned.length) {
    spans.push({ text: cleaned.slice(lastIdx), color, bold });
  }
  return spans;
}

function formatElapsed(startedAt: number, finishedAt: number | null, nowMs: number): string {
  const ms = Math.max(0, (finishedAt ?? nowMs) - startedAt);
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}

export function Hi0ShellApp({
  runs,
  selectedRunId,
  autoOpen,
  onAutoOpenChange,
  onCancelRun,
}: Hi0ShellAppProps) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<ShellFilter>('all');
  const [activeId, setActiveId] = useState<string | null>(selectedRunId ?? null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(true);

  const hasRunning = runs.some((r) => r.status === 'running');

  useEffect(() => {
    if (!hasRunning) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasRunning]);

  useEffect(() => {
    if (selectedRunId) {
      setActiveId(selectedRunId);
    }
  }, [selectedRunId]);

  const filteredRuns = useMemo(() => {
    if (filter === 'running') return runs.filter((r) => r.status === 'running');
    if (filter === 'background') return runs.filter((r) => r.background);
    return runs;
  }, [filter, runs]);

  const activeRun = useMemo(() => {
    if (activeId) {
      const found = filteredRuns.find((r) => r.runId === activeId) ?? runs.find((r) => r.runId === activeId);
      if (found) return found;
    }
    return filteredRuns[0] ?? runs[0] ?? null;
  }, [activeId, filteredRuns, runs]);

  const ansiSpans = useMemo(() => parseAnsiSpans(activeRun?.output ?? ''), [activeRun?.output]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !stickBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [activeRun?.runId, activeRun?.output, activeRun?.status]);

  const handleScroll = () => {
    const el = viewportRef.current;
    if (!el) return;
    stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
  };

  const handleCopy = async () => {
    if (!activeRun) return;
    const text = `$ ${activeRun.command}\n${activeRun.output}`.trim();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleKill = async () => {
    if (!activeRun || activeRun.status !== 'running') return;
    setCancellingId(activeRun.runId);
    try {
      await onCancelRun(activeRun.runId);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="hi0-shell">
      <aside className="hi0-shell__sidebar">
        <div className="hi0-shell__sidebar-head">
          <div className="hi0-shell__filters" role="tablist">
            {(['all', 'running', 'background'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={filter === tab}
                data-active={filter === tab}
                className="hi0-shell__filter-btn"
                onClick={() => setFilter(tab)}
              >
                {tab === 'all'
                  ? t('shell.filter.all')
                  : tab === 'running'
                    ? t('shell.filter.running')
                    : t('shell.filter.background')}
              </button>
            ))}
          </div>
        </div>

        <div className="hi0-shell__list">
          {filteredRuns.length === 0 ? (
            <div className="hi0-shell__empty">
              <Terminal size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>{t('shell.empty')}</span>
            </div>
          ) : (
            filteredRuns.map((run) => {
              const selected = activeRun?.runId === run.runId;
              return (
                <button
                  key={run.runId}
                  type="button"
                  data-selected={selected}
                  className="hi0-shell__item"
                  onClick={() => {
                    stickBottomRef.current = true;
                    setActiveId(run.runId);
                  }}
                >
                  <div className="hi0-shell__item-top">
                    <span className="hi0-shell__dot" data-status={run.status} aria-hidden="true" />
                    <span className="hi0-shell__item-cmd">{run.command}</span>
                  </div>
                  <div className="hi0-shell__item-meta">
                    <span>{formatElapsed(run.startedAt, run.finishedAt, nowMs)}</span>
                    <span>
                      {run.background ? <span className="hi0-shell__bg-tag">BG</span> : null}{' '}
                      {run.exitCode !== null ? `exit ${run.exitCode}` : run.status}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      <section className="hi0-shell__main">
        <header className="hi0-shell__bar">
          <div className="hi0-shell__bar-info">
            <div className="hi0-shell__bar-cmd">
              {activeRun ? `$ ${activeRun.command}` : t('apps.shell')}
            </div>
            {activeRun ? (
              <div className="hi0-shell__bar-sub">
                <span>{activeRun.cwd}</span>
                <span>·</span>
                <span>{formatElapsed(activeRun.startedAt, activeRun.finishedAt, nowMs)}</span>
                {activeRun.exitCode !== null ? (
                  <>
                    <span>·</span>
                    <span>exit {activeRun.exitCode}</span>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="hi0-shell__bar-actions">
            <button
              type="button"
              className={`hi0-shell__btn ${autoOpen ? 'hi0-shell__btn--active' : ''}`}
              aria-pressed={autoOpen}
              onClick={() => onAutoOpenChange(!autoOpen)}
            >
              <span>{t('shell.autoOpen')}</span>
            </button>

            <button
              type="button"
              className="hi0-shell__btn"
              disabled={!activeRun}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copied ? t('shell.copied') : t('shell.copy')}</span>
            </button>

            {activeRun?.status === 'running' ? (
              <button
                type="button"
                className="hi0-shell__btn hi0-shell__btn--kill"
                disabled={cancellingId === activeRun.runId}
                onClick={() => void handleKill()}
              >
                <OctagonX size={12} aria-hidden="true" />
                <span>{t('shell.kill')}</span>
              </button>
            ) : null}
          </div>
        </header>

        {activeRun ? (
          <div ref={viewportRef} className="hi0-shell__viewport" onScroll={handleScroll}>
            <div className="hi0-shell__prompt">
              {activeRun.cwd} $ {activeRun.command}
            </div>
            <div>
              {ansiSpans.map((span, idx) => (
                <span
                  key={idx}
                  style={{
                    ...(span.color ? { color: span.color } : {}),
                    ...(span.bold ? { fontWeight: 600 } : {}),
                  }}
                >
                  {span.text}
                </span>
              ))}
              {activeRun.status === 'running' ? <span className="hi0-shell__cursor" aria-hidden="true" /> : null}
            </div>
          </div>
        ) : (
          <div className="hi0-shell__empty">
            <Terminal size={24} strokeWidth={1.6} aria-hidden="true" />
            <span>{t('shell.empty')}</span>
          </div>
        )}
      </section>
    </div>
  );
}
