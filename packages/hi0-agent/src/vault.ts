import { execFileSync } from 'node:child_process';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { VaultCredentialKind, VaultCredentialSummary } from './types.js';

export function writeFileAtomic(filePath: string, content: string, mode = 0o600): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`;
  try {
    writeFileSync(tmpPath, content, { encoding: 'utf8', mode });
    try {
      chmodSync(tmpPath, mode);
    } catch {
      // Best-effort permissions
    }
    renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup errors
    }
    throw err;
  }
}

export class VaultLockedError extends Error {
  readonly code = 'VAULT_LOCKED';
  constructor(message = '密码库已锁定，请先输入二级密码解锁') {
    super(message);
    this.name = 'VaultLockedError';
  }
}

const KEYCHAIN_SERVICE = 'ai.hi0.space.vault';
const VAULT_FILE = 'vault.enc.json';
const KEY_FILE = 'vault.key';
const DPAPI_KEY_FILE = 'vault.key.dpapi';
const LOCK_FILE = 'vault.lock.json';
const DEFAULT_AUTO_LOCK_MINUTES = 10;
const MAX_FAILED_ATTEMPTS = 5;
const COOLDOWN_MS = 30_000;

export interface VaultLockStatus {
  enabled: boolean;
  locked: boolean;
  autoLockMinutes: number;
  remainingCooldownSec: number;
  updatedAt: string | null;
}

interface StoredVaultLock {
  version: 1;
  algorithm: 'scrypt';
  salt: string;
  hash: string;
  autoLockMinutes: number;
  updatedAt: string;
  failedAttempts?: number;
  cooldownUntilMs?: number;
}

export interface VaultEntryInternal extends VaultCredentialSummary {
  secret: string;
}

export interface AddVaultCredentialInput {
  label: string;
  domain: string;
  username: string;
  secret: string;
  kind?: VaultCredentialKind;
}

interface EncryptedVaultEnvelope {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
}

export function normalizeVaultDomain(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  let host = trimmed;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
      return '';
    }
  } else {
    host = trimmed.split('/')[0] ?? '';
  }
  host = host.replace(/^\[|\]$/g, '').split(':')[0] ?? '';
  host = host.replace(/^\*\./, '').replace(/^\.+|\.+$/g, '');
  if (!host || /\s/.test(host)) return '';
  return host;
}

export function isVaultDomainMatch(storedDomainRaw: string, targetDomainOrUrl: string): boolean {
  const stored = normalizeVaultDomain(storedDomainRaw);
  const target = normalizeVaultDomain(targetDomainOrUrl);
  if (!stored || !target) return false;
  return target === stored || target.endsWith(`.${stored}`);
}

export class CredentialVault {
  readonly agentDir: string;
  private readonly vaultPath: string;
  private readonly keyFilePath: string;
  private readonly dpapiKeyFilePath: string;
  private readonly lockFilePath: string;
  private readonly keychainAccount: string;
  private cachedKey: Buffer | null = null;
  private unlockedUntilMs: number | null = null;
  private failedAttempts = 0;
  private cooldownUntilMs = 0;

  constructor(agentDir: string) {
    this.agentDir = resolve(agentDir);
    this.vaultPath = join(this.agentDir, VAULT_FILE);
    this.keyFilePath = join(this.agentDir, KEY_FILE);
    this.dpapiKeyFilePath = join(this.agentDir, DPAPI_KEY_FILE);
    this.lockFilePath = join(this.agentDir, LOCK_FILE);
    this.keychainAccount = createHash('sha256').update(this.agentDir).digest('hex').slice(0, 32);
  }

  private ensureDir(): void {
    mkdirSync(this.agentDir, { recursive: true });
  }

  private shouldUseKeyfileOnly(): boolean {
    return (
      process.env.HI0_VAULT_KEYFILE_ONLY === '1' ||
      (process.platform !== 'darwin' && process.platform !== 'win32')
    );
  }

  private runWindowsDpapi(mode: 'protect' | 'unprotect', inputBase64: string): string {
    const script =
      mode === 'protect'
        ? [
            'Add-Type -AssemblyName System.Security',
            '$raw = $env:HI0_DPAPI_PAYLOAD.Trim()',
            '$bytes = [Convert]::FromBase64String($raw)',
            '$protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
            '[Console]::Out.Write([Convert]::ToBase64String($protected))',
          ].join('; ')
        : [
            'Add-Type -AssemblyName System.Security',
            '$raw = $env:HI0_DPAPI_PAYLOAD.Trim()',
            '$bytes = [Convert]::FromBase64String($raw)',
            '$plain = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
            '[Console]::Out.Write([Convert]::ToBase64String($plain))',
          ].join('; ');
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    return execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        env: { ...process.env, HI0_DPAPI_PAYLOAD: inputBase64 },
        encoding: 'utf8',
        timeout: 15_000,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    ).trim();
  }

  private readKeyFromWindowsDpapi():
    | { status: 'found'; key: Buffer }
    | { status: 'not_found' }
    | { status: 'error'; error: string } {
    if (process.platform !== 'win32' || process.env.HI0_VAULT_KEYFILE_ONLY === '1') {
      return { status: 'not_found' };
    }
    if (!existsSync(this.dpapiKeyFilePath)) {
      return { status: 'not_found' };
    }
    try {
      const protectedB64 = readFileSync(this.dpapiKeyFilePath, 'utf8').trim();
      if (!protectedB64) return { status: 'not_found' };
      const plainB64 = this.runWindowsDpapi('unprotect', protectedB64);
      const buf = Buffer.from(plainB64, 'base64');
      if (buf.length === 32) {
        return { status: 'found', key: buf };
      }
      return { status: 'error', error: 'DPAPI protected key has unexpected length' };
    } catch (err) {
      const e = err as { stderr?: string | Buffer; message?: string };
      const stderrText =
        typeof e.stderr === 'string'
          ? e.stderr
          : Buffer.isBuffer(e.stderr)
            ? e.stderr.toString('utf8')
            : '';
      return {
        status: 'error',
        error: stderrText.trim() || e.message || 'Windows DPAPI unavailable',
      };
    }
  }

  private writeKeyToWindowsDpapi(key: Buffer): boolean {
    if (process.platform !== 'win32' || process.env.HI0_VAULT_KEYFILE_ONLY === '1') {
      return false;
    }
    try {
      const protectedB64 = this.runWindowsDpapi('protect', key.toString('base64'));
      if (!protectedB64) return false;
      this.ensureDir();
      writeFileAtomic(this.dpapiKeyFilePath, `${protectedB64}\n`, 0o600);
      return true;
    } catch {
      return false;
    }
  }

  private readKeyFromKeychain():
    | { status: 'found'; key: Buffer }
    | { status: 'not_found' }
    | { status: 'error'; error: string } {
    if (this.shouldUseKeyfileOnly() || process.platform !== 'darwin') return { status: 'not_found' };
    try {
      const hex = execFileSync(
        'security',
        ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', this.keychainAccount, '-w'],
        { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim();
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return { status: 'found', key: Buffer.from(hex, 'hex') };
      }
      return { status: 'error', error: 'Keychain entry has unexpected format' };
    } catch (err) {
      const e = err as { status?: number; stderr?: string | Buffer; message?: string };
      const stderrText =
        typeof e.stderr === 'string'
          ? e.stderr
          : Buffer.isBuffer(e.stderr)
            ? e.stderr.toString('utf8')
            : '';
      // Exit code 44 is errSecItemNotFound on macOS `security`
      if (e.status === 44 || /could not be found/i.test(stderrText)) {
        return { status: 'not_found' };
      }
      return {
        status: 'error',
        error: stderrText.trim() || e.message || 'Keychain unavailable',
      };
    }
  }

  private writeKeyToKeychain(key: Buffer): boolean {
    if (this.shouldUseKeyfileOnly() || process.platform !== 'darwin') return false;
    try {
      // Never pass -U so an existing Keychain master key can never be overwritten silently
      execFileSync(
        'security',
        [
          'add-generic-password',
          '-s',
          KEYCHAIN_SERVICE,
          '-a',
          this.keychainAccount,
          '-w',
          key.toString('hex'),
        ],
        { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'ignore', 'ignore'] },
      );
      return true;
    } catch {
      return false;
    }
  }

  private readKeyFromKeyfile(): Buffer | null {
    if (!existsSync(this.keyFilePath)) return null;
    try {
      const hex = readFileSync(this.keyFilePath, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(hex)) {
        return Buffer.from(hex, 'hex');
      }
      return null;
    } catch {
      return null;
    }
  }

  private writeKeyToKeyfile(key: Buffer): void {
    this.ensureDir();
    writeFileAtomic(this.keyFilePath, `${key.toString('hex')}\n`, 0o600);
  }

  private hasExistingVaultData(): boolean {
    if (!existsSync(this.vaultPath)) return false;
    try {
      return readFileSync(this.vaultPath, 'utf8').trim().length > 0;
    } catch {
      return true;
    }
  }

  private getOrCreateMasterKey(): Buffer {
    if (this.cachedKey) return this.cachedKey;

    const keychainResult = this.readKeyFromKeychain();
    if (keychainResult.status === 'found') {
      this.cachedKey = keychainResult.key;
      return keychainResult.key;
    }

    const dpapiResult = this.readKeyFromWindowsDpapi();
    if (dpapiResult.status === 'found') {
      this.cachedKey = dpapiResult.key;
      return dpapiResult.key;
    }

    const fromFile = this.readKeyFromKeyfile();
    if (fromFile) {
      this.cachedKey = fromFile;
      return fromFile;
    }

    if (keychainResult.status === 'error') {
      throw new Error(
        `无法访问 macOS 钥匙串中的密码库主密钥（${keychainResult.error}），为防止数据丢失已中止操作`,
      );
    }

    if (dpapiResult.status === 'error') {
      throw new Error(
        `无法通过 Windows DPAPI 解密密码库主密钥（${dpapiResult.error}），为防止数据丢失已中止操作`,
      );
    }

    if (this.hasExistingVaultData()) {
      throw new Error(
        '检测到已有加密密码库但未找到对应主密钥，为防止覆盖已有凭据已中止操作',
      );
    }

    const generated = randomBytes(32);
    const storedInOsVault =
      process.platform === 'win32'
        ? this.writeKeyToWindowsDpapi(generated)
        : this.writeKeyToKeychain(generated);
    if (!storedInOsVault) {
      this.writeKeyToKeyfile(generated);
    }
    this.cachedKey = generated;
    return generated;
  }

  private readEntries(): VaultEntryInternal[] {
    if (!existsSync(this.vaultPath)) return [];
    const rawText = readFileSync(this.vaultPath, 'utf8').trim();
    if (!rawText) return [];
    const envelope = JSON.parse(rawText) as Partial<EncryptedVaultEnvelope>;
    if (
      envelope.version !== 1 ||
      typeof envelope.iv !== 'string' ||
      typeof envelope.tag !== 'string' ||
      typeof envelope.ciphertext !== 'string'
    ) {
      throw new Error('Invalid encrypted vault format');
    }

    const key = this.getOrCreateMasterKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plaintext);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is VaultEntryInternal =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.label === 'string' &&
        typeof item.domain === 'string' &&
        typeof item.username === 'string' &&
        typeof item.secret === 'string',
    );
  }

  private writeEntries(entries: VaultEntryInternal[]): void {
    this.ensureDir();
    const key = this.getOrCreateMasterKey();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(entries), 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();
    const envelope: EncryptedVaultEnvelope = {
      version: 1,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    writeFileAtomic(this.vaultPath, `${JSON.stringify(envelope, null, 2)}\n`, 0o600);
  }

  private assertUnlocked(): void {
    if (this.isLocked()) {
      throw new VaultLockedError();
    }
  }

  private toSummary(entry: VaultEntryInternal): VaultCredentialSummary {
    return {
      id: entry.id,
      label: entry.label,
      domain: entry.domain,
      username: entry.username,
      kind: entry.kind,
      updatedAt: entry.updatedAt,
    };
  }

  list(): VaultCredentialSummary[] {
    this.assertUnlocked();
    return this.readEntries().map((entry) => this.toSummary(entry));
  }

  add(input: AddVaultCredentialInput): VaultCredentialSummary {
    this.assertUnlocked();
    const label = input.label.trim();
    const domain = normalizeVaultDomain(input.domain);
    const username = input.username.trim();
    const secret = input.secret;
    const kind: VaultCredentialKind =
      input.kind === 'token' || input.kind === 'note' ? input.kind : 'login';

    if (!label) throw new Error('Vault credential label is required');
    if (!domain) throw new Error('Vault credential domain is required');
    if (!secret) throw new Error('Vault credential secret is required');

    const entries = this.readEntries();
    const entry: VaultEntryInternal = {
      id: `cred_${randomUUID().slice(0, 8)}`,
      label,
      domain,
      username,
      secret,
      kind,
      updatedAt: new Date().toISOString(),
    };
    entries.push(entry);
    this.writeEntries(entries);
    return this.toSummary(entry);
  }

  remove(id: string): boolean {
    this.assertUnlocked();
    const entries = this.readEntries();
    const filtered = entries.filter((entry) => entry.id !== id);
    if (filtered.length === entries.length) return false;
    this.writeEntries(filtered);
    return true;
  }

  update(
    id: string,
    patch: Partial<Pick<AddVaultCredentialInput, 'label' | 'domain' | 'username' | 'secret' | 'kind'>>,
  ): VaultCredentialSummary | null {
    this.assertUnlocked();
    const entries = this.readEntries();
    const idx = entries.findIndex((entry) => entry.id === id);
    if (idx === -1) return null;
    const prev = entries[idx]!;
    const nextLabel = patch.label !== undefined ? patch.label.trim() : prev.label;
    const nextDomain = patch.domain !== undefined ? normalizeVaultDomain(patch.domain) : prev.domain;
    const nextUsername = patch.username !== undefined ? patch.username.trim() : prev.username;
    const nextSecret = patch.secret !== undefined ? patch.secret : prev.secret;
    const nextKind: VaultCredentialKind =
      patch.kind === 'login' || patch.kind === 'token' || patch.kind === 'note'
        ? patch.kind
        : prev.kind;
    if (!nextLabel || !nextDomain || !nextSecret) {
      throw new Error('Vault credential label, domain, and secret cannot be empty');
    }
    const updated: VaultEntryInternal = {
      ...prev,
      label: nextLabel,
      domain: nextDomain,
      username: nextUsername,
      secret: nextSecret,
      kind: nextKind,
      updatedAt: new Date().toISOString(),
    };
    entries[idx] = updated;
    this.writeEntries(entries);
    return this.toSummary(updated);
  }

  findByDomainAndUsername(domain: string, username: string): VaultEntryInternal | null {
    this.assertUnlocked();
    const normDomain = normalizeVaultDomain(domain);
    const normUser = username.trim().toLowerCase();
    if (!normDomain) return null;
    const entries = this.readEntries();
    const found = entries.find(
      (entry) =>
        isVaultDomainMatch(entry.domain, normDomain) &&
        entry.username.trim().toLowerCase() === normUser,
    );
    return found ? { ...found } : null;
  }

  resolveBestForHost(
    host: string,
    preferKind: VaultCredentialKind = 'token',
    options?: { strictKind?: boolean },
  ): VaultEntryInternal | null {
    this.assertUnlocked();
    const normHost = normalizeVaultDomain(host);
    if (!normHost) return null;
    const entries = this.readEntries().filter(
      (entry) =>
        entry.kind !== 'note' &&
        (!options?.strictKind || entry.kind === preferKind) &&
        Boolean(entry.username.trim()) &&
        Boolean(entry.secret) &&
        isVaultDomainMatch(entry.domain, normHost),
    );
    if (entries.length === 0) return null;
    entries.sort((a, b) => {
      const aKind = a.kind === preferKind ? 1 : 0;
      const bKind = b.kind === preferKind ? 1 : 0;
      if (aKind !== bKind) return bKind - aKind;
      const aExact = normalizeVaultDomain(a.domain) === normHost ? 1 : 0;
      const bExact = normalizeVaultDomain(b.domain) === normHost ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return { ...entries[0]! };
  }

  resolveSecretForDomain(
    idOrDomain: string,
    targetDomainOrUrl?: string,
  ): VaultEntryInternal | null {
    this.assertUnlocked();
    const needle = idOrDomain.trim();
    if (!needle) return null;
    const entries = this.readEntries();

    const byId = entries.find((entry) => entry.id === needle);
    if (byId) {
      if (targetDomainOrUrl && !isVaultDomainMatch(byId.domain, targetDomainOrUrl)) {
        return null;
      }
      return { ...byId };
    }

    const queryDomain = targetDomainOrUrl ?? needle;
    const normalizedQuery = normalizeVaultDomain(queryDomain);
    if (!normalizedQuery) return null;

    const matches = entries.filter((entry) => isVaultDomainMatch(entry.domain, normalizedQuery));
    if (matches.length === 0) return null;

    // Prefer exact domain match over broader parent-domain match, then newest updatedAt
    matches.sort((a, b) => {
      const aExact = normalizeVaultDomain(a.domain) === normalizedQuery ? 1 : 0;
      const bExact = normalizeVaultDomain(b.domain) === normalizedQuery ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return b.updatedAt.localeCompare(a.updatedAt);
    });
    return { ...matches[0]! };
  }

  private readLockConfig(): StoredVaultLock | null {
    if (!existsSync(this.lockFilePath)) return null;
    try {
      const raw = JSON.parse(readFileSync(this.lockFilePath, 'utf8')) as Partial<StoredVaultLock>;
      if (
        raw?.version === 1 &&
        raw.algorithm === 'scrypt' &&
        typeof raw.salt === 'string' &&
        typeof raw.hash === 'string' &&
        raw.salt.length >= 16 &&
        raw.hash.length === 64
      ) {
        const autoLockMinutes =
          typeof raw.autoLockMinutes === 'number' && Number.isFinite(raw.autoLockMinutes)
            ? Math.max(1, Math.min(120, Math.round(raw.autoLockMinutes)))
            : DEFAULT_AUTO_LOCK_MINUTES;
        const failedAttempts =
          typeof raw.failedAttempts === 'number' && Number.isFinite(raw.failedAttempts) && raw.failedAttempts >= 0
            ? Math.floor(raw.failedAttempts)
            : 0;
        const cooldownUntilMs =
          typeof raw.cooldownUntilMs === 'number' && Number.isFinite(raw.cooldownUntilMs) && raw.cooldownUntilMs >= 0
            ? raw.cooldownUntilMs
            : 0;
        return {
          version: 1,
          algorithm: 'scrypt',
          salt: raw.salt,
          hash: raw.hash,
          autoLockMinutes,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
          failedAttempts,
          cooldownUntilMs,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  private writeLockConfig(cfg: StoredVaultLock): void {
    this.ensureDir();
    writeFileAtomic(this.lockFilePath, `${JSON.stringify(cfg, null, 2)}\n`, 0o600);
  }

  private syncThrottleFromConfig(cfg: StoredVaultLock): void {
    const persistedCooldown = cfg.cooldownUntilMs ?? 0;
    if (persistedCooldown > this.cooldownUntilMs) {
      this.cooldownUntilMs = persistedCooldown;
    }
    const persistedFailed = cfg.failedAttempts ?? 0;
    if (persistedFailed > this.failedAttempts) {
      this.failedAttempts = persistedFailed;
    }
  }

  private verifyAgainstLock(passcode: string, cfg: StoredVaultLock): boolean {
    const derived = scryptSync(passcode, cfg.salt, 32);
    const expected = Buffer.from(cfg.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  }

  private verifyWithThrottle(
    passcode: string,
    cfg: StoredVaultLock,
    wrongError: string,
  ): { ok: true } | { ok: false; error: string } {
    this.syncThrottleFromConfig(cfg);
    const now = Date.now();
    if (this.cooldownUntilMs > now) {
      const waitSec = Math.ceil((this.cooldownUntilMs - now) / 1000);
      return {
        ok: false,
        error: `输入错误次数过多，请 ${waitSec} 秒后再试`,
      };
    }
    if (!passcode || !this.verifyAgainstLock(passcode, cfg)) {
      this.failedAttempts += 1;
      if (this.failedAttempts >= MAX_FAILED_ATTEMPTS) {
        this.cooldownUntilMs = Date.now() + COOLDOWN_MS;
        this.failedAttempts = 0;
      }
      try {
        this.writeLockConfig({
          ...cfg,
          failedAttempts: this.failedAttempts,
          cooldownUntilMs: this.cooldownUntilMs,
        });
      } catch {
        // Keep in-memory throttle active even if disk write fails
      }
      return { ok: false, error: wrongError };
    }
    if (this.failedAttempts !== 0 || this.cooldownUntilMs !== 0 || (cfg.failedAttempts ?? 0) !== 0 || (cfg.cooldownUntilMs ?? 0) !== 0) {
      this.failedAttempts = 0;
      this.cooldownUntilMs = 0;
      try {
        this.writeLockConfig({
          ...cfg,
          failedAttempts: 0,
          cooldownUntilMs: 0,
        });
      } catch {
        // Ignore
      }
    }
    return { ok: true };
  }

  getLockStatus(): VaultLockStatus {
    const cfg = this.readLockConfig();
    if (!cfg) {
      return {
        enabled: false,
        locked: false,
        autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
        remainingCooldownSec: 0,
        updatedAt: null,
      };
    }
    this.syncThrottleFromConfig(cfg);
    const now = Date.now();
    const isUnlocked = this.unlockedUntilMs !== null && now < this.unlockedUntilMs;
    if (!isUnlocked) {
      this.unlockedUntilMs = null;
    }
    const remainingCooldownSec =
      this.cooldownUntilMs > now ? Math.ceil((this.cooldownUntilMs - now) / 1000) : 0;
    return {
      enabled: true,
      locked: !isUnlocked,
      autoLockMinutes: cfg.autoLockMinutes,
      remainingCooldownSec,
      updatedAt: cfg.updatedAt,
    };
  }

  isLocked(): boolean {
    return this.getLockStatus().locked;
  }

  touchUnlockSession(): void {
    const cfg = this.readLockConfig();
    if (!cfg) return;
    if (this.unlockedUntilMs !== null && Date.now() < this.unlockedUntilMs) {
      this.unlockedUntilMs = Date.now() + cfg.autoLockMinutes * 60_000;
    }
  }

  lock(): VaultLockStatus {
    this.unlockedUntilMs = null;
    return this.getLockStatus();
  }

  unlock(passcode: string): { ok: boolean; error?: string; status: VaultLockStatus } {
    const cfg = this.readLockConfig();
    if (!cfg) {
      return { ok: true, status: this.getLockStatus() };
    }
    const check = this.verifyWithThrottle(passcode, cfg, '二级密码不正确');
    if (!check.ok) {
      return {
        ok: false,
        error: check.error,
        status: this.getLockStatus(),
      };
    }
    this.unlockedUntilMs = Date.now() + cfg.autoLockMinutes * 60_000;
    return { ok: true, status: this.getLockStatus() };
  }

  setPasscode(input: {
    passcode: string;
    currentPasscode?: string;
    autoLockMinutes?: number;
  }): { ok: boolean; error?: string; status: VaultLockStatus } {
    const existing = this.readLockConfig();
    if (existing) {
      const curr = typeof input.currentPasscode === 'string' ? input.currentPasscode : '';
      const check = this.verifyWithThrottle(curr, existing, '当前二级密码不正确');
      if (!check.ok) {
        return {
          ok: false,
          error: check.error,
          status: this.getLockStatus(),
        };
      }
    }
    const nextPass = typeof input.passcode === 'string' ? input.passcode : '';
    if (nextPass.length < 4) {
      return {
        ok: false,
        error: '二级密码至少需要 4 位字符',
        status: this.getLockStatus(),
      };
    }
    const autoLockMinutes =
      typeof input.autoLockMinutes === 'number' && Number.isFinite(input.autoLockMinutes)
        ? Math.max(1, Math.min(120, Math.round(input.autoLockMinutes)))
        : existing?.autoLockMinutes ?? DEFAULT_AUTO_LOCK_MINUTES;

    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(nextPass, salt, 32).toString('hex');
    const stored: StoredVaultLock = {
      version: 1,
      algorithm: 'scrypt',
      salt,
      hash,
      autoLockMinutes,
      updatedAt: new Date().toISOString(),
      failedAttempts: 0,
      cooldownUntilMs: 0,
    };
    this.writeLockConfig(stored);
    this.failedAttempts = 0;
    this.cooldownUntilMs = 0;
    this.unlockedUntilMs = Date.now() + autoLockMinutes * 60_000;
    return { ok: true, status: this.getLockStatus() };
  }

  disablePasscode(currentPasscode: string): { ok: boolean; error?: string; status: VaultLockStatus } {
    const existing = this.readLockConfig();
    if (!existing) {
      return { ok: true, status: this.getLockStatus() };
    }
    const check = this.verifyWithThrottle(currentPasscode, existing, '当前二级密码不正确');
    if (!check.ok) {
      return {
        ok: false,
        error: check.error,
        status: this.getLockStatus(),
      };
    }
    try {
      rmSync(this.lockFilePath, { force: true });
    } catch {
      // Ignore
    }
    this.unlockedUntilMs = null;
    this.failedAttempts = 0;
    this.cooldownUntilMs = 0;
    return { ok: true, status: this.getLockStatus() };
  }
}
