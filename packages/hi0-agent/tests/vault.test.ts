import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CredentialVault, isVaultDomainMatch, VaultLockedError } from '../src/index.js';

function withKeyfileTempDir(fn: (dir: string) => Promise<void> | void) {
  return async () => {
    const prev = process.env.HI0_VAULT_KEYFILE_ONLY;
    process.env.HI0_VAULT_KEYFILE_ONLY = '1';
    const dir = mkdtempSync(join(tmpdir(), 'hi0-vault-test-'));
    try {
      await fn(dir);
    } finally {
      if (prev === undefined) delete process.env.HI0_VAULT_KEYFILE_ONLY;
      else process.env.HI0_VAULT_KEYFILE_ONLY = prev;
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('isVaultDomainMatch enforces exact and subdomain matching without false positives', () => {
  assert.equal(isVaultDomainMatch('github.com', 'https://github.com/login'), true);
  assert.equal(isVaultDomainMatch('github.com', 'https://app.github.com/oauth'), true);
  assert.equal(isVaultDomainMatch('github.com', 'app.github.com'), true);

  assert.equal(isVaultDomainMatch('github.com', 'https://notgithub.com/login'), false);
  assert.equal(isVaultDomainMatch('github.com', 'https://github.com.evil.com/'), false);
  assert.equal(isVaultDomainMatch('app.github.com', 'https://github.com/'), false);
  assert.equal(isVaultDomainMatch('', 'https://github.com/'), false);
});

test(
  'CredentialVault encrypts at rest with 0600 permissions, never leaks secrets in list(), and resolves domain matches',
  withKeyfileTempDir((dir) => {
    const vault = new CredentialVault(dir);
    const added = vault.add({
      label: 'GitHub Work',
      domain: 'https://github.com/login',
      username: 'alice@example.com',
      secret: 'ghp_super_secret_token_9876',
      kind: 'token',
    });

    assert.equal(added.domain, 'github.com');
    assert.equal(added.username, 'alice@example.com');
    assert.equal('secret' in added, false);

    // Verify encrypted file & keyfile permissions (POSIX) and ciphertext opacity
    const vaultFile = join(dir, 'vault.enc.json');
    const keyFile = join(dir, 'vault.key');
    if (process.platform !== 'win32') {
      assert.equal(statSync(vaultFile).mode & 0o777, 0o600);
      assert.equal(statSync(keyFile).mode & 0o777, 0o600);
    }

    const rawEncrypted = readFileSync(vaultFile, 'utf8');
    assert.equal(rawEncrypted.includes('ghp_super_secret_token_9876'), false);
    assert.equal(rawEncrypted.includes('alice@example.com'), false);

    // Fresh instance reads back using the same keyfile
    const reloaded = new CredentialVault(dir);
    const list = reloaded.list();
    assert.equal(list.length, 1);
    assert.equal(list[0]?.id, added.id);
    assert.equal('secret' in (list[0] as unknown as Record<string, unknown>), false);

    // Subdomain match succeeds; unrelated domain fails
    const matched = reloaded.resolveSecretForDomain('https://gist.github.com/new');
    assert.equal(matched?.secret, 'ghp_super_secret_token_9876');
    assert.equal(reloaded.resolveSecretForDomain('https://evil-github.com/'), null);
    assert.equal(reloaded.resolveSecretForDomain(added.id, 'https://evil.com/'), null);
    assert.equal(
      reloaded.resolveSecretForDomain(added.id, 'https://app.github.com/')?.secret,
      'ghp_super_secret_token_9876',
    );

    assert.equal(reloaded.remove(added.id), true);
    assert.equal(reloaded.list().length, 0);
    assert.equal(reloaded.remove(added.id), false);
  }),
);

test(
  'CredentialVault supports update(), findByDomainAndUsername(), and resolveBestForHost() (preferring tokens)',
  withKeyfileTempDir((dir) => {
    const vault = new CredentialVault(dir);
    const login = vault.add({
      label: 'GitHub',
      domain: 'https://github.com/login',
      username: 'alice',
      secret: 'old-password',
      kind: 'login',
    });

    // findByDomainAndUsername matches case-insensitively and handles subdomains/URLs
    const found = vault.findByDomainAndUsername('https://github.com/session', 'ALICE');
    assert.equal(found?.id, login.id);
    assert.equal(vault.findByDomainAndUsername('gitlab.com', 'alice'), null);

    // update() changes secret in place without exposing plaintext in metadata
    const updated = vault.update(login.id, { secret: 'new-password-123', label: 'GitHub Main' });
    assert.equal(updated?.label, 'GitHub Main');
    assert.equal('secret' in (updated as unknown as Record<string, unknown>), false);
    assert.equal(vault.resolveSecretForDomain(login.id, 'github.com')?.secret, 'new-password-123');

    // resolveBestForHost returns login when only login exists
    const bestBefore = vault.resolveBestForHost('github.com', 'token');
    assert.equal(bestBefore?.id, login.id);
    assert.equal(bestBefore?.secret, 'new-password-123');

    // When a token is added for the same host, resolveBestForHost(..., 'token') prefers it
    const pat = vault.add({
      label: 'GitHub PAT',
      domain: 'github.com',
      username: 'alice',
      secret: 'ghp_token_prefer_me',
      kind: 'token',
    });
    const bestToken = vault.resolveBestForHost('github.com', 'token');
    assert.equal(bestToken?.id, pat.id);
    assert.equal(bestToken?.secret, 'ghp_token_prefer_me');

    // When preferring login, returns login
    const bestLogin = vault.resolveBestForHost('github.com', 'login');
    assert.equal(bestLogin?.id, login.id);
    assert.equal(bestLogin?.secret, 'new-password-123');

    // Non-matching host returns null
    assert.equal(vault.resolveBestForHost('evil-github.com', 'token'), null);
  }),
);

test(
  'CredentialVault enforces scrypt secondary passcode lock, restart lock state, update, and disable',
  withKeyfileTempDir((dir) => {
    const vault = new CredentialVault(dir);
    assert.equal(vault.getLockStatus().enabled, false);
    assert.equal(vault.isLocked(), false);

    // Rejects short passcodes
    const tooShort = vault.setPasscode({ passcode: '123' });
    assert.equal(tooShort.ok, false);

    // Enables secondary passcode and unlocks current session
    const enabled = vault.setPasscode({ passcode: 'hi0-pass-2026', autoLockMinutes: 5 });
    assert.equal(enabled.ok, true);
    assert.equal(enabled.status.enabled, true);
    assert.equal(enabled.status.locked, false);
    assert.equal(enabled.status.autoLockMinutes, 5);

    // New vault instance (simulating app restart) starts locked
    const restarted = new CredentialVault(dir);
    assert.equal(restarted.getLockStatus().enabled, true);
    assert.equal(restarted.isLocked(), true);

    // Wrong passcode stays locked; correct passcode unlocks
    const wrong = restarted.unlock('wrong-pass');
    assert.equal(wrong.ok, false);
    assert.equal(restarted.isLocked(), true);

    const unlocked = restarted.unlock('hi0-pass-2026');
    assert.equal(unlocked.ok, true);
    assert.equal(restarted.isLocked(), false);

    // Immediate manual lock re-locks
    restarted.lock();
    assert.equal(restarted.isLocked(), true);

    // Updating requires current passcode
    const badUpdate = restarted.setPasscode({
      passcode: 'new-pass-9999',
      currentPasscode: 'wrong-pass',
    });
    assert.equal(badUpdate.ok, false);

    const okUpdate = restarted.setPasscode({
      passcode: 'new-pass-9999',
      currentPasscode: 'hi0-pass-2026',
      autoLockMinutes: 30,
    });
    assert.equal(okUpdate.ok, true);
    assert.equal(okUpdate.status.autoLockMinutes, 30);

    // Disabling requires current passcode
    assert.equal(restarted.disablePasscode('hi0-pass-2026').ok, false);
    const disabled = restarted.disablePasscode('new-pass-9999');
    assert.equal(disabled.ok, true);
    assert.equal(disabled.status.enabled, false);
    assert.equal(disabled.status.locked, false);
  }),
);

test(
  'CredentialVault enforces VaultLockedError on all read/write/resolve methods and shares persisted cooldown',
  withKeyfileTempDir((dir) => {
    const vault = new CredentialVault(dir);
    const added = vault.add({
      label: 'GitHub Login',
      domain: 'github.com',
      username: 'alice',
      secret: 'login-secret-123',
      kind: 'login',
    });
    assert.equal(vault.resolveBestForHost('github.com', 'token', { strictKind: true }), null);

    vault.setPasscode({ passcode: 'pass-9999', autoLockMinutes: 5 });
    vault.lock();

    // Every vault operation must reject while locked
    assert.throws(() => vault.list(), VaultLockedError);
    assert.throws(
      () => vault.add({ label: 'x', domain: 'example.com', username: 'u', secret: 's' }),
      VaultLockedError,
    );
    assert.throws(() => vault.remove(added.id), VaultLockedError);
    assert.throws(() => vault.update(added.id, { label: 'y' }), VaultLockedError);
    assert.throws(() => vault.findByDomainAndUsername('github.com', 'alice'), VaultLockedError);
    assert.throws(() => vault.resolveBestForHost('github.com', 'token'), VaultLockedError);
    assert.throws(() => vault.resolveSecretForDomain(added.id, 'github.com'), VaultLockedError);

    // Rate limit is shared across unlock / setPasscode / disablePasscode and persisted across restarts
    assert.equal(vault.unlock('bad1').ok, false);
    assert.equal(vault.setPasscode({ passcode: 'new-pass', currentPasscode: 'bad2' }).ok, false);
    assert.equal(vault.disablePasscode('bad3').ok, false);
    assert.equal(vault.unlock('bad4').ok, false);
    assert.equal(vault.disablePasscode('bad5').ok, false);

    // 6th attempt even with correct passcode must be blocked by cooldown, including on a fresh instance
    const restarted = new CredentialVault(dir);
    assert.ok(restarted.getLockStatus().remainingCooldownSec > 0);
    const blockedUnlock = restarted.unlock('pass-9999');
    assert.equal(blockedUnlock.ok, false);
    assert.match(blockedUnlock.error ?? '', /秒后再试/);
    const blockedDisable = restarted.disablePasscode('pass-9999');
    assert.equal(blockedDisable.ok, false);
    assert.match(blockedDisable.error ?? '', /秒后再试/);
  }),
);

test(
  'CredentialVault refuses to overwrite or regenerate master key when vault.enc.json already exists',
  withKeyfileTempDir((dir) => {
    const vault = new CredentialVault(dir);
    vault.add({
      label: 'Existing',
      domain: 'example.com',
      username: 'alice',
      secret: 'do-not-lose-me',
      kind: 'login',
    });

    // Simulate missing/inaccessible key while encrypted vault file still exists
    rmSync(join(dir, 'vault.key'), { force: true });
    const fresh = new CredentialVault(dir);
    assert.throws(() => fresh.list(), /未找到对应主密钥|无法访问/);
    // Ensure it did NOT generate a replacement vault.key file
    let keyExists = true;
    try {
      statSync(join(dir, 'vault.key'));
    } catch {
      keyExists = false;
    }
    assert.equal(keyExists, false);
  }),
);

test('CredentialVault protects master key with Windows DPAPI on win32 without writing plaintext vault.key', { skip: process.platform !== 'win32' }, () => {
  const prev = process.env.HI0_VAULT_KEYFILE_ONLY;
  delete process.env.HI0_VAULT_KEYFILE_ONLY;
  const dir = mkdtempSync(join(tmpdir(), 'hi0-vault-dpapi-'));
  try {
    const vault = new CredentialVault(dir);
    const added = vault.add({
      label: 'DPAPI Test',
      domain: 'github.com',
      username: 'winuser',
      secret: 'dpapi_secret_value_1234',
      kind: 'token',
    });
    assert.ok(statSync(join(dir, 'vault.key.dpapi')).size > 32);
    let plainKeyExists = true;
    try {
      statSync(join(dir, 'vault.key'));
    } catch {
      plainKeyExists = false;
    }
    assert.equal(plainKeyExists, false);

    const reloaded = new CredentialVault(dir);
    assert.equal(reloaded.resolveSecretForDomain(added.id, 'github.com')?.secret, 'dpapi_secret_value_1234');
  } finally {
    if (prev !== undefined) process.env.HI0_VAULT_KEYFILE_ONLY = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
