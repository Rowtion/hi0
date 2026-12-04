import {
  Activity,
  Box,
  Download,
  LayoutGrid,
  LoaderCircle,
  Pin,
  PinOff,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { WindowEntry } from 'wland/client';
import { AppIcon, SystemStoreIcon } from '../AppIcon';
import {
  findMatchingWindows,
  formatAppTitle,
  isDesktopGuiApp,
  isPinnedDockApp,
  type GuestAppInfo,
} from '../app-catalog';
import { getDemoCopy } from '../demo/demo-helpers';
import { useI18n, type MessageKey } from '../i18n';
import { ArcAlert } from '../ui/arc';
import './hi0-store.css';

export type AppsFilterId = 'all' | 'running' | 'added' | 'builtin';

export type AppStoreMode =
  | AppsFilterId
  | 'discover'
  | 'apps'
  | 'games'
  | 'installed'
  | 'custom'
  | 'webapp'
  | 'pkg'
  | 'bundles'
  | 'create'
  | 'work'
  | 'game'
  | 'dev'
  | 'utility';

export interface AppStoreModalProps {
  open: boolean;
  demoMode?: boolean;
  onDemoUnsupported?: (reason?: string) => void;
  initialMode: AppStoreMode;
  onOpenChange: (open: boolean) => void;
  onAppsUpdated: (apps?: GuestAppInfo[]) => void;
  onLaunchApp?: (appId: string) => void;
  apps?: GuestAppInfo[];
  windows?: WindowEntry[];
  pinnedDockSet?: ReadonlySet<string>;
  onTogglePinDock?: (appId: string) => void;
}

interface FilterNavEntry {
  id: AppsFilterId;
  labelKey: MessageKey;
  tone: 'blue' | 'emerald' | 'indigo' | 'slate';
  icon: typeof LayoutGrid;
}

const APPS_NAV: readonly FilterNavEntry[] = [
  { id: 'all', labelKey: 'appsManager.nav.all', tone: 'blue', icon: LayoutGrid },
  { id: 'running', labelKey: 'appsManager.nav.running', tone: 'emerald', icon: Activity },
  { id: 'added', labelKey: 'appsManager.nav.added', tone: 'indigo', icon: Download },
  { id: 'builtin', labelKey: 'appsManager.nav.builtin', tone: 'slate', icon: Box },
];

function resolveInitialFilter(mode: AppStoreMode): AppsFilterId {
  if (mode === 'running') return 'running';
  if (mode === 'added' || mode === 'installed' || mode === 'custom') return 'added';
  if (mode === 'builtin') return 'builtin';
  return 'all';
}

function formatSubline(app: GuestAppInfo): string {
  if (app.kind === 'webapp' && app.url) {
    return app.url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  }
  const parts: string[] = [app.id];
  if (typeof app.installedSizeMB === 'number' && app.installedSizeMB > 0) {
    parts.push(`${Math.round(app.installedSizeMB)} MB`);
  }
  return parts.join(' · ');
}

export function AppStoreModal({
  open,
  demoMode = false,
  onDemoUnsupported,
  initialMode,
  onOpenChange,
  onAppsUpdated,
  onLaunchApp,
  apps: propApps,
  windows = [],
  pinnedDockSet,
  onTogglePinDock,
}: AppStoreModalProps) {
  const { t, locale } = useI18n();
  const demoCopy = getDemoCopy(locale);

  const [filter, setFilter] = useState<AppsFilterId>(() => resolveInitialFilter(initialMode));
  const [query, setQuery] = useState('');
  const [fetchedApps, setFetchedApps] = useState<GuestAppInfo[] | null>(null);
  const [loadingApps, setLoadingApps] = useState(false);
  const [removingAppId, setRemovingAppId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadApps = useCallback(async (): Promise<GuestAppInfo[] | null> => {
    setLoadingApps(true);
    try {
      const res = await fetch('/api/apps');
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        apps?: GuestAppInfo[];
      };
      if (res.ok && data.ok && Array.isArray(data.apps)) {
        setFetchedApps(data.apps);
        return data.apps;
      }
    } catch {
      // Keep existing propApps / fetchedApps
    } finally {
      setLoadingApps(false);
    }
    return null;
  }, []);

  useEffect(() => {
    if (!open) return;
    setFilter(resolveInitialFilter(initialMode));
    setQuery('');
    setError(null);
    void loadApps();
  }, [open, initialMode, loadApps]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !removingAppId) {
        ev.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, removingAppId, onOpenChange]);

  const rawApps = propApps && propApps.length > 0 ? propApps : fetchedApps ?? [];

  const installedApps = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ app: GuestAppInfo; isRunning: boolean; title: string }> = [];
    for (const app of rawApps) {
      if (!app.installed || !isDesktopGuiApp(app)) continue;
      if (seen.has(app.id)) continue;
      seen.add(app.id);
      const isRunning = Boolean(app.running) || findMatchingWindows(windows, app).length > 0;
      const title = formatAppTitle(app, locale);
      list.push({ app, isRunning, title });
    }
    list.sort((a, b) => {
      if (a.isRunning !== b.isRunning) return a.isRunning ? -1 : 1;
      const aAdded = !a.app.preinstalled;
      const bAdded = !b.app.preinstalled;
      if (aAdded !== bAdded) return aAdded ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
    return list;
  }, [rawApps, windows, locale]);

  const counts = useMemo(() => {
    let running = 0;
    let added = 0;
    let builtin = 0;
    for (const entry of installedApps) {
      if (entry.isRunning) running += 1;
      if (entry.app.preinstalled) builtin += 1;
      else added += 1;
    }
    return { all: installedApps.length, running, added, builtin };
  }, [installedApps]);

  const visibleApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return installedApps.filter(({ app, isRunning, title }) => {
      if (q) {
        return (
          title.toLowerCase().includes(q) ||
          app.id.toLowerCase().includes(q) ||
          (app.url ?? '').toLowerCase().includes(q)
        );
      }
      if (filter === 'running') return isRunning;
      if (filter === 'added') return !app.preinstalled;
      if (filter === 'builtin') return app.preinstalled;
      return true;
    });
  }, [installedApps, filter, query]);

  async function handleRemoveApp(app: GuestAppInfo, displayTitle: string) {
    if (app.preinstalled || removingAppId) return;
    if (demoMode && app.kind !== 'webapp') {
      onDemoUnsupported?.(demoCopy.unsupported.storeInstallBody);
      return;
    }
    setRemovingAppId(app.id);
    setError(null);
    try {
      const endpoint =
        app.kind === 'webapp'
          ? `/api/apps/webapp?id=${encodeURIComponent(app.id)}`
          : `/api/store/app?id=${encodeURIComponent(app.id)}`;
      const res = await fetch(endpoint, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        apps?: GuestAppInfo[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('store.removeFailed', { title: displayTitle }));
        return;
      }
      const nextApps = Array.isArray(data.apps) ? data.apps : await loadApps();
      onAppsUpdated(nextApps ?? undefined);
    } catch {
      setError(t('store.serviceUnavailable'));
    } finally {
      setRemovingAppId(null);
    }
  }

  if (!open) return null;

  const activeNav = APPS_NAV.find((entry) => entry.id === filter) ?? APPS_NAV[0];
  const headingLabel = query.trim()
    ? t('store.searchHeading', { query: query.trim() })
    : t(activeNav.labelKey);

  return (
    <div
      className="hi0-store-v2-overlay"
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget && !removingAppId) {
          onOpenChange(false);
        }
      }}
    >
      <div className="hi0-store-v2" role="dialog" aria-modal="true" aria-label={t('store.title')}>
        {/* Left Navigation Sidebar */}
        <aside className="hi0-store-v2__side">
          <div className="hi0-store-v2__brand">
            <SystemStoreIcon size={24} />
            <span className="hi0-store-v2__brand-title">{t('store.title')}</span>
          </div>

          <div className="hi0-store-v2__search">
            <Search size={13} className="hi0-store-v2__search-icon" aria-hidden="true" />
            <input
              type="text"
              value={query}
              placeholder={t('store.searchPlaceholder')}
              aria-label={t('store.searchAria')}
              onChange={(ev) => setQuery(ev.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="hi0-store-v2__search-clear"
                aria-label={t('store.clearSearchAria')}
                onClick={() => setQuery('')}
              >
                <X size={10} />
              </button>
            ) : null}
          </div>

          <nav className="hi0-store-v2__nav" aria-label={t('store.navAria')}>
            {APPS_NAV.map((entry) => {
              const Icon = entry.icon;
              const active = !query.trim() && filter === entry.id;
              const count = counts[entry.id];
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="hi0-store-v2__nav-item"
                  data-active={active}
                  onClick={() => {
                    setFilter(entry.id);
                    setQuery('');
                    setError(null);
                  }}
                >
                  <span className="hi0-store-v2__nav-icon" data-tone={entry.tone} aria-hidden="true">
                    <Icon size={13} strokeWidth={2} />
                  </span>
                  <span className="hi0-apps__nav-label">{t(entry.labelKey)}</span>
                  <span className="hi0-apps__nav-count">{count}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Main Stage */}
        <section className="hi0-store-v2__main">
          <header className="hi0-store-v2__topbar">
            <div className="hi0-store-v2__topbar-left">
              <h2 className="hi0-store-v2__heading">{headingLabel}</h2>
              <span className="hi0-apps__count-pill">{visibleApps.length}</span>
            </div>
            <button
              type="button"
              className="hi0-store-v2__close"
              aria-label={t('store.closeAria')}
              onClick={() => onOpenChange(false)}
            >
              <X size={15} />
            </button>
          </header>

          <div className="hi0-store-v2__scroll">
            {error ? (
              <ArcAlert tone="danger" title={t('store.loadFailed')}>
                {error}
              </ArcAlert>
            ) : null}

            {loadingApps && installedApps.length === 0 ? (
              <div className="hi0-store-v2__empty">{t('store.loadingCatalog')}</div>
            ) : visibleApps.length === 0 ? (
              <div className="hi0-apps__empty">
                <p className="hi0-apps__empty-text">
                  {query.trim()
                    ? t('store.searchEmpty', { query: query.trim() })
                    : filter === 'running'
                      ? t('appsManager.empty.running')
                      : filter === 'added'
                        ? t('appsManager.empty.added')
                        : t('store.emptyCategory')}
                </p>
              </div>
            ) : (
              <div className="hi0-apps__list" role="list">
                {visibleApps.map(({ app, isRunning, title }) => {
                  const builtinPinned = isPinnedDockApp(app);
                  const userPinned = Boolean(pinnedDockSet?.has(app.id));
                  const isPinned = builtinPinned || userPinned;
                  const canTogglePin = Boolean(onTogglePinDock) && !builtinPinned;
                  const removable = !app.preinstalled;
                  const isRemoving = removingAppId === app.id;

                  return (
                    <div
                      key={app.id}
                      role="listitem"
                      className="hi0-apps__row"
                      data-running={isRunning}
                    >
                      <AppIcon app={app} size={40} />
                      <div className="hi0-apps__meta">
                        <div className="hi0-apps__title-row">
                          <span className="hi0-apps__title">{title}</span>
                          {isRunning ? (
                            <span className="hi0-apps__badge hi0-apps__badge--running">
                              <span className="hi0-apps__dot" aria-hidden="true" />
                              {t('appsManager.badge.running')}
                            </span>
                          ) : null}
                          {app.kind === 'webapp' ? (
                            <span className="hi0-apps__badge">Web</span>
                          ) : !app.preinstalled ? (
                            <span className="hi0-apps__badge hi0-apps__badge--added">
                              {t('appsManager.badge.added')}
                            </span>
                          ) : null}
                        </div>
                        <span className="hi0-apps__sub">{formatSubline(app)}</span>
                      </div>

                      <div className="hi0-apps__actions">
                        {canTogglePin ? (
                          <button
                            type="button"
                            className="hi0-apps__icon-btn"
                            data-pinned={isPinned}
                            title={isPinned ? t('appsManager.action.unpin') : t('appsManager.action.pin')}
                            aria-label={isPinned ? t('appsManager.action.unpin') : t('appsManager.action.pin')}
                            onClick={() => onTogglePinDock?.(app.id)}
                          >
                            {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
                          </button>
                        ) : null}
                        {removable ? (
                          <button
                            type="button"
                            className="hi0-apps__icon-btn hi0-apps__icon-btn--danger"
                            disabled={isRemoving}
                            title={t('store.remove')}
                            aria-label={t('store.remove')}
                            onClick={() => void handleRemoveApp(app, title)}
                          >
                            {isRemoving ? (
                              <LoaderCircle size={14} className="hi0-spin" />
                            ) : (
                              <Trash2 size={14} />
                            )}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="hi0-apps__open-btn"
                          onClick={() => {
                            onOpenChange(false);
                            onLaunchApp?.(app.id);
                          }}
                        >
                          {isRunning ? t('appsManager.action.focus') : t('store.cta.open')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
