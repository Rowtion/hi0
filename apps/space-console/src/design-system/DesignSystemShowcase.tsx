import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Grid2x2, Moon, Printer, Sun, X } from 'lucide-react';
import tokens from '../../../../packages/design-system/tokens.json';
import { Hi0Wordmark } from '../components/Hi0BootLogo';
import {
  Slide01Cover,
  Slide02Manifesto,
  Slide03BrandDivider,
  Slide04LogoVersions,
  Slide05LogoPalette,
  Slide06ClearspaceAndSize,
  Slide07ProhibitedUsage,
} from './slides/BrandSlides';
import {
  Slide08FoundationsDivider,
  Slide09SurfaceSystem,
  Slide10DigitalColors,
  Slide11TypographyAndGeometry,
  type ThemeMode,
} from './slides/FoundationSlides';
import {
  Slide12PrimitivesDivider,
  Slide13ActionsAndFeedback,
  Slide14FormControls,
  Slide15OverlaysAndStates,
  Slide16Hi0UiPlayground,
  Slide16SdkAndClosing,
} from './slides/PrimitiveSlides';
import type { SlideMeta } from './slides/SlideFrame';
import './brandbook.css';

export interface DesignSystemShowcaseProps {
  standalone?: boolean;
}

const SLIDES: readonly SlideMeta[] = [
  { index: 0, page: '01', slug: 'cover', section: 'HI0 BRANDBOOK', group: '00 Introduction', title: 'Hi0 Guidelines Cover' },
  { index: 1, page: '02', slug: 'manifesto', section: 'IDENTITY', group: '00 Introduction', title: 'Identity Statement' },
  { index: 2, page: '03', slug: 'brand-mark', section: 'SECTION 01', group: '01 Brand Mark', title: 'Brand Mark Divider' },
  { index: 3, page: '04', slug: 'logo-versions', section: 'BRAND MARK', group: '01 Brand Mark', title: 'Logo Versions' },
  { index: 4, page: '05', slug: 'logo-palette', section: 'BRAND MARK', group: '01 Brand Mark', title: 'Logo Color Palette' },
  { index: 5, page: '06', slug: 'clearspace', section: 'BRAND MARK', group: '01 Brand Mark', title: 'Clearspace & Minimum Size' },
  { index: 6, page: '07', slug: 'prohibited', section: 'BRAND MARK', group: '01 Brand Mark', title: 'Prohibited Usage' },
  { index: 7, page: '08', slug: 'foundations', section: 'SECTION 02', group: '02 Foundations', title: 'Foundations Divider' },
  { index: 8, page: '09', slug: 'surfaces', section: 'FOUNDATIONS', group: '02 Foundations', title: 'Cloud × Abyss Surfaces' },
  { index: 9, page: '10', slug: 'colors', section: 'FOUNDATIONS', group: '02 Foundations', title: 'Digital Colors' },
  { index: 10, page: '11', slug: 'typography', section: 'FOUNDATIONS', group: '02 Foundations', title: 'Typography & Geometry' },
  { index: 11, page: '12', slug: 'primitives', section: 'SECTION 03', group: '03 Primitives', title: 'Interface Primitives Divider' },
  { index: 12, page: '13', slug: 'actions', section: 'PRIMITIVES', group: '03 Primitives', title: 'Actions & Feedback' },
  { index: 13, page: '14', slug: 'forms', section: 'PRIMITIVES', group: '03 Primitives', title: 'Form Controls' },
  { index: 14, page: '15', slug: 'overlays', section: 'PRIMITIVES', group: '03 Primitives', title: 'Toggles, Overlays & States' },
  { index: 15, page: '16', slug: 'hi0-ui', section: 'PRIMITIVES', group: '03 Primitives', title: '@hi0/ui Live Playground' },
  { index: 16, page: '17', slug: 'sdk', section: 'WEBAPP SDK', group: '04 SDK & Colophon', title: 'WebApp SDK & Endpoints' },
];

const SLIDE_GROUPS = Array.from(
  SLIDES.reduce((map, slide) => {
    const existing = map.get(slide.group) ?? [];
    existing.push(slide);
    map.set(slide.group, existing);
    return map;
  }, new Map<string, SlideMeta[]>()),
);

const STORAGE_THEME_KEY = 'hi0-brandbook-theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors in restricted frames
  }
  return 'light';
}

function readSlideIndexFromHash(): number {
  if (typeof window === 'undefined') return 0;
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!raw) return 0;
  const byNumber = Number.parseInt(raw, 10);
  if (!Number.isNaN(byNumber) && byNumber >= 1 && byNumber <= SLIDES.length) {
    return byNumber - 1;
  }
  const bySlug = SLIDES.findIndex((s) => s.slug === raw || s.page === raw);
  if (bySlug >= 0) return bySlug;
  if (raw === 'logo') return 3;
  if (raw === 'components') return 12;
  return 0;
}

function renderSlideByIndex(index: number, theme: ThemeMode) {
  switch (index) {
    case 0:
      return <Slide01Cover />;
    case 1:
      return <Slide02Manifesto />;
    case 2:
      return <Slide03BrandDivider />;
    case 3:
      return <Slide04LogoVersions />;
    case 4:
      return <Slide05LogoPalette />;
    case 5:
      return <Slide06ClearspaceAndSize />;
    case 6:
      return <Slide07ProhibitedUsage />;
    case 7:
      return <Slide08FoundationsDivider />;
    case 8:
      return <Slide09SurfaceSystem />;
    case 9:
      return <Slide10DigitalColors theme={theme} />;
    case 10:
      return <Slide11TypographyAndGeometry />;
    case 11:
      return <Slide12PrimitivesDivider />;
    case 12:
      return <Slide13ActionsAndFeedback />;
    case 13:
      return <Slide14FormControls />;
    case 14:
      return <Slide15OverlaysAndStates />;
    case 15:
      return <Slide16Hi0UiPlayground />;
    case 16:
      return <Slide16SdkAndClosing />;
    default:
      return <Slide01Cover />;
  }
}

export function DesignSystemShowcase({ standalone = false }: DesignSystemShowcaseProps = {}) {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [slideIdx, setSlideIdx] = useState<number>(readSlideIndexFromHash);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);

  const currentSlide = SLIDES[slideIdx] ?? SLIDES[0];

  const goTo = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, next));
    setSlideIdx(clamped);
    const meta = SLIDES[clamped];
    if (typeof window !== 'undefined' && meta) {
      const targetHash = `#/${meta.page}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(STORAGE_THEME_KEY, next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const openDrawer = useCallback(() => {
    const dialog = drawerRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    const dialog = drawerRef.current;
    if (!dialog || !dialog.open) return;
    dialog.close();
    setDrawerOpen(false);
  }, []);

  // Sync theme to document root & <meta name="color-scheme">
  useEffect(() => {
    const prevTheme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = theme;
    return () => {
      if (prevTheme) {
        document.documentElement.dataset.theme = prevTheme;
      } else {
        delete document.documentElement.dataset.theme;
      }
    };
  }, [theme]);

  // Sync document title
  useEffect(() => {
    if (!standalone) return;
    document.title = `${currentSlide.page} · ${currentSlide.title} — Hi0 Brandbook`;
  }, [standalone, currentSlide]);

  // Mount full 16-slide print deck only while printing to keep active DOM minimal
  useEffect(() => {
    const onBeforePrint = () => setIsPrinting(true);
    const onAfterPrint = () => setIsPrinting(false);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  // Hash navigation listener
  useEffect(() => {
    const onHash = () => setSlideIdx(readSlideIndexFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Keyboard deck navigation
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditing =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      if (isEditing) return;

      // Do not hijack arrow keys while a Radix Dialog/Select listbox is open
      const hasOpenOverlay = Boolean(
        document.querySelector('[role="dialog"][data-state="open"], [role="listbox"]'),
      );
      if (hasOpenOverlay) return;

      if (event.key === 'g' || event.key === 'G') {
        event.preventDefault();
        if (drawerRef.current?.open) closeDrawer();
        else openDrawer();
        return;
      }

      if (event.key === 't' || event.key === 'T') {
        event.preventDefault();
        toggleTheme();
        return;
      }

      if (drawerRef.current?.open) return;

      if (event.key === 'ArrowRight' || event.key === 'PageDown' || (event.key === ' ' && tag !== 'button')) {
        event.preventDefault();
        goTo(slideIdx + 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        goTo(slideIdx - 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        goTo(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        goTo(SLIDES.length - 1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeDrawer, goTo, openDrawer, slideIdx, toggleTheme]);

  const progressPct = ((slideIdx + 1) / SLIDES.length) * 100;

  return (
    <div className="bb-app" data-theme={theme}>
      {/* Whisper-quiet top deck chrome outside the 16:9 artwork */}
      <header className="bb-chrome" role="banner">
        <div className="bb-chrome-left">
          <button
            type="button"
            className="bb-brand-btn"
            onClick={() => goTo(0)}
            aria-label="Go to Cover slide"
          >
            <Hi0Wordmark className="bb-chrome-wordmark" />
            <span className="bb-chrome-tag">{`BRANDBOOK · v${tokens.meta.version}`}</span>
          </button>
        </div>

        <nav className="bb-chrome-center" aria-label="Slide controls">
          <button
            type="button"
            className="bb-icon-btn"
            onClick={() => goTo(slideIdx - 1)}
            disabled={slideIdx === 0}
            aria-label="Previous slide"
            title="Previous slide (←)"
          >
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="bb-counter-btn"
            onClick={openDrawer}
            aria-expanded={drawerOpen}
            aria-controls="bb-index-drawer"
            title="Open slide index (G)"
          >
            <strong>{currentSlide.page}</strong>
            <span>/ {String(SLIDES.length).padStart(2, '0')}</span>
            <span className="bb-counter-title">· {currentSlide.title}</span>
          </button>
          <button
            type="button"
            className="bb-icon-btn"
            onClick={() => goTo(slideIdx + 1)}
            disabled={slideIdx === SLIDES.length - 1}
            aria-label="Next slide"
            title="Next slide (→)"
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </nav>

        <div className="bb-chrome-right">
          <button
            type="button"
            className="bb-chrome-btn"
            onClick={openDrawer}
            aria-expanded={drawerOpen}
            aria-controls="bb-index-drawer"
            title="Slide Index (G)"
          >
            <Grid2x2 size={14} aria-hidden="true" />
            <span>Index</span>
          </button>

          <button
            type="button"
            className="bb-chrome-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'light' ? 'Abyss dark' : 'Cloud light'} theme`}
            title="Toggle Cloud / Abyss (T)"
          >
            {theme === 'light' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
            <span>{theme === 'light' ? 'Cloud' : 'Abyss'}</span>
          </button>

          <button
            type="button"
            className="bb-icon-btn"
            onClick={() => {
              setIsPrinting(true);
              window.requestAnimationFrame(() => window.print());
            }}
            aria-label="Print or export PDF"
            title="Print / Export 16:9 PDF"
          >
            <Printer size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="bb-progress-track" aria-hidden="true">
          <div className="bb-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      </header>

      {/* Main 16:9 slide stage */}
      <main className="bb-stage-viewport">
        <div className="bb-stage-frame" key={slideIdx}>
          {renderSlideByIndex(slideIdx, theme)}
        </div>
      </main>

      {/* Native top-layer <dialog> Index Drawer */}
      <dialog
        ref={drawerRef}
        id="bb-index-drawer"
        className="bb-drawer"
        aria-label="Brandbook slide index"
        onClose={() => setDrawerOpen(false)}
        onClick={(event) => {
          if (event.target === drawerRef.current) closeDrawer();
        }}
      >
        <div className="bb-drawer-sheet">
          <div className="bb-drawer-head">
            <div>
              <span className="bb-spec-key">// SLIDE INDEX</span>
              <span className="bb-drawer-sub">16 SLIDES · USE ← / → OR CLICK TO JUMP</span>
            </div>
            <button
              type="button"
              className="bb-icon-btn"
              onClick={closeDrawer}
              aria-label="Close slide index"
              autoFocus
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="bb-drawer-body">
            {SLIDE_GROUPS.map(([groupName, items]) => (
              <div key={groupName} className="bb-drawer-group">
                <div className="bb-drawer-group__title">{groupName}</div>
                <div className="bb-drawer-list">
                  {items.map((slide) => {
                    const active = slide.index === slideIdx;
                    return (
                      <button
                        key={slide.page}
                        type="button"
                        className={active ? 'bb-drawer-item bb-drawer-item--active' : 'bb-drawer-item'}
                        aria-current={active ? 'page' : undefined}
                        onClick={() => {
                          goTo(slide.index);
                          closeDrawer();
                        }}
                      >
                        <span className="bb-drawer-num">{slide.page}</span>
                        <span className="bb-drawer-title">{slide.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="bb-drawer-foot">
            <span>KEYS: ← → NAVIGATE · G INDEX · T THEME</span>
          </div>
        </div>
      </dialog>

      {/* Print-only full 16-slide deck mounted on demand for clean 16:9 PDF export */}
      {isPrinting ? (
        <div className="bb-print-deck" aria-hidden="true">
          {SLIDES.map((slide) => (
            <section key={slide.page} className="bb-print-page">
              {renderSlideByIndex(slide.index, theme)}
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default DesignSystemShowcase;
