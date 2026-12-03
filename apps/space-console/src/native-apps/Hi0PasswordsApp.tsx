import {
  Check,
  Copy,
  Key,
  KeyRound,
  Lock,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AppIcon } from '../AppIcon';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import type { GuestAppInfo } from '../app-catalog';
import {
  type VaultCredentialKind,
  type VaultCredentialSummary,
} from '../chat/security-helpers';
import { useI18n } from '../i18n';
import {
  ArcAlert,
  ArcBadge,
  ArcButton,
  ArcPasswordField,
  ArcSegmentedControl,
  ArcSwitch,
} from '../ui/arc';
import { parsePasswordExportCsv, type ParsedCsvCredential } from './vault-csv';
import './hi0-passwords.css';

type PasswordFilter = 'all' | 'login' | 'token';

interface VaultAgentUser {
  id: string;
  displayName: string;
  role: 'admin' | 'agent';
  enabled: boolean;
  color: string;
  credentialScopes: string[];
  lastSeenAt: number | null;
}

interface VaultLockStatus {
  enabled: boolean;
  locked: boolean;
  autoLockMinutes: number;
  remainingCooldownSec: number;
  updatedAt: string | null;
}

const MONO_PALETTE = ['#2574e8', '#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899'];

function monogramColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MONO_PALETTE[h % MONO_PALETTE.length];
}

function bareHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const host = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
      ? new URL(trimmed).hostname.toLowerCase()
      : (trimmed.split('/')[0] ?? '').split(':')[0] ?? '';
    return host.replace(/^www\./, '').replace(/^\.+|\.+$/g, '');
  } catch {
    return '';
  }
}

function matchAppForCredential(
  item: Pick<VaultCredentialSummary, 'domain' | 'label'>,
  apps: readonly GuestAppInfo[],
): GuestAppInfo | null {
  const itemHost = bareHost(item.domain);
  if (itemHost) {
    for (const app of apps) {
      if (!app.url) continue;
      const appHost = bareHost(app.url);
      if (
        appHost &&
        (itemHost === appHost || itemHost.endsWith(`.${appHost}`) || appHost.endsWith(`.${itemHost}`))
      ) {
        return app;
      }
    }
  }
  const cleanLabel = item.label.trim().toLowerCase();
  if (cleanLabel) {
    for (const app of apps) {
      if (app.kind === 'cli') continue;
      if ((app.title ?? '').trim().toLowerCase() === cleanLabel) {
        return app;
      }
    }
  }
  return null;
}

function isPublicHostname(host: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(host);
}

function CredentialAvatar({
  item,
  apps,
  size,
  hero = false,
}: {
  item: Pick<VaultCredentialSummary, 'domain' | 'label'>;
  apps: readonly GuestAppInfo[];
  size: number;
  hero?: boolean;
}) {
  const matchedApp = useMemo(() => matchAppForCredential(item, apps), [apps, item.domain, item.label]);
  const host = useMemo(() => bareHost(item.domain), [item.domain]);
  const faviconUrl = !matchedApp && isPublicHostname(host)
    ? `/api/browser/favicon?host=${encodeURIComponent(host)}`
    : null;
  const [faviconFailed, setFaviconFailed] = useState(false);

  useEffect(() => {
    setFaviconFailed(false);
  }, [faviconUrl]);

  const initial = (item.label.trim().slice(0, 1) || 'K').toUpperCase();

  if (matchedApp) {
    return (
      <span
        className={hero ? 'hi0-pw-avatar hi0-pw-avatar--hero' : 'hi0-pw-avatar'}
        aria-hidden="true"
      >
        <AppIcon app={matchedApp} size={hero ? 36 : 26} />
      </span>
    );
  }

  if (faviconUrl && !faviconFailed) {
    return (
      <span
        className={hero ? 'hi0-pw-avatar hi0-pw-avatar--hero' : 'hi0-pw-avatar'}
        aria-hidden="true"
      >
        <img
          src={faviconUrl}
          alt=""
          className="hi0-pw-avatar-img"
          width={hero ? 30 : 22}
          height={hero ? 30 : 22}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFaviconFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={hero ? 'hi0-pw-hero-mono' : 'hi0-pw-mono'}
      style={{
        background: monogramColor(item.domain || item.label),
        width: size,
        height: size,
      }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export interface Hi0PasswordsAppProps {
  apps?: GuestAppInfo[];
}

export function Hi0PasswordsApp({ apps = [] }: Hi0PasswordsAppProps) {
  const { t, formatDate, locale } = useI18n();
  const isZh = locale.startsWith('zh');
  const [items, setItems] = useState<VaultCredentialSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<PasswordFilter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [agentUsers, setAgentUsers] = useState<VaultAgentUser[]>([]);
  const [busyAccessUserId, setBusyAccessUserId] = useState<string | null>(null);

  const loadAgentUsers = useCallback(async () => {
    try {
      const res = await fetch('/api/users');
      if (!res.ok) return;
      const data = (await res.json()) as { ok?: boolean; users?: VaultAgentUser[] };
      if (data.ok && Array.isArray(data.users)) {
        setAgentUsers(data.users.filter((u) => u.role === 'agent'));
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadAgentUsers();
  }, [loadAgentUsers]);

  const isAgentAllowedAll = useCallback((user: VaultAgentUser): boolean => {
    return (user.credentialScopes ?? []).some((s) => s.trim() === '*');
  }, []);

  const isAgentAllowedForDomain = useCallback((user: VaultAgentUser, rawDomain: string): boolean => {
    const clean = bareHost(rawDomain) || rawDomain.trim().toLowerCase();
    if (!clean) return false;
    const scopes = user.credentialScopes ?? [];
    return scopes.some((s) => {
      const sc = s.trim().toLowerCase();
      return sc === '*' || sc === clean || clean.endsWith(`.${sc}`);
    });
  }, []);

  const updateAgentScopes = useCallback(
    async (user: VaultAgentUser, nextScopes: string[]) => {
      setBusyAccessUserId(user.id);
      setError(null);
      try {
        const res = await fetch(`/api/users/${encodeURIComponent(user.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credentialScopes: nextScopes }),
        });
        const data = (await res.json().catch(() => ({ ok: false }))) as {
          ok?: boolean;
          users?: VaultAgentUser[];
          error?: string;
        };
        if (res.ok && data.ok) {
          if (Array.isArray(data.users)) {
            setAgentUsers(data.users.filter((u) => u.role === 'agent'));
          } else {
            await loadAgentUsers();
          }
        } else if (data.error) {
          setError(data.error);
        }
      } catch {
        setError(t('passwords.error.connectFailed'));
      } finally {
        setBusyAccessUserId(null);
      }
    },
    [loadAgentUsers, t],
  );

  const handleToggleAgentAllAccess = useCallback(
    async (user: VaultAgentUser, nextAllowed: boolean) => {
      const nextScopes = nextAllowed ? ['*'] : [];
      await updateAgentScopes(user, nextScopes);
    },
    [updateAgentScopes],
  );

  const handleToggleAgentAccess = useCallback(
    async (user: VaultAgentUser, rawDomain: string, nextAllowed: boolean) => {
      const clean = bareHost(rawDomain) || rawDomain.trim().toLowerCase();
      if (!clean) return;
      const current = (user.credentialScopes ?? []).map((s) => s.trim().toLowerCase()).filter(Boolean);
      let nextScopes: string[];
      if (nextAllowed) {
        nextScopes = Array.from(new Set([...current, clean]));
      } else {
        nextScopes = current.filter((s) => s !== '*' && s !== clean && !clean.endsWith(`.${s}`));
      }
      await updateAgentScopes(user, nextScopes);
    },
    [updateAgentScopes],
  );
  const [error, setError] = useState<string | null>(null);

  // Secondary passcode & unified settings pane state
  const [lockStatus, setLockStatus] = useState<VaultLockStatus>({
    enabled: false,
    locked: false,
    autoLockMinutes: 10,
    remainingCooldownSec: 0,
    updatedAt: null,
  });
  const [unlockInput, setUnlockInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currPassInput, setCurrPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmPassInput, setConfirmPassInput] = useState('');
  const [autoLockMinutes, setAutoLockMinutes] = useState<number>(10);
  const [lockSaving, setLockSaving] = useState(false);
  const [lockNotice, setLockNotice] = useState<string | null>(null);

  // Selective CSV import state
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const [csvCandidates, setCsvCandidates] = useState<ParsedCsvCredential[] | null>(null);
  const [csvSelectedKeys, setCsvSelectedKeys] = useState<Set<string>>(() => new Set());
  const [csvQuery, setCsvQuery] = useState('');
  const [csvImporting, setCsvImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  const formatDateTime = useCallback(
    (iso: string): string => {
      if (!iso) return '—';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return formatDate(d, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    },
    [formatDate],
  );

  const kindLabel = useCallback(
    (k: VaultCredentialKind): string => {
      if (k === 'token') return t('passwords.filter.token');
      if (k === 'note') return t('passwords.filter.note');
      return t('passwords.filter.login');
    },
    [t],
  );

  const syncLockFromResponse = useCallback(
    (
      res: Response,
      data: { locked?: boolean; lock?: VaultLockStatus } | null | undefined,
    ): boolean => {
      if (data?.lock) {
        setLockStatus(data.lock);
        setAutoLockMinutes(data.lock.autoLockMinutes);
      }
      if (res.status === 423 || data?.locked || data?.lock?.locked) {
        if (!data?.lock) {
          setLockStatus((prev) => ({ ...prev, enabled: true, locked: true }));
        }
        setItems([]);
        setSelectedId(null);
        setSettingsOpen(false);
        setCsvCandidates(null);
        return true;
      }
      return false;
    },
    [],
  );

  const loadVault = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/agent/vault');
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        locked?: boolean;
        lock?: VaultLockStatus;
        items?: VaultCredentialSummary[];
        error?: string;
      } | null;
      if (syncLockFromResponse(res, data)) {
        return;
      }
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? t('passwords.error.loadFailed'));
        return;
      }
      if (Array.isArray(data.items)) {
        setItems(data.items);
        setSelectedId((prev) => {
          if (prev && data.items!.some((it) => it.id === prev)) return prev;
          return data.items![0]?.id ?? null;
        });
      }
    } catch {
      setError(t('passwords.error.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [syncLockFromResponse, t]);

  async function handleUnlock(ev: FormEvent) {
    ev.preventDefault();
    if (!unlockInput) return;
    setUnlocking(true);
    setLockError(null);
    try {
      const res = await fetch('/api/agent/vault/lock/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: unlockInput }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        lock?: VaultLockStatus;
        items?: VaultCredentialSummary[];
        error?: string;
      } | null;
      if (data?.lock) {
        setLockStatus(data.lock);
        setAutoLockMinutes(data.lock.autoLockMinutes);
      }
      if (!res.ok || !data?.ok) {
        setLockError(data?.error ?? (isZh ? '二级密码不正确' : 'Incorrect passcode'));
        return;
      }
      setUnlockInput('');
      if (Array.isArray(data.items)) {
        setItems(data.items);
        setSelectedId(data.items[0]?.id ?? null);
      } else {
        await loadVault();
      }
    } catch {
      setLockError(t('passwords.error.connectFailed'));
    } finally {
      setUnlocking(false);
    }
  }

  async function handleLockNow() {
    setLockError(null);
    setSettingsOpen(false);
    setCsvCandidates(null);
    try {
      const res = await fetch('/api/agent/vault/lock/lock', { method: 'POST' });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        lock?: VaultLockStatus;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setError(data?.error ?? t('passwords.error.connectFailed'));
        return;
      }
      if (data.lock) {
        setLockStatus(data.lock);
      }
      setItems([]);
      setSelectedId(null);
      setUnlockInput('');
    } catch {
      setError(t('passwords.error.connectFailed'));
    }
  }

  async function handleSavePasscode(ev: FormEvent) {
    ev.preventDefault();
    setLockError(null);
    setLockNotice(null);
    if (lockStatus.enabled && !currPassInput) {
      setLockError(isZh ? '请先输入当前二级密码' : 'Enter current passcode');
      return;
    }
    if (newPassInput.length < 4) {
      setLockError(isZh ? '二级密码至少需要 4 位字符' : 'Passcode must be at least 4 characters');
      return;
    }
    if (newPassInput !== confirmPassInput) {
      setLockError(isZh ? '两次输入的密码不一致' : 'Passcodes do not match');
      return;
    }
    setLockSaving(true);
    try {
      const res = await fetch('/api/agent/vault/lock/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: newPassInput,
          ...(lockStatus.enabled ? { currentPasscode: currPassInput } : {}),
          autoLockMinutes,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        lock?: VaultLockStatus;
        error?: string;
      } | null;
      if (data?.lock) {
        setLockStatus(data.lock);
        setAutoLockMinutes(data.lock.autoLockMinutes);
      }
      if (!res.ok || !data?.ok) {
        setLockError(data?.error ?? (isZh ? '保存二级密码失败' : 'Failed to save passcode'));
        return;
      }
      setCurrPassInput('');
      setNewPassInput('');
      setConfirmPassInput('');
      setLockNotice(isZh ? '二级密码已更新并生效' : 'Secondary passcode saved');
    } catch {
      setLockError(t('passwords.error.connectFailed'));
    } finally {
      setLockSaving(false);
    }
  }

  async function handleDisablePasscode() {
    setLockError(null);
    setLockNotice(null);
    if (!currPassInput) {
      setLockError(isZh ? '关闭前请输入当前二级密码' : 'Enter current passcode to disable');
      return;
    }
    setLockSaving(true);
    try {
      const res = await fetch('/api/agent/vault/lock/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPasscode: currPassInput }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        lock?: VaultLockStatus;
        error?: string;
      } | null;
      if (data?.lock) {
        setLockStatus(data.lock);
      }
      if (!res.ok || !data?.ok) {
        setLockError(data?.error ?? (isZh ? '关闭二级密码失败' : 'Failed to disable passcode'));
        return;
      }
      setCurrPassInput('');
      setNewPassInput('');
      setConfirmPassInput('');
      setLockNotice(isZh ? '二级密码已关闭' : 'Secondary passcode disabled');
    } catch {
      setLockError(t('passwords.error.connectFailed'));
    } finally {
      setLockSaving(false);
    }
  }

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const counts = useMemo(() => {
    let login = 0;
    let token = 0;
    for (const item of items) {
      if (item.kind === 'token') token += 1;
      else if (item.kind === 'login') login += 1;
    }
    return { all: items.length, login, token };
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.domain.toLowerCase().includes(q) ||
        item.username.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const selectedItem =
    visibleItems.find((it) => it.id === selectedId) ?? visibleItems[0] ?? null;

  const filterTitle =
    filter === 'all'
      ? t('passwords.filter.all')
      : filter === 'login'
        ? t('passwords.filter.login')
        : t('passwords.filter.token');

  const copyValue = (key: string, value: string) => {
    if (!value) return;
    void navigator.clipboard?.writeText(value).catch(() => null);
    setCopiedField(key);
    window.setTimeout(() => setCopiedField((prev) => (prev === key ? null : prev)), 1400);
  };

  async function handleDelete(id: string) {
    setError(null);
    try {
      const res = await fetch(`/api/agent/vault?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        locked?: boolean;
        lock?: VaultLockStatus;
        items?: VaultCredentialSummary[];
        error?: string;
      };
      if (syncLockFromResponse(res, data)) {
        return;
      }
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('passwords.error.deleteFailed'));
        return;
      }
      setConfirmDeleteId(null);
      const nextItems = Array.isArray(data.items)
        ? data.items
        : items.filter((it) => it.id !== id);
      setItems(nextItems);
      setSelectedId(nextItems[0]?.id ?? null);
    } catch {
      setError(t('passwords.error.connectFailed'));
    }
  }

  const existingKeys = useMemo(() => {
    const s = new Set<string>();
    for (const it of items) {
      s.add(`${it.domain.toLowerCase().replace(/^www\./, '')}|${it.username.trim().toLowerCase()}`);
    }
    return s;
  }, [items]);

  async function handleCsvFileSelected(ev: ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setError(null);
    setImportNotice(null);
    try {
      const text = await file.text();
      const parsed = parsePasswordExportCsv(text);
      if (parsed.length === 0) {
        setError(t('passwords.error.csvEmpty'));
        return;
      }
      // Smart minimal-privilege default: only pre-check recommended work sites that are not already saved
      const initialSelected = new Set<string>();
      for (const row of parsed) {
        const key = `${row.domain}|${row.username.toLowerCase()}`;
        if (row.recommended && !existingKeys.has(key)) {
          initialSelected.add(row.rowKey);
        }
      }
      setCsvCandidates(parsed);
      setCsvSelectedKeys(initialSelected);
      setCsvQuery('');
      setSettingsOpen(false);
    } catch {
      setError(t('passwords.error.csvReadFailed'));
    }
  }

  const visibleCsvCandidates = useMemo(() => {
    if (!csvCandidates) return [];
    const q = csvQuery.trim().toLowerCase();
    if (!q) return csvCandidates;
    return csvCandidates.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.domain.toLowerCase().includes(q) ||
        c.username.toLowerCase().includes(q),
    );
  }, [csvCandidates, csvQuery]);

  async function handleCommitCsvImport() {
    if (!csvCandidates || csvImporting) return;
    const chosen = csvCandidates.filter((c) => csvSelectedKeys.has(c.rowKey));
    if (chosen.length === 0) {
      setError(t('passwords.error.csvNoneSelected'));
      return;
    }
    setCsvImporting(true);
    setError(null);
    try {
      const res = await fetch('/api/agent/vault/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entries: chosen.map((c) => ({
            label: c.label,
            domain: c.domain,
            username: c.username,
            secret: c.secret,
            kind: 'login',
          })),
        }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        locked?: boolean;
        lock?: VaultLockStatus;
        importedCount?: number;
        updatedCount?: number;
        skippedCount?: number;
        items?: VaultCredentialSummary[];
        error?: string;
      };
      if (syncLockFromResponse(res, data)) {
        return;
      }
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('passwords.error.importFailed'));
        return;
      }
      if (Array.isArray(data.items)) {
        setItems(data.items);
        setSelectedId(data.items[data.items.length - 1]?.id ?? null);
      } else {
        await loadVault();
      }
      setCsvCandidates(null);
      setCsvSelectedKeys(new Set());
      const parts: string[] = [];
      if (data.importedCount) parts.push(t('passwords.import.added', { count: data.importedCount }));
      if (data.updatedCount) parts.push(t('passwords.import.updated', { count: data.updatedCount }));
      if (data.skippedCount) parts.push(t('passwords.import.skipped', { count: data.skippedCount }));
      setImportNotice(
        parts.length > 0
          ? t('passwords.import.doneDetails', { details: parts.join(t('passwords.import.separator')) })
          : t('passwords.import.done'),
      );
    } catch {
      setError(t('passwords.error.connectFailed'));
    } finally {
      setCsvImporting(false);
    }
  }

  if (lockStatus.enabled && lockStatus.locked) {
    return (
      <div className="hi0-pw-root hi0-pw-root--locked">
        <form className="hi0-pw-lock-stage" onSubmit={(ev) => void handleUnlock(ev)}>
          <div className="hi0-pw-lock-emblem" aria-hidden="true">
            <Lock size={24} strokeWidth={1.8} />
          </div>
          <h2 className="hi0-pw-lock-title">{isZh ? '密码已锁定' : 'Passwords Locked'}</h2>
          <div className="hi0-pw-lock-field">
            <ArcPasswordField
              label={isZh ? '二级密码' : 'Secondary Passcode'}
              value={unlockInput}
              autoFocus
              onChange={(ev) => {
                setUnlockInput(ev.target.value);
                if (lockError) setLockError(null);
              }}
              placeholder={isZh ? '输入二级密码解锁' : 'Enter secondary passcode'}
            />
          </div>
          {lockError ? <p className="hi0-pw-lock-err">{lockError}</p> : null}
          <ArcButton
            type="submit"
            size="sm"
            variant="primary"
            disabled={unlocking || !unlockInput}
          >
            {unlocking ? (isZh ? '正在解锁…' : 'Unlocking…') : isZh ? '解锁' : 'Unlock'}
          </ArcButton>
        </form>
      </div>
    );
  }

  return (
    <AppWelcomeGate appId="passwords" bypass={lockStatus.enabled && lockStatus.locked}>
    <div className="hi0-pw-root">
      {/* Left Sidebar: Search + macOS Passwords 2x2 Category Tiles */}
      <aside className="hi0-pw-side" aria-label={t('passwords.sidebarAria')}>
        <div className="hi0-pw-search">
          <Search size={13} className="hi0-pw-search-icon" aria-hidden="true" />
          <input
            type="text"
            value={query}
            placeholder={t('passwords.searchPlaceholder')}
            aria-label={t('passwords.searchAria')}
            onChange={(ev) => setQuery(ev.target.value)}
          />
        </div>

        <div className="hi0-pw-tiles">
          <button
            type="button"
            className="hi0-pw-tile hi0-pw-tile--wide"
            data-active={!settingsOpen && filter === 'all'}
            onClick={() => {
              setFilter('all');
              setSettingsOpen(false);
            }}
          >
            <span className="hi0-pw-tile-wide-left">
              <span className="hi0-pw-tile-badge" style={{ background: '#2574e8' }}>
                <KeyRound size={13} />
              </span>
              <span className="hi0-pw-tile-label">{t('passwords.filter.all')}</span>
            </span>
            <span className="hi0-pw-tile-count">{counts.all}</span>
          </button>

          <button
            type="button"
            className="hi0-pw-tile"
            data-active={!settingsOpen && filter === 'login'}
            onClick={() => {
              setFilter('login');
              setSettingsOpen(false);
            }}
          >
            <div className="hi0-pw-tile-top">
              <span className="hi0-pw-tile-badge" style={{ background: '#6366f1' }}>
                <UserRound size={13} />
              </span>
              <span className="hi0-pw-tile-count">{counts.login}</span>
            </div>
            <span className="hi0-pw-tile-label">{t('passwords.filter.login')}</span>
          </button>

          <button
            type="button"
            className="hi0-pw-tile"
            data-active={!settingsOpen && filter === 'token'}
            onClick={() => {
              setFilter('token');
              setSettingsOpen(false);
            }}
          >
            <div className="hi0-pw-tile-top">
              <span className="hi0-pw-tile-badge" style={{ background: '#10b981' }}>
                <Key size={13} />
              </span>
              <span className="hi0-pw-tile-count">{counts.token}</span>
            </div>
            <span className="hi0-pw-tile-label">{t('passwords.filter.token')}</span>
          </button>
        </div>

        <div className="hi0-pw-side-foot">
          <div className="hi0-pw-side-foot__actions">
            <button
              type="button"
              className="hi0-pw-lock-trigger"
              data-active={settingsOpen}
              onClick={() => {
                setSettingsOpen((v) => !v);
                setCsvCandidates(null);
                setLockError(null);
                setLockNotice(null);
                void loadAgentUsers();
              }}
            >
              <Settings size={13} aria-hidden="true" />
              <span>{t('common.settings')}</span>
            </button>
            {lockStatus.enabled ? (
              <button
                type="button"
                className="hi0-pw-lock-now-btn"
                title={isZh ? '立即锁定' : 'Lock now'}
                aria-label={isZh ? '立即锁定' : 'Lock now'}
                onClick={() => void handleLockNow()}
              >
                <Lock size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </aside>

      {/* Middle List Column */}
      <section className="hi0-pw-list-col" aria-label={t('passwords.listAria')}>
        <div className="hi0-pw-list-head">
          <span className="hi0-pw-list-title">{filterTitle}</span>
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            style={{ display: 'none' }}
            onChange={(ev) => void handleCsvFileSelected(ev)}
          />
        </div>

        <div className="hi0-pw-list">
          {loading && items.length === 0 ? (
            <div className="hi0-pw-list-empty">{t('common.loading')}</div>
          ) : visibleItems.length === 0 ? (
            <div className="hi0-pw-list-empty">{t('passwords.emptyList')}</div>
          ) : (
            visibleItems.map((item) => {
              const active = !settingsOpen && selectedItem?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="hi0-pw-item"
                  data-active={active}
                  onClick={() => {
                    setSettingsOpen(false);
                    setConfirmDeleteId(null);
                    setError(null);
                    setSelectedId(item.id);
                  }}
                >
                  <CredentialAvatar item={item} apps={apps} size={32} />
                  <span className="hi0-pw-item-meta">
                    <span className="hi0-pw-item-name">{item.label}</span>
                    <span className="hi0-pw-item-sub">{item.username || item.domain}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Detail / Settings / Selective CSV Import Pane */}
      <main className="hi0-pw-detail">
        {error ? <ArcAlert tone="danger" title={t('passwords.alert.errorTitle')}>{error}</ArcAlert> : null}
        {importNotice ? <ArcAlert tone="info" title={t('passwords.alert.importedTitle')}>{importNotice}</ArcAlert> : null}

        {csvCandidates ? (
          <div className="hi0-pw-import">
            <div className="hi0-pw-hero">
              <div>
                <h2 className="hi0-pw-hero-title">{t('passwords.import.heading')}</h2>
                <p className="hi0-pw-hero-sub">
                  {t('passwords.import.summary', {
                    total: csvCandidates.length,
                    selected: csvSelectedKeys.size,
                  })}
                </p>
              </div>
            </div>

            <div className="hi0-pw-import-bar">
              <div className="hi0-pw-search" style={{ flex: 1 }}>
                <Search size={13} className="hi0-pw-search-icon" aria-hidden="true" />
                <input
                  type="text"
                  value={csvQuery}
                  placeholder={t('passwords.import.filterPlaceholder')}
                  aria-label={t('passwords.import.filterAria')}
                  onChange={(ev) => setCsvQuery(ev.target.value)}
                />
              </div>
              <button
                type="button"
                className="hi0-pw-import-chip"
                onClick={() => {
                  const next = new Set<string>();
                  for (const r of csvCandidates) {
                    const dup = existingKeys.has(`${r.domain}|${r.username.toLowerCase()}`);
                    if (r.recommended && !dup) next.add(r.rowKey);
                  }
                  setCsvSelectedKeys(next);
                }}
              >
                {t('passwords.import.selectWorkOnly')}
              </button>
              <button
                type="button"
                className="hi0-pw-import-chip"
                onClick={() => setCsvSelectedKeys(new Set(visibleCsvCandidates.map((r) => r.rowKey)))}
              >
                {t('passwords.import.selectAll')}
              </button>
              <button
                type="button"
                className="hi0-pw-import-chip"
                onClick={() => setCsvSelectedKeys(new Set())}
              >
                {t('common.clear')}
              </button>
            </div>

            <div className="hi0-pw-import-list">
              {visibleCsvCandidates.map((row) => {
                const checked = csvSelectedKeys.has(row.rowKey);
                const isDup = existingKeys.has(`${row.domain}|${row.username.toLowerCase()}`);
                return (
                  <label key={row.rowKey} className="hi0-pw-import-row" data-checked={checked}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(ev) => {
                        const nextChecked = ev.target.checked;
                        setCsvSelectedKeys((prev) => {
                          const next = new Set(prev);
                          if (nextChecked) next.add(row.rowKey);
                          else next.delete(row.rowKey);
                          return next;
                        });
                      }}
                    />
                    <span className="hi0-pw-import-row-main">
                      <span className="hi0-pw-import-row-title">{row.label}</span>
                      <span className="hi0-pw-import-row-sub">
                        {row.domain}{row.username ? ` · ${row.username}` : ''}
                      </span>
                    </span>
                    {isDup ? (
                      <ArcBadge tone="neutral">{t('passwords.import.badgeExists')}</ArcBadge>
                    ) : row.recommended ? (
                      <ArcBadge tone="info">{t('passwords.import.badgeWork')}</ArcBadge>
                    ) : null}
                  </label>
                );
              })}
            </div>

            <div className="hi0-pw-actions">
              <ArcButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCsvCandidates(null);
                  setCsvSelectedKeys(new Set());
                  setError(null);
                }}
              >
                {t('common.cancel')}
              </ArcButton>
              <ArcButton
                type="button"
                size="sm"
                variant="primary"
                disabled={csvImporting || csvSelectedKeys.size === 0}
                onClick={() => void handleCommitCsvImport()}
              >
                {csvImporting
                  ? t('passwords.import.importing')
                  : t('passwords.import.commit', { count: csvSelectedKeys.size })}
              </ArcButton>
            </div>
          </div>
        ) : settingsOpen ? (
          <div className="hi0-pw-form hi0-pw-lock-panel">
            <div className="hi0-pw-hero">
              <div className="hi0-pw-lock-emblem hi0-pw-lock-emblem--sm" aria-hidden="true">
                <Settings size={19} strokeWidth={1.8} />
              </div>
              <div>
                <h2 className="hi0-pw-hero-title">{t('common.settings')}</h2>
              </div>
            </div>

            {/* Section 1: Import */}
            <div className="hi0-pw-card">
              <div className="hi0-pw-row">
                <span className="hi0-pw-row-label" style={{ fontWeight: 600 }}>
                  {t('passwords.importCsvTitle')}
                </span>
                <ArcButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => csvInputRef.current?.click()}
                >
                  <Upload size={13} aria-hidden="true" />
                  <span>{isZh ? '选择 CSV 文件' : 'Import CSV'}</span>
                </ArcButton>
              </div>
            </div>

            {/* Section 2: Agent Credential Access */}
            <div className="hi0-pw-card">
              <div className="hi0-pw-row" style={{ borderBottom: agentUsers.length > 0 ? undefined : 'none' }}>
                <span className="hi0-pw-row-label" style={{ fontWeight: 600 }}>
                  {t('passwords.access.title')}
                </span>
                {agentUsers.length === 0 ? (
                  <span className="hi0-pw-row-val" style={{ opacity: 0.6, fontSize: 12 }}>
                    {t('passwords.access.empty')}
                  </span>
                ) : null}
              </div>
              {agentUsers.map((agent) => {
                const allowAll = isAgentAllowedAll(agent);
                const uniqueDomains = Array.from(
                  new Set(items.map((it) => bareHost(it.domain) || it.domain.trim().toLowerCase()).filter(Boolean)),
                );
                return (
                  <div key={agent.id} style={{ borderTop: '1px solid var(--hi0-border-subtle)' }}>
                    <div className="hi0-pw-row">
                      <span className="hi0-pw-row-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 550 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: 999,
                            background: agent.color || '#3b82f6',
                            flexShrink: 0,
                          }}
                          aria-hidden="true"
                        />
                        <span>{agent.displayName}</span>
                      </span>
                      <span className="hi0-pw-row-val" style={{ gap: 8 }}>
                        <span style={{ fontSize: 12, opacity: 0.65 }}>
                          {allowAll ? (isZh ? '全部凭证' : 'All credentials') : isZh ? '按站点授权' : 'Per-site'}
                        </span>
                        <ArcSwitch
                          aria-label={`${agent.displayName} all credentials`}
                          checked={allowAll}
                          disabled={busyAccessUserId === agent.id || !agent.enabled}
                          onCheckedChange={(checked) => void handleToggleAgentAllAccess(agent, checked)}
                        />
                      </span>
                    </div>
                    {!allowAll && uniqueDomains.length > 0 ? (
                      <div style={{ padding: '0 16px 12px 32px', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {uniqueDomains.map((dom) => {
                          const domAllowed = isAgentAllowedForDomain(agent, dom);
                          return (
                            <button
                              key={dom}
                              type="button"
                              className="hi0-pw-import-chip"
                              disabled={busyAccessUserId === agent.id || !agent.enabled}
                              style={
                                domAllowed
                                  ? {
                                      background: 'var(--hi0-accent-soft)',
                                      color: 'var(--hi0-accent)',
                                      borderColor: 'var(--hi0-accent)',
                                      fontWeight: 600,
                                    }
                                  : undefined
                              }
                              onClick={() => void handleToggleAgentAccess(agent, dom, !domAllowed)}
                            >
                              {domAllowed ? '✓ ' : ''}
                              {dom}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Section 3: Secondary Passcode */}
            <form onSubmit={(ev) => void handleSavePasscode(ev)} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {lockError ? <ArcAlert tone="danger" title={isZh ? '验证失败' : 'Error'}>{lockError}</ArcAlert> : null}
              {lockNotice ? <ArcAlert tone="info" title={isZh ? '已保存' : 'Saved'}>{lockNotice}</ArcAlert> : null}

              <div className="hi0-pw-card">
                <div className="hi0-pw-row">
                  <span className="hi0-pw-row-label" style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                    <ShieldCheck size={14} aria-hidden="true" />
                    <span>{isZh ? '二级密码' : 'Secondary Passcode'}</span>
                  </span>
                  <ArcBadge size="sm" tone={lockStatus.enabled ? 'success' : 'neutral'}>
                    {lockStatus.enabled ? (isZh ? '已开启' : 'On') : isZh ? '未开启' : 'Off'}
                  </ArcBadge>
                </div>
                {lockStatus.enabled ? (
                  <div className="hi0-pw-lock-field-row">
                    <ArcPasswordField
                      label={isZh ? '当前二级密码' : 'Current Passcode'}
                      value={currPassInput}
                      onChange={(ev) => setCurrPassInput(ev.target.value)}
                      placeholder={isZh ? '输入当前二级密码' : 'Enter current passcode'}
                    />
                  </div>
                ) : null}
                <div className="hi0-pw-lock-field-row">
                  <ArcPasswordField
                    label={lockStatus.enabled ? (isZh ? '新二级密码' : 'New Passcode') : isZh ? '二级密码' : 'Passcode'}
                    value={newPassInput}
                    onChange={(ev) => setNewPassInput(ev.target.value)}
                    placeholder={isZh ? '至少 4 位字符' : 'At least 4 characters'}
                  />
                </div>
                <div className="hi0-pw-lock-field-row">
                  <ArcPasswordField
                    label={isZh ? '确认密码' : 'Confirm Passcode'}
                    value={confirmPassInput}
                    onChange={(ev) => setConfirmPassInput(ev.target.value)}
                    placeholder={isZh ? '再次输入确认' : 'Re-enter passcode'}
                  />
                </div>
                <div className="hi0-pw-row">
                  <span className="hi0-pw-row-label">{isZh ? '自动锁定' : 'Auto-lock'}</span>
                  <ArcSegmentedControl
                    value={String(autoLockMinutes)}
                    onValueChange={(v) => setAutoLockMinutes(Number(v) || 10)}
                    options={[
                      { value: '5', label: isZh ? '5 分钟' : '5 min' },
                      { value: '10', label: isZh ? '10 分钟' : '10 min' },
                      { value: '30', label: isZh ? '30 分钟' : '30 min' },
                    ]}
                  />
                </div>
              </div>

              <div className="hi0-pw-actions">
                {lockStatus.enabled ? (
                  <ArcButton
                    type="button"
                    size="sm"
                    variant="danger"
                    disabled={lockSaving}
                    onClick={() => void handleDisablePasscode()}
                  >
                    {isZh ? '关闭二级密码' : 'Disable'}
                  </ArcButton>
                ) : null}
                <ArcButton type="submit" size="sm" variant="primary" disabled={lockSaving}>
                  {lockSaving
                    ? isZh
                      ? '保存中…'
                      : 'Saving…'
                    : lockStatus.enabled
                      ? isZh
                        ? '更新密码'
                        : 'Update'
                      : isZh
                        ? '启用二级密码'
                        : 'Enable'}
                </ArcButton>
              </div>
            </form>
          </div>
        ) : selectedItem ? (
          <>
            <div className="hi0-pw-hero">
              <div className="hi0-pw-hero-left">
                <CredentialAvatar item={selectedItem} apps={apps} size={44} hero />
                <div>
                  <h2 className="hi0-pw-hero-title">{selectedItem.label}</h2>
                  <p className="hi0-pw-hero-sub">{selectedItem.domain}</p>
                </div>
              </div>
              <ArcBadge size="sm" tone="info">
                {kindLabel(selectedItem.kind)}
              </ArcBadge>
            </div>

            <div className="hi0-pw-card">
              <div className="hi0-pw-row">
                <span className="hi0-pw-row-label">{t('passwords.detail.domain')}</span>
                <span className="hi0-pw-row-val">
                  <span>{selectedItem.domain}</span>
                  <button
                    type="button"
                    className="hi0-pw-copy-btn"
                    title={t('common.copy')}
                    aria-label={t('passwords.detail.copyDomainAria')}
                    onClick={() => copyValue('domain', selectedItem.domain)}
                  >
                    {copiedField === 'domain' ? <Check size={13} /> : <Copy size={13} />}
                  </button>
                </span>
              </div>

              {selectedItem.username ? (
                <div className="hi0-pw-row">
                  <span className="hi0-pw-row-label">{t('passwords.detail.username')}</span>
                  <span className="hi0-pw-row-val">
                    <span>{selectedItem.username}</span>
                    <button
                      type="button"
                      className="hi0-pw-copy-btn"
                      title={t('common.copy')}
                      aria-label={t('passwords.detail.copyUsernameAria')}
                      onClick={() => copyValue('username', selectedItem.username)}
                    >
                      {copiedField === 'username' ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </span>
                </div>
              ) : null}

              <div className="hi0-pw-row">
                <span className="hi0-pw-row-label">{t('passwords.detail.secret')}</span>
                <span className="hi0-pw-row-val">
                  <span style={{ letterSpacing: '0.16em', opacity: 0.72 }}>••••••••••••</span>
                  <ArcBadge size="sm" tone="success" icon={<ShieldCheck size={12} />}>
                    {t('passwords.detail.encrypted')}
                  </ArcBadge>
                </span>
              </div>

              <div className="hi0-pw-row">
                <span className="hi0-pw-row-label">{t('passwords.detail.updatedAt')}</span>
                <span className="hi0-pw-row-val" style={{ opacity: 0.72, fontSize: 12 }}>
                  {formatDateTime(selectedItem.updatedAt)}
                </span>
              </div>
            </div>

            <div className="hi0-pw-actions">
              {confirmDeleteId === selectedItem.id ? (
                <>
                  <ArcButton
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmDeleteId(null)}
                  >
                    {t('common.cancel')}
                  </ArcButton>
                  <ArcButton
                    size="sm"
                    variant="danger"
                    onClick={() => void handleDelete(selectedItem.id)}
                  >
                    {t('passwords.detail.confirmDelete')}
                  </ArcButton>
                </>
              ) : (
                <ArcButton
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmDeleteId(selectedItem.id)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>{t('passwords.detail.deleteCredential')}</span>
                </ArcButton>
              )}
            </div>
          </>
        ) : (
          <div className="hi0-pw-empty-stage">
            <div className="hi0-pw-empty-icon">
              <KeyRound size={24} strokeWidth={1.7} />
            </div>
            <h3 className="hi0-pw-empty-title">{t('passwords.empty.title')}</h3>
            <ArcButton
              size="sm"
              variant="secondary"
              onClick={() => {
                setSettingsOpen(true);
                setError(null);
              }}
            >
              <Settings size={14} aria-hidden="true" />
              <span>{t('common.settings')}</span>
            </ArcButton>
          </div>
        )}
      </main>
    </div>
    </AppWelcomeGate>
  );
}
