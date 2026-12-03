import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  decodeWslOutput,
  getDefaultGuestArch,
  killProcessTree,
  normalizeWindowsDrivePath,
} from './platform.js';
import {
  BaseHttpGuestVmDriver,
  type EngineDiagnostics,
  type GuestExecSpec,
  type VmDriverOptions,
} from './vm-driver.js';

export type WslExecFn = (
  args: string[],
  timeoutMs?: number,
) => Promise<{ stdout: string; stderr: string }>;

export interface WslVmDriverOptions extends VmDriverOptions {
  /** WSL2 distro name (defaults to 'Hi0Space'). */
  distroName?: string;
  /** Path to wsl.exe (defaults to 'wsl.exe'). */
  wslBin?: string;
  /** Directory storing the WSL2 ext4.vhdx disk image. */
  wslInstallDir?: string;
  /** Optional runner override for unit testing. */
  execWsl?: WslExecFn;
  /** Optional spawn override for launching the background guest entrypoint. */
  spawnWsl?: (command: string, args: string[], env: NodeJS.ProcessEnv) => ChildProcess;
}

export interface WslProjectMountSpec {
  winPath: string;
  mountName: string;
  readOnly: boolean;
}

function defaultExecWsl(
  wslBin: string,
  args: string[],
  timeoutMs = 60_000,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      wslBin,
      args,
      {
        encoding: 'buffer',
        env: { ...process.env, WSL_UTF8: '1' },
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdoutBuf, stderrBuf) => {
        const stdout = decodeWslOutput(stdoutBuf ?? Buffer.alloc(0));
        const stderr = decodeWslOutput(stderrBuf ?? Buffer.alloc(0));
        if (err) {
          const wrapped = new Error(
            stderr.trim() || stdout.trim() || err.message || `wsl.exe failed (${args.join(' ')})`,
          ) as Error & { stdout?: string; stderr?: string; code?: number | string };
          wrapped.stdout = stdout;
          wrapped.stderr = stderr;
          wrapped.code = (err as { code?: number | string }).code;
          rejectPromise(wrapped);
          return;
        }
        resolvePromise({ stdout, stderr });
      },
    );
  });
}

function parseWslDistroList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^\*\s*/, '').trim())
    .filter((line) => line.length > 0);
}

/**
 * Windows native WSL2 dedicated-distro VM driver (`wsl --import Hi0Space ... --version 2`).
 *
 * Security model:
 * - Image ships `/etc/wsl.conf` with `[automount] enabled = false` and `[interop] enabled = false`,
 *   preventing access to unmounted host drives (`/mnt/c`) and blocking `cmd.exe`/`powershell.exe` escape.
 * - Entrypoint mounts ONLY the authorized Space directory (`/workspace`) and user-approved linked folders
 *   (`/projects/<name>`) via `mount -t drvfs`.
 * - `/opt/hi0-apps` and `/var/lib/hi0-browser-profile` remain on fast native WSL2 ext4 inside the distro VHDX.
 * - Egress firewall applies per-UID (`guiuser`/`shelluser`) rules so other user WSL distros remain unaffected.
 */
export class WslVmDriver extends BaseHttpGuestVmDriver {
  readonly runtime = 'wsl2' as const;
  override readonly imageFormat = 'wsl-rootfs' as const;
  readonly distroName: string;
  readonly wslBin: string;
  readonly wslInstallDir: string;

  private readonly execWslFn: WslExecFn;
  private readonly spawnWslFn: (
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
  ) => ChildProcess;
  private guestEntryProc: ChildProcess | null = null;
  private activeMappedPorts: { displayPort: number; launcherPort: number } | null = null;

  constructor(options: WslVmDriverOptions = {}) {
    super({
      ...options,
      guestArch: options.guestArch ?? getDefaultGuestArch(process.arch, 'win32'),
    });
    this.distroName = options.distroName ?? (options.vmName ? toWslDistroName(options.vmName) : 'Hi0Space');
    this.wslBin = options.wslBin ?? 'wsl.exe';
    this.wslInstallDir = options.wslInstallDir ?? join(this.baseDataDir, 'wsl', this.distroName);
    this.execWslFn =
      options.execWsl ?? ((args, timeoutMs) => defaultExecWsl(this.wslBin, args, timeoutMs));
    this.spawnWslFn =
      options.spawnWsl ??
      ((command, args, env) =>
        spawn(command, args, {
          env,
          stdio: ['ignore', 'ignore', 'pipe'],
          windowsHide: true,
        }));
  }

  private wslEnv(): NodeJS.ProcessEnv {
    return {
      ...this.env(),
      WSL_UTF8: '1',
    };
  }

  async getEngineDiagnostics(): Promise<EngineDiagnostics> {
    if (this.localMode) return { available: true };
    try {
      const { stdout, stderr } = await this.execWslFn(['--status'], 10_000);
      const combined = `${stdout}\n${stderr}`;
      if (/restart|reboot|重新启动|重启/i.test(combined)) {
        return {
          available: false,
          needsReboot: true,
          message: 'WSL2 已安装，请重启 Windows 后继续。',
        };
      }
      if (/kernel.*update|wsl --update|内核/i.test(combined) && /error|failed|0x800/i.test(combined)) {
        return {
          available: false,
          needsKernelUpdate: true,
          message: 'WSL2 内核需要更新，请运行 wsl --update 后重试。',
        };
      }
      return { available: true };
    } catch (err) {
      const msg = (err as Error)?.message ?? '';
      if (/restart|reboot|重新启动|重启|0x80370102/i.test(msg)) {
        return {
          available: false,
          needsReboot: /restart|reboot|重新启动|重启/i.test(msg),
          message: msg || '未检测到已启用的 WSL2（请开启“虚拟机平台”并安装 WSL2）。',
        };
      }
      // Fallback: check `--version` in case `--status` returns non-zero when no default distro exists yet
      try {
        await this.execWslFn(['--version'], 8_000);
        return { available: true };
      } catch (verErr) {
        return {
          available: false,
          message: (verErr as Error)?.message || msg || '未检测到 WSL2，请先启用 Windows 子系统 Linux (WSL2)。',
        };
      }
    }
  }

  async checkContainerCli(): Promise<boolean> {
    if (this.localMode) return true;
    const diag = await this.getEngineDiagnostics();
    return diag.available;
  }

  async ensureSystemStarted(): Promise<void> {
    if (this.localMode) return;
    const diag = await this.getEngineDiagnostics();
    if (!diag.available) {
      throw new Error(diag.message || 'WSL2 尚未就绪，请先启用 WSL2 后重试。');
    }
    try {
      await this.execWslFn(['--set-default-version', '2'], 15_000);
    } catch {
      // Non-fatal if WSL2 is already default or policy restricts changing default version
    }
  }

  /**
   * Trigger Windows built-in `wsl --install --no-distribution` (may prompt UAC on Windows).
   */
  async installWslEngine(): Promise<{ ok: boolean; needsReboot: boolean; output: string }> {
    try {
      const { stdout, stderr } = await this.execWslFn(['--install', '--no-distribution'], 180_000);
      const output = `${stdout}\n${stderr}`.trim();
      const needsReboot = /restart|reboot|重新启动|重启/i.test(output);
      return { ok: true, needsReboot, output };
    } catch (err) {
      const msg = (err as Error)?.message ?? String(err);
      return {
        ok: false,
        needsReboot: /restart|reboot|重新启动|重启/i.test(msg),
        output: msg,
      };
    }
  }

  async hasImage(_imageRef = this.image): Promise<boolean> {
    if (this.localMode) return true;
    try {
      const { stdout } = await this.execWslFn(['--list', '--quiet'], 10_000);
      const distros = parseWslDistroList(stdout);
      return distros.some((name) => name.toLowerCase() === this.distroName.toLowerCase());
    } catch {
      return false;
    }
  }

  async loadImageArchive(tarPath: string): Promise<void> {
    if (this.localMode) return;
    mkdirSync(this.wslInstallDir, { recursive: true });
    // Replace any half-imported distro cleanly
    if (await this.hasImage()) {
      try {
        await this.execWslFn(['--terminate', this.distroName], 15_000);
      } catch {
        // Ignore
      }
      try {
        await this.execWslFn(['--unregister', this.distroName], 30_000);
      } catch {
        // Ignore
      }
    }
    await this.execWslFn(
      ['--import', this.distroName, this.wslInstallDir, tarPath, '--version', '2'],
      300_000,
    );
  }

  async isVmRunning(): Promise<boolean> {
    if (this.localMode) {
      return (await this.fetchGuestHealth()) !== null;
    }
    try {
      const { stdout } = await this.execWslFn(['--list', '--running', '--quiet'], 10_000);
      const running = parseWslDistroList(stdout);
      return running.some((name) => name.toLowerCase() === this.distroName.toLowerCase());
    } catch {
      return false;
    }
  }

  async inspectRunningMappedPorts(): Promise<{ displayPort: number; launcherPort: number } | null> {
    if (this.localMode) {
      return { displayPort: this.displayPort, launcherPort: this.launcherPort };
    }
    if (this.activeMappedPorts) {
      const health = await this.fetchGuestHealth();
      if (health !== null) return this.activeMappedPorts;
    }
    const health = await this.fetchGuestHealth();
    if (health !== null) {
      return { displayPort: this.displayPort, launcherPort: this.launcherPort };
    }
    return null;
  }

  buildEntrypointCommandArgs(): string[] {
    const projects: WslProjectMountSpec[] = [];
    for (const folder of this.linkedFolders) {
      if (!folder.hostPath || !folder.mountName || !existsSync(folder.hostPath)) continue;
      projects.push({
        winPath: normalizeWindowsDrivePath(folder.hostPath),
        mountName: folder.mountName,
        readOnly: Boolean(folder.readOnly),
      });
    }
    const workspaceWin = normalizeWindowsDrivePath(this.workspaceDir);
    const projectsB64 = Buffer.from(JSON.stringify(projects), 'utf8').toString('base64');

    const gpuMode = (process.env.HI0_GPU || 'auto').trim() || 'auto';
    const chromiumGpu = (process.env.HI0_CHROMIUM_GPU || '1').trim() || '1';

    // Pass all host-to-guest runtime parameters directly via `env` argv (no shell interpolation,
    // safe with spaces and non-ASCII Windows user directory names).
    return [
      '-d',
      this.distroName,
      '-u',
      'root',
      '--',
      'env',
      'HI0_WSL_MODE=1',
      `HI0_GPU=${gpuMode}`,
      `HI0_CHROMIUM_GPU=${chromiumGpu}`,
      `HI0_DISPLAY_PORT=${this.displayPort}`,
      `HI0_LAUNCHER_PORT=${this.launcherPort}`,
      `HI0_SHM_SIZE=${this.shmSize}`,
      `HI0_MOUNT_WORKSPACE_WIN=${workspaceWin}`,
      `HI0_MOUNT_PROJECTS_B64=${projectsB64}`,
      '/usr/local/bin/hi0-entrypoint.sh',
    ];
  }

  protected async ensureGuestStartedUnlocked(): Promise<void> {
    const health = await this.fetchGuestHealth();
    if (health?.waylandReady) {
      this.activeMappedPorts = { displayPort: this.displayPort, launcherPort: this.launcherPort };
      return;
    }

    // Ensure any stale instance of our distro is terminated cleanly before starting fresh mounts
    if (await this.isVmRunning()) {
      try {
        await this.execWslFn(['--terminate', this.distroName], 15_000);
      } catch {
        // Ignore
      }
    }

    if (this.guestEntryProc && this.guestEntryProc.exitCode === null) {
      killProcessTree(this.guestEntryProc);
      this.guestEntryProc = null;
    }

    const args = this.buildEntrypointCommandArgs();
    const proc = this.spawnWslFn(this.wslBin, args, this.wslEnv());
    this.guestEntryProc = proc;
    this.activeMappedPorts = { displayPort: this.displayPort, launcherPort: this.launcherPort };

    proc.on('exit', () => {
      if (this.guestEntryProc === proc) {
        this.guestEntryProc = null;
      }
    });
  }

  protected async stopAndRemoveGuestUnlocked(): Promise<void> {
    if (this.guestEntryProc && this.guestEntryProc.exitCode === null) {
      killProcessTree(this.guestEntryProc);
      this.guestEntryProc = null;
    }
    this.activeMappedPorts = null;
    try {
      await this.execWslFn(['--terminate', this.distroName], 20_000);
    } catch {
      // Ignore if already stopped
    }
  }

  protected async removeStoppedGuestUnlocked(): Promise<void> {
    // Terminating WSL2 distro is enough so next start re-applies updated drvfs mounts
    // without wiping the imported ext4 rootfs image.
    await this.stopAndRemoveGuestUnlocked();
  }

  /**
   * Hard factory reset: unregister the WSL2 distro and remove its VHDX so bootstrap can re-import cleanly.
   */
  async unregisterDistro(): Promise<void> {
    await this.stopAndRemoveGuestUnlocked();
    try {
      await this.execWslFn(['--unregister', this.distroName], 30_000);
    } catch {
      // Ignore
    }
    try {
      rmSync(this.wslInstallDir, { recursive: true, force: true });
    } catch {
      // Ignore
    }
  }

  protected buildShellExecSpec(command: string, resolvedCwd: string): GuestExecSpec {
    return {
      command: this.wslBin,
      args: [
        '-d',
        this.distroName,
        '-u',
        'shelluser',
        '--cd',
        resolvedCwd,
        '--',
        '/bin/bash',
        '-lc',
        command,
      ],
      env: this.wslEnv(),
    };
  }

  protected buildGuestPythonExecSpec(pyScript: string, arg: string): GuestExecSpec {
    return {
      command: this.wslBin,
      args: ['-d', this.distroName, '-u', 'guiuser', '--', 'python3', '-c', pyScript, arg],
      env: this.wslEnv(),
    };
  }

  buildAgentBridgeSpawnSpec(cwd: string): GuestExecSpec {
    return {
      command: this.wslBin,
      args: [
        '-d',
        this.distroName,
        '-u',
        'root',
        '--cd',
        cwd || '/workspace',
        '--',
        'python3',
        '/usr/local/lib/hi0/hi0_agent_bridge.py',
      ],
      env: this.wslEnv(),
    };
  }
}

export function toWslDistroName(vmName: string): string {
  const cleaned = vmName
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned || cleaned.toLowerCase() === 'hi0-space') return 'Hi0Space';
  return cleaned;
}
