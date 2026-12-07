import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@hi0/tokens.css';
import '@hi0/ui/styles.css';
import './studio.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
