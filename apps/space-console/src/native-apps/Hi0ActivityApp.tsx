import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  FileCode2,
  FileSpreadsheet,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Terminal,
} from 'lucide-react';
import type {
  LiveActivityEntry,
  LiveActivityHierarchy,
  LiveTracePhase,
  LiveWorkspaceOutput,
} from '../AgentActivityDrawer';
import type { RuntimeResourcesInfo } from '../chat/SettingsModal';
import { BUILTIN_AGENT_META, type BuiltinClientId } from '../onboarding/ai-agents';
import {
  ACTIVITY_IMAGE_EXTS,
  extOfName,
  formatByteSize,
  formatClockTime,
  formatFullTimestamp,
  normalizeWorkspaceRel,
  resolveEntryOutputs,
  selectRegisteredActivityAgents,
  type ActivityHostClientSummary,
  type ActivityOsUserSummary,
} from './activity-helpers';
import { classifyWorkspaceFile } from './file-types';
import { ActivityHierarchyPanel } from '../components/ActivityHierarchyPanel';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import { useI18n } from '../i18n';
import { formatActivitySummary } from '../lib/activity-summary';
import { formatMcpToolName, formatTracePhaseTitle } from '../lib/trace-i18n';

export interface Hi0ActivityAppProps {
  entries: LiveActivityEntry[];
  liveHierarchies?: LiveActivityHierarchy[];
  recentOutputs: LiveWorkspaceOutput[];
  resources?: RuntimeResourcesInfo | null;
  initialTarget?: string | null;
  onOpenOutput: (path: string) => void;
  onOpenInFiles?: (dirPath: string) => void;
}

type StreamFilter = 'all' | 'running';

type ActivitySelection =
  | { kind: 'session'; traceId: string }
  | { kind: 'phase'; traceId: string; phaseId: string }
  | { kind: 'step'; actionId: string };

interface AnsiSpan {
  text: string;
  color?: string;
  bold?: boolean;
}

const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;
const ANSI_OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_OTHER_RE = /\x1b\[[0-9;?]*[A-LN-Za-z]/g;

const ANSI_VAR_MAP: Record<number, string> = {
  30: 'var(--act-ink-3)',
  31: 'var(--act-danger)',
  32: 'var(--act-green)',
  33: 'var(--hi0-warning, #b5660a)',
  34: 'var(--act-accent)',
  35: '#8b5cf6',
  36: '#0891b2',
  37: 'var(--act-ink)',
  90: 'var(--act-ink-3)',
  91: 'var(--act-danger)',
  92: 'var(--act-green)',
  93: 'var(--hi0-warning, #d97706)',
  94: 'var(--act-accent)',
  95: '#a78bfa',
  96: '#06b6d4',
  97: 'var(--act-ink-strong)',
};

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
      } else if (ANSI_VAR_MAP[code]) {
        color = ANSI_VAR_MAP[code];
      }
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < cleaned.length) {
    spans.push({ text: cleaned.slice(lastIdx), color, bold });
  }
  return spans;
}

function formatDurationMs(ms?: number, running = false): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return running ? '0s' : '';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${min}m ${rem}s`;
}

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

function collectStepFiles(entry: LiveActivityEntry): Array<{ path: string; label: string }> {
  const seen = new Set<string>();
  const out: Array<{ path: string; label: string }> = [];
  const push = (rawPath: string, title?: string) => {
    const clean = rawPath.trim();
    if (!clean) return;
    const norm = normalizeWorkspaceRel(clean);
    if (seen.has(norm)) return;
    seen.add(norm);
    const base = clean.split('/').pop() || clean;
    out.push({ path: clean, label: title && title !== base ? `${base} · ${title}` : base });
  };
  for (const d of entry.deliveredOutputs ?? []) {
    push(d.path, d.title);
  }
  if (entry.savedPath) {
    push(entry.savedPath);
  }
  for (const p of entry.workspaceDiff ?? []) {
    push(p);
  }
  return out;
}

function buildStepCopyText(entry: LiveActivityEntry, localizedSummary: string): string {
  const parts: string[] = [];
  parts.push(`[${entry.tool}] ${localizedSummary}`);
  if (entry.command) parts.push(`$ ${entry.command}`);
  if (entry.code) parts.push(entry.code);
  if (entry.inputPreview) parts.push(entry.inputPreview);
  if (entry.outputTail) parts.push(entry.outputTail);
  if (entry.resultPreview) parts.push(entry.resultPreview);
  if (entry.errorMessage) parts.push(`ERROR: ${entry.errorMessage}`);
  return parts.join('\n\n').trim();
}

function TuiStatusGlyph({ status }: { status: LiveActivityEntry['status'] | LiveTracePhase['status'] }) {
  if (status === 'running') {
    return <span className="hi0-tui-glyph hi0-tui-glyph--running" aria-hidden="true">●</span>;
  }
  if (status === 'error') {
    return <span className="hi0-tui-glyph hi0-tui-glyph--error" aria-hidden="true">✗</span>;
  }
  if (status === 'blocked') {
    return <span className="hi0-tui-glyph hi0-tui-glyph--blocked" aria-hidden="true">⊘</span>;
  }
  return <span className="hi0-tui-glyph hi0-tui-glyph--ok" aria-hidden="true">✓</span>;
}

export function Hi0ActivityApp({
  entries,
  liveHierarchies = [],
  recentOutputs,
  initialTarget: _initialTarget,
  onOpenOutput,
}: Hi0ActivityAppProps) {
  const { t, tp, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const reducedMotion = useReducedMotion() ?? false;
  const [osUsers, setOsUsers] = useState<ActivityOsUserSummary[]>([]);
  const [hostClients, setHostClients] = useState<ActivityHostClientSummary[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [streamFilter, setStreamFilter] = useState<StreamFilter>('all');
  const [streamCollapsed, setStreamCollapsed] = useState(false);
  const [selection, setSelection] = useState<ActivitySelection | null>(null);
  const [expandedCodeIds, setExpandedCodeIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Load registered OS user directory via /api/mcp/clients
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

  const scopedHierarchies = useMemo(() => {
    if (!selectedUserId) return liveHierarchies;
    return liveHierarchies.filter((h) => (h.userId || h.client || 'agent') === selectedUserId);
  }, [liveHierarchies, selectedUserId]);

  const fileOutputs = useMemo(
    () => recentOutputs.filter((o) => !o.isDirectory),
    [recentOutputs],
  );

  const outputByRel = useMemo(() => {
    const m = new Map<string, LiveWorkspaceOutput>();
    for (const o of fileOutputs) {
      m.set(normalizeWorkspaceRel(o.path), o);
    }
    return m;
  }, [fileOutputs]);

  // Resolve active right-pane target strictly following the left-side selection
  const resolvedTarget = useMemo(() => {
    if (selection?.kind === 'step') {
      const step =
        scopedEntries.find((e) => e.actionId === selection.actionId) ??
        entries.find((e) => e.actionId === selection.actionId);
      if (step) {
        const parentHierarchy =
          scopedHierarchies.find((h) => h.traceId === step.traceId) ??
          liveHierarchies.find((h) => h.traceId === step.traceId) ??
          null;
        const parentPhase =
          parentHierarchy && step.phaseId
            ? parentHierarchy.phases.find((p) => p.id === step.phaseId) ?? null
            : null;
        return { kind: 'step' as const, step, hierarchy: parentHierarchy, phase: parentPhase };
      }
    }
    if (selection?.kind === 'phase') {
      const h = scopedHierarchies.find((item) => item.traceId === selection.traceId);
      const p = h?.phases.find((item) => item.id === selection.phaseId);
      if (h && p) {
        return { kind: 'phase' as const, hierarchy: h, phase: p };
      }
    }
    if (selection?.kind === 'session') {
      const h = scopedHierarchies.find((item) => item.traceId === selection.traceId);
      if (h) {
        return { kind: 'session' as const, hierarchy: h };
      }
    }
    if (streamFilter === 'all' && scopedHierarchies.length > 0) {
      return { kind: 'session' as const, hierarchy: scopedHierarchies[0] };
    }
    if (scopedEntries.length > 0) {
      return { kind: 'step' as const, step: scopedEntries[0], hierarchy: null, phase: null };
    }
    if (entries.length > 0) {
      return { kind: 'step' as const, step: entries[0], hierarchy: null, phase: null };
    }
    return null;
  }, [entries, liveHierarchies, scopedEntries, scopedHierarchies, selection, streamFilter]);

  const selectedTraceId =
    resolvedTarget?.kind === 'session' || resolvedTarget?.kind === 'phase'
      ? resolvedTarget.hierarchy.traceId
      : resolvedTarget?.kind === 'step'
        ? resolvedTarget.hierarchy?.traceId ?? null
        : null;

  const selectedPhaseId =
    resolvedTarget?.kind === 'phase' ? resolvedTarget.phase.id : null;

  const selectedActionId =
    resolvedTarget?.kind === 'step' ? resolvedTarget.step.actionId : null;

  const selectedAgent = selectedUserId ? agentById.get(selectedUserId) ?? null : null;
  const anyRunning = entries.some((e) => e.status === 'running');

  function getStepsForHierarchy(hierarchy: LiveActivityHierarchy, phaseId?: string): LiveActivityEntry[] {
    return entries
      .filter((e) => {
        if (e.traceId && e.traceId !== hierarchy.traceId) return false;
        if (e.turnId && e.turnId !== hierarchy.turnId) return false;
        if (phaseId && e.phaseId !== phaseId) return false;
        return true;
      })
      .sort((a, b) => a.startedAt - b.startedAt);
  }

  function triggerCopy(key: string, text: string) {
    if (!text) return;
    void navigator.clipboard?.writeText(text).catch(() => null);
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((cur) => (cur === key ? null : cur));
    }, 1500);
  }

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

  function renderCodeBlock(code: string, langLabel: string, keyId: string, compact: boolean): ReactNode {
    const allLines = code.replace(/\r\n/g, '\n').split('\n');
    const isExpanded = Boolean(expandedCodeIds[keyId]) || !compact || allLines.length <= 14;
    const shownLines = isExpanded ? allLines : allLines.slice(0, 12);
    return (
      <div className="hi0-tui-section">
        <div className="hi0-tui-section__head">
          <span className="hi0-tui-section__label">▸ {langLabel}</span>
          <button
            type="button"
            className="hi0-tui-inline-btn"
            onClick={() => triggerCopy(`code:${keyId}`, code)}
          >
            {copiedId === `code:${keyId}` ? <Check size={11} /> : <Copy size={11} />}
            <span>{copiedId === `code:${keyId}` ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制' : 'Copy')}</span>
          </button>
        </div>
        <div className="hi0-tui-code">
          {shownLines.map((line, idx) => (
            <div key={idx} className="hi0-tui-code__line">
              <span className="hi0-tui-code__ln">{idx + 1}</span>
              <span className="hi0-tui-code__src">{line || ' '}</span>
            </div>
          ))}
        </div>
        {compact && allLines.length > 14 ? (
          <button
            type="button"
            className="hi0-tui-more-btn"
            onClick={() =>
              setExpandedCodeIds((prev) => ({ ...prev, [keyId]: !prev[keyId] }))
            }
          >
            {isExpanded
              ? isZh
                ? '收起源码'
                : 'Collapse script'
              : isZh
                ? `展开全部源码（共 ${allLines.length} 行）`
                : `Show all ${allLines.length} lines`}
          </button>
        ) : null}
      </div>
    );
  }

  function renderStepBlock(
    step: LiveActivityEntry,
    opts: { standalone: boolean },
  ): ReactNode {
    const localizedSummary = formatActivitySummary(step, locale);
    const toolLabel = formatMcpToolName(step.tool, locale);
    const files = collectStepFiles(step);
    const outputSpans = step.outputTail ? parseAnsiSpans(step.outputTail) : [];
    const elapsedText = formatDurationMs(step.elapsedMs, step.status === 'running');
    const hasDetails = Boolean(
      step.command ||
        step.code ||
        step.inputPreview ||
        step.outputTail ||
        step.resultPreview ||
        step.errorMessage ||
        files.length > 0 ||
        step.status === 'running',
    );
    const metaItems: string[] = [];
    if (step.language) metaItems.push(step.language);
    if (step.cwd) metaItems.push(step.cwd);
    if (typeof step.rpcCount === 'number' && step.rpcCount > 0) {
      metaItems.push(`${step.rpcCount} RPC${step.rpcCount === 1 ? '' : 's'}`);
    }
    if (elapsedText) metaItems.push(elapsedText);
    if (step.startedAt) metaItems.push(formatClockTime(step.startedAt, true));

    const paramLines = step.inputPreview ? step.inputPreview.split('\n') : [];

    return (
      <article
        key={step.actionId}
        className="hi0-tui-step"
        data-standalone={opts.standalone}
        data-status={step.status}
      >
        <div
          className="hi0-tui-step__head"
          data-clickable={!opts.standalone}
          role={!opts.standalone ? 'button' : undefined}
          tabIndex={!opts.standalone ? 0 : undefined}
          onClick={!opts.standalone ? () => setSelection({ kind: 'step', actionId: step.actionId }) : undefined}
          onKeyDown={
            !opts.standalone
              ? (ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    setSelection({ kind: 'step', actionId: step.actionId });
                  }
                }
              : undefined
          }
        >
          <div className="hi0-tui-step__title-row">
            <TuiStatusGlyph status={step.status} />
            <span className="hi0-tui-step__tool" title={step.tool}>
              {toolLabel}
            </span>
            <span className="hi0-tui-step__title">{localizedSummary}</span>
            {!opts.standalone ? (
              <ChevronRight size={13} className="hi0-tui-step__drill" aria-hidden="true" />
            ) : null}
          </div>
          <div className="hi0-tui-step__meta">
            <span className="hi0-tui-step__raw-tool">{step.tool}</span>
            {typeof step.exitCode === 'number' ? (
              <span
                className="hi0-tui-exit"
                data-ok={step.exitCode === 0 ? 'true' : 'false'}
              >
                exit {step.exitCode}
              </span>
            ) : null}
            {metaItems.map((m, i) => (
              <span key={i} className="hi0-tui-meta-item">
                {m}
              </span>
            ))}
          </div>
        </div>

        <div className="hi0-tui-step__body">
          {step.command ? (
            <div className="hi0-tui-section">
              <div className="hi0-tui-section__head">
                <span className="hi0-tui-section__label">
                  ▸ SHELL{step.cwd ? ` · ${step.cwd}` : ''}
                </span>
                <button
                  type="button"
                  className="hi0-tui-inline-btn"
                  onClick={() => triggerCopy(`cmd:${step.actionId}`, step.command || '')}
                >
                  {copiedId === `cmd:${step.actionId}` ? <Check size={11} /> : <Copy size={11} />}
                  <span>{copiedId === `cmd:${step.actionId}` ? (isZh ? '已复制' : 'Copied') : (isZh ? '复制' : 'Copy')}</span>
                </button>
              </div>
              <pre className="hi0-tui-pre hi0-tui-pre--cmd">$ {step.command}</pre>
            </div>
          ) : null}

          {paramLines.length > 0 ? (
            <div className="hi0-tui-section">
              <div className="hi0-tui-section__head">
                <span className="hi0-tui-section__label">▸ {isZh ? '参数' : 'PARAMS'}</span>
              </div>
              <div className="hi0-tui-kv">
                {paramLines.map((line, i) => {
                  const sep = line.indexOf(': ');
                  if (sep > 0) {
                    return (
                      <div key={i} className="hi0-tui-kv__row">
                        <span className="hi0-tui-kv__k">{line.slice(0, sep)}</span>
                        <span className="hi0-tui-kv__v">{line.slice(sep + 2)}</span>
                      </div>
                    );
                  }
                  return (
                    <div key={i} className="hi0-tui-kv__row">
                      <span className="hi0-tui-kv__v">{line}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {step.outputTail || step.status === 'running' ? (
            <div className="hi0-tui-section">
              <div className="hi0-tui-section__head">
                <span className="hi0-tui-section__label">▸ {isZh ? '输出' : 'OUTPUT'}</span>
              </div>
              <pre className="hi0-tui-pre">
                {outputSpans.map((span, idx) => (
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
                {step.status === 'running' ? <span className="hi0-act-cursor" aria-hidden="true" /> : null}
              </pre>
            </div>
          ) : null}

          {step.errorMessage ? (
            <div className="hi0-tui-error">
              <span className="hi0-tui-error__tag">
                ✗ {step.errorCode || 'ERROR'}
              </span>
              <span className="hi0-tui-error__msg">{step.errorMessage}</span>
            </div>
          ) : null}

          {step.resultPreview ? (
            <div className="hi0-tui-section">
              <div className="hi0-tui-section__head">
                <span className="hi0-tui-section__label">▸ {isZh ? '返回' : 'RESULT'}</span>
              </div>
              <pre className="hi0-tui-pre hi0-tui-pre--result">{step.resultPreview}</pre>
            </div>
          ) : null}

          {files.length > 0 ? (
            <div className="hi0-tui-files">
              {files.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className="hi0-tui-file-chip"
                  title={f.path}
                  onClick={() => onOpenOutput(f.path)}
                >
                  <FileText size={12} aria-hidden="true" />
                  <span>{f.label}</span>
                </button>
              ))}
            </div>
          ) : null}

          {step.code
            ? renderCodeBlock(
                step.code,
                `${(step.language ?? 'python').toUpperCase()}${step.cwd ? ` · ${step.cwd}` : ''}`,
                step.actionId,
                !opts.standalone,
              )
            : null}

          {!hasDetails && opts.standalone ? (
            <div className="hi0-tui-quiet">
              {isZh ? '执行完成，无额外标准输出' : 'Completed with no standard output'}
            </div>
          ) : null}
        </div>
      </article>
    );
  }

  function buildActiveCopyPayload(): string {
    if (!resolvedTarget) return '';
    if (resolvedTarget.kind === 'step') {
      const s = resolvedTarget.step;
      return buildStepCopyText(s, formatActivitySummary(s, locale));
    }
    if (resolvedTarget.kind === 'phase') {
      const phaseTitle = formatTracePhaseTitle(resolvedTarget.phase, locale);
      const steps = getStepsForHierarchy(resolvedTarget.hierarchy, resolvedTarget.phase.id);
      return [
        `# ${phaseTitle}`,
        ...steps.map((s) => buildStepCopyText(s, formatActivitySummary(s, locale))),
      ].join('\n\n');
    }
    const h = resolvedTarget.hierarchy;
    const steps = getStepsForHierarchy(h);
    return [
      `# ${h.traceTitle}`,
      ...steps.map((s) => buildStepCopyText(s, formatActivitySummary(s, locale))),
    ].join('\n\n');
  }

  function renderStageHeaderLeft(): ReactNode {
    if (!resolvedTarget) {
      return (
        <div className="hi0-tui-crumb">
          <Terminal size={13.5} aria-hidden="true" />
          <span>{t('activity.tab.terminal')}</span>
        </div>
      );
    }

    if (resolvedTarget.kind === 'step') {
      const { step, hierarchy, phase } = resolvedTarget;
      const uid = step.userId || step.client || 'agent';
      const ownerName = step.userDisplayName || agentById.get(uid)?.name || step.client || 'Agent';
      return (
        <div className="hi0-tui-crumb">
          {hierarchy && phase ? (
            <button
              type="button"
              className="hi0-tui-back-btn"
              title={isZh ? '返回阶段日志' : 'Back to phase stream'}
              onClick={() =>
                setSelection({ kind: 'phase', traceId: hierarchy.traceId, phaseId: phase.id })
              }
            >
              <ArrowLeft size={12.5} aria-hidden="true" />
              <span>{isZh ? '阶段' : 'Phase'}</span>
            </button>
          ) : null}
          <AgentBrandMark id={uid} color={step.userColor} size={14} colored />
          <span className="hi0-tui-crumb__agent">{ownerName}</span>
          <span className="hi0-tui-crumb__sep">/</span>
          <span className="hi0-tui-crumb__scope">{formatMcpToolName(step.tool, locale)}</span>
        </div>
      );
    }

    if (resolvedTarget.kind === 'phase') {
      const { hierarchy, phase } = resolvedTarget;
      const uid = hierarchy.userId || hierarchy.client || 'agent';
      const ownerName = hierarchy.userDisplayName || hierarchy.client || 'Agent';
      return (
        <div className="hi0-tui-crumb">
          <button
            type="button"
            className="hi0-tui-back-btn"
            title={isZh ? '查看完整会话日志' : 'View full session stream'}
            onClick={() => setSelection({ kind: 'session', traceId: hierarchy.traceId })}
          >
            <ArrowLeft size={12.5} aria-hidden="true" />
            <span>{isZh ? '会话' : 'Session'}</span>
          </button>
          <AgentBrandMark id={uid} color={hierarchy.userColor} size={14} colored />
          <span className="hi0-tui-crumb__agent">{ownerName}</span>
          <span className="hi0-tui-crumb__sep">/</span>
          <span className="hi0-tui-crumb__scope">
            {isZh
              ? `阶段 ${phase.index} · ${phase.stepCount} 步`
              : `Phase ${phase.index} · ${phase.stepCount} step${phase.stepCount === 1 ? '' : 's'}`}
          </span>
        </div>
      );
    }

    const h = resolvedTarget.hierarchy;
    const uid = h.userId || h.client || 'agent';
    const ownerName = h.userDisplayName || h.client || 'Agent';
    return (
      <div className="hi0-tui-crumb">
        <AgentBrandMark id={uid} color={h.userColor} size={14} colored />
        <span className="hi0-tui-crumb__agent">{ownerName}</span>
        <span className="hi0-tui-crumb__sep">/</span>
        <span className="hi0-tui-crumb__scope">
          {isZh
            ? `${h.phases.length} 阶段 · ${h.stepCount} 步`
            : `${h.phases.length} phase${h.phases.length === 1 ? '' : 's'} · ${h.stepCount} step${h.stepCount === 1 ? '' : 's'}`}
        </span>
      </div>
    );
  }

  function renderTuiStage(): ReactNode {
    if (!resolvedTarget) {
      return <div className="hi0-act-empty">{t('activity.empty.terminal')}</div>;
    }

    if (resolvedTarget.kind === 'step') {
      return (
        <div className="hi0-tui">
          {renderStepBlock(resolvedTarget.step, { standalone: true })}
        </div>
      );
    }

    if (resolvedTarget.kind === 'phase') {
      const { hierarchy, phase } = resolvedTarget;
      const phaseTitle = formatTracePhaseTitle(phase, locale);
      const phaseSteps = getStepsForHierarchy(hierarchy, phase.id);
      return (
        <div className="hi0-tui">
          <div className="hi0-tui-banner">
            <div className="hi0-tui-banner__title-row">
              <TuiStatusGlyph status={phase.status} />
              <h2 className="hi0-tui-banner__title">{phaseTitle}</h2>
            </div>
            <div className="hi0-tui-banner__meta">
              <span>{hierarchy.userDisplayName || hierarchy.client}</span>
              <span>·</span>
              <span>
                {isZh
                  ? `${phaseSteps.length || phase.stepCount} 步`
                  : `${phaseSteps.length || phase.stepCount} step${(phaseSteps.length || phase.stepCount) === 1 ? '' : 's'}`}
              </span>
              <span>·</span>
              <span>{formatDurationMs(phase.elapsedMs, phase.status === 'running')}</span>
            </div>
          </div>

          {phaseSteps.length > 0 ? (
            <div className="hi0-tui-stream">
              {phaseSteps.map((step) => renderStepBlock(step, { standalone: false }))}
            </div>
          ) : (
            <div className="hi0-tui-quiet">
              {phase.targets.length > 0
                ? phase.targets.join(', ')
                : isZh
                  ? '该阶段暂无细粒度步骤输出'
                  : 'No detailed step output recorded for this phase'}
            </div>
          )}
        </div>
      );
    }

    // Session-level full TUI transcript
    const { hierarchy } = resolvedTarget;
    const allSteps = getStepsForHierarchy(hierarchy);
    const stepsByPhase = new Map<string, LiveActivityEntry[]>();
    const ungroupedSteps: LiveActivityEntry[] = [];
    for (const s of allSteps) {
      if (s.phaseId) {
        const list = stepsByPhase.get(s.phaseId) ?? [];
        list.push(s);
        stepsByPhase.set(s.phaseId, list);
      } else {
        ungroupedSteps.push(s);
      }
    }

    return (
      <div className="hi0-tui">
        <div className="hi0-tui-banner">
          <div className="hi0-tui-banner__title-row">
            <TuiStatusGlyph status={hierarchy.turnStatus} />
            <h2 className="hi0-tui-banner__title">{hierarchy.traceTitle}</h2>
          </div>
          <div className="hi0-tui-banner__meta">
            <span>{hierarchy.userDisplayName || hierarchy.client}</span>
            <span>·</span>
            <span>
              {isZh
                ? `${hierarchy.phases.length} 阶段 · ${hierarchy.stepCount} 步`
                : `${hierarchy.phases.length} phase${hierarchy.phases.length === 1 ? '' : 's'} · ${hierarchy.stepCount} step${hierarchy.stepCount === 1 ? '' : 's'}`}
            </span>
            <span>·</span>
            <span>{formatDurationMs(hierarchy.turnElapsedMs, hierarchy.turnStatus === 'running')}</span>
          </div>
        </div>

        <div className="hi0-tui-session-body">
          {hierarchy.phases.map((phase) => {
            const pSteps = stepsByPhase.get(phase.id) ?? [];
            const pTitle = formatTracePhaseTitle(phase, locale);
            return (
              <section key={phase.id} className="hi0-tui-phase-group">
                <button
                  type="button"
                  className="hi0-tui-phase-rule"
                  onClick={() =>
                    setSelection({ kind: 'phase', traceId: hierarchy.traceId, phaseId: phase.id })
                  }
                >
                  <span className="hi0-tui-phase-rule__idx">
                    {String(phase.index).padStart(2, '0')}
                  </span>
                  <span className="hi0-tui-phase-rule__title">{pTitle}</span>
                  <span className="hi0-tui-phase-rule__time">
                    {formatDurationMs(phase.elapsedMs, phase.status === 'running')}
                  </span>
                </button>
                {pSteps.length > 0 ? (
                  <div className="hi0-tui-stream">
                    {pSteps.map((step) => renderStepBlock(step, { standalone: false }))}
                  </div>
                ) : null}
              </section>
            );
          })}
          {ungroupedSteps.length > 0 ? (
            <div className="hi0-tui-stream">
              {ungroupedSteps.map((step) => renderStepBlock(step, { standalone: false }))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <AppWelcomeGate appId="activity">
      <div className="hi0-act" data-collapsed={streamCollapsed}>
        {/* 1. Left Rail — Borderless Official Agent Icons */}
        <aside className="hi0-act-rail" aria-label={t('activity.rail.aria')}>
          <button
            type="button"
            className="hi0-act-rail__btn"
            data-selected={selectedUserId === null}
            title={t('activity.rail.allAgents')}
            aria-label={t('activity.rail.allAgents')}
            onClick={() => {
              setSelectedUserId(null);
              setSelection(null);
            }}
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
                onClick={() => {
                  setSelectedUserId(sel ? null : a.id);
                  setSelection(null);
                }}
              >
                <AgentBrandMark id={a.id} color={a.color} size={17} colored={sel || a.working} />
                {a.working ? <span className="hi0-act-rail__pip" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </aside>

        {/* 2. Center Stream Column — Hierarchy / Live Feed */}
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
                      onClick={() => {
                        setStreamFilter(tabKey);
                        setSelection(null);
                      }}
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
            {streamFilter === 'all' && scopedHierarchies.length > 0 ? (
              <div style={{ padding: '12px 14px' }}>
                <ActivityHierarchyPanel
                  hierarchies={scopedHierarchies}
                  entries={entries}
                  embedded
                  selectedTraceId={selectedTraceId}
                  selectedPhaseId={selectedPhaseId}
                  selectedActionId={selectedActionId}
                  onSelectSession={(h) => setSelection({ kind: 'session', traceId: h.traceId })}
                  onSelectPhase={(h, phase) =>
                    setSelection({ kind: 'phase', traceId: h.traceId, phaseId: phase.id })
                  }
                  onSelectStep={(step) => setSelection({ kind: 'step', actionId: step.actionId })}
                  onOpenOutput={onOpenOutput}
                />
              </div>
            ) : scopedEntries.length === 0 ? (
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
                const isSelected = selectedActionId === entry.actionId;

                return (
                  <div
                    key={entry.actionId}
                    className="hi0-act-entry"
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    data-selected={isSelected}
                    onClick={() => setSelection({ kind: 'step', actionId: entry.actionId })}
                    onKeyDown={(ev) => {
                      if (ev.target !== ev.currentTarget) return;
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelection({ kind: 'step', actionId: entry.actionId });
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
                        {outs.map((o) => (
                          <button
                            key={o.path}
                            type="button"
                            className="hi0-act-thumb"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              onOpenOutput(o.path);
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
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          <div className="hi0-act-foot">
            <span className="hi0-act-mono">{tp('activity.foot.entries', scopedEntries.length)}</span>
            <span className="hi0-act-mono">{tp('activity.foot.outputs', fileOutputs.length)}</span>
          </div>
        </section>

        {/* 3. Right Stage — Unified TUI Output Canvas Following Left Selection */}
        <main className="hi0-act-stage">
          <div className="hi0-act-head hi0-act-head--stage">
            <div className="hi0-act-stage-left">
              {renderStageHeaderLeft()}
              {anyRunning ? (
                <span className="hi0-act-live" data-live="true">
                  <span className="hi0-act-dot hi0-act-dot--ok" />
                  <span>{t('activity.status.live')}</span>
                </span>
              ) : null}
            </div>

            <div className="hi0-act-stage-actions">
              {resolvedTarget ? (
                <button
                  type="button"
                  className="hi0-act-icon-btn"
                  title={isZh ? '复制当前终端输出' : 'Copy terminal output'}
                  aria-label={isZh ? '复制当前终端输出' : 'Copy terminal output'}
                  onClick={() => triggerCopy('stage-all', buildActiveCopyPayload())}
                >
                  {copiedId === 'stage-all' ? <Check size={13.5} /> : <Copy size={13.5} />}
                </button>
              ) : null}
              <button
                type="button"
                className="hi0-act-icon-btn"
                data-active={streamCollapsed}
                title={streamCollapsed ? t('activity.stage.showStream') : t('activity.stage.focusPreview')}
                onClick={() => setStreamCollapsed((v) => !v)}
              >
                {streamCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
              </button>
            </div>
          </div>

          <div className="hi0-act-stage-body" data-tab="tui">
            {renderTuiStage()}
          </div>
        </main>
      </div>
    </AppWelcomeGate>
  );
}
