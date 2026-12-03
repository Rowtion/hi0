import {
  Briefcase,
  ChevronLeft,
  Gamepad2,
  Hammer,
  Layers,
  Paintbrush,
  Search,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AppIcon, SystemStoreIcon } from '../AppIcon';
import { AppWelcomeGate } from '../components/AppWelcomeGate';
import type { GuestAppInfo } from '../app-catalog';
import { useI18n, type MessageKey } from '../i18n';
import { getDemoCopy } from '../demo/demo-helpers';
import { ArcAlert } from '../ui/arc';
import './hi0-store.css';

export type StoreCategoryId = 'create' | 'work' | 'game' | 'dev' | 'utility' | 'bundles';

export type StoreTab = StoreCategoryId;

export type AppStoreMode =
  | StoreTab
  | 'discover'
  | 'apps'
  | 'games'
  | 'installed'
  | 'custom'
  | 'webapp'
  | 'pkg';

interface StoreCatalogItem {
  id: string;
  category: StoreCategoryId;
  kind: 'webapp' | 'apt' | 'deb-url' | 'tarball' | 'local-service' | 'builtin' | 'bundle';
  title: string;
  subtitle: string;
  featured: boolean;
  featuredRank?: number;
  accentGradient?: string;
  appId?: string;
  url?: string;
  pkg?: string;
  installedSizeMB?: number;
  bundleAppIds?: string[];
  pythonPackages?: string[];
  webApps?: Array<{ id: string; title: string; url: string }>;
  installed: boolean;
  launchable: boolean;
  removable: boolean;
}

export interface AppStoreModalProps {
  open: boolean;
  demoMode?: boolean;
  onDemoUnsupported?: (reason?: string) => void;
  initialMode: AppStoreMode;
  onOpenChange: (open: boolean) => void;
  onAppsUpdated: (apps?: GuestAppInfo[]) => void;
  onLaunchApp?: (appId: string) => void;
}

interface StoreNavEntry {
  id: StoreTab;
  labelKey: MessageKey;
  tone: 'blue' | 'emerald' | 'purple' | 'orange' | 'indigo' | 'slate';
  icon: typeof Layers;
}

const STORE_NAV: readonly StoreNavEntry[] = [
  { id: 'bundles', labelKey: 'store.nav.bundles', tone: 'emerald', icon: Layers },
  { id: 'create', labelKey: 'store.nav.create', tone: 'purple', icon: Paintbrush },
  { id: 'work', labelKey: 'store.nav.work', tone: 'blue', icon: Briefcase },
  { id: 'game', labelKey: 'store.nav.game', tone: 'orange', icon: Gamepad2 },
  { id: 'dev', labelKey: 'store.nav.dev', tone: 'indigo', icon: Hammer },
  { id: 'utility', labelKey: 'store.nav.utility', tone: 'slate', icon: Wrench },
];

const CATEGORY_LABEL_KEYS: Record<StoreCategoryId, MessageKey> = {
  bundles: 'store.nav.bundles',
  create: 'store.nav.create',
  work: 'store.nav.work',
  game: 'store.nav.game',
  dev: 'store.nav.dev',
  utility: 'store.nav.utility',
};

function cleanStoreCopy(text: string): string {
  return text.replace(/\s*\b(?:GTK\d*|Qt\d*|Wayland|CDP|AT-SPI|Web\s*App)\b\s*/gi, ' ').replace(/\s{2,}/g, ' ').trim();
}

function resolveInitialTab(mode: AppStoreMode): StoreTab {
  if (mode === 'games') return 'game';
  if (
    mode === 'discover' ||
    mode === 'apps' ||
    mode === 'installed' ||
    mode === 'custom' ||
    mode === 'webapp' ||
    mode === 'pkg'
  ) {
    return 'bundles';
  }
  return mode;
}

function suiteThemeFor(id: string): { bg: string; c1: string; c2: string; c3: string } {
  if (id.includes('bioinfo')) {
    return {
      bg: 'linear-gradient(135deg, #0f766e 0%, #0ea5e9 100%)',
      c1: '#34D399',
      c2: '#0EA5E9',
      c3: '#0F766E',
    };
  }
  if (id.includes('science')) {
    return {
      bg: 'linear-gradient(135deg, #1d4ed8 0%, #3b82f6 100%)',
      c1: '#60A5FA',
      c2: '#2563EB',
      c3: '#1D4ED8',
    };
  }
  if (id.includes('creative')) {
    return {
      bg: 'linear-gradient(135deg, #9333ea 0%, #ec4899 100%)',
      c1: '#F472B6',
      c2: '#A855F7',
      c3: '#7E22CE',
    };
  }
  if (id.includes('fullstack')) {
    return {
      bg: 'linear-gradient(135deg, #3730a3 0%, #6366f1 100%)',
      c1: '#818CF8',
      c2: '#4F46E5',
      c3: '#3730A3',
    };
  }
  return {
    bg: 'linear-gradient(135deg, #2563eb 0%, #0284c7 100%)',
    c1: '#5BB0FF',
    c2: '#2563EB',
    c3: '#0369A1',
  };
}

/**
 * Borderless sculpted stacked-suite object icon (64×64 viewBox) — ZERO generic wrapper plate.
 */
function StoreBundleIcon({ id, size = 48 }: { id: string; size?: number }) {
  const uid = useId();
  const { c1, c2, c3 } = suiteThemeFor(id);
  const topGrad = `${uid}-top`;
  const midGrad = `${uid}-mid`;
  const botGrad = `${uid}-bot`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={botGrad} x1="10" y1="32" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c2} />
          <stop offset="100%" stopColor={c3} />
        </linearGradient>
        <linearGradient id={midGrad} x1="8" y1="20" x2="56" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
        <linearGradient id={topGrad} x1="12" y1="8" x2="52" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#DCE9FA" />
        </linearGradient>
      </defs>
      {/* Bottom sculpted deck */}
      <path d="M 32,56 L 8,43.5 C 6.2,42.5 6.2,39.9 8,39 L 32,26.5 L 56,39 C 57.8,39.9 57.8,42.5 56,43.5 Z" fill={`url(#${botGrad})`} />
      {/* Middle sculpted deck */}
      <path d="M 32,45.5 L 8,33 C 6.2,32 6.2,29.4 8,28.5 L 32,16 L 56,28.5 C 57.8,29.4 57.8,32 56,33 Z" fill={`url(#${midGrad})`} />
      {/* Top illuminated Cloud deck */}
      <path d="M 32,35 L 10,23.5 C 8.3,22.6 8.3,20.2 10,19.3 L 32,8 L 54,19.3 C 55.7,20.2 55.7,22.6 54,23.5 Z" fill={`url(#${topGrad})`} />
      <path d="M 32,34.2 L 10.8,23.1 C 9.5,22.4 9.5,20.4 10.8,19.7 L 32,8.8 L 53.2,19.7 C 54.5,20.4 54.5,22.4 53.2,23.1 Z" stroke="#1A3045" strokeOpacity="0.12" strokeWidth="1.2" />
    </svg>
  );
}

function renderStoreIcon(item: StoreCatalogItem, size = 48) {
  if (item.kind !== 'bundle') {
    return (
      <AppIcon
        app={{
          id: item.appId ?? item.id,
          title: item.title,
          kind: item.kind === 'webapp' ? 'webapp' : item.kind === 'builtin' ? 'builtin' : 'catalog',
          url: item.url,
          installed: item.installed,
        }}
        size={size}
      />
    );
  }
  return <StoreBundleIcon id={item.id} size={size} />;
}

function resolveBundleMembers(
  bundle: StoreCatalogItem,
  catalogItems: readonly StoreCatalogItem[],
): Array<{ item: StoreCatalogItem; inCatalog: boolean }> {
  const result: Array<{ item: StoreCatalogItem; inCatalog: boolean }> = [];
  const seen = new Set<string>();

  for (const subId of bundle.bundleAppIds ?? []) {
    const matched = catalogItems.find((i) => i.id === subId || i.appId === subId);
    if (matched) {
      const key = matched.appId || matched.id;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ item: matched, inCatalog: true });
    } else if (!seen.has(subId)) {
      seen.add(subId);
      result.push({
        inCatalog: false,
        item: {
          id: subId,
          appId: subId,
          category: bundle.category,
          kind: 'apt',
          title: subId,
          subtitle: '',
          featured: false,
          installed: bundle.installed,
          launchable: false,
          removable: false,
        },
      });
    }
  }

  for (const wa of bundle.webApps ?? []) {
    const matched = catalogItems.find(
      (i) => i.id === wa.id || i.appId === wa.id || (i.url && wa.url && i.url === wa.url),
    );
    if (matched) {
      const key = matched.appId || matched.id;
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({ item: matched, inCatalog: true });
    } else if (!seen.has(wa.id)) {
      seen.add(wa.id);
      result.push({
        inCatalog: false,
        item: {
          id: wa.id,
          appId: wa.id,
          category: bundle.category,
          kind: 'webapp',
          title: wa.title,
          subtitle: wa.url.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
          url: wa.url,
          featured: false,
          installed: bundle.installed,
          launchable: true,
          removable: true,
        },
      });
    }
  }

  return result;
}

export function AppStoreModal({
  open,
  demoMode = false,
  onDemoUnsupported,
  initialMode,
  onOpenChange,
  onAppsUpdated,
  onLaunchApp,
}: AppStoreModalProps) {
  const { t, tDynamic, locale } = useI18n();
  const demoCopy = getDemoCopy(locale);
  const getItemTitle = useCallback(
    (item: { id: string; title: string }) => tDynamic(`store.item.${item.id}.title`, item.title),
    [tDynamic],
  );
  const getItemSubtitle = useCallback(
    (item: { id: string; subtitle: string }) =>
      tDynamic(`store.item.${item.id}.subtitle`, item.subtitle),
    [tDynamic],
  );
  const [tab, setTab] = useState<StoreTab>(() => resolveInitialTab(initialMode));
  const [detailStack, setDetailStack] = useState<string[]>([]);
  const selectedItemId = detailStack.length > 0 ? detailStack[detailStack.length - 1] : null;
  const pushDetail = useCallback((id: string) => {
    setDetailStack((prev) => (prev[prev.length - 1] === id ? prev : [...prev, id]));
  }, []);
  const popDetail = useCallback(() => {
    setDetailStack((prev) => prev.slice(0, -1));
  }, []);
  const clearDetail = useCallback(() => {
    setDetailStack([]);
  }, []);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<StoreCatalogItem[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [installingMap, setInstallingMap] = useState<Record<string, number>>({});
  const installControllersRef = useRef<Map<string, AbortController>>(new Map());
  const installRafRef = useRef<Map<string, number>>(new Map());
  const [removingAppId, setRemovingAppId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isItemInstalling = useCallback(
    (id: string) => Object.prototype.hasOwnProperty.call(installingMap, id),
    [installingMap],
  );

  const cancelInstall = useCallback((itemId: string) => {
    const controller = installControllersRef.current.get(itemId);
    if (controller) {
      controller.abort();
      installControllersRef.current.delete(itemId);
    }
    const rafId = installRafRef.current.get(itemId);
    if (rafId !== undefined) {
      cancelAnimationFrame(rafId);
      installRafRef.current.delete(itemId);
    }
    setInstallingMap((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, itemId)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }, []);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await fetch('/api/store/catalog');
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        items?: StoreCatalogItem[];
      };
      if (res.ok && data.ok && Array.isArray(data.items)) {
        setItems(
          data.items.map((item) => ({
            ...item,
            subtitle: cleanStoreCopy(item.subtitle),
          })),
        );
      }
    } catch {
      // Keep previous catalog
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(resolveInitialTab(initialMode));
    clearDetail();
    setQuery('');
    setError(null);
    void loadCatalog();
  }, [open, initialMode, loadCatalog, clearDetail]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !removingAppId) {
        ev.preventDefault();
        if (selectedItemId) {
          popDetail();
        } else {
          onOpenChange(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, removingAppId, selectedItemId, popDetail, onOpenChange]);

  const selectedItem = useMemo(
    () => (selectedItemId ? items.find((item) => item.id === selectedItemId) ?? null : null),
    [items, selectedItemId],
  );

  const bundleItems = useMemo(() => items.filter((item) => item.kind === 'bundle'), [items]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return items.filter(
      (item) =>
        getItemTitle(item).toLowerCase().includes(q) ||
        getItemSubtitle(item).toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        t(CATEGORY_LABEL_KEYS[item.category]).toLowerCase().includes(q),
    );
  }, [items, query, t, getItemTitle, getItemSubtitle]);

  const categoryItems = useMemo(() => {
    if (tab === 'bundles') return bundleItems;
    return items.filter((item) => item.kind !== 'bundle' && item.category === tab);
  }, [tab, items, bundleItems]);

  async function handleInstall(item: StoreCatalogItem) {
    if (demoMode && item.kind !== 'webapp') {
      onDemoUnsupported?.(demoCopy.unsupported.storeInstallBody);
      return;
    }
    if (installControllersRef.current.has(item.id)) return;
    const controller = new AbortController();
    installControllersRef.current.set(item.id, controller);
    setInstallingMap((prev) => ({ ...prev, [item.id]: 0.06 }));
    setError(null);
    const startedAt = performance.now();
    const rampMs = item.kind === 'bundle' ? 18_000 : item.kind === 'webapp' ? 750 : 6_000;
    let finished = false;

    const setItemProgress = (val: number) => {
      setInstallingMap((prev) => {
        if (!Object.prototype.hasOwnProperty.call(prev, item.id)) return prev;
        return { ...prev, [item.id]: val };
      });
    };

    const tickProgress = () => {
      if (finished || controller.signal.aborted) return;
      const elapsed = performance.now() - startedAt;
      // Smoothly ramp toward 90% while request is in flight
      const eased = 0.06 + 0.84 * (1 - Math.exp(-elapsed / rampMs));
      setItemProgress(Math.min(0.9, eased));
      const nextRaf = requestAnimationFrame(tickProgress);
      installRafRef.current.set(item.id, nextRaf);
    };
    installRafRef.current.set(item.id, requestAnimationFrame(tickProgress));

    const clearItemRaf = () => {
      const id = installRafRef.current.get(item.id);
      if (id !== undefined) {
        cancelAnimationFrame(id);
        installRafRef.current.delete(item.id);
      }
    };

    const finishRingAnimation = (minTotalMs: number) =>
      new Promise<void>((resolve) => {
        finished = true;
        clearItemRaf();
        if (controller.signal.aborted) {
          resolve();
          return;
        }
        const now = performance.now();
        const remaining = Math.max(280, minTotalMs - (now - startedAt));
        const animStart = performance.now();
        const startVal = Math.min(0.9, 0.06 + 0.84 * (1 - Math.exp(-(now - startedAt) / rampMs)));
        const step = () => {
          if (controller.signal.aborted) {
            resolve();
            return;
          }
          const frac = Math.min(1, (performance.now() - animStart) / remaining);
          const eased = 1 - Math.pow(1 - frac, 3);
          setItemProgress(startVal + (1 - startVal) * eased);
          if (frac < 1) {
            installRafRef.current.set(item.id, requestAnimationFrame(step));
          } else {
            window.setTimeout(resolve, 100);
          }
        };
        installRafRef.current.set(item.id, requestAnimationFrame(step));
      });

    try {
      const res = await fetch('/api/store/install', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ itemId: item.id }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        code?: string;
        items?: StoreCatalogItem[];
        apps?: GuestAppInfo[];
        error?: string;
      };
      if (controller.signal.aborted) return;
      if (!res.ok || !data.ok) {
        finished = true;
        clearItemRaf();
        if (demoMode && (res.status === 403 || data.code === 'DEMO_MODE_LOCKED')) {
          onDemoUnsupported?.(demoCopy.unsupported.storeInstallBody);
          return;
        }
        setError(data.error ?? t('store.installFailed', { title: getItemTitle(item) }));
        return;
      }
      // Always finish the smooth App Store circular ring animation even for instant installs
      await finishRingAnimation(850);
      if (controller.signal.aborted) return;
      if (Array.isArray(data.items)) {
        setItems(data.items.map((it) => ({ ...it, subtitle: cleanStoreCopy(it.subtitle) })));
      } else {
        await loadCatalog();
      }
      onAppsUpdated(Array.isArray(data.apps) ? data.apps : undefined);
    } catch (err) {
      finished = true;
      clearItemRaf();
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        return;
      }
      setError(t('store.serviceUnavailable'));
    } finally {
      finished = true;
      clearItemRaf();
      if (installControllersRef.current.get(item.id) === controller) {
        installControllersRef.current.delete(item.id);
      }
      setInstallingMap((prev) => {
        if (!Object.prototype.hasOwnProperty.call(prev, item.id)) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  async function handleRemove(item: StoreCatalogItem) {
    if (!item.appId || !item.removable) return;
    setRemovingAppId(item.appId);
    setError(null);
    try {
      const res = await fetch(`/api/store/app?id=${encodeURIComponent(item.appId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        items?: StoreCatalogItem[];
        apps?: GuestAppInfo[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('store.removeFailed', { title: getItemTitle(item) }));
        return;
      }
      onAppsUpdated(Array.isArray(data.apps) ? data.apps : undefined);
      if (Array.isArray(data.items)) {
        setItems(data.items.map((it) => ({ ...it, subtitle: cleanStoreCopy(it.subtitle) })));
      } else {
        await loadCatalog();
      }
    } catch {
      setError(t('store.serviceUnavailable'));
    } finally {
      setRemovingAppId(null);
    }
  }

  function handleCtaClick(item: StoreCatalogItem, ev: React.MouseEvent) {
    ev.stopPropagation();
    if (isItemInstalling(item.id)) {
      cancelInstall(item.id);
      return;
    }
    if (item.installed && item.launchable && item.appId && onLaunchApp) {
      onOpenChange(false);
      onLaunchApp(item.appId);
      return;
    }
    if (!item.installed) {
      void handleInstall(item);
    }
  }

  function renderCtaLabel(item: StoreCatalogItem) {
    if (isItemInstalling(item.id)) {
      const progress = installingMap[item.id] ?? 0.06;
      const r = 10;
      const c = 2 * Math.PI * r;
      const offset = c * (1 - Math.max(0.05, Math.min(1, progress)));
      return (
        <span
          className="hi0-store-v2__ring"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-label={t('store.cta.cancelTitle')}
          title={t('store.cta.cancelTitle')}
        >
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <circle
              className="hi0-store-v2__ring-track"
              cx="13"
              cy="13"
              r={r}
              fill="none"
              strokeWidth="2.4"
            />
            <circle
              className="hi0-store-v2__ring-arc"
              cx="13"
              cy="13"
              r={r}
              fill="none"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
              transform="rotate(-90 13 13)"
            />
            <rect
              className="hi0-store-v2__ring-core"
              x="10.2"
              y="10.2"
              width="5.6"
              height="5.6"
              rx="1.2"
            />
          </svg>
        </span>
      );
    }
    if (item.installed) return item.launchable ? t('store.cta.open') : t('store.cta.ready');
    return item.kind === 'bundle' ? t('store.cta.getBundle') : t('store.cta.get');
  }

  if (!open) return null;

  const activeNavEntry = STORE_NAV.find((n) => n.id === tab);
  const currentNavLabel =
    query.trim().length > 0
      ? t('store.searchHeading', { query: query.trim() })
      : t(activeNavEntry ? activeNavEntry.labelKey : 'store.nav.bundles');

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
        <AppWelcomeGate appId="store">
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
              onChange={(ev) => {
                setQuery(ev.target.value);
                clearDetail();
              }}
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
            {STORE_NAV.filter(
              (entry) =>
                items.length === 0 ||
                items.some((item) => item.category === entry.id),
            ).map((entry) => {
              const Icon = entry.icon;
              const active = !query.trim() && tab === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  className="hi0-store-v2__nav-item"
                  data-active={active}
                  onClick={() => {
                    setTab(entry.id);
                    setQuery('');
                    clearDetail();
                    setError(null);
                  }}
                >
                  <span className="hi0-store-v2__nav-icon" data-tone={entry.tone} aria-hidden="true">
                    <Icon size={13} strokeWidth={2} />
                  </span>
                  <span>{t(entry.labelKey)}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Right Editorial Stage */}
        <section className="hi0-store-v2__main">
          <header className="hi0-store-v2__topbar">
            <div className="hi0-store-v2__topbar-left">
              {selectedItem ? (
                <button
                  type="button"
                  className="hi0-store-v2__back"
                  onClick={popDetail}
                >
                  <ChevronLeft size={14} />
                  <span>{t('common.back')}</span>
                </button>
              ) : (
                <h2 className="hi0-store-v2__heading">{currentNavLabel}</h2>
              )}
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
            {!selectedItem ? (
              <div className="hi0-store-v2__agent-tip" role="note">
                <Sparkles size={13.5} className="hi0-store-v2__agent-tip-icon" aria-hidden="true" />
                <span>{t('store.agentTip')}</span>
              </div>
            ) : null}

            {error ? (
              <ArcAlert tone="danger" title={t('store.loadFailed')}>
                {error}
              </ArcAlert>
            ) : null}

            {selectedItem ? (
              /* ==================== App / Suite Detail View ==================== */
              <div className="hi0-store-v2__detail">
                <div className="hi0-store-v2__detail-hero">
                  {renderStoreIcon(selectedItem, 84)}
                  <div className="hi0-store-v2__detail-info">
                    <h1 className="hi0-store-v2__detail-title">{getItemTitle(selectedItem)}</h1>
                    <p className="hi0-store-v2__detail-sub">{getItemSubtitle(selectedItem)}</p>
                    <div className="hi0-store-v2__detail-actions">
                      <button
                        type="button"
                        className="hi0-store-v2__cta hi0-store-v2__cta--primary"
                        disabled={
                          !isItemInstalling(selectedItem.id) &&
                          selectedItem.installed &&
                          !selectedItem.launchable
                        }
                        onClick={(ev) => handleCtaClick(selectedItem, ev)}
                      >
                        {renderCtaLabel(selectedItem)}
                      </button>
                      {selectedItem.installed && selectedItem.removable && selectedItem.appId ? (
                        <button
                          type="button"
                          className="hi0-store-v2__detail-remove"
                          disabled={removingAppId === selectedItem.appId}
                          onClick={() => void handleRemove(selectedItem)}
                        >
                          <Trash2 size={13} />
                          <span>
                            {removingAppId === selectedItem.appId
                              ? t('store.removing')
                              : t('store.remove')}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {(() => {
                  const hasSize =
                    typeof selectedItem.installedSizeMB === 'number' &&
                    selectedItem.installedSizeMB > 0;
                  const hasUrl = selectedItem.kind !== 'bundle' && Boolean(selectedItem.url);
                  const topCols = hasSize ? 4 : 3;
                  return (
                    <div className="hi0-store-v2__specs" data-cols={topCols}>
                      <div className="hi0-store-v2__spec">
                        <span className="hi0-store-v2__spec-label">{t('store.spec.category')}</span>
                        <span className="hi0-store-v2__spec-val">
                          {t(CATEGORY_LABEL_KEYS[selectedItem.category])}
                        </span>
                      </div>
                      <div className="hi0-store-v2__spec">
                        <span className="hi0-store-v2__spec-label">{t('store.spec.type')}</span>
                        <span className="hi0-store-v2__spec-val">
                          {selectedItem.kind === 'bundle'
                            ? t('store.spec.typeBundle')
                            : selectedItem.kind === 'webapp'
                              ? t('settings.apps.kindWebapp')
                              : t('store.spec.typeApp')}
                        </span>
                      </div>
                      <div className="hi0-store-v2__spec">
                        <span className="hi0-store-v2__spec-label">{t('store.spec.status')}</span>
                        <span className="hi0-store-v2__spec-val">
                          {selectedItem.installed
                            ? t('store.spec.installed')
                            : t('store.spec.available')}
                        </span>
                      </div>
                      {hasSize ? (
                        <div className="hi0-store-v2__spec">
                          <span className="hi0-store-v2__spec-label">{t('store.spec.size')}</span>
                          <span className="hi0-store-v2__spec-val">
                            {(selectedItem.installedSizeMB ?? 0) >= 1024
                              ? `${((selectedItem.installedSizeMB ?? 0) / 1024).toFixed(1)} GB`
                              : `${selectedItem.installedSizeMB} MB`}
                          </span>
                        </div>
                      ) : null}
                      {hasUrl && selectedItem.url ? (
                        <div className="hi0-store-v2__spec hi0-store-v2__spec--full">
                          <span className="hi0-store-v2__spec-label">{t('store.sourceUrl')}</span>
                          <span className="hi0-store-v2__spec-val hi0-store-v2__spec-val--url" title={selectedItem.url}>
                            {selectedItem.url.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                          </span>
                        </div>
                      ) : null}
                    </div>
                  );
                })()}

                {selectedItem.kind === 'bundle' ? (() => {
                  const members = resolveBundleMembers(selectedItem, items);
                  const pyPkgs = selectedItem.pythonPackages ?? [];
                  return (
                    <section className="hi0-store-v2__section">
                      <div className="hi0-store-v2__section-head">
                        <h3 className="hi0-store-v2__section-title">
                          {t('store.bundle.included')}
                        </h3>
                      </div>
                      {members.length > 0 ? (
                        <div className="hi0-store-v2__app-grid">
                          {members.map(({ item: member, inCatalog }) => (
                            <div
                              key={member.id}
                              className="hi0-store-v2__app-row"
                              data-clickable={inCatalog ? 'true' : undefined}
                              role={inCatalog ? 'button' : undefined}
                              tabIndex={inCatalog ? 0 : undefined}
                              onClick={() => {
                                if (inCatalog) pushDetail(member.id);
                              }}
                              onKeyDown={(ev) => {
                                if (!inCatalog) return;
                                if (ev.target !== ev.currentTarget) return;
                                if (ev.key === 'Enter' || ev.key === ' ') {
                                  ev.preventDefault();
                                  pushDetail(member.id);
                                }
                              }}
                            >
                              {renderStoreIcon(member, 50)}
                              <div className="hi0-store-v2__app-meta">
                                <span className="hi0-store-v2__app-title">
                                  {getItemTitle(member)}
                                </span>
                                {getItemSubtitle(member) ? (
                                  <span className="hi0-store-v2__app-sub">
                                    {getItemSubtitle(member)}
                                  </span>
                                ) : null}
                              </div>
                              {inCatalog ? (
                                <button
                                  type="button"
                                  className={`hi0-store-v2__cta ${
                                    member.installed
                                      ? 'hi0-store-v2__cta--open'
                                      : 'hi0-store-v2__cta--get'
                                  }`}
                                  disabled={
                                    !isItemInstalling(member.id) &&
                                    member.installed &&
                                    !member.launchable
                                  }
                                  onClick={(ev) => handleCtaClick(member, ev)}
                                >
                                  {renderCtaLabel(member)}
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                      {pyPkgs.length > 0 ? (
                        <div className="hi0-store-v2__bundle-chips">
                          {pyPkgs.map((pkg) => (
                            <span key={pkg} className="hi0-store-v2__bundle-chip">
                              {pkg}
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  );
                })() : null}
              </div>
            ) : query.trim().length > 0 ? (
              /* ==================== Search Results ==================== */
              searchResults.length === 0 ? (
                <div className="hi0-store-v2__empty">
                  {t('store.searchEmpty', { query: query.trim() })}
                </div>
              ) : (
                <div className="hi0-store-v2__app-grid">
                  {searchResults.map((item) => (
                    <div
                      key={item.id}
                      className="hi0-store-v2__app-row"
                      role="button"
                      tabIndex={0}
                      onClick={() => pushDetail(item.id)}
                      onKeyDown={(ev) => {
                        if (ev.target !== ev.currentTarget) return;
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          pushDetail(item.id);
                        }
                      }}
                    >
                      {renderStoreIcon(item, 50)}
                      <div className="hi0-store-v2__app-meta">
                        <span className="hi0-store-v2__app-title">{getItemTitle(item)}</span>
                        <span className="hi0-store-v2__app-sub">{getItemSubtitle(item)}</span>
                      </div>
                      <button
                        type="button"
                        className={`hi0-store-v2__cta ${
                          item.installed ? 'hi0-store-v2__cta--open' : 'hi0-store-v2__cta--get'
                        }`}
                        disabled={
                          !isItemInstalling(item.id) && item.installed && !item.launchable
                        }
                        onClick={(ev) => handleCtaClick(item, ev)}
                      >
                        {renderCtaLabel(item)}
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : loadingCatalog && items.length === 0 ? (
              <div className="hi0-store-v2__empty">{t('store.loadingCatalog')}</div>
            ) : tab === 'bundles' ? (
              /* ==================== Suites / Bundles Page ==================== */
              bundleItems.length === 0 ? (
                <div className="hi0-store-v2__empty">{t('store.emptyBundles')}</div>
              ) : (
                <div className="hi0-store-v2__bundle-grid">
                  {bundleItems.map((item) => {
                    const { bg } = suiteThemeFor(item.id);
                    const members = resolveBundleMembers(item, items);
                    const previewMembers = members.slice(0, 4);
                    const extraCount = Math.max(0, members.length - previewMembers.length);
                    return (
                      <div
                        key={item.id}
                        className="hi0-store-v2__bundle-card"
                        role="button"
                        tabIndex={0}
                        onClick={() => pushDetail(item.id)}
                        onKeyDown={(ev) => {
                          if (ev.target !== ev.currentTarget) return;
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            pushDetail(item.id);
                          }
                        }}
                      >
                        <div className="hi0-store-v2__bundle-banner" style={{ background: bg }}>
                          {previewMembers.length > 0 ? (
                            <div className="hi0-store-v2__bundle-icons" aria-hidden="true">
                              {previewMembers.map(({ item: member }) => (
                                <span
                                  key={member.id}
                                  className="hi0-store-v2__bundle-icon-tile"
                                  title={getItemTitle(member)}
                                >
                                  {renderStoreIcon(member, 32)}
                                </span>
                              ))}
                              {extraCount > 0 ? (
                                <span className="hi0-store-v2__bundle-icon-more">
                                  +{extraCount}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <StoreBundleIcon id={item.id} size={44} />
                          )}
                          <button
                            type="button"
                            className="hi0-store-v2__cta hi0-store-v2__cta--hero"
                            disabled={!isItemInstalling(item.id) && item.installed}
                            onClick={(ev) => handleCtaClick(item, ev)}
                          >
                            {renderCtaLabel(item)}
                          </button>
                        </div>
                        <div className="hi0-store-v2__bundle-body">
                          <h4 className="hi0-store-v2__bundle-title">{getItemTitle(item)}</h4>
                          <p className="hi0-store-v2__bundle-sub">{getItemSubtitle(item)}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : categoryItems.length === 0 ? (
              <div className="hi0-store-v2__empty">{t('store.emptyCategory')}</div>
            ) : (
              /* ==================== Category App Grid ==================== */
              <div className="hi0-store-v2__app-grid">
                {categoryItems.map((item) => (
                  <div
                    key={item.id}
                    className="hi0-store-v2__app-row"
                    role="button"
                    tabIndex={0}
                    onClick={() => pushDetail(item.id)}
                    onKeyDown={(ev) => {
                      if (ev.target !== ev.currentTarget) return;
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        pushDetail(item.id);
                      }
                    }}
                  >
                    {renderStoreIcon(item, 52)}
                    <div className="hi0-store-v2__app-meta">
                      <span className="hi0-store-v2__app-title">{getItemTitle(item)}</span>
                      <span className="hi0-store-v2__app-sub">{getItemSubtitle(item)}</span>
                    </div>
                    <button
                      type="button"
                      className={`hi0-store-v2__cta ${
                        item.installed ? 'hi0-store-v2__cta--open' : 'hi0-store-v2__cta--get'
                      }`}
                      disabled={!isItemInstalling(item.id) && item.installed && !item.launchable}
                      onClick={(ev) => handleCtaClick(item, ev)}
                    >
                      {renderCtaLabel(item)}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
        </AppWelcomeGate>
      </div>
    </div>
  );
}
