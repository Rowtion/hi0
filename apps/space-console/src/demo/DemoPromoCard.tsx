import { useEffect, useId, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Download } from 'lucide-react';
import { useI18n } from '../i18n';
import {
  getDemoCopy,
  HI0_GITHUB_URL,
  HI0_LANDING_PAGE_URL,
  HI0_X_URL,
} from './demo-helpers';
import './demo-overlay.css';

const PROMO_COLLAPSED_STORAGE_KEY = 'hi0.demo.promo.collapsed.v1';

function readInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.sessionStorage.getItem(PROMO_COLLAPSED_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // Ignore restricted storage environments.
  }
  return window.innerWidth < 768;
}

function Hi0MiniWordmark() {
  return (
    <svg
      className="hi0-demo-promo__wordmark"
      viewBox="44 26 239 134"
      fill="none"
      aria-hidden="true"
    >
      <g fill="currentColor">
        <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
        <rect x="160" y="72" width="24" height="76" rx="12" />
        <circle cx="172" cy="48.5" r="13.5" />
        <path
          fillRule="evenodd"
          d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z"
        />
      </g>
    </svg>
  );
}

function GitHubIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.27-.01-1.18-.02-2.14-3.2.7-3.88-1.36-3.88-1.36-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.16 1.18a10.97 10.97 0 0 1 5.76 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.23 2.75.11 3.04.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.26 5.67.42.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function XSocialIcon({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function DemoPromoCard() {
  const { locale } = useI18n();
  const copy = getDemoCopy(locale);
  const bodyId = useId();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(readInitialCollapsed);

  useEffect(() => {
    const el = bodyRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) {
      el.inert = collapsed;
    }
  }, [collapsed]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.sessionStorage.setItem(PROMO_COLLAPSED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  return (
    <aside
      className="hi0-demo-promo"
      data-collapsed={collapsed ? 'true' : 'false'}
      aria-label={copy.promo.regionLabel}
    >
      <div className="hi0-demo-promo__head">
        <a
          href={HI0_LANDING_PAGE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="hi0-demo-promo__brand"
          title="hi0.app"
          aria-label="Hi0 — hi0.app"
        >
          <Hi0MiniWordmark />
        </a>

        {collapsed ? (
          <div className="hi0-demo-promo__compact-bar">
            <a
              href={HI0_LANDING_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__compact-cta"
            >
              <Download size={11.5} strokeWidth={2.2} aria-hidden="true" />
              <span>{copy.promo.ctaCompact}</span>
              <ArrowUpRight size={11.5} strokeWidth={2.1} aria-hidden="true" />
            </a>
            <a
              href={HI0_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__social hi0-demo-promo__social--sm"
              aria-label={copy.promo.githubLabel}
              title={copy.promo.githubLabel}
            >
              <GitHubIcon size={13} />
            </a>
            <a
              href={HI0_X_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__social hi0-demo-promo__social--sm"
              aria-label={copy.promo.xLabel}
              title={copy.promo.xLabel}
            >
              <XSocialIcon size={11.5} />
            </a>
          </div>
        ) : (
          <span className="hi0-demo-promo__badge">
            <span className="hi0-demo-promo__badge-dot" aria-hidden="true" />
            <span>{copy.promo.badge}</span>
          </span>
        )}

        <button
          type="button"
          className="hi0-demo-promo__toggle"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? copy.promo.expandLabel : copy.promo.collapseLabel}
          title={collapsed ? copy.promo.expandLabel : copy.promo.collapseLabel}
          onClick={toggleCollapsed}
        >
          <ChevronDown size={14} strokeWidth={2.1} aria-hidden="true" />
        </button>
      </div>

      <div
        ref={bodyRef}
        id={bodyId}
        className="hi0-demo-promo__body"
        aria-hidden={collapsed}
      >
        <div className="hi0-demo-promo__body-inner">
          <p className="hi0-demo-promo__headline">{copy.promo.headline}</p>
          <p className="hi0-demo-promo__desc">{copy.promo.body}</p>

          <div className="hi0-demo-promo__actions">
            <a
              href={HI0_LANDING_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__cta"
            >
              <Download size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>{copy.promo.cta}</span>
              <ArrowUpRight size={13} strokeWidth={2.1} aria-hidden="true" />
            </a>

            <a
              href={HI0_GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__social"
              aria-label={copy.promo.githubLabel}
              title={copy.promo.githubLabel}
            >
              <GitHubIcon size={14.5} />
            </a>

            <a
              href={HI0_X_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hi0-demo-promo__social"
              aria-label={copy.promo.xLabel}
              title={copy.promo.xLabel}
            >
              <XSocialIcon size={13} />
            </a>
          </div>
        </div>
      </div>
    </aside>
  );
}
