import {
  createHeadless,
  encodePNG,
  type Button,
  type Headless,
  type HeadlessWindow,
  type Key,
  type WindowRef,
} from 'wland/headless';

const KEY_ALIASES: Record<string, string> = {
  ctrl: 'ControlLeft',
  control: 'ControlLeft',
  controlleft: 'ControlLeft',
  controlright: 'ControlRight',
  shift: 'ShiftLeft',
  shiftleft: 'ShiftLeft',
  shiftright: 'ShiftRight',
  alt: 'AltLeft',
  option: 'AltLeft',
  altleft: 'AltLeft',
  altright: 'AltRight',
  meta: 'MetaLeft',
  cmd: 'MetaLeft',
  super: 'MetaLeft',
  metaleft: 'MetaLeft',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  esc: 'Escape',
  escape: 'Escape',
  backspace: 'Backspace',
  space: 'Space',
  up: 'ArrowUp',
  arrowup: 'ArrowUp',
  down: 'ArrowDown',
  arrowdown: 'ArrowDown',
  left: 'ArrowLeft',
  arrowleft: 'ArrowLeft',
  right: 'ArrowRight',
  arrowright: 'ArrowRight',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
};

export function normalizeKeyCombo(combo: string): Key[] {
  return combo
    .split('+')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (KEY_ALIASES[lower]) return KEY_ALIASES[lower];
      if (/^[a-z]$/i.test(part)) return `Key${part.toUpperCase()}`;
      if (/^[0-9]$/.test(part)) return `Digit${part}`;
      return part;
    });
}

export interface StripSlotRect {
  key: string;
  order: number;
  x: number;
  y: number;
  width: number;
  height: number;
  focused: boolean;
}

export interface AgentStageWindowSnapshot {
  key: string;
  appId: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
  order: number;
  commitSeq: number;
}

export interface AgentStageSnapshot {
  viewport: { width: number; height: number };
  focusedKey: string | null;
  commitSeq: number;
  windows: AgentStageWindowSnapshot[];
}

export function computeCenteredStripLayout(
  orderedKeys: readonly string[],
  focusedKey: string | null,
  viewport: { width: number; height: number } = { width: 1280, height: 800 },
): StripSlotRect[] {
  if (orderedKeys.length === 0) return [];
  const top = 36;
  const bottom = 84;
  const gap = 24;
  const height = Math.max(240, viewport.height - top - bottom);
  const rawSlotWidth =
    orderedKeys.length === 1
      ? Math.round(viewport.width * 0.8)
      : Math.round(viewport.width * 0.66);
  const slotWidth = rawSlotWidth - (rawSlotWidth % 2);
  const focusedIdx = Math.max(
    0,
    focusedKey ? orderedKeys.indexOf(focusedKey) : orderedKeys.length - 1,
  );
  const centerX = Math.round((viewport.width - slotWidth) / 2);

  return orderedKeys.map((key, idx) => ({
    key,
    order: idx,
    x: centerX + (idx - focusedIdx) * (slotWidth + gap),
    y: top,
    width: slotWidth,
    height,
    focused: idx === focusedIdx,
  }));
}

export class ShadowCompositor {
  private upstreamWsUrl: string;
  private readonly onWindowsSync?: (windows: HeadlessWindow[]) => void;
  private headless: Headless | null = null;
  private connecting: Promise<Headless> | null = null;
  private synced = false;
  private lastCommitAt = 0;
  private commitSeq = 0;
  private previewCache: { seq: number; at: number; png: Buffer } | null = null;
  private windowPreviewCache = new Map<string, { seq: number; at: number; png: Buffer }>();
  private stripOrder: string[] = [];
  private activeFocusKey: string | null = null;
  private manualGeometry = new Set<string>();
  private arranging = false;
  private arrangeTimer: ReturnType<typeof setTimeout> | null = null;
  private typeQueue: Promise<unknown> = Promise.resolve();

  constructor(options: {
    upstreamWsUrl: string;
    onWindowsSync?: (windows: HeadlessWindow[]) => void;
  }) {
    this.upstreamWsUrl = options.upstreamWsUrl;
    this.onWindowsSync = options.onWindowsSync;
  }

  setUpstreamWsUrl(url: string): void {
    this.upstreamWsUrl = url;
  }

  isConnected(): boolean {
    return this.headless !== null && this.synced;
  }

  async ensureConnected(timeoutMs = 5000): Promise<Headless> {
    if (this.headless && this.synced) {
      return this.headless;
    }
    if (this.connecting) {
      return this.connecting;
    }

    const job = (async () => {
      if (this.headless) {
        try {
          this.headless.dispose();
        } catch {
          // Ignore
        }
        this.headless = null;
        this.synced = false;
      }

      let resolveSync!: () => void;
      let rejectSync!: (err: Error) => void;
      const syncPromise = new Promise<void>((res, rej) => {
        resolveSync = res;
        rejectSync = rej;
      });

      const timer = setTimeout(() => {
        rejectSync(new Error('Timed out waiting for ShadowCompositor sync'));
      }, timeoutMs);

      let hl: Awaited<ReturnType<typeof createHeadless>> | null = null;
      hl = await createHeadless({
        link: this.upstreamWsUrl,
        width: 1280,
        height: 800,
        scale: 2,
        decorations: 'server',
        frameInterval: 16,
        background: [0, 0, 0, 0],
        onWindowsChange: () => {
          this.scheduleStripArrange();
          if (hl) this.onWindowsSync?.(hl.windows());
        },
        onEvent: (ev) => {
          if (ev.type === 'synced') {
            this.synced = true;
            this.arrangeStrip();
            clearTimeout(timer);
            resolveSync();
          } else if (ev.type === 'commit') {
            this.commitSeq += 1;
            this.lastCommitAt = Date.now();
          } else if (ev.type === 'close') {
            this.synced = false;
            if (hl && this.headless === hl) {
              this.headless = null;
            }
            if (ev.takenOver) {
              clearTimeout(timer);
              rejectSync(new Error('ShadowCompositor taken over by another viewer'));
            }
          } else if (ev.type === 'error') {
            clearTimeout(timer);
            rejectSync(new Error(ev.detail || 'ShadowCompositor link error'));
          }
        },
      });

      this.headless = hl;
      try {
        await syncPromise;
      } catch (err) {
        try {
          hl.dispose();
        } catch {
          // Ignore
        }
        if (this.headless === hl) {
          this.headless = null;
          this.synced = false;
        }
        throw err;
      }
      return hl;
    })();

    this.connecting = job;
    try {
      return await job;
    } finally {
      if (this.connecting === job) {
        this.connecting = null;
      }
    }
  }

  disconnect(): void {
    if (this.arrangeTimer) {
      clearTimeout(this.arrangeTimer);
      this.arrangeTimer = null;
    }
    this.connecting = null;
    this.synced = false;
    this.previewCache = null;
    this.windowPreviewCache.clear();
    if (this.headless) {
      try {
        this.headless.dispose();
      } catch {
        // Ignore
      }
      this.headless = null;
    }
  }

  private scheduleStripArrange(preferredFocusKey?: string): void {
    if (preferredFocusKey) {
      this.activeFocusKey = preferredFocusKey;
    }
    if (this.arranging) return;
    if (this.arrangeTimer) {
      clearTimeout(this.arrangeTimer);
    }
    this.arrangeTimer = setTimeout(() => {
      this.arrangeTimer = null;
      this.arrangeStrip(preferredFocusKey);
    }, 60);
  }

  arrangeStrip(preferredFocusKey?: string): StripSlotRect[] {
    const hl = this.headless;
    if (!hl || !this.synced || this.arranging) return [];

    const visible = hl.windows().filter((w) => !w.minimized && !w.hidden);
    const liveKeys = new Set(visible.map((w) => w.key));

    // Prune closed windows from stripOrder and manualGeometry
    this.stripOrder = this.stripOrder.filter((k) => liveKeys.has(k));
    for (const k of Array.from(this.manualGeometry)) {
      if (!liveKeys.has(k)) this.manualGeometry.delete(k);
    }

    // Insert newly opened windows right after currently focused slot (niri paradigm)
    const newlyOpened: string[] = [];
    for (const w of visible) {
      if (!this.stripOrder.includes(w.key)) {
        const anchorIdx = this.activeFocusKey ? this.stripOrder.indexOf(this.activeFocusKey) : -1;
        if (anchorIdx >= 0) {
          this.stripOrder.splice(anchorIdx + 1, 0, w.key);
        } else {
          this.stripOrder.push(w.key);
        }
        newlyOpened.push(w.key);
      }
    }

    if (this.stripOrder.length === 0) {
      this.activeFocusKey = null;
      return [];
    }

    const hlFocused = hl.focused();
    if (preferredFocusKey && liveKeys.has(preferredFocusKey)) {
      this.activeFocusKey = preferredFocusKey;
    } else if (newlyOpened.length > 0) {
      this.activeFocusKey = newlyOpened[newlyOpened.length - 1];
    } else if (hlFocused && liveKeys.has(hlFocused.key)) {
      this.activeFocusKey = hlFocused.key;
    } else if (!this.activeFocusKey || !liveKeys.has(this.activeFocusKey)) {
      this.activeFocusKey = this.stripOrder[this.stripOrder.length - 1];
    }

    const slots = computeCenteredStripLayout(this.stripOrder, this.activeFocusKey, {
      width: 1280,
      height: 800,
    });

    this.arranging = true;
    try {
      const byKey = new Map(visible.map((w) => [w.key, w]));
      for (const slot of slots) {
        const win = byKey.get(slot.key);
        if (!win) continue;
        // Respect explicit user/agent move or resize calls instead of snapping windows back to default strip slots.
        if (this.manualGeometry.has(slot.key)) continue;
        if (win.maximized) {
          try {
            hl.setMaximized(slot.key, false);
          } catch {
            // Ignore
          }
        }
        const needMove = Math.abs(win.x - slot.x) > 4 || Math.abs(win.y - slot.y) > 4;
        const needResize = Math.abs(win.width - slot.width) > 12 || Math.abs(win.height - slot.height) > 12;
        if (needResize) {
          hl.resize(slot.key, slot.width, slot.height);
        }
        if (needMove) {
          hl.move(slot.key, slot.x, slot.y);
        }
      }
      if (this.activeFocusKey && byKey.has(this.activeFocusKey)) {
        hl.raise(this.activeFocusKey);
      }
      hl.tick();
    } finally {
      this.arranging = false;
    }
    return slots;
  }

  getStageSnapshot(): AgentStageSnapshot | null {
    if (!this.headless || !this.synced) return null;
    const slots = this.arrangeStrip();
    const byKey = new Map(this.headless.windows().map((w) => [w.key, w]));
    const windows: AgentStageWindowSnapshot[] = [];
    for (const slot of slots) {
      const w = byKey.get(slot.key);
      if (!w) continue;
      const manual = this.manualGeometry.has(slot.key);
      windows.push({
        key: w.key,
        appId: w.appId,
        title: w.title || w.appId || 'Window',
        x: manual ? w.x : slot.x,
        y: manual ? w.y : slot.y,
        width: manual ? w.width : slot.width,
        height: manual ? w.height : slot.height,
        focused: slot.focused,
        minimized: w.minimized,
        maximized: w.maximized,
        order: slot.order,
        commitSeq: this.commitSeq,
      });
    }
    return {
      viewport: { width: 1280, height: 800 },
      focusedKey: this.activeFocusKey,
      commitSeq: this.commitSeq,
      windows,
    };
  }

  async getWindowPreviewPng(windowKey: string): Promise<Buffer | null> {
    if (!this.headless || !this.synced) return null;
    const win = this.headless.window(windowKey);
    if (!win || win.minimized || win.hidden) return null;
    const now = Date.now();
    const cached = this.windowPreviewCache.get(windowKey);
    if (cached && (cached.seq === this.commitSeq || now - cached.at < 260)) {
      return cached.png;
    }
    try {
      const { png } = await this.screenshotPng(windowKey, { scale: 2 });
      this.windowPreviewCache.set(windowKey, { seq: this.commitSeq, at: now, png });
      if (this.windowPreviewCache.size > 24) {
        const oldest = this.windowPreviewCache.keys().next().value;
        if (oldest) this.windowPreviewCache.delete(oldest);
      }
      return png;
    } catch {
      return null;
    }
  }

  windows(): HeadlessWindow[] {
    return this.headless && this.synced ? this.headless.windows() : [];
  }

  findWindow(query: { windowId?: string; app?: string } = {}): HeadlessWindow | undefined {
    if (!this.headless || !this.synced) return undefined;
    const list = this.headless.windows();
    if (query.windowId) {
      const exact = list.find((w) => w.key === query.windowId);
      if (exact) return exact;
    }
    if (query.app) {
      const needle = query.app.toLowerCase();
      const byApp =
        list.find((w) => w.appId.toLowerCase().includes(needle)) ??
        list.find((w) => w.title.toLowerCase().includes(needle));
      if (byApp) return byApp;
    }
    return this.headless.focused() ?? list.find((w) => !w.minimized && !w.hidden) ?? list[0];
  }

  async waitForWindow(appOrTitle: string, timeoutMs = 4000): Promise<HeadlessWindow | undefined> {
    const hl = await this.ensureConnected();
    const deadline = Date.now() + timeoutMs;
    const needle = appOrTitle.toLowerCase();
    while (Date.now() < deadline) {
      const found = hl
        .windows()
        .find(
          (w) =>
            w.appId.toLowerCase().includes(needle) || w.title.toLowerCase().includes(needle),
        );
      if (found) return found;
      await new Promise((r) => setTimeout(r, 120));
    }
    return undefined;
  }

  async waitForSettle(quietMs = 200, timeoutMs = 5000): Promise<boolean> {
    await this.ensureConnected();
    const deadline = Date.now() + timeoutMs;
    const startedSeq = this.commitSeq;
    while (Date.now() < deadline) {
      const elapsedSinceCommit = Date.now() - this.lastCommitAt;
      if (this.commitSeq > startedSeq && elapsedSinceCommit >= quietMs) {
        return true;
      }
      if (elapsedSinceCommit >= quietMs && Date.now() - (deadline - timeoutMs) >= quietMs) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 60));
    }
    return false;
  }

  async windowAction(
    query: { windowId?: string; app?: string },
    action: 'focus' | 'move' | 'resize' | 'maximize' | 'minimize' | 'restore' | 'close',
    params: { x?: number; y?: number; width?: number; height?: number; maximized?: boolean } = {},
  ): Promise<HeadlessWindow> {
    const hl = await this.ensureConnected();
    const win = this.findWindow(query);
    if (!win) {
      throw new Error(`Window not found (${query.windowId ?? query.app ?? 'active'})`);
    }
    const ref: WindowRef = win.key;
    if (action === 'focus') {
      if (win.minimized) hl.restore(ref);
      hl.raise(ref);
      this.arrangeStrip(ref);
    } else if (action === 'move') {
      this.manualGeometry.add(ref);
      hl.raise(ref);
      hl.move(ref, Math.round(params.x ?? win.x), Math.round(params.y ?? win.y));
    } else if (action === 'resize') {
      this.manualGeometry.add(ref);
      hl.raise(ref);
      hl.resize(ref, Math.round(params.width ?? win.width), Math.round(params.height ?? win.height));
      await new Promise((r) => setTimeout(r, 180));
    } else if (action === 'maximize') {
      this.manualGeometry.add(ref);
      hl.setMaximized(ref, params.maximized ?? !win.maximized);
      await new Promise((r) => setTimeout(r, 150));
    } else if (action === 'minimize') {
      hl.minimize(ref);
    } else if (action === 'restore') {
      this.manualGeometry.delete(ref);
      hl.restore(ref);
      if (win.maximized) hl.setMaximized(ref, false);
      hl.raise(ref);
      this.arrangeStrip(ref);
    } else if (action === 'close') {
      this.manualGeometry.delete(ref);
      hl.close(ref);
    }
    hl.tick();
    return hl.window(ref) ?? win;
  }

  async pointerAction(params: {
    action: 'move' | 'click' | 'dblclick' | 'down' | 'up' | 'wheel' | 'drag' | 'key';
    x?: number;
    y?: number;
    endX?: number;
    endY?: number;
    button?: Button;
    deltaX?: number;
    deltaY?: number;
    key?: string;
  }): Promise<void> {
    const hl = await this.ensureConnected();
    const x = Math.round(params.x ?? 0);
    const y = Math.round(params.y ?? 0);
    const btn: Button = params.button ?? 'left';

    if (params.action === 'move') {
      hl.pointerMove(x, y);
    } else if (params.action === 'click') {
      hl.click(x, y, btn);
    } else if (params.action === 'dblclick') {
      hl.click(x, y, btn);
      await new Promise((r) => setTimeout(r, 40));
      hl.click(x, y, btn);
    } else if (params.action === 'down') {
      hl.pointerMove(x, y);
      hl.pointerDown(btn);
    } else if (params.action === 'up') {
      hl.pointerMove(x, y);
      hl.pointerUp(btn);
    } else if (params.action === 'wheel') {
      hl.pointerMove(x, y);
      hl.scroll(Math.round(params.deltaY ?? 240), Math.round(params.deltaX ?? 0));
    } else if (params.action === 'drag') {
      const ex = Math.round(params.endX ?? x);
      const ey = Math.round(params.endY ?? y);
      hl.pointerMove(x, y);
      hl.pointerDown(btn);
      await new Promise((r) => setTimeout(r, 30));
      hl.pointerMove(ex, ey);
      await new Promise((r) => setTimeout(r, 30));
      hl.pointerUp(btn);
    } else if (params.action === 'key') {
      if (!params.key) throw new Error('key is required');
      const keys = normalizeKeyCombo(params.key);
      hl.press(...keys);
    }
    hl.tick();
  }

  /**
   * Dispatch one or more smooth interpolated pointer strokes (press -> interpolated moves -> release).
   * Universal OS primitive for freehand canvas drawing, signatures, drag-selection, whiteboard sketching, etc.
   */
  async pointerStroke(
    strokes: Array<Array<{ x: number; y: number }>>,
    options: { button?: Button; stepDelayMs?: number; stepsPerSegment?: number } = {},
  ): Promise<{ strokeCount: number; pointCount: number; eventCount: number }> {
    const hl = await this.ensureConnected();
    const btn: Button = options.button ?? 'left';
    const stepDelayMs = Math.max(0, Math.min(Math.round(options.stepDelayMs ?? 6), 60));
    let strokeCount = 0;
    let pointCount = 0;
    let eventCount = 0;

    for (const stroke of strokes) {
      if (!Array.isArray(stroke) || stroke.length === 0) continue;
      strokeCount += 1;
      pointCount += stroke.length;

      const p0 = stroke[0];
      let prevX = Math.round(p0.x);
      let prevY = Math.round(p0.y);
      hl.pointerMove(prevX, prevY);
      hl.pointerDown(btn);
      hl.tick();
      eventCount += 2;
      if (stepDelayMs > 0) {
        await new Promise((r) => setTimeout(r, stepDelayMs));
      }

      if (stroke.length === 1) {
        // Single-point tap/dot stroke
        hl.pointerMove(prevX + 1, prevY);
        hl.tick();
        eventCount += 1;
      } else {
        for (let i = 1; i < stroke.length; i += 1) {
          const targetX = Math.round(stroke[i].x);
          const targetY = Math.round(stroke[i].y);
          const dist = Math.hypot(targetX - prevX, targetY - prevY);
          const steps =
            options.stepsPerSegment !== undefined
              ? Math.max(1, Math.min(Math.round(options.stepsPerSegment), 24))
              : Math.max(1, Math.min(10, Math.ceil(dist / 16)));
          for (let s = 1; s <= steps; s += 1) {
            const t = s / steps;
            const ix = Math.round(prevX + (targetX - prevX) * t);
            const iy = Math.round(prevY + (targetY - prevY) * t);
            hl.pointerMove(ix, iy);
            hl.tick();
            eventCount += 1;
            if (stepDelayMs > 0) {
              await new Promise((r) => setTimeout(r, stepDelayMs));
            }
          }
          prevX = targetX;
          prevY = targetY;
        }
      }

      hl.pointerUp(btn);
      hl.tick();
      eventCount += 1;
      if (stepDelayMs > 0 && strokeCount < strokes.length) {
        await new Promise((r) => setTimeout(r, Math.max(12, stepDelayMs * 2)));
      }
    }

    return { strokeCount, pointCount, eventCount };
  }

  async typeText(
    text: string,
    options: {
      pressEnter?: boolean;
      clipboardCopy?: (txt: string) => Promise<void>;
      terminalPaste?: boolean;
      windowKey?: string;
    } = {},
  ): Promise<{ method: 'wland_type' | 'clipboard_paste' }> {
    const run = async (): Promise<{ method: 'wland_type' | 'clipboard_paste' }> => {
      const hl = await this.ensureConnected();
      const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      const hasNonAsciiOrEmoji = (s: string) => /[^\x20-\x7E]/.test(s);
      const hasNonBmp = (s: string) => /[\uD800-\uDFFF]/.test(s);
      let method: 'wland_type' | 'clipboard_paste' = 'wland_type';

      const ensureTargetFocused = () => {
        if (!options.windowKey) return;
        const cur = hl.focused();
        if (!cur || cur.key !== options.windowKey) {
          const target = hl.window(options.windowKey);
          if (target && !target.hidden) {
            if (target.minimized) hl.restore(options.windowKey);
            hl.raise(options.windowKey);
            hl.tick();
          }
        }
      };

      const pasteLine = async (line: string) => {
        if (!options.clipboardCopy) {
          throw new Error('Focused app rejected unicode key typing and clipboard copy unavailable');
        }
        await options.clipboardCopy(line);
        await new Promise((r) => setTimeout(r, 60));
        ensureTargetFocused();
        if (options.terminalPaste) {
          hl.press('ControlLeft', 'ShiftLeft', 'KeyV');
        } else {
          hl.press('ControlLeft', 'KeyV');
        }
        hl.tick();
        method = 'clipboard_paste';
        await new Promise((r) => setTimeout(r, 35));
      };

      ensureTargetFocused();
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (line.length > 0) {
          // Non-BMP emoji or Unicode lines use lossless UTF-8 clipboard paste when available
          if ((hasNonBmp(line) || hasNonAsciiOrEmoji(line)) && options.clipboardCopy) {
            await pasteLine(line);
          } else {
            ensureTargetFocused();
            try {
              hl.type(line);
              hl.tick();
            } catch {
              await pasteLine(line);
            }
          }
        }
        if (i < lines.length - 1) {
          await new Promise((r) => setTimeout(r, 30));
          ensureTargetFocused();
          hl.press('Enter');
          hl.tick();
          await new Promise((r) => setTimeout(r, 30));
        }
      }

      if (options.pressEnter) {
        await new Promise((r) => setTimeout(r, 40));
        ensureTargetFocused();
        hl.press('Enter');
        hl.tick();
      }
      return { method };
    };

    const next = this.typeQueue.then(run, run);
    this.typeQueue = next.catch(() => undefined);
    return next;
  }

  async screenshotPng(
    windowRef?: WindowRef,
    opts?: { scale?: number },
  ): Promise<{ png: Buffer; width: number; height: number }> {
    const hl = await this.ensureConnected();
    hl.tick();
    const scale = opts?.scale ?? 1;
    const img = hl.screenshot(windowRef ? { window: windowRef, scale } : { scale });
    const bytes = await encodePNG(img);
    return {
      png: Buffer.from(bytes),
      width: img.width,
      height: img.height,
    };
  }

  async getPreviewPng(): Promise<Buffer | null> {
    if (!this.headless || !this.synced) return null;
    const visibleWins = this.headless.windows().filter((w) => !w.minimized && !w.hidden);
    if (visibleWins.length === 0) return null;
    const now = Date.now();
    if (
      this.previewCache &&
      (this.previewCache.seq === this.commitSeq || now - this.previewCache.at < 250)
    ) {
      return this.previewCache.png;
    }
    const { png } = await this.screenshotPng();
    this.previewCache = { seq: this.commitSeq, at: now, png };
    return png;
  }
}
