import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AgentReminder, ReminderSchedule } from './types.js';
import { writeFileAtomic } from './vault.js';

const MAX_TIMEOUT_MS = 2_147_000_000;

export interface CreateReminderInput {
  title: string;
  prompt: string;
  schedule: ReminderSchedule;
  enabled?: boolean;
}

export interface ReminderSchedulerOptions {
  spaceDir: string;
  onTrigger: (reminder: AgentReminder) => Promise<void> | void;
}

function isValidSchedule(schedule: unknown): schedule is ReminderSchedule {
  if (!schedule || typeof schedule !== 'object') return false;
  const raw = schedule as Record<string, unknown>;
  if (raw.kind === 'once') {
    return typeof raw.runAt === 'string' && Number.isFinite(Date.parse(raw.runAt));
  }
  if (raw.kind === 'interval') {
    return (
      typeof raw.everyMinutes === 'number' &&
      Number.isFinite(raw.everyMinutes) &&
      raw.everyMinutes > 0
    );
  }
  return false;
}

function computeInitialNextRunAt(schedule: ReminderSchedule, enabled: boolean): string | null {
  if (!enabled) return null;
  if (schedule.kind === 'once') {
    return new Date(Date.parse(schedule.runAt)).toISOString();
  }
  return new Date(Date.now() + schedule.everyMinutes * 60_000).toISOString();
}

export class ReminderScheduler {
  private spaceDirValue: string;
  private readonly onTrigger: (reminder: AgentReminder) => Promise<void> | void;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private closed = false;

  constructor(options: ReminderSchedulerOptions) {
    this.spaceDirValue = resolve(options.spaceDir);
    this.onTrigger = options.onTrigger;
  }

  get spaceDir(): string {
    return this.spaceDirValue;
  }

  get remindersPath(): string {
    return join(this.spaceDirValue, '.hi0', 'reminders.json');
  }

  setSpaceDir(nextSpaceDir: string): void {
    this.clearTimers();
    this.spaceDirValue = resolve(nextSpaceDir);
    if (!this.closed) {
      this.syncTimers();
    }
  }

  start(): void {
    if (this.closed) return;
    this.syncTimers();
  }

  stop(): void {
    this.closed = true;
    this.clearTimers();
  }

  close(): void {
    this.stop();
  }

  private clearTimers(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  list(): AgentReminder[] {
    if (!existsSync(this.remindersPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.remindersPath, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is AgentReminder =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.title === 'string' &&
          typeof item.prompt === 'string' &&
          isValidSchedule(item.schedule) &&
          typeof item.enabled === 'boolean',
      );
    } catch {
      return [];
    }
  }

  private save(items: AgentReminder[]): void {
    writeFileAtomic(this.remindersPath, `${JSON.stringify(items, null, 2)}\n`, 0o600);
  }

  add(input: CreateReminderInput): AgentReminder {
    const title = input.title.trim();
    const prompt = input.prompt.trim();
    if (!title) throw new Error('Reminder title is required');
    if (!prompt) throw new Error('Reminder prompt is required');
    if (!isValidSchedule(input.schedule)) {
      throw new Error('Invalid reminder schedule');
    }

    const enabled = input.enabled ?? true;
    const schedule: ReminderSchedule =
      input.schedule.kind === 'once'
        ? { kind: 'once', runAt: new Date(Date.parse(input.schedule.runAt)).toISOString() }
        : { kind: 'interval', everyMinutes: input.schedule.everyMinutes };

    const reminder: AgentReminder = {
      id: `rem_${randomUUID().slice(0, 8)}`,
      title,
      prompt,
      schedule,
      enabled,
      lastRunAt: null,
      nextRunAt: computeInitialNextRunAt(schedule, enabled),
    };

    const items = this.list();
    items.push(reminder);
    this.save(items);
    if (!this.closed) {
      this.syncTimers();
    }
    return reminder;
  }

  update(
    id: string,
    patch: Partial<Pick<AgentReminder, 'title' | 'prompt' | 'schedule' | 'enabled'>>,
  ): AgentReminder | null {
    const items = this.list();
    const idx = items.findIndex((item) => item.id === id);
    if (idx < 0) return null;

    const current = items[idx];
    const nextTitle = typeof patch.title === 'string' ? patch.title.trim() || current.title : current.title;
    const nextPrompt =
      typeof patch.prompt === 'string' ? patch.prompt.trim() || current.prompt : current.prompt;
    const nextSchedule =
      patch.schedule !== undefined
        ? (() => {
            if (!isValidSchedule(patch.schedule)) throw new Error('Invalid reminder schedule');
            return patch.schedule.kind === 'once'
              ? { kind: 'once' as const, runAt: new Date(Date.parse(patch.schedule.runAt)).toISOString() }
              : { kind: 'interval' as const, everyMinutes: patch.schedule.everyMinutes };
          })()
        : current.schedule;
    const nextEnabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled;
    const nextRunAt =
      !nextEnabled
        ? null
        : patch.schedule !== undefined || (!current.enabled && nextEnabled) || !current.nextRunAt
          ? computeInitialNextRunAt(nextSchedule, true)
          : current.nextRunAt;

    const updated: AgentReminder = {
      ...current,
      title: nextTitle,
      prompt: nextPrompt,
      schedule: nextSchedule,
      enabled: nextEnabled,
      nextRunAt,
    };

    items[idx] = updated;
    this.save(items);
    if (!this.closed) {
      this.syncTimers();
    }
    return updated;
  }

  remove(id: string): boolean {
    const items = this.list();
    const filtered = items.filter((item) => item.id !== id);
    if (filtered.length === items.length) return false;
    this.save(filtered);
    if (!this.closed) {
      this.syncTimers();
    }
    return true;
  }

  syncTimers(): void {
    this.clearTimers();
    if (this.closed) return;

    const now = Date.now();
    for (const reminder of this.list()) {
      if (!reminder.enabled || !reminder.nextRunAt) continue;
      const targetMs = Date.parse(reminder.nextRunAt);
      if (!Number.isFinite(targetMs)) continue;

      const delayMs = targetMs - now;
      const waitMs = delayMs <= 0 ? 15 : Math.min(delayMs, MAX_TIMEOUT_MS);
      const timer = setTimeout(() => {
        this.timers.delete(reminder.id);
        if (this.closed) return;
        if (Date.now() < targetMs - 25) {
          this.syncTimers();
          return;
        }
        void this.fireReminder(reminder.id);
      }, waitMs);
      timer.unref?.();
      this.timers.set(reminder.id, timer);
    }
  }

  private async fireReminder(id: string): Promise<void> {
    if (this.closed) return;
    const items = this.list();
    const idx = items.findIndex((item) => item.id === id);
    if (idx < 0) return;
    const current = items[idx];
    if (!current.enabled) return;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const updated: AgentReminder =
      current.schedule.kind === 'once'
        ? {
            ...current,
            lastRunAt: nowIso,
            enabled: false,
            nextRunAt: null,
          }
        : {
            ...current,
            lastRunAt: nowIso,
            nextRunAt: new Date(nowMs + current.schedule.everyMinutes * 60_000).toISOString(),
          };

    items[idx] = updated;
    this.save(items);
    if (!this.closed) {
      this.syncTimers();
    }

    try {
      await this.onTrigger(updated);
    } catch {
      // Trigger handler errors must not break scheduler loop
    }
  }
}
