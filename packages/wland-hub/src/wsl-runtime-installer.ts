import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { open as fsOpen } from 'node:fs/promises';
import { join } from 'node:path';
import {
  WSL2_MODERN_MSI_GITHUB_URL,
  WSL2_MODERN_MSI_MIRROR_URL,
  WSL2_MODERN_MSI_SHA256,
  WSL2_MODERN_MSI_SIZE_BYTES,
} from './wsl-vm-driver.js';

export const WSL2_MODERN_MSI_VERSION = '2.7.14.0';
export const WSL2_MODERN_MSI_FILENAME = `wsl-${WSL2_MODERN_MSI_VERSION}-x64.msi`;

export type WslInstallPhase =
  | 'idle'
  | 'downloading'
  | 'verifying'
  | 'installing'
  | 'done'
  | 'needs_reboot'
  | 'error';

export interface WslInstallSnapshot {
  phase: WslInstallPhase;
  version: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  sourceUrl: string | null;
  msiPath: string | null;
  needsReboot: boolean;
  error: string | null;
  updatedAt: number;
}

export interface WslMsiInstallResult {
  ok: boolean;
  needsReboot: boolean;
  output: string;
}

export interface WslRuntimeInstallerOptions {
  cacheDir: string;
  version?: string;
  msiFilename?: string;
  mirrorUrl?: string;
  upstreamUrl?: string;
  expectedSha256?: string;
  expectedSizeBytes?: number;
  fetchFn?: typeof fetch;
  installMsiFn: (msiPath: string) => Promise<WslMsiInstallResult>;
  stallTimeoutMs?: number;
  minParallelBytes?: number;
  chunkSizeBytes?: number;
  parallelConcurrency?: number;
}

async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return hash.digest('hex').toLowerCase();
}

async function downloadSingleStream(
  url: string,
  destPath: string,
  fetchFn: typeof fetch,
  stallTimeoutMs: number,
  onProgress?: (downloadedBytes: number, totalBytes: number, speedBps: number) => void,
): Promise<void> {
  const controller = new AbortController();
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  const resetStallTimer = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      controller.abort(new Error(`Download stalled after ${stallTimeoutMs}ms`));
    }, stallTimeoutMs);
  };

  resetStallTimer();
  let response: Response;
  try {
    response = await fetchFn(url, {
      redirect: 'follow',
      signal: controller.signal,
    });
  } catch (err) {
    if (stallTimer) clearTimeout(stallTimer);
    throw err;
  }

  if (!response.ok || !response.body) {
    if (stallTimer) clearTimeout(stallTimer);
    throw new Error(`HTTP ${response.status} while downloading ${url}`);
  }

  const contentLengthHeader = response.headers.get('content-length');
  const parsedLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
  const totalBytes = Number.isFinite(parsedLength) && parsedLength > 0 ? parsedLength : 0;

  const writer = createWriteStream(destPath);
  const reader = response.body.getReader();
  const startedAt = Date.now();
  let downloadedBytes = 0;
  let lastProgressAt = 0;

  try {
    for (;;) {
      resetStallTimer();
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      downloadedBytes += value.byteLength;
      if (!writer.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength))) {
        await new Promise<void>((resolve, reject) => {
          writer.once('drain', resolve);
          writer.once('error', reject);
        });
      }
      const now = Date.now();
      if (onProgress && (now - lastProgressAt >= 120 || (totalBytes > 0 && downloadedBytes >= totalBytes))) {
        const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
        onProgress(downloadedBytes, totalBytes, Math.round(downloadedBytes / elapsedSec));
        lastProgressAt = now;
      }
    }
    await new Promise<void>((resolve, reject) => {
      writer.end(() => resolve());
      writer.once('error', reject);
    });
  } catch (err) {
    writer.destroy();
    rmSync(destPath, { force: true });
    throw err;
  } finally {
    if (stallTimer) clearTimeout(stallTimer);
    reader.releaseLock();
  }
}

export class WslRuntimeInstaller {
  private readonly cacheDir: string;
  private readonly version: string;
  private readonly msiFilename: string;
  private readonly mirrorUrl: string;
  private readonly upstreamUrl: string;
  private readonly expectedSha256: string;
  private readonly expectedSizeBytes: number;
  private readonly fetchFn: typeof fetch;
  private readonly installMsiFn: (msiPath: string) => Promise<WslMsiInstallResult>;
  private readonly stallTimeoutMs: number;
  private readonly minParallelBytes: number;
  private readonly chunkSizeBytes: number;
  private readonly parallelConcurrency: number;
  private inFlight: Promise<WslInstallSnapshot> | null = null;
  private snapshot: WslInstallSnapshot;

  constructor(options: WslRuntimeInstallerOptions) {
    this.cacheDir = options.cacheDir;
    this.version = options.version ?? WSL2_MODERN_MSI_VERSION;
    this.msiFilename = options.msiFilename ?? WSL2_MODERN_MSI_FILENAME;
    this.mirrorUrl = options.mirrorUrl ?? WSL2_MODERN_MSI_MIRROR_URL;
    this.upstreamUrl = options.upstreamUrl ?? WSL2_MODERN_MSI_GITHUB_URL;
    this.expectedSha256 = (options.expectedSha256 ?? WSL2_MODERN_MSI_SHA256).toLowerCase();
    this.expectedSizeBytes = options.expectedSizeBytes ?? WSL2_MODERN_MSI_SIZE_BYTES;
    this.fetchFn = options.fetchFn ?? fetch;
    this.installMsiFn = options.installMsiFn;
    this.stallTimeoutMs = options.stallTimeoutMs ?? 30_000;
    this.minParallelBytes = options.minParallelBytes ?? 16 * 1024 * 1024;
    this.chunkSizeBytes = options.chunkSizeBytes ?? 8 * 1024 * 1024;
    this.parallelConcurrency = Math.max(1, options.parallelConcurrency ?? 6);
    this.snapshot = {
      phase: 'idle',
      version: this.version,
      downloadedBytes: 0,
      totalBytes: this.expectedSizeBytes,
      percent: 0,
      speedBps: 0,
      sourceUrl: null,
      msiPath: null,
      needsReboot: false,
      error: null,
      updatedAt: Date.now(),
    };
  }

  getSnapshot(): WslInstallSnapshot {
    return { ...this.snapshot };
  }

  private update(patch: Partial<WslInstallSnapshot>): void {
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      updatedAt: Date.now(),
    };
  }

  startInstall(): WslInstallSnapshot {
    if (!this.inFlight) {
      this.update({
        phase: 'downloading',
        downloadedBytes: 0,
        totalBytes: this.expectedSizeBytes,
        percent: 0,
        speedBps: 0,
        needsReboot: false,
        error: null,
      });
      this.inFlight = this.runInstall().finally(() => {
        this.inFlight = null;
      });
    }
    return this.getSnapshot();
  }

  async installAndWait(): Promise<WslInstallSnapshot> {
    if (!this.inFlight) {
      this.startInstall();
    }
    return this.inFlight!;
  }

  private async tryDownloadParallel(url: string, partPath: string): Promise<boolean> {
    const chunkSize = this.chunkSizeBytes;
    const concurrency = this.parallelConcurrency;
    const MAX_CHUNK_RETRIES = 6;
    const chunkStallTimeoutMs = Math.min(this.stallTimeoutMs, 25_000);

    let totalBytes = this.expectedSizeBytes;
    try {
      const headCtrl = new AbortController();
      const headTimer = setTimeout(() => headCtrl.abort(), 8_000);
      try {
        const headRes = await this.fetchFn(url, { method: 'HEAD', signal: headCtrl.signal });
        if (!headRes.ok) return false;
        const acceptRanges = (headRes.headers.get('accept-ranges') || '').toLowerCase();
        const headerLen = Number(headRes.headers.get('content-length') || 0);
        if (!acceptRanges.includes('bytes')) return false;
        if (headerLen > 0) totalBytes = headerLen;
        if (totalBytes < this.minParallelBytes) return false;
      } finally {
        clearTimeout(headTimer);
      }
    } catch {
      return false;
    }

    const totalChunks = Math.ceil(totalBytes / chunkSize);
    const metaPath = `${partPath}.chunks.json`;
    const completedSet = new Set<number>();

    if (existsSync(partPath) && existsSync(metaPath)) {
      try {
        const saved = JSON.parse(readFileSync(metaPath, 'utf8')) as {
          url?: string;
          totalBytes?: number;
          chunkSize?: number;
          done?: number[];
        };
        if (
          saved.url === url &&
          saved.totalBytes === totalBytes &&
          saved.chunkSize === chunkSize &&
          Array.isArray(saved.done) &&
          statSync(partPath).size === totalBytes
        ) {
          for (const idx of saved.done) {
            if (Number.isInteger(idx) && idx >= 0 && idx < totalChunks) {
              completedSet.add(idx);
            }
          }
        }
      } catch {
        // Ignore corrupted chunk metadata and restart cleanly
      }
    }

    const saveMeta = () => {
      try {
        writeFileSync(
          metaPath,
          JSON.stringify({ url, totalBytes, chunkSize, done: [...completedSet] }),
          'utf8',
        );
      } catch {
        // Non-fatal
      }
    };

    const chunkByteLength = (idx: number) => {
      const start = idx * chunkSize;
      const end = Math.min(totalBytes - 1, start + chunkSize - 1);
      return end - start + 1;
    };

    let completedBytes = 0;
    for (const idx of completedSet) {
      completedBytes += chunkByteLength(idx);
    }

    if (completedSet.size === totalChunks && existsSync(partPath) && statSync(partPath).size === totalBytes) {
      rmSync(metaPath, { force: true });
      this.update({
        phase: 'downloading',
        sourceUrl: url,
        downloadedBytes: totalBytes,
        totalBytes,
        percent: 99,
        speedBps: 0,
      });
      return true;
    }

    const openExisting =
      completedSet.size > 0 && existsSync(partPath) && statSync(partPath).size === totalBytes;
    const fh = await fsOpen(partPath, openExisting ? 'r+' : 'w+');
    try {
      if (!openExisting) {
        await fh.truncate(totalBytes);
        completedSet.clear();
        completedBytes = 0;
        saveMeta();
      }

      const pendingChunks: number[] = [];
      for (let i = 0; i < totalChunks; i += 1) {
        if (!completedSet.has(i)) pendingChunks.push(i);
      }

      const inFlightBytes = new Map<number, number>();
      let windowStartMs = Date.now();
      let windowStartBytes = completedBytes;
      let lastEmitMs = 0;

      const emitProgress = (force = false) => {
        const now = Date.now();
        if (!force && now - lastEmitMs < 140) return;
        let currentTotal = completedBytes;
        for (const v of inFlightBytes.values()) currentTotal += v;
        if (currentTotal > totalBytes) currentTotal = totalBytes;
        const elapsedSec = Math.max(0.05, (now - windowStartMs) / 1000);
        const speedBps = Math.max(0, Math.round((currentTotal - windowStartBytes) / elapsedSec));
        const percent = totalBytes > 0 ? Math.min(99, Math.floor((currentTotal / totalBytes) * 100)) : 0;
        this.update({
          phase: 'downloading',
          sourceUrl: url,
          downloadedBytes: currentTotal,
          totalBytes,
          percent,
          speedBps,
        });
        lastEmitMs = now;
        if (now - windowStartMs >= 3_000) {
          windowStartMs = now;
          windowStartBytes = currentTotal;
        }
      };

      emitProgress(true);

      let cursor = 0;
      let fatalError: Error | null = null;
      const runAbort = new AbortController();

      const downloadOneChunk = async (chunkIdx: number): Promise<void> => {
        const start = chunkIdx * chunkSize;
        const end = Math.min(totalBytes - 1, start + chunkSize - 1);
        const expectedLen = end - start + 1;

        for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt += 1) {
          if (runAbort.signal.aborted) throw new Error('Download aborted');
          inFlightBytes.set(chunkIdx, 0);
          const chunkCtrl = new AbortController();
          const onRunAbort = () => chunkCtrl.abort();
          runAbort.signal.addEventListener('abort', onRunAbort, { once: true });
          let stallTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
            chunkCtrl.abort(new Error('Chunk download timed out'));
          }, chunkStallTimeoutMs);

          try {
            const res = await this.fetchFn(url, {
              headers: { Range: `bytes=${start}-${end}` },
              signal: chunkCtrl.signal,
            });
            if (res.status !== 206 || !res.body) {
              await res.body?.cancel().catch(() => undefined);
              throw new Error(`Range HTTP ${res.status}`);
            }
            const reader = (res.body as ReadableStream<Uint8Array>).getReader();
            let offset = start;
            let written = 0;
            try {
              for (;;) {
                if (stallTimer) clearTimeout(stallTimer);
                stallTimer = setTimeout(() => {
                  chunkCtrl.abort(new Error('Chunk stream stalled'));
                }, chunkStallTimeoutMs);
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.byteLength === 0) continue;
                const remaining = expectedLen - written;
                if (remaining <= 0) break;
                const slice =
                  value.byteLength > remaining ? value.subarray(0, remaining) : value;
                await fh.write(slice, 0, slice.byteLength, offset);
                offset += slice.byteLength;
                written += slice.byteLength;
                inFlightBytes.set(chunkIdx, written);
                emitProgress();
              }
            } finally {
              reader.releaseLock();
            }

            if (written !== expectedLen) {
              throw new Error(`Truncated chunk ${chunkIdx}: ${written}/${expectedLen}`);
            }
            inFlightBytes.delete(chunkIdx);
            completedSet.add(chunkIdx);
            completedBytes += expectedLen;
            saveMeta();
            emitProgress();
            return;
          } catch (err) {
            inFlightBytes.delete(chunkIdx);
            if (attempt >= MAX_CHUNK_RETRIES || runAbort.signal.aborted) {
              throw err instanceof Error ? err : new Error(String(err));
            }
            await new Promise((r) => setTimeout(r, Math.min(4_000, 400 * attempt)));
          } finally {
            if (stallTimer) clearTimeout(stallTimer);
            runAbort.signal.removeEventListener('abort', onRunAbort);
          }
        }
      };

      const workerCount = Math.min(concurrency, pendingChunks.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (!fatalError) {
          const next = cursor;
          cursor += 1;
          if (next >= pendingChunks.length) break;
          try {
            await downloadOneChunk(pendingChunks[next]);
          } catch (err) {
            fatalError = err instanceof Error ? err : new Error(String(err));
            runAbort.abort(fatalError);
            throw fatalError;
          }
        }
      });

      await Promise.all(workers);
      await fh.sync().catch(() => undefined);
      emitProgress(true);
      rmSync(metaPath, { force: true });
      return true;
    } finally {
      await fh.close().catch(() => undefined);
    }
  }

  private async runInstall(): Promise<WslInstallSnapshot> {
    mkdirSync(this.cacheDir, { recursive: true });
    const msiPath = join(this.cacheDir, this.msiFilename);
    const partPath = `${msiPath}.part`;

    try {
      // Reuse verified cached MSI across retries (e.g. if UAC was cancelled on an earlier attempt)
      if (existsSync(msiPath)) {
        const size = statSync(msiPath).size;
        this.update({
          phase: 'verifying',
          downloadedBytes: size,
          totalBytes: size || this.expectedSizeBytes,
          percent: 100,
          speedBps: 0,
          msiPath,
        });
        const actual = await computeSha256(msiPath);
        if (actual === this.expectedSha256) {
          return await this.runLocalMsiInstall(msiPath);
        }
        rmSync(msiPath, { force: true });
      }

      const candidates = Array.from(new Set([this.mirrorUrl, this.upstreamUrl].filter(Boolean)));
      let lastError: Error | null = null;
      let verifiedReady = false;

      for (const url of candidates) {
        this.update({
          phase: 'downloading',
          sourceUrl: url,
          downloadedBytes: 0,
          totalBytes: this.expectedSizeBytes,
          percent: 0,
          speedBps: 0,
          error: null,
        });

        try {
          const usedParallel = await this.tryDownloadParallel(url, partPath);
          if (!usedParallel) {
            rmSync(partPath, { force: true });
            rmSync(`${partPath}.chunks.json`, { force: true });
            await downloadSingleStream(url, partPath, this.fetchFn, this.stallTimeoutMs, (dl, total, speedBps) => {
              const effectiveTotal = total > 0 ? total : this.expectedSizeBytes;
              const percent =
                effectiveTotal > 0 ? Math.min(99, Math.floor((dl / effectiveTotal) * 100)) : 0;
              this.update({
                phase: 'downloading',
                downloadedBytes: dl,
                totalBytes: effectiveTotal,
                percent,
                speedBps,
              });
            });
          }

          const finalSize = statSync(partPath).size;
          this.update({
            phase: 'verifying',
            downloadedBytes: finalSize,
            totalBytes: finalSize,
            percent: 100,
            speedBps: 0,
          });
          const actual = await computeSha256(partPath);
          if (actual !== this.expectedSha256) {
            throw new Error(`SHA-256 mismatch (${actual.slice(0, 12)} != ${this.expectedSha256.slice(0, 12)})`);
          }

          rmSync(msiPath, { force: true });
          renameSync(partPath, msiPath);
          rmSync(`${partPath}.chunks.json`, { force: true });
          verifiedReady = true;
          break;
        } catch (err) {
          lastError = err as Error;
          rmSync(partPath, { force: true });
          rmSync(`${partPath}.chunks.json`, { force: true });
        }
      }

      if (!verifiedReady) {
        throw lastError ?? new Error('Failed to download WSL 2 installer');
      }

      return await this.runLocalMsiInstall(msiPath);
    } catch (err) {
      this.update({
        phase: 'error',
        speedBps: 0,
        error: (err as Error).message || 'Failed to install WSL 2 runtime',
      });
      return this.getSnapshot();
    }
  }

  private async runLocalMsiInstall(msiPath: string): Promise<WslInstallSnapshot> {
    this.update({
      phase: 'installing',
      msiPath,
      percent: 100,
      speedBps: 0,
      error: null,
    });
    const res = await this.installMsiFn(msiPath);
    if (res.ok) {
      // Remove 247 MiB installer once WslService setup succeeds
      rmSync(msiPath, { force: true });
      this.update({
        phase: res.needsReboot ? 'needs_reboot' : 'done',
        msiPath: null,
        needsReboot: Boolean(res.needsReboot),
        error: null,
      });
      return this.getSnapshot();
    }
    this.update({
      phase: 'error',
      msiPath,
      needsReboot: Boolean(res.needsReboot),
      error: res.output || 'WSL 2 installation failed',
    });
    return this.getSnapshot();
  }
}
