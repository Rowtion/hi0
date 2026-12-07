import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/global.css';
import '@hi0/ui/styles.css';
import { DesignSystemShowcase } from './DesignSystemShowcase';

if (typeof document !== 'undefined' && typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)) {
  document.documentElement.dataset.os = 'windows';
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DesignSystemShowcase standalone />
  </StrictMode>,
);
