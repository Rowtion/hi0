import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
export const WSL2_KERNEL_UPDATE_MSI_URL =
  'https://wslstorestorage.blob.core.windows.net/wslblob/wsl_update_x64.msi';

export interface WslInstallScriptResult {
  ok: boolean;
  needsReboot: boolean;
  method?: string;
  exitCode?: number;
  output?: string;
}

function escapePsSingleQuote(value: string): string {
  return value.replace(/'/g, "''");
}

/**
 * Build a self-contained elevated PowerShell script for enabling/updating WSL2 globally:
 * 1. Always enables built-in Windows WSL + VirtualMachinePlatform offline via `dism.exe`
 *    (0 network required; exit code 3010 = success + reboot required).
 * 2. Tries official `wsl.exe --install --no-distribution` (or `--update`) first so overseas
 *    users and Store-enabled PCs get the latest Store/GitHub WSL 2.x/3.x with full `/dev/dxg` GPU.
 * 3. Falls back to `--web-download` (for LTSC / Store-less PCs).
 * 4. If DNS/GitHub/Store fails (e.g. Mainland China without proxy: ERROR_WINHTTP_NAME_NOT_RESOLVED),
 *    falls back to Microsoft's global Azure Blob CDN kernel package (`wsl_update_x64.msi`, 16 MB)
 *    installed silently via `msiexec.exe`.
 * 5. Writes a UTF-8 JSON report to `resultPath` so the caller never sees opaque Start-Process errors.
 */
export function buildWslInstallPowerShellScript(options: {
  resultPath: string;
  msiTempPath: string;
  needsKernelUpdate?: boolean;
  kernelMsiUrl?: string;
}): string {
  const resultPs = escapePsSingleQuote(options.resultPath);
  const msiPs = escapePsSingleQuote(options.msiTempPath);
  const msiUrlPs = escapePsSingleQuote(options.kernelMsiUrl ?? WSL2_KERNEL_UPDATE_MSI_URL);
  const kernelOnly = options.needsKernelUpdate ? '$true' : '$false';

  return [
    '$ErrorActionPreference = "Continue"',
    '$ProgressPreference = "SilentlyContinue"',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$env:WSL_UTF8 = "1"',
    'try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}',
    `$resultPath = '${resultPs}'`,
    `$msiPath = '${msiPs}'`,
    `$msiUrl = '${msiUrlPs}'`,
    `$kernelOnly = ${kernelOnly}`,
    '$logLines = New-Object System.Collections.Generic.List[string]',
    '$needsReboot = $false',
    '$dismOk = $false',
    '$kernelOk = $false',
    '$method = ""',
    '$finalCode = 0',
    '',
    'function Add-Log([string]$line) {',
    '  if (-not [string]::IsNullOrWhiteSpace($line)) {',
    '    $clean = ($line -replace "\\0", "").Trim()',
    '    if ($clean.Length -gt 0) {',
    '      $logLines.Add($clean)',
    '      Write-Host $clean',
    '    }',
    '  }',
    '}',
    '',
    'function Invoke-Step([string]$label, [string]$exe, [string[]]$stepArgs) {',
    '  Add-Log ("==> " + $label)',
    '  $global:LASTEXITCODE = 0',
    '  try {',
    '    $raw = (& $exe @stepArgs 2>&1 | Out-String)',
    '    $code = if ($null -ne $LASTEXITCODE) { [int]$LASTEXITCODE } else { 0 }',
    '    Add-Log $raw',
    '    return @{ code = $code; text = ($raw -replace "\\0", "").Trim() }',
    '  } catch {',
    '    $errText = $_.Exception.Message',
    '    Add-Log $errText',
    '    return @{ code = 1; text = $errText }',
    '  }',
    '}',
    '',
    'function Test-RebootText([string]$text) {',
    '  return ($text -match "restart|reboot|重新启动|重启|3010")',
    '}',
    '',
    'try {',
    '  if (-not $kernelOnly) {',
    '    $r1 = Invoke-Step "DISM enable Microsoft-Windows-Subsystem-Linux" "dism.exe" @("/online", "/enable-feature", "/featurename:Microsoft-Windows-Subsystem-Linux", "/all", "/norestart")',
    '    $r2 = Invoke-Step "DISM enable VirtualMachinePlatform" "dism.exe" @("/online", "/enable-feature", "/featurename:VirtualMachinePlatform", "/all", "/norestart")',
    '    if (($r1.code -eq 0 -or $r1.code -eq 3010) -and ($r2.code -eq 0 -or $r2.code -eq 3010)) {',
    '      $dismOk = $true',
    '      if ($r1.code -eq 3010 -or $r2.code -eq 3010 -or (Test-RebootText $r1.text) -or (Test-RebootText $r2.text)) {',
    '        $needsReboot = $true',
    '      }',
    '    }',
    '  } else {',
    '    $dismOk = $true',
    '  }',
    '',
    '  $primaryArgs = if ($kernelOnly) { @("--update") } else { @("--install", "--no-distribution") }',
    '  $w1 = Invoke-Step ("wsl.exe " + ($primaryArgs -join " ")) "wsl.exe" $primaryArgs',
    '  if ($w1.code -eq 0 -or $w1.code -eq 3010 -or (Test-RebootText $w1.text)) {',
    '    $kernelOk = $true',
    '    $method = "wsl-store"',
    '    if ($w1.code -eq 3010 -or (Test-RebootText $w1.text)) { $needsReboot = $true }',
    '  }',
    '',
    '  if (-not $kernelOk) {',
    '    $webArgs = if ($kernelOnly) { @("--update", "--web-download") } else { @("--install", "--no-distribution", "--web-download") }',
    '    $w2 = Invoke-Step ("wsl.exe " + ($webArgs -join " ")) "wsl.exe" $webArgs',
    '    if ($w2.code -eq 0 -or $w2.code -eq 3010 -or (Test-RebootText $w2.text)) {',
    '      $kernelOk = $true',
    '      $method = "wsl-web-download"',
    '      if ($w2.code -eq 3010 -or (Test-RebootText $w2.text)) { $needsReboot = $true }',
    '    }',
    '  }',
    '',
    '  if (-not $kernelOk) {',
    '    Add-Log ("==> Downloading Microsoft Azure CDN WSL2 kernel update: " + $msiUrl)',
    '    try {',
    '      Invoke-WebRequest -Uri $msiUrl -OutFile $msiPath -UseBasicParsing -TimeoutSec 120',
    '      $mp = Start-Process -FilePath "msiexec.exe" -ArgumentList @("/i", $msiPath, "/qn", "/norestart") -Wait -PassThru',
    '      $mCode = if ($null -ne $mp.ExitCode) { [int]$mp.ExitCode } else { 1 }',
    '      Add-Log ("msiexec exit code: " + $mCode)',
    '      if ($mCode -eq 0 -or $mCode -eq 3010 -or $mCode -eq 1638) {',
    '        $kernelOk = $true',
    '        $method = "microsoft-cdn-msi"',
    '        if ($mCode -eq 3010) { $needsReboot = $true }',
    '      } else {',
    '        $finalCode = $mCode',
    '      }',
    '    } catch {',
    '      Add-Log ("MSI fallback failed: " + $_.Exception.Message)',
    '      $finalCode = 1',
    '    } finally {',
    '      if (Test-Path $msiPath) { Remove-Item -Force $msiPath -ErrorAction SilentlyContinue }',
    '    }',
    '  }',
    '',
    '  if ($kernelOk -and -not $needsReboot) {',
    '    $sv = Invoke-Step "wsl.exe --set-default-version 2" "wsl.exe" @("--set-default-version", "2")',
    '    if (Test-RebootText $sv.text) { $needsReboot = $true }',
    '  }',
    '',
    '  $ok = ($dismOk -and ($kernelOk -or $needsReboot))',
    '  if ($ok) { $finalCode = 0 } elseif ($finalCode -eq 0) { $finalCode = 1 }',
    '  $summary = ($logLines -join "`n")',
    '  if ($summary.Length -gt 4000) { $summary = $summary.Substring($summary.Length - 4000) }',
    '  $payload = @{',
    '    ok = $ok',
    '    needsReboot = $needsReboot',
    '    method = $method',
    '    exitCode = $finalCode',
    '    output = $summary',
    '  } | ConvertTo-Json -Depth 3',
    '  [System.IO.File]::WriteAllText($resultPath, $payload, [System.Text.UTF8Encoding]::new($false))',
    '  exit $finalCode',
    '} catch {',
    '  Add-Log $_.Exception.Message',
    '  $payload = @{',
    '    ok = $false',
    '    needsReboot = $needsReboot',
    '    method = $method',
    '    exitCode = 1',
    '    output = ($logLines -join "`n")',
    '  } | ConvertTo-Json -Depth 3',
    '  [System.IO.File]::WriteAllText($resultPath, $payload, [System.Text.UTF8Encoding]::new($false))',
    '  exit 1',
    '}',
  ].join('\r\n');
}

export function parseWslInstallScriptResult(rawJson: string): WslInstallScriptResult | null {
  try {
    const cleaned = rawJson.replace(/^\uFEFF/, '').trim();
    if (!cleaned) return null;
    const parsed = JSON.parse(cleaned) as Partial<WslInstallScriptResult>;
    return {
      ok: Boolean(parsed.ok),
      needsReboot: Boolean(parsed.needsReboot),
      method: typeof parsed.method === 'string' ? parsed.method : undefined,
      exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : undefined,
      output: typeof parsed.output === 'string' ? parsed.output : undefined,
    };
  } catch {
    return null;
  }
}

export class WslVmDriver extends BaseHttpGuestVmDriver {
  readonly runtime = 'wsl2' as const;
  override readonly imageFormat = 'wsl-rootfs' as const;
  readonly distroName: string;
  readonly wslBin: string;
  readonly wslInstallDir: string;

  private readonly execWslFn: WslExecFn;
  private readonly usesCustomExecWsl: boolean;
  private readonly spawnWslFn: (
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
  ) => ChildProcess;
  private guestEntryProc: ChildProcess | null = null;
  private activeMappedPorts: { displayPort: number; launcherPort: number } | null = null;
  private lastEntryStderr = '';

  constructor(options: WslVmDriverOptions = {}) {
    super({
      ...options,
      guestArch: options.guestArch ?? getDefaultGuestArch(process.arch, 'win32'),
    });
    this.distroName = options.distroName ?? (options.vmName ? toWslDistroName(options.vmName) : 'Hi0Space');
    this.wslBin = options.wslBin ?? 'wsl.exe';
    this.wslInstallDir = options.wslInstallDir ?? join(this.baseDataDir, 'wsl', this.distroName);
    this.usesCustomExecWsl = typeof options.execWsl === 'function';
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

  private portStateFilePath(): string {
    return join(this.baseDataDir, `wsl-ports-${this.distroName}.json`);
  }

  private readPersistedPorts(): { displayPort: number; launcherPort: number } | null {
    try {
      const raw = readFileSync(this.portStateFilePath(), 'utf8');
      const parsed = JSON.parse(raw) as { displayPort?: unknown; launcherPort?: unknown };
      if (
        typeof parsed.displayPort === 'number' &&
        typeof parsed.launcherPort === 'number' &&
        parsed.displayPort > 1024 &&
        parsed.launcherPort > 1024
      ) {
        return { displayPort: parsed.displayPort, launcherPort: parsed.launcherPort };
      }
    } catch {
      // Ignore missing or unreadable cache
    }
    return null;
  }

  private writePersistedPorts(displayPort: number, launcherPort: number): void {
    try {
      mkdirSync(this.baseDataDir, { recursive: true });
      writeFileSync(
        this.portStateFilePath(),
        `${JSON.stringify({ displayPort, launcherPort, updatedAt: Date.now() })}\n`,
        'utf8',
      );
    } catch {
      // Best-effort
    }
  }

  private async probeLauncherPort(port: number): Promise<boolean> {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`, {
        signal: AbortSignal.timeout(1_500),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { ok?: boolean };
      return Boolean(body?.ok);
    } catch {
      return false;
    }
  }

  private wslEnv(): NodeJS.ProcessEnv {
    return {
      ...this.env(),
      WSL_UTF8: '1',
    };
  }

  async getEngineDiagnostics(): Promise<EngineDiagnostics> {
    if (this.localMode) return { available: true };
    const classify = (text: string): EngineDiagnostics | null => {
      if (/0x80370102|HCS_E_HYPERV_NOT_INSTALLED|virtualization.*bios|BIOS.*虚拟化|请启用虚拟机平台|Virtual Machine Platform/i.test(text)) {
        return {
          available: false,
          needsReboot: /restart|reboot|重新启动|重启/i.test(text),
          message:
            'WSL2 虚拟化未启用（0x80370102）：请在 BIOS/UEFI 中开启虚拟化（Intel VT-x / AMD-V），并在 Windows 功能中启用“虚拟机平台”后重启电脑。',
        };
      }
      if (/restart|reboot|重新启动|重启/i.test(text)) {
        return {
          available: false,
          needsReboot: true,
          message: 'WSL2 已安装，请重启 Windows 后重新打开 Hi0。',
        };
      }
      if (/0x800701bc|requires an update to its kernel|wsl --update|需要更新其内核组件|aka\.ms\/wsl2kernel/i.test(text)) {
        return {
          available: false,
          needsKernelUpdate: true,
          message: 'WSL2 内核组件需要更新，请以管理员身份运行 wsl --update（或点击一键启用 WSL2）后重试。',
        };
      }
      if (
        /not enabled|not installed|未安装适用于\s*Linux|尚未安装|is not recognized|无法将.*wsl.*识别|0x8007019e/i.test(
          text,
        )
      ) {
        return {
          available: false,
          message: '未检测到已启用的 WSL2，请点击“一键启用 WSL2”完成安装。',
        };
      }
      return null;
    };

    try {
      const { stdout, stderr } = await this.execWslFn(['--status'], 10_000);
      const combined = `${stdout}\n${stderr}`;
      const issue = classify(combined);
      if (issue) return issue;
      return { available: true };
    } catch (err) {
      const msg = (err as Error)?.message ?? '';
      const issue = classify(msg);
      if (issue) return issue;
      // Fallback: check `--version` in case `--status` returns non-zero when no default distro exists yet
      try {
        const ver = await this.execWslFn(['--version'], 8_000);
        const verIssue = classify(`${ver.stdout}\n${ver.stderr}`);
        if (verIssue) return verIssue;
        return { available: true };
      } catch (verErr) {
        const verMsg = (verErr as Error)?.message || msg;
        const verIssue = classify(verMsg);
        if (verIssue) return verIssue;
        return {
          available: false,
          message: verMsg || '未检测到 WSL2，请先启用 Windows 子系统 Linux (WSL2)。',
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
   * Enable or update WSL2 globally with automatic offline + CDN fallback:
   * - Runs one single UAC-elevated PowerShell helper script that:
   *   1. Enables built-in Windows WSL + VirtualMachinePlatform features offline via `dism.exe`
   *   2. Tries `wsl --install --no-distribution` (Store, latest WSL 2.x/3.x overseas)
   *   3. Falls back to `--web-download` (GitHub, Store-less/LTSC)
   *   4. Falls back to Microsoft Azure global CDN `wsl_update_x64.msi` (Mainland China DNS-safe)
   * - Writes a structured UTF-8 JSON report so real errors & reboot requirements are surfaced clearly.
   */
  async installWslEngine(): Promise<{ ok: boolean; needsReboot: boolean; output: string }> {
    const diag = await this.getEngineDiagnostics().catch(
      (): EngineDiagnostics => ({ available: false }),
    );
    const wslArgs = diag.needsKernelUpdate ? ['--update'] : ['--install', '--no-distribution'];

    if (process.platform === 'win32' && !this.usesCustomExecWsl) {
      const stamp = `${process.pid}-${Date.now()}`;
      const scriptPath = join(tmpdir(), `hi0-wsl-setup-${stamp}.ps1`);
      const resultPath = join(tmpdir(), `hi0-wsl-setup-${stamp}.json`);
      const msiTempPath = join(tmpdir(), `hi0-wsl-update-${stamp}.msi`);
      try {
        const scriptContent = buildWslInstallPowerShellScript({
          resultPath,
          msiTempPath,
          needsKernelUpdate: Boolean(diag.needsKernelUpdate),
        });
        // UTF-8 with BOM ensures Windows PowerShell 5.1 parses UTF-8 script text reliably
        writeFileSync(scriptPath, `\uFEFF${scriptContent}`, 'utf8');

        const escapedScript = escapePsSingleQuote(scriptPath);
        const launcherCmd =
          `try { $p = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','${escapedScript}' -WindowStyle Hidden -Verb RunAs -Wait -PassThru -ErrorAction Stop; exit $p.ExitCode } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1223 }`;

        const launchOutcome = await new Promise<{ exitCode: number; stdout: string; stderr: string }>(
          (resolvePromise) => {
            execFile(
              'powershell.exe',
              ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', launcherCmd],
              {
                encoding: 'utf8',
                timeout: 300_000,
                windowsHide: true,
              },
              (err, out, errOut) => {
                const code =
                  err && typeof (err as { code?: unknown }).code === 'number'
                    ? ((err as { code: number }).code as number)
                    : err
                      ? 1
                      : 0;
                resolvePromise({
                  exitCode: code,
                  stdout: (out ?? '').trim(),
                  stderr: (errOut ?? '').trim(),
                });
              },
            );
          },
        );

        const report = existsSync(resultPath)
          ? parseWslInstallScriptResult(readFileSync(resultPath, 'utf8'))
          : null;

        if (report) {
          if (report.output) {
            console.log(`[hi0-wsl] setup (${report.method ?? 'auto'}, ok=${report.ok}, reboot=${report.needsReboot}):\n${report.output}`);
          }
          const postDiag = await this.getEngineDiagnostics().catch(
            (): EngineDiagnostics => ({ available: false, needsReboot: report.needsReboot }),
          );
          if (report.ok || postDiag.available) {
            const needsReboot = Boolean(report.needsReboot || postDiag.needsReboot || !postDiag.available);
            return {
              ok: true,
              needsReboot,
              output: needsReboot
                ? '已开启 Windows 隔离沙盒，请重启电脑后重新打开 Hi0。'
                : 'Windows 隔离沙盒已就绪。',
            };
          }
          const rawOutput = report.output || postDiag.message || '';
          const needsReboot = /restart|reboot|重新启动|重启|3010/i.test(rawOutput);
          if (needsReboot) {
            return {
              ok: true,
              needsReboot: true,
              output: '已开启 Windows 隔离沙盒，请重启电脑后重新打开 Hi0。',
            };
          }
          return {
            ok: false,
            needsReboot: false,
            output: /0x80370102|HCS_E_HYPERV_NOT_INSTALLED|BIOS/i.test(rawOutput)
              ? '当前电脑尚未开启硬件虚拟化，请在 BIOS 中启用虚拟化后重试。'
              : '自动配置未完成，请重新运行 Hi0 安装程序或点击托盘「打开日志目录」查看详情。',
          };
        }

        const rawLaunchErr = launchOutcome.stderr || launchOutcome.stdout;
        if (rawLaunchErr) {
          console.error(`[hi0-wsl] elevation launcher error (code=${launchOutcome.exitCode}): ${rawLaunchErr}`);
        }
        if (
          launchOutcome.exitCode === 1223 ||
          /canceled by the user|cancelled by the user|被用户取消|1223/i.test(rawLaunchErr)
        ) {
          return {
            ok: false,
            needsReboot: false,
            output: '已取消管理员授权，请在弹出的系统授权框中点击「是」以完成配置。',
          };
        }
        return {
          ok: false,
          needsReboot: false,
          output: '未能获取管理员授权，请重新运行 Hi0 安装程序完成一键配置。',
        };
      } catch (err) {
        const msg = (err as Error)?.message ?? String(err);
        return {
          ok: false,
          needsReboot: /restart|reboot|重新启动|重启/i.test(msg),
          output: msg,
        };
      } finally {
        rmSync(scriptPath, { force: true });
        rmSync(resultPath, { force: true });
        rmSync(msiTempPath, { force: true });
      }
    }

    try {
      const { stdout, stderr } = await this.execWslFn(wslArgs, 180_000);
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
    const persisted = this.readPersistedPorts();
    if (persisted && (await this.probeLauncherPort(persisted.launcherPort))) {
      return persisted;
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
    const workspaceB64 = Buffer.from(workspaceWin, 'utf8').toString('base64');
    const projectsB64 = Buffer.from(JSON.stringify(projects), 'utf8').toString('base64');

    const gpuMode = (process.env.HI0_GPU || 'auto').trim() || 'auto';
    const chromiumGpu = (process.env.HI0_CHROMIUM_GPU || '1').trim() || '1';

    // Pass all host-to-guest runtime parameters via `env` argv + UTF-8 base64 for paths
    // (immune to Chinese/non-ASCII Windows ACP codepages and spaces in usernames).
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
      `HI0_MOUNT_WORKSPACE_B64=${workspaceB64}`,
      `HI0_MOUNT_PROJECTS_B64=${projectsB64}`,
      '/usr/local/bin/hi0-entrypoint.sh',
    ];
  }

  protected async ensureGuestStartedUnlocked(): Promise<void> {
    const health = await this.fetchGuestHealth();
    if (health?.waylandReady) {
      this.activeMappedPorts = { displayPort: this.displayPort, launcherPort: this.launcherPort };
      this.writePersistedPorts(this.displayPort, this.launcherPort);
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

    this.lastEntryStderr = '';
    const args = this.buildEntrypointCommandArgs();
    const proc = this.spawnWslFn(this.wslBin, args, this.wslEnv());
    this.guestEntryProc = proc;
    this.activeMappedPorts = { displayPort: this.displayPort, launcherPort: this.launcherPort };
    this.writePersistedPorts(this.displayPort, this.launcherPort);

    // Continuously drain stderr so the 64 KB Windows OS pipe can never backpressure/deadlock the guest entrypoint.
    proc.stderr?.on('data', (chunk: Buffer | string) => {
      const text = decodeWslOutput(chunk);
      if (!text) return;
      this.lastEntryStderr = `${this.lastEntryStderr}${text}`.slice(-8192);
    });

    proc.on('exit', (code) => {
      if (this.guestEntryProc === proc) {
        this.guestEntryProc = null;
      }
      if (typeof code === 'number' && code !== 0 && this.lastEntryStderr.trim()) {
        console.error(
          `[hi0-wsl] distro ${this.distroName} exited (code ${code}): ${this.lastEntryStderr.trim().slice(-600)}`,
        );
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
