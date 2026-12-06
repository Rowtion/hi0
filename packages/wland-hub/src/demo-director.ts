import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { McpToolName, ToolResponse } from '@hi0/protocol';

export interface DemoControlSnapshot {
  state: string;
  locked?: boolean;
  epoch?: number;
}

export type DemoScenarioId =
  | 'draw-relay'
  | 'gimp-to-writer'
  | 'calc-to-writer'
  | 'vscode-takeover';

export type DemoDirectorStatus =
  | 'idle'
  | 'running'
  | 'takeover_prompt'
  | 'human_takeover'
  | 'completed'
  | 'error';

export type DemoChannelTag = 'cdp' | 'atspi' | 'wayland' | 'dual';

export interface DemoScenarioMeta {
  id: DemoScenarioId;
  category: 'fun' | 'creative' | 'office' | 'dev';
  channel: DemoChannelTag;
  estimatedSec: number;
  apps: string[];
  hasTakeoverCheckpoint: boolean;
  title: string;
  prompt: string;
  agent: string;
  realDurationSec: number;
  originalSteps: number;
}

export interface DemoDirectorSnapshot {
  status: DemoDirectorStatus;
  activeScenarioId: DemoScenarioId | null;
  stepIndex: number;
  totalSteps: number;
  stepKey: string | null;
  stepText: string;
  channel: DemoChannelTag | null;
  takeoverRemainingMs: number | null;
  completedIds: DemoScenarioId[];
  error: string | null;
  updatedAt: number;
  scenarios: readonly DemoScenarioMeta[];
}

export const DEMO_SCENARIOS: readonly DemoScenarioMeta[] = [
  {
    id: 'draw-relay',
    category: 'fun',
    channel: 'wayland',
    estimatedSec: 55,
    apps: ['gimp'],
    hasTakeoverCheckpoint: false,
    title: "Van Gogh's The Starry Night",
    prompt: 'Use Hi0 to paint a 1:1 reproduction of Van Gogh\'s "The Starry Night" on the desktop.',
    agent: 'Antigravity',
    realDurationSec: 1168,
    originalSteps: 72,
  },
  {
    id: 'gimp-to-writer',
    category: 'creative',
    channel: 'atspi',
    estimatedSec: 70,
    apps: ['gimp', 'eog'],
    hasTakeoverCheckpoint: false,
    title: 'Landscape Photo Retouch & Proof Sheet',
    prompt:
      'Use Hi0 to find a high-quality, moody underexposed landscape photo, retouch it in a professional photo editor, and create a before-and-after comparison sheet for me to review.',
    agent: 'Antigravity',
    realDurationSec: 1162,
    originalSteps: 107,
  },
  {
    id: 'calc-to-writer',
    category: 'office',
    channel: 'atspi',
    estimatedSec: 50,
    apps: ['libreoffice-calc', 'libreoffice-writer'],
    hasTakeoverCheckpoint: false,
    title: 'Financial & Channel Growth Model + Report',
    prompt:
      'Use Hi0 to build an analytical quarterly financial and channel-growth spreadsheet with real formulas for totals, growth rates, and rankings plus clean charts, then compile it into a document report for me to review.',
    agent: 'Antigravity',
    realDurationSec: 775,
    originalSteps: 50,
  },
  {
    id: 'vscode-takeover',
    category: 'dev',
    channel: 'dual',
    estimatedSec: 55,
    apps: ['chromium'],
    hasTakeoverCheckpoint: false,
    title: 'SIDEREAL Interactive Starry Gallery',
    prompt:
      "Use Hi0 to build a jaw-dropping interactive webpage with an animated starry-sky background and a refined scrolling gallery that opens instantly locally with a premium feel, and show it to me when it's done.",
    agent: 'Antigravity',
    realDurationSec: 1298,
    originalSteps: 34,
  },
] as const;

export function isDemoScenarioId(raw: string): raw is DemoScenarioId {
  return DEMO_SCENARIOS.some((s) => s.id === raw);
}

export interface DemoDirectorDeps {
  runTool: (
    tool: McpToolName,
    input: Record<string, unknown>,
    meta?: { client?: string; userId?: string },
  ) => Promise<ToolResponse<unknown>>;
  getControlSnapshot: () => DemoControlSnapshot;
  handbackToAgent: () => void;
  yieldToHumanIdle: () => void;
  onStateChange?: (snapshot: DemoDirectorSnapshot) => void;
  /** Optional silent window list provider so polling does not spam Activity entries */
  listWindows?: () => Promise<AppListWindowLike[]>;
  /** Override wait durations in unit tests */
  fastMode?: boolean;
  /** Optional explicit directory containing exported real trace JSON files */
  tracesDir?: string;
}

interface ObserveNodeLike {
  ref?: string;
  role?: string;
  name?: string;
  text?: string;
  value?: string;
  bounds?: { x: number; y: number; width: number; height: number };
}

interface AppListWindowLike {
  windowId?: string;
  id?: string;
  appId?: string;
  title?: string;
  focused?: boolean;
  bounds?: { x: number; y: number; width: number; height: number };
}

interface TraceWindowHint {
  appHint: string;
  titleHint?: string;
}

interface TraceRefHint {
  role: string;
  name: string;
  appHint?: string;
  windowTitle?: string;
  fallbackBounds?: { x: number; y: number; width: number; height: number };
}

interface TraceStep {
  seq: number;
  tool: McpToolName;
  input: Record<string, unknown>;
  resolveWindow?: TraceWindowHint;
  resolveRef?: TraceRefHint;
}

interface DemoTraceFile {
  schemaVersion: number;
  scenarioId: DemoScenarioId;
  slug: string;
  title: string;
  prompt: string;
  agent: string;
  realDurationSec: number;
  originalSteps: number;
  replaySteps: number;
  apps: string[];
  channel: DemoChannelTag;
  category: 'fun' | 'creative' | 'office' | 'dev';
  steps: TraceStep[];
}

const DEMO_ACTOR_META = {
  client: 'Antigravity',
  userId: 'hi0-demo',
};

const HERE = dirname(fileURLToPath(import.meta.url));
const TRACE_CACHE = new Map<string, DemoTraceFile>();

function resolveTracesDir(explicitDir?: string): string {
  const candidates = [
    explicitDir,
    process.env.HI0_DEMO_TRACES_DIR,
    '/usr/local/lib/hi0/demo-traces',
    resolve(HERE, '../../../container/demo-traces'),
    resolve(HERE, '../../container/demo-traces'),
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return candidates[0] ?? '/usr/local/lib/hi0/demo-traces';
}

function loadTraceFile(id: DemoScenarioId, explicitDir?: string): DemoTraceFile {
  const dir = resolveTracesDir(explicitDir);
  const fullPath = join(dir, `${id}.json`);
  const cacheKey = fullPath;
  const cached = TRACE_CACHE.get(cacheKey);
  if (cached) return cached;
  if (!existsSync(fullPath)) {
    throw new Error(`Missing real demo trace file: ${fullPath}`);
  }
  const parsed = JSON.parse(readFileSync(fullPath, 'utf8')) as DemoTraceFile;
  if (!parsed || !Array.isArray(parsed.steps)) {
    throw new Error(`Invalid demo trace file: ${fullPath}`);
  }
  TRACE_CACHE.set(cacheKey, parsed);
  return parsed;
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolvePromise, reject) => {
    if (signal.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolvePromise();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function normStr(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}

function extractObserveNodes(res: ToolResponse<unknown>): ObserveNodeLike[] {
  if (!res.ok || !res.data || typeof res.data !== 'object') return [];
  const data = res.data as Record<string, unknown>;
  const candidates = data.nodes ?? data.elements;
  if (!Array.isArray(candidates)) return [];
  return candidates.filter((n): n is ObserveNodeLike => Boolean(n && typeof n === 'object'));
}

function extractWindows(res: ToolResponse<unknown>): AppListWindowLike[] {
  if (!res.ok || !res.data || typeof res.data !== 'object') return [];
  const data = res.data as Record<string, unknown>;
  const direct = data.windows;
  if (Array.isArray(direct)) {
    return direct.filter((w): w is AppListWindowLike => Boolean(w && typeof w === 'object'));
  }
  const compositor = data.compositor as Record<string, unknown> | undefined;
  if (compositor && Array.isArray(compositor.windows)) {
    return compositor.windows.filter((w): w is AppListWindowLike =>
      Boolean(w && typeof w === 'object'),
    );
  }
  return [];
}

function windowMatchesHint(w: AppListWindowLike, hint: TraceWindowHint): number {
  const appId = normStr(w.appId);
  const title = normStr(w.title);
  const combined = `${appId} ${title}`;
  const wantApp = normStr(hint.appHint);
  const wantTitle = normStr(hint.titleHint);

  // Never target GIMP's first-run Welcome dialog when resolving real workspace windows
  if (title.includes('welcome to gimp') && !wantTitle.includes('welcome')) {
    return 0;
  }

  let score = 0;
  if (wantApp) {
    if (wantApp === 'gimp' && combined.includes('gimp')) score += 10;
    else if (
      wantApp === 'libreoffice-calc' &&
      (combined.includes('calc') || combined.includes('.xlsx') || combined.includes('soffice'))
    ) {
      score += combined.includes('calc') || combined.includes('.xlsx') ? 12 : 4;
    } else if (
      wantApp === 'libreoffice-writer' &&
      (combined.includes('writer') || combined.includes('.docx') || combined.includes('soffice'))
    ) {
      score += combined.includes('writer') || combined.includes('.docx') ? 12 : 4;
    } else if (
      wantApp === 'chromium' &&
      (combined.includes('chromium') || combined.includes('chrome') || combined.includes('sidereal'))
    ) {
      score += 10;
    } else if (
      wantApp === 'eog' &&
      (combined.includes('eog') ||
        combined.includes('preview') ||
        combined.includes('comparison') ||
        combined.includes('image viewer'))
    ) {
      score += 10;
    } else if (combined.includes(wantApp)) {
      score += 8;
    }
  }

  if (wantTitle) {
    if (title === wantTitle) {
      score += 20;
    } else if (title.includes(wantTitle) || wantTitle.includes(title)) {
      score += 14;
    } else {
      // Match key dialog nouns (e.g. Shadows-Highlights, Color Balance, Export Image, Exposure, Unsharp Mask)
      const tokens = wantTitle
        .split(/[\s–—\-:().,/]+/)
        .filter((t) => t.length >= 4 && t !== 'gimp' && t !== 'original' && t !== 'image');
      let matched = 0;
      for (const tok of tokens) {
        if (title.includes(tok)) matched += 1;
      }
      if (matched > 0) score += 6 + matched * 3;
    }
  }

  // Prefer non-dialog main window when no dialog titleHint was specified
  if (!wantTitle && w.bounds && w.bounds.width >= 600) {
    score += 2;
  }
  return score;
}

function rolesMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const isBtn = (r: string) => r === 'button' || r === 'push button';
  if (isBtn(a) && isBtn(b)) return true;
  return false;
}

function matchObservedNode(
  nodes: readonly ObserveNodeLike[],
  hint: TraceRefHint,
): ObserveNodeLike | undefined {
  const wantRole = normStr(hint.role);
  const wantName = normStr(hint.name);

  if (wantRole && wantName) {
    const exact = nodes.find(
      (n) => rolesMatch(normStr(n.role), wantRole) && normStr(n.name) === wantName,
    );
    if (exact) return exact;
    const partial = nodes.find(
      (n) =>
        rolesMatch(normStr(n.role), wantRole) &&
        (normStr(n.name).includes(wantName) || wantName.includes(normStr(n.name))),
    );
    if (partial) return partial;
  }

  if (wantName) {
    const byName = nodes.find((n) => normStr(n.name) === wantName);
    if (byName) return byName;
    const byPartialName = nodes.find(
      (n) => normStr(n.name).includes(wantName) || (normStr(n.text).includes(wantName) && normStr(n.text).length > 0),
    );
    if (byPartialName) return byPartialName;
  }

  if (wantRole) {
    return nodes.find((n) => normStr(n.role) === wantRole);
  }
  return undefined;
}

function describeTraceStep(step: TraceStep): string {
  const inp = step.input;
  switch (step.tool) {
    case 'app_list':
      return 'Inspecting desktop windows & apps';
    case 'app_launch':
      return `Opening ${String(inp.app ?? 'application')}`;
    case 'app_window':
      return `Window ${String(inp.action ?? 'action')}${step.resolveWindow?.appHint ? ` · ${step.resolveWindow.appHint}` : ''}`;
    case 'workspace_files':
      return `${String(inp.action ?? 'file')} ${String(inp.path ?? '').split('/').pop() || '/workspace'}`;
    case 'shell_exec': {
      const cmd = String(inp.command ?? '').replace(/\s+/g, ' ').trim();
      return cmd.length > 56 ? `${cmd.slice(0, 55)}…` : cmd || 'Running command';
    }
    case 'ui_observe':
      return `Inspecting UI tree${step.resolveWindow?.titleHint ? ` · ${step.resolveWindow.titleHint}` : ''}`;
    case 'ui_act':
      if (step.resolveRef?.name) {
        return `${String(inp.action ?? 'act')} "${step.resolveRef.name}"`;
      }
      return `UI ${String(inp.action ?? 'act')}`;
    case 'ui_pointer':
      if (inp.action === 'key' && inp.key) return `Press ${String(inp.key)}`;
      if (inp.action === 'stroke') return 'Drawing canvas strokes';
      return `Pointer ${String(inp.action ?? 'move')}`;
    case 'ui_screenshot':
      return 'Capturing visual verification screenshot';
    case 'ui_wait':
      return 'Waiting for interface to settle';
    default:
      return step.tool;
  }
}

export class DemoDirector {
  private readonly deps: DemoDirectorDeps;
  private status: DemoDirectorStatus = 'idle';
  private activeScenarioId: DemoScenarioId | null = null;
  private stepIndex = 0;
  private totalSteps = 0;
  private stepKey: string | null = null;
  private stepText = '';
  private channel: DemoChannelTag | null = null;
  private takeoverRemainingMs: number | null = null;
  private completedIds = new Set<DemoScenarioId>();
  private error: string | null = null;
  private updatedAt = Date.now();

  private activeAbort: AbortController | null = null;
  private continueResolver: (() => void) | null = null;
  private runSeq = 0;

  constructor(deps: DemoDirectorDeps) {
    this.deps = deps;
  }

  private get fast(): boolean {
    return Boolean(this.deps.fastMode);
  }

  private delay(ms: number): number {
    return this.fast ? 0 : ms;
  }

  getSnapshot(): DemoDirectorSnapshot {
    return {
      status: this.status,
      activeScenarioId: this.activeScenarioId,
      stepIndex: this.stepIndex,
      totalSteps: this.totalSteps,
      stepKey: this.stepKey,
      stepText: this.stepText,
      channel: this.channel,
      takeoverRemainingMs: this.takeoverRemainingMs,
      completedIds: Array.from(this.completedIds),
      error: this.error,
      updatedAt: this.updatedAt,
      scenarios: DEMO_SCENARIOS,
    };
  }

  private emit(): void {
    this.updatedAt = Date.now();
    this.deps.onStateChange?.(this.getSnapshot());
  }

  private setStep(
    stepIndex: number,
    totalSteps: number,
    stepKey: string,
    stepText: string,
    channel: DemoChannelTag,
  ): void {
    this.stepIndex = stepIndex;
    this.totalSteps = totalSteps;
    this.stepKey = stepKey;
    this.stepText = stepText;
    this.channel = channel;
    this.emit();
  }

  stop(): DemoDirectorSnapshot {
    this.runSeq += 1;
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.continueResolver) {
      this.continueResolver();
      this.continueResolver = null;
    }
    this.status = 'idle';
    this.activeScenarioId = null;
    this.stepIndex = 0;
    this.totalSteps = 0;
    this.stepKey = null;
    this.stepText = '';
    this.channel = null;
    this.takeoverRemainingMs = null;
    this.error = null;
    try {
      this.deps.yieldToHumanIdle();
    } catch {
      // ignore
    }
    this.emit();
    return this.getSnapshot();
  }

  continueFromCheckpoint(): DemoDirectorSnapshot {
    if (this.status === 'human_takeover' || this.status === 'takeover_prompt') {
      try {
        this.deps.handbackToAgent();
      } catch {
        // ignore
      }
      if (this.continueResolver) {
        const resolveFn = this.continueResolver;
        this.continueResolver = null;
        resolveFn();
      }
    }
    return this.getSnapshot();
  }

  async start(id: DemoScenarioId): Promise<DemoDirectorSnapshot> {
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    if (this.continueResolver) {
      this.continueResolver();
      this.continueResolver = null;
    }

    const meta = DEMO_SCENARIOS.find((s) => s.id === id);
    if (!meta) {
      throw new Error(`Unknown demo scenario: ${String(id)}`);
    }

    const trace = loadTraceFile(id, this.deps.tracesDir);
    const seq = ++this.runSeq;
    const ac = new AbortController();
    this.activeAbort = ac;
    this.status = 'running';
    this.activeScenarioId = id;
    this.stepIndex = 0;
    this.totalSteps = trace.steps.length;
    this.stepKey = `${id}.start`;
    this.stepText = `Starting ${meta.title}…`;
    this.channel = meta.channel;
    this.takeoverRemainingMs = null;
    this.error = null;
    this.deps.handbackToAgent();
    this.emit();

    void (async () => {
      try {
        await this.replayTrace(trace, ac.signal, seq);
        if (this.runSeq !== seq || ac.signal.aborted) return;
        this.completedIds.add(id);
        this.status = 'completed';
        this.takeoverRemainingMs = null;
        this.stepIndex = this.totalSteps;
        this.stepKey = `${id}.done`;
        this.stepText = 'Replay complete — click Take Over to interact live.';
        this.deps.yieldToHumanIdle();
        this.emit();
      } catch (err) {
        if (this.runSeq !== seq || ac.signal.aborted) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'ABORTED') return;
        this.status = 'error';
        this.error = msg;
        this.takeoverRemainingMs = null;
        this.deps.yieldToHumanIdle();
        this.emit();
      } finally {
        if (this.activeAbort === ac) {
          this.activeAbort = null;
        }
      }
    })();

    return this.getSnapshot();
  }

  private async waitIfHumanTookOver(signal: AbortSignal, seq: number): Promise<void> {
    while (true) {
      if (signal.aborted || this.runSeq !== seq) throw new Error('ABORTED');
      const ctrl = this.deps.getControlSnapshot();
      if (ctrl.state === 'AGENT_CONTROL' && !ctrl.locked) {
        if (this.status === 'human_takeover') {
          this.status = 'running';
          this.emit();
        }
        return;
      }
      if (this.status !== 'human_takeover') {
        this.status = 'human_takeover';
        this.takeoverRemainingMs = null;
        this.emit();
      }
      await sleepAbortable(this.fast ? 10 : 250, signal);
    }
  }

  private async runTool(
    tool: McpToolName,
    input: Record<string, unknown>,
    signal: AbortSignal,
    seq: number,
  ): Promise<ToolResponse<unknown>> {
    await this.waitIfHumanTookOver(signal, seq);
    if (signal.aborted || this.runSeq !== seq) throw new Error('ABORTED');
    const res = await this.deps.runTool(tool, input, DEMO_ACTOR_META);
    if (signal.aborted || this.runSeq !== seq) throw new Error('ABORTED');
    const errCode = String(res.error?.code ?? '');
    if (
      !res.ok &&
      (errCode === 'CONTROL_LOCKED' ||
        errCode === 'HUMAN_LOCKED' ||
        errCode === 'HUMAN_TAKEOVER' ||
        errCode === 'STALE_EPOCH' ||
        errCode === 'ACTION_BLOCKED')
    ) {
      await this.waitIfHumanTookOver(signal, seq);
      if (signal.aborted || this.runSeq !== seq) throw new Error('ABORTED');
      return this.deps.runTool(tool, input, DEMO_ACTOR_META);
    }
    return res;
  }

  private async resolveLiveWindowId(
    hint: TraceWindowHint,
    signal: AbortSignal,
    seq: number,
    timeoutMs = 8000,
  ): Promise<string | null> {
    const deadline = Date.now() + (this.fast ? 50 : timeoutMs);
    while (Date.now() <= deadline) {
      let wins: AppListWindowLike[];
      if (this.deps.listWindows) {
        if (signal.aborted || this.runSeq !== seq) throw new Error('ABORTED');
        wins = await this.deps.listWindows();
      } else {
        const res = await this.runTool('app_list', {}, signal, seq);
        wins = extractWindows(res);
      }
      let best: { id: string; score: number } | null = null;
      for (const w of wins) {
        const wid = w.windowId || w.id;
        if (!wid) continue;
        const score = windowMatchesHint(w, hint);
        if (score > 0 && (!best || score > best.score)) {
          best = { id: wid, score };
        }
      }
      if (best) return best.id;
      if (this.fast) break;
      await sleepAbortable(350, signal);
    }
    return null;
  }

  private async waitForAppWindow(
    appArg: string,
    signal: AbortSignal,
    seq: number,
  ): Promise<void> {
    const lower = appArg.toLowerCase();
    let appHint = '';
    if (lower.includes('gimp')) appHint = 'gimp';
    else if (lower.includes('calc')) appHint = 'libreoffice-calc';
    else if (lower.includes('writer')) appHint = 'libreoffice-writer';
    else if (lower.includes('eog')) appHint = 'eog';
    else if (lower.includes('chromium') || lower.endsWith('.html') || lower.startsWith('http')) {
      appHint = 'chromium';
    }
    if (!appHint) return;
    await this.resolveLiveWindowId({ appHint }, signal, seq, 14000);
    await sleepAbortable(this.delay(500), signal);

    // Dismiss GIMP 3.0's first-run "Welcome to GIMP" modal if it popped up on a fresh container
    if (appHint === 'gimp' && !this.fast) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const wins = this.deps.listWindows
          ? await this.deps.listWindows()
          : extractWindows(await this.runTool('app_list', {}, signal, seq));
        const welcome = wins.find((w) => normStr(w.title).includes('welcome to gimp'));
        const wId = welcome?.windowId || welcome?.id;
        if (wId) {
          await this.runTool('app_window', { action: 'close', windowId: wId }, signal, seq);
          await sleepAbortable(this.delay(400), signal);
          break;
        }
        await sleepAbortable(this.delay(450), signal);
      }
    }
  }

  private async resolveLiveRef(
    hint: TraceRefHint,
    windowId: string | null,
    cachedNodes: ObserveNodeLike[],
    signal: AbortSignal,
    seq: number,
  ): Promise<{ ref?: string; fallbackCoords?: { x: number; y: number } }> {
    const fromCache = matchObservedNode(cachedNodes, hint);
    if (fromCache?.ref) return { ref: fromCache.ref };

    const attempts = this.fast ? 1 : 3;
    for (let i = 0; i < attempts; i += 1) {
      const targetWin =
        windowId ??
        (hint.appHint
          ? await this.resolveLiveWindowId(
              { appHint: hint.appHint, titleHint: hint.windowTitle },
              signal,
              seq,
              3000,
            )
          : null);
      const obsInput: Record<string, unknown> = {};
      if (targetWin) obsInput.windowId = targetWin;
      const obsRes = await this.runTool('ui_observe', obsInput, signal, seq);
      const nodes = extractObserveNodes(obsRes);
      const found = matchObservedNode(nodes, hint);
      if (found?.ref) {
        return { ref: found.ref };
      }
      if (i + 1 < attempts) {
        await sleepAbortable(this.delay(450), signal);
      }
    }

    if (hint.fallbackBounds) {
      return {
        fallbackCoords: {
          x: Math.round(hint.fallbackBounds.x + hint.fallbackBounds.width / 2),
          y: Math.round(hint.fallbackBounds.y + hint.fallbackBounds.height / 2),
        },
      };
    }
    return {};
  }

  private async closeExistingWindows(signal: AbortSignal, seq: number): Promise<void> {
    if (this.fast) return;
    try {
      const wins = this.deps.listWindows
        ? await this.deps.listWindows()
        : extractWindows(await this.runTool('app_list', {}, signal, seq));
      for (const w of wins) {
        const wid = w.windowId || w.id;
        if (wid) {
          await this.runTool('app_window', { action: 'close', windowId: wid }, signal, seq);
        }
      }
      if (wins.length > 0) {
        await sleepAbortable(this.delay(450), signal);
      }
    } catch {
      // Ignore cleanup errors on empty desktop
    }
  }

  private async replayTrace(
    trace: DemoTraceFile,
    signal: AbortSignal,
    seq: number,
  ): Promise<void> {
    await this.closeExistingWindows(signal, seq);

    let lastObservedNodes: ObserveNodeLike[] = [];
    const total = trace.steps.length;

    for (let i = 0; i < total; i += 1) {
      const step = trace.steps[i];
      if (!step) continue;

      this.setStep(
        i + 1,
        total,
        `${trace.scenarioId}.step_${step.seq}`,
        describeTraceStep(step),
        trace.channel,
      );

      // Clone input cleanly for this execution
      const input: Record<string, unknown> = JSON.parse(JSON.stringify(step.input));
      let resolvedWinId: string | null = null;

      if (step.resolveWindow) {
        resolvedWinId = await this.resolveLiveWindowId(step.resolveWindow, signal, seq);
        if (resolvedWinId) {
          input.windowId = resolvedWinId;
        } else if (step.tool === 'app_window' && input.action !== 'list') {
          // Target window not open in this session — skip gracefully
          continue;
        }
      }

      if (step.resolveRef) {
        const resolved = await this.resolveLiveRef(
          step.resolveRef,
          resolvedWinId,
          lastObservedNodes,
          signal,
          seq,
        );
        if (resolved.ref) {
          input.ref = resolved.ref;
        } else if (resolved.fallbackCoords && input.action === 'click') {
          input.x = resolved.fallbackCoords.x;
          input.y = resolved.fallbackCoords.y;
        } else {
          continue;
        }
      }

      if (
        step.tool === 'ui_act' &&
        input.action === 'batch' &&
        Array.isArray(input.steps)
      ) {
        const preparedBatch: Array<Record<string, unknown>> = [];
        for (const rawSub of input.steps as Array<Record<string, unknown>>) {
          const sub = { ...rawSub };
          const refHint = sub._resolveRef as TraceRefHint | undefined;
          delete sub._resolveRef;
          if (refHint) {
            const resolved = await this.resolveLiveRef(
              refHint,
              resolvedWinId,
              lastObservedNodes,
              signal,
              seq,
            );
            if (resolved.ref) {
              sub.ref = resolved.ref;
            } else if (resolved.fallbackCoords && sub.action === 'click') {
              sub.x = resolved.fallbackCoords.x;
              sub.y = resolved.fallbackCoords.y;
            } else {
              continue;
            }
          }
          preparedBatch.push(sub);
        }
        if (preparedBatch.length === 0) continue;
        input.steps = preparedBatch;
      }

      if (step.tool === 'ui_wait' && this.fast) {
        input.ms = 0;
      }

      const res = await this.runTool(step.tool, input, signal, seq);

      if (step.tool === 'ui_observe') {
        lastObservedNodes = extractObserveNodes(res);
      }

      if (step.tool === 'app_launch') {
        await this.waitForAppWindow(String(input.app ?? ''), signal, seq);
      } else if (step.tool === 'shell_exec' || step.tool === 'workspace_files') {
        await sleepAbortable(this.delay(220), signal);
      } else if (step.tool === 'ui_pointer' || step.tool === 'ui_act' || step.tool === 'app_window') {
        await sleepAbortable(this.delay(320), signal);
      } else if (step.tool === 'ui_screenshot') {
        await sleepAbortable(this.delay(200), signal);
      }
    }
  }
}
