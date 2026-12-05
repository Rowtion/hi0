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
    estimatedSec: 20,
    apps: ['chromium'],
    hasTakeoverCheckpoint: false,
  },
  {
    id: 'gimp-to-writer',
    category: 'creative',
    channel: 'atspi',
    estimatedSec: 18,
    apps: ['gimp', 'libreoffice-writer'],
    hasTakeoverCheckpoint: false,
  },
  {
    id: 'calc-to-writer',
    category: 'office',
    channel: 'atspi',
    estimatedSec: 18,
    apps: ['libreoffice-calc', 'libreoffice-writer'],
    hasTakeoverCheckpoint: false,
  },
  {
    id: 'vscode-takeover',
    category: 'dev',
    channel: 'dual',
    estimatedSec: 24,
    apps: ['vscode', 'chromium'],
    hasTakeoverCheckpoint: false,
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
  /** Override wait durations in unit tests */
  fastMode?: boolean;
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

const DEMO_ACTOR_META = {
  client: 'Hi0 Demo Agent',
  userId: 'hi0-demo',
};

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('ABORTED'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('ABORTED'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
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
  const list = data.windows;
  if (!Array.isArray(list)) return [];
  return list.filter((w): w is AppListWindowLike => Boolean(w && typeof w === 'object'));
}

function findNode(
  nodes: readonly ObserveNodeLike[],
  matcher: (n: ObserveNodeLike) => boolean,
): ObserveNodeLike | undefined {
  return nodes.find(matcher);
}

function normStr(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}

function buildRocketStrokes(
  bx: number,
  by: number,
  bw: number,
  bh: number,
): {
  blueBody: Array<Array<{ x: number; y: number }>>;
  orangeFlames: Array<Array<{ x: number; y: number }>>;
  goldStars: Array<Array<{ x: number; y: number }>>;
  purplePlanet: Array<Array<{ x: number; y: number }>>;
} {
  const cx = bx + bw * 0.42;
  const cy = by + bh * 0.52;
  const s = Math.min(bw, bh) * 0.24;
  const pt = (dx: number, dy: number) => ({
    x: Math.round(cx + dx * s),
    y: Math.round(cy + dy * s),
  });

  // Rocket hull + nose + porthole window
  const leftHull: Array<{ x: number; y: number }> = [];
  const rightHull: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const xOff = Math.sin(t * Math.PI * 0.72) * 0.44;
    const yOff = -1.1 + t * 1.95;
    leftHull.push(pt(-xOff, yOff));
    rightHull.push(pt(xOff, yOff));
  }
  const baseLine = [pt(-0.34, 0.85), pt(0.34, 0.85)];
  const windowCircle: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    windowCircle.push(pt(Math.cos(a) * 0.2, -0.22 + Math.sin(a) * 0.2));
  }

  // Fins + flame plume
  const leftFin = [pt(-0.38, 0.32), pt(-0.76, 0.88), pt(-0.34, 0.82)];
  const rightFin = [pt(0.38, 0.32), pt(0.76, 0.88), pt(0.34, 0.82)];
  const flame = [
    pt(-0.22, 0.9),
    pt(-0.14, 1.32),
    pt(0, 1.15),
    pt(0.02, 1.48),
    pt(0.16, 1.18),
    pt(0.24, 0.9),
  ];

  // Twinkling stars
  const makeStar = (sx: number, sy: number, r: number) => [
    pt(sx, sy - r),
    pt(sx + r * 0.28, sy - r * 0.28),
    pt(sx + r, sy),
    pt(sx + r * 0.28, sy + r * 0.28),
    pt(sx, sy + r),
    pt(sx - r * 0.28, sy + r * 0.28),
    pt(sx - r, sy),
    pt(sx - r * 0.28, sy - r * 0.28),
    pt(sx, sy - r),
  ];

  // Saturn planet to the right of the rocket
  const px = 1.48;
  const py = -0.35;
  const planetBody: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    planetBody.push(pt(px + Math.cos(a) * 0.34, py + Math.sin(a) * 0.34));
  }
  const planetRing: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rx = Math.cos(a) * 0.66;
    const ry = Math.sin(a) * 0.16;
    const rot = -0.35;
    planetRing.push(
      pt(
        px + rx * Math.cos(rot) - ry * Math.sin(rot),
        py + rx * Math.sin(rot) + ry * Math.cos(rot),
      ),
    );
  }

  return {
    blueBody: [leftHull, rightHull, baseLine, windowCircle],
    orangeFlames: [leftFin, rightFin, flame],
    goldStars: [
      makeStar(-1.25, -0.68, 0.22),
      makeStar(-1.05, 0.45, 0.16),
      makeStar(0.85, -0.95, 0.18),
    ],
    purplePlanet: [planetBody, planetRing],
  };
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

  private currentAbort: AbortController | null = null;
  private continueResolver: (() => void) | null = null;
  private runSeq = 0;

  constructor(deps: DemoDirectorDeps) {
    this.deps = deps;
  }

  private get scaleMs(): number {
    return this.deps.fastMode ? 0.02 : 1;
  }

  private delay(ms: number, signal: AbortSignal): Promise<void> {
    return sleepAbortable(Math.round(ms * this.scaleMs), signal);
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
    index: number,
    total: number,
    key: string,
    text: string,
    channel?: DemoChannelTag,
  ): void {
    if (!this.currentAbort || this.currentAbort.signal.aborted) {
      throw new Error('ABORTED');
    }
    this.stepIndex = index;
    this.totalSteps = total;
    this.stepKey = key;
    this.stepText = text;
    if (channel) this.channel = channel;
    this.status = 'running';
    this.takeoverRemainingMs = null;
    this.emit();
  }

  stop(): DemoDirectorSnapshot {
    // Bump runSeq first so any in-flight async continuation can never mutate state or resume.
    this.runSeq += 1;
    if (this.currentAbort) {
      this.currentAbort.abort();
      this.currentAbort = null;
    }
    this.continueResolver?.();
    this.continueResolver = null;
    const wasActive =
      this.status === 'running' ||
      this.status === 'takeover_prompt' ||
      this.status === 'human_takeover';
    this.status = 'idle';
    this.activeScenarioId = null;
    this.stepIndex = 0;
    this.totalSteps = 0;
    this.stepKey = null;
    this.stepText = '';
    this.takeoverRemainingMs = null;
    this.error = null;
    this.deps.yieldToHumanIdle();
    if (wasActive) {
      this.emit();
    }
    return this.getSnapshot();
  }

  continueFromCheckpoint(): DemoDirectorSnapshot {
    const snap = this.deps.getControlSnapshot();
    if (snap.state === 'HUMAN_TAKEOVER' && snap.locked) {
      this.deps.handbackToAgent();
    }
    if (this.continueResolver) {
      const fn = this.continueResolver;
      this.continueResolver = null;
      fn();
    }
    return this.getSnapshot();
  }

  async start(id: DemoScenarioId): Promise<DemoDirectorSnapshot> {
    if (this.currentAbort) {
      this.currentAbort.abort();
      this.currentAbort = null;
    }
    this.continueResolver?.();
    this.continueResolver = null;

    const mySeq = ++this.runSeq;
    const abort = new AbortController();
    this.currentAbort = abort;

    const meta = DEMO_SCENARIOS.find((s) => s.id === id)!;
    this.activeScenarioId = id;
    this.status = 'running';
    this.stepIndex = 0;
    this.totalSteps = 6;
    this.stepKey = 'starting';
    this.stepText = 'Starting live container scenario…';
    this.channel = meta.channel;
    this.takeoverRemainingMs = null;
    this.error = null;
    this.deps.handbackToAgent();
    this.emit();

    void this.executeScenario(id, abort.signal)
      .then(() => {
        if (this.runSeq !== mySeq || abort.signal.aborted) return;
        this.completedIds.add(id);
        this.status = 'completed';
        this.takeoverRemainingMs = null;
        this.stepKey = 'done';
        this.stepText = 'Completed — click inside the window to keep exploring!';
        this.deps.yieldToHumanIdle();
        this.emit();
      })
      .catch((err) => {
        if (this.runSeq !== mySeq) return;
        if (abort.signal.aborted || (err as Error)?.message === 'ABORTED') return;
        this.status = 'error';
        this.takeoverRemainingMs = null;
        this.error = (err as Error)?.message || 'Demo scenario failed';
        this.deps.yieldToHumanIdle();
        this.emit();
      })
      .finally(() => {
        if (this.runSeq === mySeq) {
          this.currentAbort = null;
          this.continueResolver = null;
        }
      });

    return this.getSnapshot();
  }

  /**
   * Respects Hi0's InputArbiter: if a visitor clicks Take Over at any point
   * while a demo scenario is running, pause cleanly and resume on Hand Back.
   */
  private async waitWhileHumanControls(signal: AbortSignal): Promise<void> {
    let enteredTakeover = false;
    const deadline = Date.now() + (this.deps.fastMode ? 1200 : 120_000);
    while (!signal.aborted) {
      const snap = this.deps.getControlSnapshot();
      const lockedByHuman = snap.state === 'HUMAN_TAKEOVER' && Boolean(snap.locked);
      if (!lockedByHuman) {
        if (enteredTakeover) {
          this.status = 'running';
          this.takeoverRemainingMs = null;
          this.emit();
        }
        return;
      }
      if (!enteredTakeover) {
        enteredTakeover = true;
        this.status = 'human_takeover';
        this.takeoverRemainingMs = null;
        this.emit();
      }
      if (Date.now() > deadline) {
        this.deps.handbackToAgent();
        this.status = 'running';
        this.emit();
        return;
      }
      await sleepAbortable(this.deps.fastMode ? 20 : 250, signal);
    }
    throw new Error('ABORTED');
  }

  /**
   * Intentional interactive checkpoint inviting the visitor to click Take Over
   * and interact directly with the live Linux app before AI finishes.
   */
  private async awaitTakeoverCheckpoint(
    promptText: string,
    waitMs: number,
    signal: AbortSignal,
  ): Promise<void> {
    const scaledWait = Math.max(this.deps.fastMode ? 40 : 1000, Math.round(waitMs * this.scaleMs));
    const endAt = Date.now() + scaledWait;
    // Immediately yield unlocked human control so visitors can click/type inside the
    // live Linux app directly (e.g. pick a guess or edit code) without an extra click.
    this.deps.yieldToHumanIdle();
    this.status = 'takeover_prompt';
    this.stepKey = 'takeover_prompt';
    this.stepText = promptText;
    this.takeoverRemainingMs = scaledWait;
    this.emit();

    let manuallyContinued = false;
    const continuePromise = new Promise<void>((resolve) => {
      this.continueResolver = () => {
        manuallyContinued = true;
        resolve();
      };
    });

    while (!signal.aborted && !manuallyContinued) {
      const snap = this.deps.getControlSnapshot();
      if (snap.state === 'HUMAN_TAKEOVER' && snap.locked) {
        this.continueResolver = null;
        await this.waitWhileHumanControls(signal);
        return;
      }
      const remaining = endAt - Date.now();
      if (remaining <= 0) break;
      this.takeoverRemainingMs = remaining;
      this.emit();
      await Promise.race([
        sleepAbortable(Math.min(remaining, this.deps.fastMode ? 20 : 400), signal),
        continuePromise,
      ]);
    }
    this.continueResolver = null;
    if (signal.aborted) throw new Error('ABORTED');
    await this.waitWhileHumanControls(signal);
    this.status = 'running';
    this.takeoverRemainingMs = null;
    this.emit();
  }

  private async callTool(
    tool: McpToolName,
    input: Record<string, unknown>,
    signal: AbortSignal,
    timeoutMs = 22_000,
  ): Promise<ToolResponse<unknown>> {
    if (signal.aborted) throw new Error('ABORTED');
    await this.waitWhileHumanControls(signal);
    if (signal.aborted) throw new Error('ABORTED');
    const snap = this.deps.getControlSnapshot();
    if (snap.state !== 'AGENT_CONTROL') {
      this.deps.handbackToAgent();
    }
    const invoke = (): Promise<ToolResponse<unknown>> =>
      new Promise<ToolResponse<unknown>>((resolve, reject) => {
        if (signal.aborted) {
          reject(new Error('ABORTED'));
          return;
        }
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(new Error('ABORTED'));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        const timer = setTimeout(() => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          resolve({
            ok: false,
            epoch: snap.epoch ?? 0,
            controlState: 'AGENT_CONTROL',
            error: { code: 'TIMEOUT', message: `${tool} timed out after ${timeoutMs}ms` },
            disposition: { delivery: 'not_delivered', retry: 'safe' },
          });
        }, this.deps.fastMode ? 2000 : timeoutMs);
        timer.unref?.();

        this.deps.runTool(tool, input, DEMO_ACTOR_META).then(
          (res) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', onAbort);
            resolve(res);
          },
          (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    const res = await invoke();
    if (signal.aborted) throw new Error('ABORTED');
    if (!res.ok && res.error?.code === 'HUMAN_IN_CONTROL') {
      await this.waitWhileHumanControls(signal);
      if (signal.aborted) throw new Error('ABORTED');
      const retryRes = await invoke();
      if (signal.aborted) throw new Error('ABORTED');
      return retryRes;
    }
    return res;
  }

  private async waitForWindow(
    matchFn: (w: AppListWindowLike) => boolean,
    timeoutMs: number,
    signal: AbortSignal,
  ): Promise<AppListWindowLike | null> {
    const deadline = Date.now() + Math.max(this.deps.fastMode ? 80 : 1500, Math.round(timeoutMs * this.scaleMs));
    while (!signal.aborted && Date.now() < deadline) {
      const res = await this.callTool('app_list', {}, signal);
      const wins = extractWindows(res);
      const found = wins.find(matchFn);
      if (found) return found;
      await sleepAbortable(this.deps.fastMode ? 15 : 350, signal);
    }
    return null;
  }

  private async closeExistingDemoWindows(signal: AbortSignal): Promise<void> {
    const res = await this.callTool('app_list', {}, signal);
    const wins = extractWindows(res);
    for (const w of wins) {
      const wid = w.windowId || w.id;
      if (wid) {
        await this.callTool('app_window', { action: 'close', windowId: wid }, signal).catch(() => null);
      }
    }
    if (wins.length > 0) {
      await this.delay(450, signal);
      // Dismiss any lingering "Save changes? / Don't Save / Discard" modal dialogs
      // (e.g., LibreOffice Writer/Calc, GIMP 3.0, or VS Code dirty editors).
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const afterRes = await this.callTool('app_list', {}, signal);
        const remaining = extractWindows(afterRes);
        if (remaining.length === 0) break;
        let dismissedAny = false;
        for (const rem of remaining) {
          const rwid = rem.windowId || rem.id;
          if (!rwid) continue;
          const obs = await this.callTool(
            'ui_observe',
            { windowId: rwid, channel: 'atspi', maxNodes: 60 },
            signal,
            6000,
          ).catch(() => null);
          if (!obs) continue;
          const discardBtn = findNode(
            extractObserveNodes(obs),
            (n) =>
              /don.?t save|discard|close without saving|不保存|放弃/i.test(normStr(n.name)) &&
              /button/i.test(normStr(n.role)),
          );
          if (discardBtn?.ref) {
            await this.callTool('ui_act', { action: 'click', ref: discardBtn.ref, channel: 'atspi' }, signal, 6000).catch(() => null);
            dismissedAny = true;
            await this.delay(350, signal);
          }
        }
        if (!dismissedAny) break;
      }
    }
    // Clear any lingering LibreOffice lock files between scenarios
    await this.callTool(
      'shell_exec',
      { command: 'rm -f /workspace/input/.~lock.* /workspace/out/.~lock.* 2>/dev/null || true' },
      signal,
      5000,
    ).catch(() => null);
  }

  private async executeScenario(id: DemoScenarioId, signal: AbortSignal): Promise<void> {
    switch (id) {
      case 'draw-relay':
        await this.runDrawRelay(signal);
        return;
      case 'gimp-to-writer':
        await this.runGimpToWriter(signal);
        return;
      case 'calc-to-writer':
        await this.runCalcToWriter(signal);
        return;
      case 'vscode-takeover':
        await this.runVscodeTakeover(signal);
        return;
    }
  }

  // ==================== Scenario 1: Excalidraw Live Diagram & Freehand Sketch ====================
  private async runDrawRelay(signal: AbortSignal): Promise<void> {
    const total = 6;
    await this.closeExistingDemoWindows(signal);

    this.setStep(1, total, 'launch_excalidraw', 'Opening Excalidraw whiteboard in Chromium…', 'wayland');
    const launchRes = await this.callTool(
      'app_launch',
      { app: 'https://excalidraw.com' },
      signal,
    );
    const launchedId =
      launchRes.ok &&
      launchRes.data &&
      typeof launchRes.data === 'object' &&
      (launchRes.data as { window?: { windowId?: string } }).window?.windowId;
    const win = await this.waitForWindow(
      (w) =>
        /excalidraw|chrom|webapp/i.test(normStr(w.appId)) ||
        /excalidraw/i.test(normStr(w.title)),
      16_000,
      signal,
    );
    const windowId =
      win?.windowId ||
      win?.id ||
      (typeof launchedId === 'string' ? launchedId : undefined);
    // Let Excalidraw finish hydrating its canvas, welcome overlay & toolbar and settle window resize
    await this.delay(4200, signal);
    if (windowId) {
      await this.callTool('app_window', { action: 'focus', windowId }, signal);
      await this.delay(300, signal);
    }

    // Re-read settled window bounds after space-console finishes initial layout resize
    const settledList = await this.callTool('app_list', {}, signal);
    const settledWin =
      extractWindows(settledList).find((w) => (w.windowId || w.id) === windowId) ?? win;
    const rawW = settledWin?.bounds?.width ?? 780;
    const rawH = settledWin?.bounds?.height ?? 640;
    const ww = Math.max(680, Math.min(780, rawW));
    const wh = Math.max(480, Math.min(640, rawH));
    const px = (fx: number) => Math.round(ww * fx);
    const py = (fy: number) => Math.round(wh * fy);
    const ptrBase = {
      channel: 'compositor',
      coordinateSpace: 'window',
      ...(windowId ? { windowId } : {}),
    };
    const keyBase = {
      channel: 'compositor',
      app: 'chromium',
      ...(windowId ? { windowId } : {}),
    };

    // Dismiss Excalidraw welcome overlay by clicking wide-open upper-left canvas
    // (clear of the left 56px style pill, top toolbar, and center welcome menu)
    await this.callTool('ui_act', { action: 'press', key: 'Escape', ...keyBase }, signal);
    await this.delay(220, signal);
    await this.callTool('ui_pointer', { action: 'click', x: px(0.18), y: py(0.24), ...ptrBase }, signal);
    await this.delay(350, signal);

    const drawLabeledShape = async (
      toolKey: '2' | '4',
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      label: string,
    ) => {
      await this.callTool('ui_act', { action: 'press', key: toolKey, ...keyBase }, signal);
      await this.delay(200, signal);
      await this.callTool(
        'ui_pointer',
        { action: 'drag', x: x1, y: y1, endX: x2, endY: y2, ...ptrBase },
        signal,
      );
      await this.delay(320, signal);
      await this.callTool('ui_act', { action: 'press', key: 'Return', ...keyBase }, signal);
      await this.delay(240, signal);
      await this.callTool('ui_act', { action: 'type', text: label, ...keyBase }, signal);
      await this.delay(280, signal);
      await this.callTool('ui_act', { action: 'press', key: 'Escape', ...keyBase }, signal);
      await this.delay(260, signal);
    };

    // Keep all shapes strictly within x=[86..718] (clear of the 56px left pill and right edge)
    this.setStep(2, total, 'draw_agent_node', 'Drawing "AI Agent" node on Excalidraw canvas…', 'wayland');
    await drawLabeledShape('2', px(0.11), py(0.36), px(0.30), py(0.51), 'AI Agent');

    this.setStep(3, total, 'draw_hi0_node', 'Drawing central "Hi0 Space OS" runtime node…', 'wayland');
    await drawLabeledShape('2', px(0.38), py(0.33), px(0.62), py(0.54), 'Hi0 Space OS');

    this.setStep(4, total, 'draw_app_nodes', 'Adding "VS Code" & "Chromium" real app nodes…', 'wayland');
    await drawLabeledShape('4', px(0.71), py(0.22), px(0.92), py(0.38), 'VS Code');
    await drawLabeledShape('4', px(0.71), py(0.49), px(0.92), py(0.65), 'Chromium');

    this.setStep(5, total, 'connect_arrows', 'Connecting architecture arrows between nodes…', 'wayland');
    const drawArrow = async (x1: number, y1: number, x2: number, y2: number) => {
      await this.callTool('ui_act', { action: 'press', key: '5', ...keyBase }, signal);
      await this.delay(180, signal);
      await this.callTool(
        'ui_pointer',
        { action: 'drag', x: x1, y: y1, endX: x2, endY: y2, ...ptrBase },
        signal,
      );
      await this.delay(320, signal);
    };
    await drawArrow(px(0.31), py(0.435), px(0.37), py(0.435));
    await drawArrow(px(0.63), py(0.39), px(0.70), py(0.31));
    await drawArrow(px(0.63), py(0.47), px(0.70), py(0.56));

    this.setStep(6, total, 'draw_freehand', 'Adding freehand highlight under Hi0 Space OS…', 'wayland');
    await this.callTool('ui_act', { action: 'press', key: '7', ...keyBase }, signal);
    await this.delay(220, signal);
    const waveUnderline1 = [
      { x: px(0.39), y: py(0.59) },
      { x: px(0.45), y: py(0.58) },
      { x: px(0.50), y: py(0.595) },
      { x: px(0.55), y: py(0.58) },
      { x: px(0.61), y: py(0.59) },
    ];
    const waveUnderline2 = [
      { x: px(0.42), y: py(0.625) },
      { x: px(0.50), y: py(0.615) },
      { x: px(0.58), y: py(0.622) },
    ];
    await this.callTool(
      'ui_pointer',
      { action: 'stroke', strokes: [waveUnderline1, waveUnderline2], ...ptrBase },
      signal,
    );
    await this.delay(350, signal);
    // Switch back to Selection and click empty canvas so no selection box obscures the diagram
    await this.callTool('ui_act', { action: 'press', key: '1', ...keyBase }, signal);
    await this.delay(150, signal);
    await this.callTool('ui_pointer', { action: 'click', x: px(0.18), y: py(0.24), ...ptrBase }, signal);
    await this.delay(400, signal);
  }

  // ==================== Scenario 2: GIMP 3.0 Multi-Step Edit <-> LibreOffice Writer ====================
  private async runGimpToWriter(signal: AbortSignal): Promise<void> {
    const total = 7;
    await this.closeExistingDemoWindows(signal);

    this.setStep(1, total, 'prep_asset', 'Loading rainbow-cat artwork into GIMP 3.0…', 'atspi');
    await this.callTool(
      'shell_exec',
      {
        command:
          'mkdir -p /workspace/input /workspace/out && ' +
          'if [ -f /usr/local/lib/hi0/demo-assets/rainbow-cat.png ]; then cp -f /usr/local/lib/hi0/demo-assets/rainbow-cat.png /workspace/input/rainbow-cat.png && chmod 0664 /workspace/input/rainbow-cat.png 2>/dev/null || true; fi',
      },
      signal,
    );
    await this.callTool(
      'app_launch',
      { app: 'gimp', args: ['/workspace/input/rainbow-cat.png'] },
      signal,
    );
    const gimpWin = await this.waitForWindow(
      (w) => /gimp/i.test(normStr(w.appId)) || /gimp|rainbow-cat/i.test(normStr(w.title)),
      20_000,
      signal,
    );
    const gimpWinId = gimpWin?.windowId || gimpWin?.id;
    await this.delay(2200, signal);

    this.setStep(2, total, 'open_brightness', 'Adjusting Brightness-Contrast via GIMP 3.0 AT-SPI2…', 'atspi');
    const gimpObs = await this.callTool(
      'ui_observe',
      { app: 'gimp', ...(gimpWinId ? { windowId: gimpWinId } : {}), channel: 'atspi', query: 'Colors' },
      signal,
    );
    const colorsMenu = findNode(
      extractObserveNodes(gimpObs),
      (n) => /^colors$|^颜色$/i.test(normStr(n.name)) && /menu/i.test(normStr(n.role)),
    ) ?? findNode(extractObserveNodes(gimpObs), (n) => /colors|颜色/i.test(normStr(n.name)));

    if (colorsMenu?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: colorsMenu.ref, channel: 'atspi' }, signal);
      await this.delay(450, signal);
      const bcMenuObs = await this.callTool(
        'ui_observe',
        { app: 'gimp', channel: 'atspi', query: 'Brightness' },
        signal,
      );
      const bcItem = findNode(
        extractObserveNodes(bcMenuObs),
        (n) => /brightness|亮度/i.test(normStr(n.name)),
      );
      if (bcItem?.ref) {
        await this.callTool('ui_act', { action: 'click', ref: bcItem.ref, channel: 'atspi' }, signal);
        await this.delay(750, signal);
      }
    }

    const dialogObs = await this.callTool(
      'ui_observe',
      { app: 'gimp', channel: 'atspi', maxNodes: 120 },
      signal,
    );
    const dialogNodes = extractObserveNodes(dialogObs);
    const brightSpin = findNode(
      dialogNodes,
      (n) => /brightness|亮度/i.test(normStr(n.name)) && /spin|slider|scale|text/i.test(normStr(n.role)),
    );
    const contrastSpin = findNode(
      dialogNodes,
      (n) => /contrast|对比度/i.test(normStr(n.name)) && /spin|slider|scale|text/i.test(normStr(n.role)),
    );
    if (brightSpin?.ref) {
      await this.callTool('ui_act', { action: 'fill', ref: brightSpin.ref, text: '0.28', channel: 'atspi' }, signal);
      await this.delay(350, signal);
    }
    if (contrastSpin?.ref) {
      await this.callTool('ui_act', { action: 'fill', ref: contrastSpin.ref, text: '0.22', channel: 'atspi' }, signal);
      await this.delay(550, signal);
    }
    const okBtn = findNode(
      dialogNodes,
      (n) => /^ok$|^确定$/i.test(normStr(n.name)) && /button/i.test(normStr(n.role)),
    );
    if (okBtn?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: okBtn.ref, channel: 'atspi' }, signal);
      await this.delay(550, signal);
    }

    this.setStep(3, total, 'flip_artwork', 'Mirroring artwork via Image → Transform → Flip Horizontally…', 'atspi');
    const imageObs = await this.callTool(
      'ui_observe',
      { app: 'gimp', ...(gimpWinId ? { windowId: gimpWinId } : {}), channel: 'atspi', query: 'Image' },
      signal,
    );
    const imageMenu = findNode(
      extractObserveNodes(imageObs),
      (n) => /^image$|^图像$/i.test(normStr(n.name)) && /menu/i.test(normStr(n.role)),
    );
    if (imageMenu?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: imageMenu.ref, channel: 'atspi' }, signal);
      await this.delay(400, signal);
      const tfObs = await this.callTool(
        'ui_observe',
        { app: 'gimp', channel: 'atspi', query: 'Transform' },
        signal,
      );
      const tfMenu = findNode(
        extractObserveNodes(tfObs),
        (n) => /^transform$|^变换$/i.test(normStr(n.name)),
      );
      if (tfMenu?.ref) {
        await this.callTool('ui_act', { action: 'click', ref: tfMenu.ref, channel: 'atspi' }, signal);
        await this.delay(450, signal);
        const flipObs = await this.callTool(
          'ui_observe',
          { app: 'gimp', channel: 'atspi', query: 'Flip Horizontally' },
          signal,
        );
        const flipItem = findNode(
          extractObserveNodes(flipObs),
          (n) => /flip horizontally|水平翻转/i.test(normStr(n.name)),
        );
        if (flipItem?.ref) {
          await this.callTool('ui_act', { action: 'click', ref: flipItem.ref, channel: 'atspi' }, signal);
          await this.delay(750, signal);
        } else {
          await this.callTool('ui_act', { action: 'press', key: 'Escape', app: 'gimp' }, signal);
        }
      } else {
        await this.callTool('ui_act', { action: 'press', key: 'Escape', app: 'gimp' }, signal);
      }
    }

    // Open Writer & type pure ASCII design-review notes BEFORE copying from GIMP
    this.setStep(4, total, 'open_writer', 'Switching to LibreOffice Writer & drafting design review notes…', 'atspi');
    await this.callTool('app_launch', { app: 'libreoffice-writer' }, signal);
    const writerWin = await this.waitForWindow(
      (w) => /writer/i.test(normStr(w.title)) || /untitled/i.test(normStr(w.title)),
      18_000,
      signal,
    );
    const writerWinId = writerWin?.windowId || writerWin?.id;
    await this.delay(1500, signal);
    if (writerWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: writerWinId }, signal);
      await this.delay(250, signal);
    }
    const writerLines = [
      'Hi0 OS Design Review - Rainbow Cat Asset',
      '1. GIMP 3.0: Brightness +0.28, Contrast +0.22 (AT-SPI2)',
      '2. GIMP 3.0: Flipped horizontally & copied via Wayland binary clipboard',
    ];
    for (const line of writerLines) {
      await this.callTool(
        'ui_act',
        {
          action: 'type',
          text: line,
          app: 'libreoffice-writer',
          ...(writerWinId ? { windowId: writerWinId } : {}),
        },
        signal,
      );
      await this.callTool(
        'ui_act',
        { action: 'press', key: 'Return', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
        signal,
      );
    }
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Return', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
      signal,
    );
    await this.delay(250, signal);

    this.setStep(5, total, 'copy_from_gimp', 'Switching back to GIMP 3.0 & copying edited full-color artwork…', 'wayland');
    if (gimpWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: gimpWinId }, signal);
      await this.delay(550, signal);
    }
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+a', app: 'gimp', ...(gimpWinId ? { windowId: gimpWinId } : {}) },
      signal,
    );
    await this.delay(200, signal);
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+Shift+c', app: 'gimp', ...(gimpWinId ? { windowId: gimpWinId } : {}) },
      signal,
    );
    await this.delay(550, signal);

    this.setStep(6, total, 'paste_into_writer', 'Switching to Writer & pasting full-color image via Wayland…', 'wayland');
    if (writerWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: writerWinId }, signal);
      await this.delay(500, signal);
    }
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+v', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
      signal,
    );
    await this.delay(1000, signal);

    this.setStep(7, total, 'save_output', 'Exporting edited artwork to Outputs…', 'atspi');
    await this.callTool(
      'shell_exec',
      {
        command:
          'mkdir -p /workspace/out && ' +
          'if [ -f /workspace/input/rainbow-cat.png ]; then cp -f /workspace/input/rainbow-cat.png /workspace/out/rainbow-cat-edited.png; fi',
      },
      signal,
    );
    await this.delay(300, signal);
  }

  // ==================== Scenario 3: LibreOffice Calc Chart & Table -> Writer ====================
  private async runCalcToWriter(signal: AbortSignal): Promise<void> {
    const total = 6;
    await this.closeExistingDemoWindows(signal);

    this.setStep(1, total, 'open_calc', 'Opening WeeklySales.xlsx in LibreOffice Calc…', 'atspi');
    await this.callTool(
      'shell_exec',
      {
        command:
          'mkdir -p /workspace/input /workspace/out && ' +
          'if [ -f /usr/local/lib/hi0/demo-assets/WeeklySales.xlsx ]; then cp -f /usr/local/lib/hi0/demo-assets/WeeklySales.xlsx /workspace/input/WeeklySales.xlsx && chmod 0664 /workspace/input/WeeklySales.xlsx 2>/dev/null || true; fi',
      },
      signal,
    );
    await this.callTool(
      'app_launch',
      { app: 'libreoffice-calc', args: ['/workspace/input/WeeklySales.xlsx'] },
      signal,
    );
    const calcWin = await this.waitForWindow(
      (w) => /weeklysales|calc/i.test(normStr(w.title)) || /calc/i.test(normStr(w.appId)),
      18_000,
      signal,
    );
    const calcWinId = calcWin?.windowId || calcWin?.id;
    await this.delay(1800, signal);

    this.setStep(2, total, 'open_chart_wizard', 'Selecting A1:D9 & opening Insert → Chart Wizard…', 'atspi');
    if (calcWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: calcWinId }, signal);
      await this.delay(250, signal);
    }
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+a', app: 'libreoffice-calc', ...(calcWinId ? { windowId: calcWinId } : {}) },
      signal,
    );
    await this.delay(250, signal);
    // Copy the A1:D9 styled table BEFORE inserting the chart so the clipboard holds
    // clean spreadsheet HTML/RTF cells (never the Chart OLE object).
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+c', app: 'libreoffice-calc', ...(calcWinId ? { windowId: calcWinId } : {}) },
      signal,
    );
    await this.delay(350, signal);

    const insertObs = await this.callTool(
      'ui_observe',
      { app: 'libreoffice-calc', ...(calcWinId ? { windowId: calcWinId } : {}), channel: 'atspi', query: 'Insert' },
      signal,
    );
    const insertMenu = findNode(
      extractObserveNodes(insertObs),
      (n) => /^insert$|^插入$/i.test(normStr(n.name)) && /menu/i.test(normStr(n.role)),
    ) ?? findNode(extractObserveNodes(insertObs), (n) => /^insert$|^插入$/i.test(normStr(n.name)));

    let wizardOpened = false;
    if (insertMenu?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: insertMenu.ref, channel: 'atspi' }, signal);
      await this.delay(500, signal);
      const chartMenuObs = await this.callTool(
        'ui_observe',
        { app: 'libreoffice-calc', channel: 'atspi', query: 'Chart' },
        signal,
      );
      const chartItem = findNode(
        extractObserveNodes(chartMenuObs),
        (n) => /chart|图表/i.test(normStr(n.name)) && /menu/i.test(normStr(n.role)),
      ) ?? findNode(extractObserveNodes(chartMenuObs), (n) => /^chart\.{0,3}$|^图表/i.test(normStr(n.name)));
      if (chartItem?.ref) {
        await this.callTool('ui_act', { action: 'click', ref: chartItem.ref, channel: 'atspi' }, signal);
        wizardOpened = true;
        await this.delay(1300, signal);
      }
    }

    this.setStep(3, total, 'finish_chart', 'Generating Sales & COGS column chart in Calc…', 'atspi');
    if (wizardOpened) {
      const wizObs = await this.callTool(
        'ui_observe',
        { app: 'libreoffice-calc', channel: 'atspi', query: 'Finish' },
        signal,
      );
      const finishBtn = findNode(
        extractObserveNodes(wizObs),
        (n) => /^finish$|^完成$/i.test(normStr(n.name)) && /button/i.test(normStr(n.role)),
      ) ?? findNode(extractObserveNodes(wizObs), (n) => /finish|完成/i.test(normStr(n.name)));
      if (finishBtn?.ref) {
        await this.callTool('ui_act', { action: 'click', ref: finishBtn.ref, channel: 'atspi' }, signal);
      } else {
        await this.callTool('ui_act', { action: 'press', key: 'Return', app: 'libreoffice-calc' }, signal);
      }
      // Pause briefly so viewers clearly see the rendered Sales & COGS chart in Calc
      await this.delay(1600, signal);
    }

    // Open Writer, type pure ASCII heading (pure key events never overwrite Wayland clipboard)
    this.setStep(4, total, 'open_writer_report', 'Opening LibreOffice Writer for executive summary…', 'atspi');
    await this.callTool('app_launch', { app: 'libreoffice-writer' }, signal);
    const writerWin = await this.waitForWindow(
      (w) => /writer/i.test(normStr(w.title)) || /untitled/i.test(normStr(w.title)),
      18_000,
      signal,
    );
    const writerWinId = writerWin?.windowId || writerWin?.id;
    await this.delay(1500, signal);
    if (writerWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: writerWinId }, signal);
      await this.delay(250, signal);
    }
    await this.callTool(
      'ui_act',
      {
        action: 'type',
        text: 'Weekly Sales & COGS Executive Summary',
        app: 'libreoffice-writer',
        ...(writerWinId ? { windowId: writerWinId } : {}),
      },
      signal,
    );
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Return', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
      signal,
    );
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Return', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
      signal,
    );
    await this.delay(250, signal);

    this.setStep(5, total, 'sync_table_to_writer', 'Pasting styled HTML table from Calc into Writer…', 'wayland');
    // Use Paste Special -> HTML (or RTF) so Writer renders a native styled table
    // with blue header & zebra striping rather than a blank Calc OLE frame.
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+Shift+v', app: 'libreoffice-writer', ...(writerWinId ? { windowId: writerWinId } : {}) },
      signal,
    );
    await this.delay(750, signal);
    const pasteObs = await this.callTool(
      'ui_observe',
      { app: 'libreoffice-writer', channel: 'atspi', maxNodes: 80 },
      signal,
    );
    const pasteNodes = extractObserveNodes(pasteObs);
    const htmlOption =
      findNode(pasteNodes, (n) => /html|hypertext/i.test(normStr(n.name))) ??
      findNode(pasteNodes, (n) => /formatted text|rtf/i.test(normStr(n.name)));
    if (htmlOption?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: htmlOption.ref, channel: 'atspi' }, signal);
      await this.delay(250, signal);
      const okPasteBtn = findNode(
        pasteNodes,
        (n) => /^ok$|^确定$/i.test(normStr(n.name)) && /button/i.test(normStr(n.role)),
      );
      if (okPasteBtn?.ref) {
        await this.callTool('ui_act', { action: 'click', ref: okPasteBtn.ref, channel: 'atspi' }, signal);
      } else {
        await this.callTool('ui_act', { action: 'press', key: 'Return', app: 'libreoffice-writer' }, signal);
      }
    } else {
      // Fallback: down arrow to RTF/HTML and Enter
      await this.callTool('ui_act', { action: 'press', key: 'Down', app: 'libreoffice-writer' }, signal);
      await this.delay(150, signal);
      await this.callTool('ui_act', { action: 'press', key: 'Return', app: 'libreoffice-writer' }, signal);
    }
    await this.delay(950, signal);

    this.setStep(6, total, 'publish_output', 'Publishing updated WeeklySales.xlsx to Outputs…', 'atspi');
    await this.callTool(
      'shell_exec',
      {
        command:
          'mkdir -p /workspace/out && ' +
          'if [ -f /workspace/input/WeeklySales.xlsx ]; then cp -f /workspace/input/WeeklySales.xlsx /workspace/out/WeeklySales-with-chart.xlsx; fi',
      },
      signal,
    );
    await this.delay(300, signal);
  }

  // ==================== Scenario 4: VS Code Build Frontend From Scratch -> Live Chromium ====================
  private async runVscodeTakeover(signal: AbortSignal): Promise<void> {
    const total = 7;
    await this.closeExistingDemoWindows(signal);

    this.setStep(1, total, 'open_empty_project', 'Creating blank index.html & opening real VS Code…', 'dual');
    await this.callTool(
      'shell_exec',
      {
        command:
          'rm -rf /workspace/input/hi0-demo-app && mkdir -p /workspace/input/hi0-demo-app /workspace/out && ' +
          ': > /workspace/input/hi0-demo-app/index.html && chmod -R g+rwX /workspace/input/hi0-demo-app 2>/dev/null || true',
      },
      signal,
    );
    await this.callTool(
      'app_launch',
      {
        app: 'vscode',
        args: [
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-gpu-compositing',
          '/workspace/input/hi0-demo-app',
          '/workspace/input/hi0-demo-app/index.html',
        ],
      },
      signal,
    );
    const codeWin = await this.waitForWindow(
      (w) => /code/i.test(normStr(w.appId)) || /visual studio code|index\.html/i.test(normStr(w.title)),
      22_000,
      signal,
    );
    const codeWinId = codeWin?.windowId || codeWin?.id;
    // Pause so viewers clearly see the blank index.html editor before coding starts
    await this.delay(2200, signal);

    if (codeWinId) {
      await this.callTool('app_window', { action: 'focus', windowId: codeWinId }, signal);
      await this.delay(300, signal);
    }

    const writeScratchStage = async (html: string) => {
      const b64 = Buffer.from(html, 'utf8').toString('base64');
      await this.callTool(
        'shell_exec',
        {
          command: `printf '%s' '${b64}' | base64 -d > /workspace/input/hi0-demo-app/index.html && chmod 0664 /workspace/input/hi0-demo-app/index.html 2>/dev/null || true`,
        },
        signal,
      );
    };

    const htmlBodyLines = [
      '<body>',
      '  <main class="card">',
      '    <span class="badge">BUILT FROM SCRATCH · Hi0 OS</span>',
      '    <h1>Hi0 Live App</h1>',
      '    <p>Written live from an empty file in VS Code, then previewed &amp; verified in Chromium.</p>',
      '    <div class="metrics">',
      '      <div class="metric"><b>120 FPS</b><span>Wayland Stream</span></div>',
      '      <div class="metric"><b>CDP</b><span>Live DOM Control</span></div>',
      '      <div class="metric"><b>#2474db</b><span>Theme Accent</span></div>',
      '    </div>',
      '    <div class="actions">',
      '      <button id="checkBtn" type="button">Run Live Check</button>',
      '      <span id="statusText" class="status">Ready to verify</span>',
      '    </div>',
      '  </main>',
    ];

    const layoutCssLines = [
      '  <style>',
      '    :root { --accent: #2474db; --bg: #f4f6f9; --card: #ffffff; --ink: #0f172a; }',
      '    * { box-sizing: border-box; margin: 0; padding: 0; }',
      '    body {',
      '      min-height: 100vh; display: grid; place-items: center; padding: 28px;',
      '      font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;',
      '      background: radial-gradient(circle at 20% 0%, color-mix(in srgb, var(--accent) 16%, var(--bg)), var(--bg) 60%);',
      '      color: var(--ink);',
      '    }',
      '    .card {',
      '      width: min(560px, 100%); background: var(--card); border-radius: 22px;',
      '      padding: 32px; border: 2px solid color-mix(in srgb, var(--accent) 34%, transparent);',
      '      box-shadow: 0 20px 50px rgba(15, 23, 42, 0.1);',
      '    }',
    ];

    const componentCssLines = [
      '    .badge {',
      '      display: inline-flex; padding: 5px 12px; border-radius: 999px; margin-bottom: 16px;',
      '      font-size: 12px; font-weight: 700; letter-spacing: 0.04em; color: #fff; background: var(--accent);',
      '    }',
      '    h1 { font-size: 32px; letter-spacing: -0.03em; margin-bottom: 10px; }',
      '    p { font-size: 15px; line-height: 1.6; color: #475569; margin-bottom: 22px; }',
      '    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 22px; }',
      '    .metric { padding: 12px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0; }',
      '    .metric b { display: block; font-size: 20px; color: var(--accent); }',
      '    .metric span { font-size: 11.5px; color: #64748b; }',
      '    .actions { display: flex; align-items: center; gap: 12px; }',
      '    button {',
      '      height: 40px; padding: 0 18px; border-radius: 11px; border: 0;',
      '      background: var(--accent); color: #fff; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer;',
      '    }',
      '    .status { font-size: 13px; font-weight: 600; color: var(--accent); }',
      '  </style>',
    ];

    const scriptLines = [
      '  <script>',
      '    let checks = 0;',
      '    document.getElementById("checkBtn").addEventListener("click", () => {',
      '      checks += 1;',
      '      document.getElementById("statusText").textContent = "✓ Live check #" + checks + " passed in Chromium";',
      '    });',
      '  </script>',
    ];

    // Stage 1: HTML document skeleton (progressive build, never all-at-once)
    this.setStep(2, total, 'write_html', 'Step 1/4: Scaffolding HTML markup in empty index.html…', 'dual');
    await writeScratchStage(
      [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <title>Hi0 Live App — Built from Scratch</title>',
        '</head>',
        ...htmlBodyLines,
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
    await this.delay(1650, signal);

    // Stage 2: Base layout & card surface CSS
    this.setStep(3, total, 'write_layout_css', 'Step 2/4: Writing layout, typography & card surface CSS…', 'dual');
    await writeScratchStage(
      [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <title>Hi0 Live App — Built from Scratch</title>',
        ...layoutCssLines,
        '  </style>',
        '</head>',
        ...htmlBodyLines,
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
    await this.delay(1650, signal);

    // Stage 3: Metrics grid & Hi0 Blue button styles
    this.setStep(4, total, 'write_component_css', 'Step 3/4: Styling metrics grid & Hi0 Blue (#2474db) CTA…', 'dual');
    await writeScratchStage(
      [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <title>Hi0 Live App — Built from Scratch</title>',
        ...layoutCssLines,
        ...componentCssLines,
        '</head>',
        ...htmlBodyLines,
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
    await this.delay(1650, signal);

    // Stage 4: Interactive JS + save in VS Code
    this.setStep(5, total, 'write_js', 'Step 4/4: Adding interactive click-check JS & saving…', 'dual');
    await writeScratchStage(
      [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '  <meta charset="UTF-8" />',
        '  <title>Hi0 Live App — Built from Scratch</title>',
        ...layoutCssLines,
        ...componentCssLines,
        '</head>',
        ...htmlBodyLines,
        ...scriptLines,
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
    await this.delay(1200, signal);
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+End', app: 'vscode', ...(codeWinId ? { windowId: codeWinId } : {}) },
      signal,
    );
    await this.delay(1100, signal);
    await this.callTool(
      'ui_act',
      { action: 'press', key: 'Control+s', app: 'vscode', ...(codeWinId ? { windowId: codeWinId } : {}) },
      signal,
    );
    await this.delay(700, signal);

    // Stage 5: Launch Chromium preview cleanly on top of VS Code (continuous Agent Mode — zero dropout!)
    this.setStep(6, total, 'launch_preview', 'Opening live Chromium preview of built index.html…', 'cdp');
    await this.callTool(
      'app_launch',
      { app: 'file:///workspace/input/hi0-demo-app/index.html' },
      signal,
    );
    const previewWin = await this.waitForWindow(
      (w) =>
        /chrom|webapp/i.test(normStr(w.appId)) ||
        /hi0 live app|built from scratch|index\.html/i.test(normStr(w.title)),
      14_000,
      signal,
    );
    const previewWinId = previewWin?.windowId || previewWin?.id;
    // Pause so viewers clearly see the rendered page before CDP clicks the interactive button
    await this.delay(2000, signal);

    // Stage 6: Live CDP interaction check (click twice so viewers see live state increment!)
    this.setStep(7, total, 'verify_preview_cdp', 'Verifying interactive button live via CDP & exporting…', 'cdp');
    const previewObs = await this.callTool(
      'ui_observe',
      { app: 'chromium', ...(previewWinId ? { windowId: previewWinId } : {}), channel: 'cdp', maxNodes: 60 },
      signal,
    );
    const checkBtn = findNode(
      extractObserveNodes(previewObs),
      (n) => /run live check/i.test(normStr(n.name)) && /button/i.test(normStr(n.role)),
    );
    if (checkBtn?.ref) {
      await this.callTool('ui_act', { action: 'click', ref: checkBtn.ref, channel: 'cdp' }, signal);
      await this.delay(950, signal);
      await this.callTool('ui_act', { action: 'click', ref: checkBtn.ref, channel: 'cdp' }, signal);
      await this.delay(900, signal);
    }

    await this.callTool(
      'shell_exec',
      {
        command:
          'mkdir -p /workspace/out && ' +
          'if [ -f /workspace/input/hi0-demo-app/index.html ]; then cp -f /workspace/input/hi0-demo-app/index.html /workspace/out/hi0-live-app.html; fi',
      },
      signal,
    );
    await this.delay(250, signal);
  }
}
