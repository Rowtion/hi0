import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  Plus,
  RotateCw,
  X,
} from 'lucide-react';
import { AppIcon } from '../AppIcon';
import { t, useI18n } from '../i18n';
import { RollingNumber } from './MotionPrimitives';
import './hi0-browser.css';

export interface BrowserTabItem {
  id: string;
  appId: string;
  targetId?: string | null;
  title: string;
  url: string;
  canGoBack?: boolean;
  canGoForward?: boolean;
}

export interface BrowserRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Hi0BrowserWindowProps {
  tabs: BrowserTabItem[];
  activeTabId: string | null;
  rect: BrowserRect;
  maximized: boolean;
  pinned: boolean;
  focused: boolean;
  zIndex: number;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  onFocus: () => void;
  onRectChange: (next: BrowserRect) => void;
  onToggleMaximize: () => void;
  onMinimize: () => void;
  onCloseAll: () => void;
  onOpenCapsule: (anchor: DOMRect) => void;
  onSelectTab: (tabId: string) => void;
  onNewTab: (url?: string) => void;
  onCloseTab: (tabId: string) => void;
  onNavigate: (tabId: string, url: string) => void;
  onHistory: (tabId: string, action: 'back' | 'forward' | 'reload') => void;
  onViewportResize: (width: number, height: number) => void;
}

function splitDisplayUrl(rawUrl: string): { host: string; path: string; editable: string } {
  if (
    !rawUrl ||
    rawUrl.startsWith('http://127.0.0.1:48081/browser/t/') ||
    rawUrl.startsWith('http://127.0.0.1:8081/browser/t/')
  ) {
    return { host: t('browser.newTab'), path: '', editable: '' };
  }
  try {
    const u = new URL(rawUrl);
    if (u.protocol === 'file:') {
      const parts = u.pathname.split('/').filter(Boolean);
      return {
        host: parts[parts.length - 1] || t('browser.localFile'),
        path: parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : '',
        editable: rawUrl,
      };
    }
    const host = u.hostname.replace(/^www\./, '');
    const portSuffix = u.port ? `:${u.port}` : '';
    const cleanPath = `${u.pathname === '/' ? '' : u.pathname}${u.search}`.replace(/^\/+/, '');
    return {
      host: `${host}${portSuffix}` || rawUrl,
      path: cleanPath ? `/${decodeURIComponent(cleanPath)}` : '',
      editable: rawUrl,
    };
  } catch {
    return { host: rawUrl, path: '', editable: rawUrl };
  }
}

function faviconUrlFor(rawUrl: string): string | null {
  if (
    !rawUrl ||
    rawUrl.startsWith('http://127.0.0.1:48081/browser/t/') ||
    rawUrl.startsWith('http://127.0.0.1:8081/browser/t/')
  ) {
    return null;
  }
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') return null;
    return `/api/browser/favicon?host=${encodeURIComponent(u.hostname)}`;
  } catch {
    return null;
  }
}

function TabFavicon({ url, size = 13 }: { url: string; size?: number }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
  const src = faviconUrlFor(url);

  useEffect(() => {
    setStatus('loading');
  }, [src]);

  if (!src || status === 'error') {
    return (
      <span className="hi0-browser-tab-icon" aria-hidden="true">
        <Globe size={size} strokeWidth={1.8} />
      </span>
    );
  }
  return (
    <span className="hi0-browser-tab-icon" aria-hidden="true">
      {status !== 'loaded' && <Globe size={size} strokeWidth={1.8} />}
      <img
        src={src}
        alt=""
        style={status === 'loaded' ? undefined : { display: 'none' }}
        onLoad={() => setStatus('loaded')}
        onError={() => setStatus('error')}
      />
    </span>
  );
}

export function Hi0BrowserWindow({
  tabs,
  activeTabId,
  rect,
  maximized,
  pinned,
  focused,
  zIndex,
  viewportRef,
  onFocus,
  onRectChange,
  onToggleMaximize,
  onMinimize,
  onCloseAll,
  onOpenCapsule,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onNavigate,
  onHistory,
  onViewportResize,
}: Hi0BrowserWindowProps) {
  const { t } = useI18n();
  const reducedMotion = useReducedMotion() ?? false;
  const [tabsOpen, setTabsOpen] = useState(false);
  const [editingUrl, setEditingUrl] = useState(false);
  const [draftUrl, setDraftUrl] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const tabsMenuRef = useRef<HTMLDivElement>(null);

  const activeTab = tabs.find((item) => item.id === activeTabId) ?? tabs[0] ?? null;
  const display = splitDisplayUrl(activeTab?.url ?? '');

  useEffect(() => {
    if (editingUrl) {
      setTabsOpen(false);
      setDraftUrl(display.editable);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [editingUrl]);

  // Cancel editing if active tab changes
  useEffect(() => {
    setEditingUrl(false);
  }, [activeTab?.id]);

  // Close tab popover on outside pointerdown or Escape
  useEffect(() => {
    if (!tabsOpen) return;
    const onDown = (ev: PointerEvent) => {
      if (tabsMenuRef.current && ev.target instanceof Node && tabsMenuRef.current.contains(ev.target)) {
        return;
      }
      setTabsOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setTabsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [tabsOpen]);

  // Auto-close popover if tabs shrink to 0
  useEffect(() => {
    if (tabs.length <= 1 && tabsOpen) {
      setTabsOpen(false);
    }
  }, [tabs.length, tabsOpen]);

  // Keep Chromium Wayland canvas tightly fitted to .hi0-browser-viewport
  const onViewportResizeRef = useRef(onViewportResize);
  onViewportResizeRef.current = onViewportResize;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    let raf = 0;
    let lastW = 0;
    let lastH = 0;
    const report = () => {
      raf = 0;
      const w = Math.max(280, Math.round(el.clientWidth));
      const h = Math.max(200, Math.round(el.clientHeight));
      if (w === lastW && h === lastH) return;
      lastW = w;
      lastH = h;
      onViewportResizeRef.current(w, h);
    };
    const ro = new ResizeObserver(() => {
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(report);
    });
    ro.observe(el);
    report();
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [viewportRef]);

  const activePointerCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      activePointerCleanupRef.current?.();
      activePointerCleanupRef.current = null;
    };
  }, []);

  // Browser keyboard shortcuts when focused and no top-level modal/overlay is open
  useEffect(() => {
    if (!focused) return;
    const onKey = (ev: KeyboardEvent) => {
      if (!(ev.metaKey || ev.ctrlKey)) return;
      if (document.querySelector('[role="dialog"], .hi0-launcher, .space-chat-page')) return;
      const k = ev.key.toLowerCase();
      if (k === 'l') {
        ev.preventDefault();
        ev.stopPropagation();
        setEditingUrl(true);
      } else if (k === 't') {
        ev.preventDefault();
        ev.stopPropagation();
        onNewTab();
      } else if (k === 'w' && activeTab) {
        ev.preventDefault();
        ev.stopPropagation();
        onCloseTab(activeTab.id);
      } else if (k === '\\' && tabs.length > 1) {
        ev.preventDefault();
        ev.stopPropagation();
        setTabsOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [focused, activeTab, tabs.length, onNewTab, onCloseTab]);

  const startDrag = (ev: React.PointerEvent) => {
    if (ev.button !== 0) return;
    if ((ev.target as HTMLElement).closest('button, input, form, .hi0-browser-tabs-popover')) return;
    ev.preventDefault();
    ev.stopPropagation();
    onFocus();
    if (maximized) return;
    activePointerCleanupRef.current?.();

    const startX = ev.clientX;
    const startY = ev.clientY;
    const origX = rect.x;
    const origY = rect.y;

    const onMove = (mv: PointerEvent) => {
      const nextX = Math.max(80 - rect.width, Math.min(window.innerWidth - 120, origX + (mv.clientX - startX)));
      const nextY = Math.max(72, Math.min(window.innerHeight - 120, origY + (mv.clientY - startY)));
      onRectChange({ ...rect, x: nextX, y: nextY });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (activePointerCleanupRef.current === cleanup) {
        activePointerCleanupRef.current = null;
      }
    };
    activePointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const startResize = (edges: 'e' | 'w' | 's' | 'se' | 'sw') => (ev: React.PointerEvent) => {
    if (ev.button !== 0 || maximized) return;
    ev.preventDefault();
    ev.stopPropagation();
    onFocus();
    activePointerCleanupRef.current?.();
    const startX = ev.clientX;
    const startY = ev.clientY;
    const orig = { ...rect };

    const onMove = (mv: PointerEvent) => {
      const dx = mv.clientX - startX;
      const dy = mv.clientY - startY;
      let { x, y, width, height } = orig;
      if (edges.includes('e')) {
        width = Math.max(380, Math.min(window.innerWidth - x - 8, orig.width + dx));
      }
      if (edges.includes('w')) {
        const nextW = Math.max(380, orig.width - dx);
        x = orig.x + (orig.width - nextW);
        width = nextW;
      }
      if (edges.includes('s')) {
        height = Math.max(300, Math.min(window.innerHeight - y - 76, orig.height + dy));
      }
      onRectChange({ x, y, width, height });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      if (activePointerCleanupRef.current === cleanup) {
        activePointerCleanupRef.current = null;
      }
    };
    activePointerCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', cleanup);
    window.addEventListener('pointercancel', cleanup);
  };

  const handleSubmitUrl = (ev: React.FormEvent) => {
    ev.preventDefault();
    const trimmed = draftUrl.trim();
    setEditingUrl(false);
    if (!trimmed || !activeTab) return;
    onNavigate(activeTab.id, trimmed);
  };

  const effectiveZIndex = pinned ? 3200 + (zIndex % 600) : zIndex;
  const boxStyle: React.CSSProperties = maximized
    ? {
        left: 12,
        top: 72,
        width: 'calc(100vw - 24px)',
        height: 'calc(100vh - 158px)',
        zIndex: effectiveZIndex,
      }
    : {
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
        zIndex: effectiveZIndex,
      };

  return (
    <div
      className="hi0-browser-win"
      data-focused={String(focused)}
      data-maximized={String(maximized)}
      data-pinned={String(pinned)}
      style={boxStyle}
      onPointerDownCapture={(ev) => {
        if ((ev.target as HTMLElement | null)?.closest('.hi0-win-ghost--minimize, .hi0-win-ghost--close')) {
          return;
        }
        onFocus();
      }}
    >
      {/* Ultra-thin 38px unified Agent-first Web Stage header */}
      <div
        className="hi0-browser-stage-bar"
        data-editing={String(editingUrl)}
        onPointerDown={startDrag}
        onDoubleClick={(ev) => {
          if ((ev.target as HTMLElement).closest('button, input, form, .hi0-browser-tabs-popover')) return;
          onToggleMaximize();
        }}
      >
        {/* Left: compact brand mark + minimal navigation controls */}
        <div className="hi0-browser-stage-left">
          <button
            type="button"
            className="hi0-browser-brand-btn"
            aria-label={t('stage.capsule.aria')}
            title={t('stage.capsule.aria')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              const btn = ev.currentTarget as HTMLButtonElement;
              onOpenCapsule(btn.getBoundingClientRect());
              btn.blur();
            }}
          >
            <AppIcon
              app={{ id: 'chromium', title: 'Chromium', kind: 'builtin', installed: true }}
              size={16}
            />
          </button>

          <button
            type="button"
            className="hi0-browser-nav-btn"
            disabled={!activeTab?.canGoBack}
            title={t('browser.back')}
            aria-label={t('browser.back')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              if (activeTab) onHistory(activeTab.id, 'back');
            }}
          >
            <ChevronLeft size={14} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            className="hi0-browser-nav-btn"
            disabled={!activeTab?.canGoForward}
            title={t('browser.forward')}
            aria-label={t('browser.forward')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              if (activeTab) onHistory(activeTab.id, 'forward');
            }}
          >
            <ChevronRight size={14} strokeWidth={1.85} />
          </button>

          <button
            type="button"
            className="hi0-browser-nav-btn"
            disabled={!activeTab}
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              if (activeTab) onHistory(activeTab.id, 'reload');
            }}
          >
            <RotateCw size={12.5} strokeWidth={1.9} />
          </button>
        </div>

        {/* Center: quiet domain/URL capsule + lightweight multi-tab pill (in-place morph) */}
        <div className="hi0-browser-stage-center" ref={tabsMenuRef}>
          <AnimatePresence mode="popLayout" initial={false}>
            {editingUrl ? (
              <motion.form
                key="url-editor"
                layout={!reducedMotion}
                className="hi0-browser-url-form"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                transition={
                  reducedMotion
                    ? { duration: 0.08 }
                    : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                }
                onSubmit={handleSubmitUrl}
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                <input
                  ref={inputRef}
                  type="text"
                  className="hi0-browser-url-input"
                  value={draftUrl}
                  placeholder={t('browser.urlPlaceholder')}
                  aria-label={t('browser.enterUrl')}
                  onChange={(ev) => setDraftUrl(ev.target.value)}
                  onKeyDown={(ev) => {
                    ev.stopPropagation();
                    if (ev.key === 'Escape') {
                      ev.preventDefault();
                      setEditingUrl(false);
                    }
                  }}
                  onKeyUp={(ev) => ev.stopPropagation()}
                  onBlur={() => setEditingUrl(false)}
                />
              </motion.form>
            ) : (
              <motion.div
                key="url-omnibar"
                layout={!reducedMotion}
                className="hi0-browser-omnibar"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                transition={
                  reducedMotion
                    ? { duration: 0.08 }
                    : { type: 'spring', stiffness: 460, damping: 34, mass: 0.72 }
                }
              >
                <button
                  type="button"
                  className="hi0-browser-url-btn"
                  title={activeTab?.url || t('browser.enterUrl')}
                  onPointerDown={(ev) => ev.stopPropagation()}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setEditingUrl(true);
                  }}
                >
                  <TabFavicon url={activeTab?.url ?? ''} size={12} />
                  <span className="hi0-browser-url-host">{display.host}</span>
                  {display.path ? <span className="hi0-browser-url-path">{display.path}</span> : null}
                </button>

                {tabs.length > 1 ? (
                  <button
                    type="button"
                    className="hi0-browser-tab-count-btn"
                    data-open={String(tabsOpen)}
                    aria-expanded={tabsOpen}
                    aria-label={t('browser.sidebarAria')}
                    title={t('browser.sidebarAria')}
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setTabsOpen((v) => !v);
                    }}
                  >
                    <RollingNumber value={tabs.length} />
                    <ChevronDown size={11} strokeWidth={2} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="hi0-browser-newtab-icon"
                    title={t('browser.newTab')}
                    aria-label={t('browser.newTab')}
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onNewTab();
                    }}
                  >
                    <Plus size={12.5} strokeWidth={1.9} aria-hidden="true" />
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {tabsOpen && tabs.length > 1 ? (
              <motion.div
                key="browser-tabs-popover"
                className="hi0-browser-tabs-popover"
                role="menu"
                aria-label={t('browser.sidebarAria')}
                style={{ transformOrigin: 'top center' }}
                initial={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -6, scale: 0.96, filter: 'blur(3px)' }
                }
                animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: -5, scale: 0.96, filter: 'blur(2px)' }
                }
                transition={
                  reducedMotion
                    ? { duration: 0.08 }
                    : { type: 'spring', stiffness: 420, damping: 32, mass: 0.76 }
                }
                onPointerDown={(ev) => ev.stopPropagation()}
              >
                <div className="hi0-browser-tabs-popover-list">
                  {tabs.map((tab, idx) => {
                    const isActive = tab.id === activeTab?.id;
                    return (
                      <motion.div
                        key={tab.id}
                        role="menuitem"
                        tabIndex={0}
                        className="hi0-browser-tab"
                        data-active={String(isActive)}
                        title={tab.title || tab.url}
                        initial={reducedMotion ? false : { opacity: 0, y: -3 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reducedMotion
                            ? { duration: 0.06 }
                            : { duration: 0.14, delay: Math.min(idx, 6) * 0.022, ease: [0.16, 1, 0.3, 1] }
                        }
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onSelectTab(tab.id);
                          setTabsOpen(false);
                        }}
                        onKeyDown={(ev) => {
                          if (ev.key === 'Enter' || ev.key === ' ') {
                            ev.preventDefault();
                            onSelectTab(tab.id);
                            setTabsOpen(false);
                          }
                        }}
                      >
                        <TabFavicon url={tab.url} size={13} />
                        <span className="hi0-browser-tab-title">{tab.title || t('browser.newTab')}</span>
                        <button
                          type="button"
                          className="hi0-browser-tab-close"
                          aria-label={t('browser.closeTabAria', { title: tab.title || t('browser.tabFallback') })}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onCloseTab(tab.id);
                          }}
                        >
                          <X size={11.5} strokeWidth={2} />
                        </button>
                      </motion.div>
                    );
                  })}
                </div>
                <div className="hi0-browser-tabs-popover-foot">
                  <button
                    type="button"
                    className="hi0-browser-newtab"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setTabsOpen(false);
                      onNewTab();
                    }}
                  >
                    <Plus size={13} strokeWidth={2} />
                    <span>{t('browser.newTab')}</span>
                  </button>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Right: standard Hi0 window controls */}
        <div className="hi0-win-controls">
          <button
            type="button"
            className="hi0-win-ghost hi0-win-ghost--minimize"
            aria-label={t('stage.window.minimize')}
            title={t('stage.window.minimize')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              onMinimize();
            }}
          >
            <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
              <path d="M2.25 7h9.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="hi0-win-ghost hi0-win-ghost--maximize"
            aria-label={maximized ? t('stage.window.restore') : t('stage.window.maximize')}
            title={maximized ? t('stage.window.restore') : t('stage.window.maximize')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              onToggleMaximize();
            }}
          >
            {maximized ? (
              <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
                <path
                  d="M4.6 4.25V3.1c0-.72.58-1.3 1.3-1.3h4.55c.72 0 1.3.58 1.3 1.3v4.55c0 .72-.58 1.3-1.3 1.3H9.25"
                  stroke="currentColor"
                  strokeWidth="1.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <rect x="2" y="4.25" width="7.25" height="7.25" rx="1.45" stroke="currentColor" strokeWidth="1.3" />
              </svg>
            ) : (
              <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
                <rect x="2.25" y="2.25" width="9.5" height="9.5" rx="1.75" stroke="currentColor" strokeWidth="1.35" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="hi0-win-ghost hi0-win-ghost--close"
            aria-label={t('common.close')}
            title={t('common.close')}
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={(ev) => {
              ev.stopPropagation();
              onCloseAll();
            }}
          >
            <svg viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
              <path d="M3.25 3.25l7.5 7.5M10.75 3.25l-7.5 7.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      {/* Direct edge-to-edge live Chromium Wayland surface */}
      <div ref={viewportRef} className="hi0-browser-viewport" />

      {!maximized && (
        <>
          <div className="hi0-browser-resize hi0-browser-resize--e" onPointerDown={startResize('e')} />
          <div className="hi0-browser-resize hi0-browser-resize--w" onPointerDown={startResize('w')} />
          <div className="hi0-browser-resize hi0-browser-resize--s" onPointerDown={startResize('s')} />
          <div className="hi0-browser-resize hi0-browser-resize--se" onPointerDown={startResize('se')} />
          <div className="hi0-browser-resize hi0-browser-resize--sw" onPointerDown={startResize('sw')} />
        </>
      )}
    </div>
  );
}
