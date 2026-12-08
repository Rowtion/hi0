import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_STAGE_FILE_BYTES = 2 * 1024 * 1024; // 2 MB cap per tracked file in shadow git
const MAX_DIFF_CHARS = 140_000;
const SHA_RE = /^[0-9a-f]{7,40}$/i;

const SHADOW_EXCLUDE_RULES = [
  '.hi0/',
  '.git/',
  '**/.git/',
  'node_modules/',
  '**/node_modules/',
  '.pnpm-store/',
  '**/.pnpm-store/',
  '.next/',
  '**/.next/',
  'dist/',
  '**/dist/',
  'build/',
  '**/build/',
  '.venv/',
  '**/.venv/',
  '__pycache__/',
  '**/__pycache__/',
  '.DS_Store',
  '**/.DS_Store',
  '*.dmg',
  '*.iso',
  '*.mp4',
  '*.mov',
  '*.webm',
  '*.mkv',
  '*.avi',
  '*.zip',
  '*.tar',
  '*.tar.gz',
  '*.tgz',
  '*.7z',
  '*.rar',
  '*.wasm',
  '*.bin',
  '*.sqlite',
  '*.sqlite3',
  '*.db',
  '*.hi0-trace.html',
].join('\n');

export interface SpaceSnapshotFileStat {
  path: string;
  status: 'A' | 'M' | 'D' | 'R';
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface SpaceSnapshotCommit {
  commit: string;
  parentCommit: string | null;
  traceId: string | null;
  turnId: string | null;
  agent: string | null;
  kind: 'baseline' | 'turn' | 'rollback' | 'checkpoint';
  subject: string;
  timestamp: number;
  files: SpaceSnapshotFileStat[];
}

export interface SpaceSnapshotDiffResult {
  ok: boolean;
  fromCommit: string;
  toCommit: string;
  files: SpaceSnapshotFileStat[];
  patch: string;
  truncated: boolean;
  error?: string;
}

export interface SpaceRollbackResult {
  ok: boolean;
  targetCommit: string;
  restoredCommit?: string;
  safetyCommit?: string | null;
  restoredFiles: string[];
  removedFiles: string[];
  error?: string;
}

interface PendingTurnSnapshot {
  workspaceDir: string;
  traceId: string;
  turnId: string;
  title: string;
  agent: string;
  timer: ReturnType<typeof setTimeout>;
}

function sanitizeLine(input: string, maxLen = 120): string {
  return input.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen) || 'workspace update';
}

function parseTrailers(body: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const rawLine of body.split(/\r?\n/)) {
    const m = /^([A-Za-z][A-Za-z0-9-]+):\s*(.+)$/.exec(rawLine.trim());
    if (m) {
      map[m[1].toLowerCase()] = m[2].trim();
    }
  }
  return map;
}

function parseNameStatusAndNumstat(
  nameStatusOut: string,
  numstatOut: string,
): SpaceSnapshotFileStat[] {
  const statusMap = new Map<string, 'A' | 'M' | 'D' | 'R'>();
  for (const line of nameStatusOut.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split('\t');
    const code = parts[0]?.[0];
    const filePath = code === 'R' ? parts[2] || parts[1] : parts[1];
    if (!filePath) continue;
    const normStatus: 'A' | 'M' | 'D' | 'R' =
      code === 'A' ? 'A' : code === 'D' ? 'D' : code === 'R' ? 'R' : 'M';
    statusMap.set(filePath, normStatus);
  }

  const stats: SpaceSnapshotFileStat[] = [];
  const seen = new Set<string>();
  for (const line of numstatOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const addRaw = parts[0];
    const delRaw = parts[1];
    const filePath = parts.slice(2).join('\t').trim();
    if (!filePath) continue;
    seen.add(filePath);
    const binary = addRaw === '-' || delRaw === '-';
    stats.push({
      path: filePath,
      status: statusMap.get(filePath) ?? 'M',
      additions: binary ? 0 : Number.parseInt(addRaw, 10) || 0,
      deletions: binary ? 0 : Number.parseInt(delRaw, 10) || 0,
      binary,
    });
  }

  for (const [filePath, status] of statusMap.entries()) {
    if (!seen.has(filePath)) {
      stats.push({ path: filePath, status, additions: 0, deletions: 0, binary: false });
    }
  }

  return stats;
}

/**
 * Isolated Shadow Git snapshot manager stored inside `<workspace>/.hi0/snapshots.git`.
 * Never creates or touches `<workspace>/.git`, never runs destructive `git clean`,
 * and automatically checkpoints before any rollback so every restore is reversible.
 */
export class SpaceSnapshotManager {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly pendingDebounces = new Map<string, PendingTurnSnapshot>();
  private gitAvailableCache: boolean | null = null;

  private getGitDir(workspaceDir: string): string {
    return join(resolve(workspaceDir), '.hi0', 'snapshots.git');
  }

  private enqueue<T>(workspaceDir: string, fn: () => Promise<T>): Promise<T> {
    const key = resolve(workspaceDir);
    const prev = this.queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    this.queues.set(key, next);
    return next;
  }

  private async runGit(
    workspaceDir: string,
    args: string[],
    opts?: { allowExitCodes?: number[]; maxBuffer?: number },
  ): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    const ws = resolve(workspaceDir);
    const gitDir = this.getGitDir(ws);
    try {
      const { stdout, stderr } = await execFileAsync(
        'git',
        [`--git-dir=${gitDir}`, `--work-tree=${ws}`, ...args],
        {
          cwd: ws,
          maxBuffer: opts?.maxBuffer ?? 8 * 1024 * 1024,
          env: {
            ...process.env,
            GIT_TERMINAL_PROMPT: '0',
            GIT_AUTHOR_NAME: 'Hi0 Space',
            GIT_AUTHOR_EMAIL: 'space@hi0.local',
            GIT_COMMITTER_NAME: 'Hi0 Space',
            GIT_COMMITTER_EMAIL: 'space@hi0.local',
          },
        },
      );
      return { stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: 0 };
    } catch (err) {
      const e = err as { code?: number | string; stdout?: string; stderr?: string };
      const exitCode = typeof e.code === 'number' ? e.code : 1;
      if (opts?.allowExitCodes?.includes(exitCode)) {
        return {
          stdout: String(e.stdout ?? ''),
          stderr: String(e.stderr ?? ''),
          exitCode,
        };
      }
      throw err;
    }
  }

  private async isGitAvailable(): Promise<boolean> {
    if (this.gitAvailableCache !== null) return this.gitAvailableCache;
    try {
      await execFileAsync('git', ['--version'], { timeout: 3000 });
      this.gitAvailableCache = true;
    } catch {
      this.gitAvailableCache = false;
    }
    return this.gitAvailableCache;
  }

  private async ensureInitialized(workspaceDir: string): Promise<string | null> {
    if (!(await this.isGitAvailable())) return null;
    const ws = resolve(workspaceDir);
    if (!existsSync(ws)) return null;
    const gitDir = this.getGitDir(ws);
    if (!existsSync(join(gitDir, 'HEAD'))) {
      mkdirSync(gitDir, { recursive: true });
      await execFileAsync('git', ['init', '--bare', gitDir], {
        cwd: ws,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
      await this.runGit(ws, ['config', 'core.bare', 'false']);
      await this.runGit(ws, ['config', 'core.quotepath', 'false']);
      await this.runGit(ws, ['config', 'gc.auto', '0']);
    }

    const excludeDir = join(gitDir, 'info');
    mkdirSync(excludeDir, { recursive: true });
    writeFileSync(join(excludeDir, 'exclude'), `${SHADOW_EXCLUDE_RULES}\n`, 'utf8');

    const headCheck = await this.runGit(ws, ['rev-parse', '--verify', 'HEAD'], {
      allowExitCodes: [1, 128],
    });
    if (headCheck.exitCode === 0 && headCheck.stdout.trim()) {
      return headCheck.stdout.trim();
    }

    await this.stageEligibleFiles(ws);
    await this.runGit(ws, [
      'commit',
      '--allow-empty',
      '-m',
      'hi0(baseline): Initial workspace snapshot\n\nKind: baseline',
    ]);
    const head = await this.runGit(ws, ['rev-parse', 'HEAD']);
    return head.stdout.trim() || null;
  }

  /**
   * Stage tracked changes and eligible untracked files while skipping files > 2 MB
   * so large binaries never bloat `.hi0/snapshots.git`.
   */
  private async stageEligibleFiles(workspaceDir: string): Promise<void> {
    const ws = resolve(workspaceDir);
    // Stage updates & deletions of already-tracked files first (empty repo exits 128)
    await this.runGit(ws, ['add', '-u', '--', '.'], { allowExitCodes: [0, 1, 128] });

    // Enumerate non-excluded untracked files and skip > MAX_STAGE_FILE_BYTES
    const untracked = await this.runGit(ws, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ]);
    const rawPaths = untracked.stdout.split('\0').filter(Boolean);
    const eligible: string[] = [];
    for (const rel of rawPaths) {
      if (rel === '.hi0' || rel.startsWith('.hi0/') || rel === '.git' || rel.startsWith('.git/')) {
        continue;
      }
      try {
        const st = statSync(join(ws, rel));
        if (st.isFile() && st.size <= MAX_STAGE_FILE_BYTES) {
          eligible.push(rel);
        }
      } catch {
        // Ignore vanished transient files
      }
    }

    // Batch `git add --` in chunks to stay safely below ARG_MAX
    const CHUNK = 120;
    for (let i = 0; i < eligible.length; i += CHUNK) {
      const batch = eligible.slice(i, i + CHUNK);
      if (batch.length === 0) continue;
      await this.runGit(ws, ['add', '--', ...batch], { allowExitCodes: [0, 1] });
    }
  }

  /**
   * Ensure a baseline snapshot exists before an Agent run starts modifying files.
   */
  async ensureBaseline(workspaceDir: string): Promise<string | null> {
    if (!workspaceDir) return null;
    return this.enqueue(workspaceDir, () => this.ensureInitialized(workspaceDir));
  }

  /**
   * Debounced non-blocking hook called after completed Agent file-modifying activities.
   */
  scheduleTurnSnapshot(opts: {
    workspaceDir: string;
    traceId: string;
    turnId: string;
    title: string;
    agent: string;
    delayMs?: number;
  }): void {
    if (!opts.workspaceDir || !opts.traceId || !opts.turnId) return;
    const key = `${resolve(opts.workspaceDir)}::${opts.traceId}::${opts.turnId}`;
    const existing = this.pendingDebounces.get(key);
    if (existing) {
      clearTimeout(existing.timer);
    }
    const timer = setTimeout(() => {
      this.pendingDebounces.delete(key);
      void this.captureTurnSnapshot(opts).catch(() => null);
    }, opts.delayMs ?? 600);
    timer.unref?.();
    this.pendingDebounces.set(key, {
      workspaceDir: opts.workspaceDir,
      traceId: opts.traceId,
      turnId: opts.turnId,
      title: opts.title,
      agent: opts.agent,
      timer,
    });
  }

  async flushPending(workspaceDir?: string): Promise<void> {
    const targetWs = workspaceDir ? resolve(workspaceDir) : null;
    const toRun: PendingTurnSnapshot[] = [];
    for (const [k, pending] of this.pendingDebounces.entries()) {
      if (targetWs && resolve(pending.workspaceDir) !== targetWs) continue;
      clearTimeout(pending.timer);
      this.pendingDebounces.delete(k);
      toRun.push(pending);
    }
    await Promise.all(
      toRun.map((p) =>
        this.captureTurnSnapshot({
          workspaceDir: p.workspaceDir,
          traceId: p.traceId,
          turnId: p.turnId,
          title: p.title,
          agent: p.agent,
        }).catch(() => null),
      ),
    );
    if (targetWs) {
      await (this.queues.get(targetWs) ?? Promise.resolve()).catch(() => undefined);
    }
  }

  async captureTurnSnapshot(opts: {
    workspaceDir: string;
    traceId: string;
    turnId: string;
    title: string;
    agent: string;
  }): Promise<SpaceSnapshotCommit | null> {
    if (!opts.workspaceDir) return null;
    return this.enqueue(opts.workspaceDir, async () => {
      const ws = resolve(opts.workspaceDir);
      const beforeCommit = await this.ensureInitialized(ws);
      if (!beforeCommit) return null;

      await this.stageEligibleFiles(ws);
      const stagedCheck = await this.runGit(ws, ['diff', '--cached', '--quiet'], {
        allowExitCodes: [0, 1],
      });
      if (stagedCheck.exitCode === 0) {
        return null; // Clean working tree; no new snapshot needed
      }

      const subject = `hi0(turn): ${sanitizeLine(opts.title)}`;
      const msg = [
        subject,
        '',
        `Kind: turn`,
        `Trace-Id: ${sanitizeLine(opts.traceId, 80)}`,
        `Turn-Id: ${sanitizeLine(opts.turnId, 80)}`,
        `Agent: ${sanitizeLine(opts.agent, 64)}`,
      ].join('\n');

      await this.runGit(ws, ['commit', '-m', msg]);
      const head = (await this.runGit(ws, ['rev-parse', 'HEAD'])).stdout.trim();
      const [nsRes, numRes] = await Promise.all([
        this.runGit(ws, ['diff', '--name-status', beforeCommit, head]),
        this.runGit(ws, ['diff', '--numstat', beforeCommit, head]),
      ]);
      return {
        commit: head,
        parentCommit: beforeCommit,
        traceId: opts.traceId,
        turnId: opts.turnId,
        agent: opts.agent,
        kind: 'turn',
        subject,
        timestamp: Date.now(),
        files: parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout),
      };
    });
  }

  async listSnapshots(
    workspaceDir: string,
    opts?: { traceId?: string; limit?: number },
  ): Promise<SpaceSnapshotCommit[]> {
    if (!workspaceDir) return [];
    await this.flushPending(workspaceDir);
    return this.enqueue(workspaceDir, async () => {
      const ws = resolve(workspaceDir);
      const gitDir = this.getGitDir(ws);
      if (!existsSync(join(gitDir, 'HEAD'))) return [];
      const limit = Math.max(1, Math.min(opts?.limit ?? 40, 120));
      const logRes = await this.runGit(
        ws,
        [
          'log',
          `-${limit}`,
          '--format=%H%x1f%P%x1f%ct%x1f%s%x1f%b%x1e',
        ],
        { allowExitCodes: [0, 128] },
      );
      if (logRes.exitCode !== 0 || !logRes.stdout.trim()) return [];

      const records = logRes.stdout.split('\x1e').filter((r) => r.trim().length > 0);
      const commits: SpaceSnapshotCommit[] = [];
      for (const rec of records) {
        const [commit = '', parents = '', tsRaw = '0', subject = '', body = ''] = rec.split('\x1f');
        const cleanCommit = commit.trim();
        if (!cleanCommit) continue;
        const trailers = parseTrailers(body);
        const traceId = trailers['trace-id'] ?? null;
        if (opts?.traceId && traceId !== opts.traceId) continue;
        const parentCommit = parents.trim().split(/\s+/).filter(Boolean)[0] ?? null;
        const rawKind = trailers['kind'];
        const kind: SpaceSnapshotCommit['kind'] =
          rawKind === 'baseline' || rawKind === 'rollback' || rawKind === 'checkpoint'
            ? rawKind
            : 'turn';

        let files: SpaceSnapshotFileStat[] = [];
        if (parentCommit) {
          const [nsRes, numRes] = await Promise.all([
            this.runGit(ws, ['diff', '--name-status', parentCommit, cleanCommit], {
              allowExitCodes: [0, 1],
            }),
            this.runGit(ws, ['diff', '--numstat', parentCommit, cleanCommit], {
              allowExitCodes: [0, 1],
            }),
          ]);
          files = parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout);
        }

        commits.push({
          commit: cleanCommit,
          parentCommit,
          traceId,
          turnId: trailers['turn-id'] ?? null,
          agent: trailers['agent'] ?? null,
          kind,
          subject: subject.trim(),
          timestamp: (Number.parseInt(tsRaw.trim(), 10) || 0) * 1000,
          files,
        });
      }
      return commits;
    });
  }

  async getDiff(opts: {
    workspaceDir: string;
    fromCommit: string;
    toCommit: string;
    filePath?: string;
  }): Promise<SpaceSnapshotDiffResult> {
    if (!opts.workspaceDir || !SHA_RE.test(opts.fromCommit) || !SHA_RE.test(opts.toCommit)) {
      return {
        ok: false,
        fromCommit: opts.fromCommit,
        toCommit: opts.toCommit,
        files: [],
        patch: '',
        truncated: false,
        error: 'Invalid commit reference',
      };
    }
    await this.flushPending(opts.workspaceDir);
    return this.enqueue(opts.workspaceDir, async () => {
      const ws = resolve(opts.workspaceDir);
      const fileArgs = opts.filePath?.trim() ? ['--', opts.filePath.trim()] : [];
      const [nsRes, numRes, patchRes] = await Promise.all([
        this.runGit(ws, ['diff', '--name-status', opts.fromCommit, opts.toCommit, ...fileArgs], {
          allowExitCodes: [0, 1],
        }),
        this.runGit(ws, ['diff', '--numstat', opts.fromCommit, opts.toCommit, ...fileArgs], {
          allowExitCodes: [0, 1],
        }),
        this.runGit(
          ws,
          ['diff', '--no-color', '-U3', opts.fromCommit, opts.toCommit, ...fileArgs],
          { allowExitCodes: [0, 1] },
        ),
      ]);

      const rawPatch = patchRes.stdout;
      const truncated = rawPatch.length > MAX_DIFF_CHARS;
      return {
        ok: true,
        fromCommit: opts.fromCommit,
        toCommit: opts.toCommit,
        files: parseNameStatusAndNumstat(nsRes.stdout, numRes.stdout),
        patch: truncated ? rawPatch.slice(0, MAX_DIFF_CHARS) : rawPatch,
        truncated,
      };
    });
  }

  async rollbackToCommit(opts: {
    workspaceDir: string;
    targetCommit: string;
    reason?: string;
  }): Promise<SpaceRollbackResult> {
    if (!opts.workspaceDir || !SHA_RE.test(opts.targetCommit)) {
      return {
        ok: false,
        targetCommit: opts.targetCommit,
        restoredFiles: [],
        removedFiles: [],
        error: 'Invalid target commit',
      };
    }
    await this.flushPending(opts.workspaceDir);
    return this.enqueue(opts.workspaceDir, async () => {
      const ws = resolve(opts.workspaceDir);
      const currentHead = await this.ensureInitialized(ws);
      if (!currentHead) {
        return {
          ok: false,
          targetCommit: opts.targetCommit,
          restoredFiles: [],
          removedFiles: [],
          error: 'Shadow git is unavailable',
        };
      }

      const verify = await this.runGit(ws, ['rev-parse', '--verify', `${opts.targetCommit}^{commit}`], {
        allowExitCodes: [0, 1, 128],
      });
      if (verify.exitCode !== 0 || !verify.stdout.trim()) {
        return {
          ok: false,
          targetCommit: opts.targetCommit,
          restoredFiles: [],
          removedFiles: [],
          error: 'Target snapshot commit not found',
        };
      }
      const targetSha = verify.stdout.trim();

      // 1. Non-destructive safety checkpoint of current workspace state
      let safetyCommit: string | null = null;
      await this.stageEligibleFiles(ws);
      const dirtyCheck = await this.runGit(ws, ['diff', '--cached', '--quiet'], {
        allowExitCodes: [0, 1],
      });
      if (dirtyCheck.exitCode !== 0) {
        await this.runGit(ws, [
          'commit',
          '-m',
          `hi0(checkpoint): Pre-rollback safety checkpoint\n\nKind: checkpoint`,
        ]);
        safetyCommit = (await this.runGit(ws, ['rev-parse', 'HEAD'])).stdout.trim();
      }
      const headBeforeRestore = safetyCommit ?? currentHead;

      // 2. Find tracked files added after targetSha so we remove ONLY those (never touch ignored files)
      const addedSinceTarget = await this.runGit(ws, [
        'diff',
        '--name-only',
        '--diff-filter=A',
        targetSha,
        headBeforeRestore,
      ]);
      const toRemove = addedSinceTarget.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !s.startsWith('.hi0/') && !s.startsWith('.git/'));

      // 3. Find files modified or deleted since targetSha to restore from targetSha
      const changedSinceTarget = await this.runGit(ws, [
        'diff',
        '--name-only',
        '--diff-filter=MD',
        targetSha,
        headBeforeRestore,
      ]);
      const toRestore = changedSinceTarget.stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => Boolean(s) && !s.startsWith('.hi0/') && !s.startsWith('.git/'));

      const removedFiles: string[] = [];
      for (const rel of toRemove) {
        const abs = resolve(ws, rel);
        if (!abs.startsWith(ws + '/') && abs !== ws) continue;
        try {
          rmSync(abs, { force: true });
          removedFiles.push(rel);
        } catch {
          // Best-effort removal
        }
      }

      if (toRestore.length > 0) {
        await this.runGit(ws, ['checkout', targetSha, '--', ...toRestore]);
      }

      // 4. Record rollback commit so history stays linear and auditable
      await this.stageEligibleFiles(ws);
      const postDiff = await this.runGit(ws, ['diff', '--cached', '--quiet'], {
        allowExitCodes: [0, 1],
      });
      let restoredCommit = headBeforeRestore;
      if (postDiff.exitCode !== 0) {
        const reason = sanitizeLine(opts.reason || `Restored to ${targetSha.slice(0, 7)}`);
        await this.runGit(ws, [
          'commit',
          '-m',
          `hi0(rollback): ${reason}\n\nKind: rollback\nRestored-From: ${targetSha}`,
        ]);
        restoredCommit = (await this.runGit(ws, ['rev-parse', 'HEAD'])).stdout.trim();
      }

      return {
        ok: true,
        targetCommit: targetSha,
        restoredCommit,
        safetyCommit,
        restoredFiles: toRestore,
        removedFiles,
      };
    });
  }
}
