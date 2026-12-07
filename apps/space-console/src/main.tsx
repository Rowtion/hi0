import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/global.css';
import '@hi0/ui/styles.css';
import './console.css';
import './chat/chat.css';
import { App } from './App';
import { I18nProvider } from './i18n';
import { applyFirstPaintWallpaperHint } from './wallpapers';

const DesignSystemShowcase = lazy(() =>
  import('./design-system/DesignSystemShowcase').then((m) => ({
    default: m.DesignSystemShowcase,
  })),
);

if (typeof document !== 'undefined' && typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)) {
  document.documentElement.dataset.os = 'windows';
}

applyFirstPaintWallpaperHint();

const isDesignSystemView =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/design-system' ||
    new URLSearchParams(window.location.search).get('design-system') === '1');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      {isDesignSystemView ? (
        <Suspense fallback={null}>
          <DesignSystemShowcase />
        </Suspense>
      ) : (
        <App />
      )}
    </I18nProvider>
  </StrictMode>,
);
