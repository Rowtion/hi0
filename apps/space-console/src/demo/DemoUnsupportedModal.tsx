import { useEffect } from 'react';
import { AlertTriangle, ArrowUpRight, Download } from 'lucide-react';
import { useI18n } from '../i18n';
import { getDemoCopy, HI0_LANDING_PAGE_URL } from './demo-helpers';
import './demo-overlay.css';

export interface DemoUnsupportedModalProps {
  open: boolean;
  reason?: string | null;
  onClose: () => void;
}

export function DemoUnsupportedModal({ open, reason, onClose }: DemoUnsupportedModalProps) {
  const { locale } = useI18n();
  const copy = getDemoCopy(locale);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="hi0-demo-modal-backdrop"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="hi0-demo-unsupported-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="hi0-demo-modal-card">
        <div className="hi0-demo-modal-ico" aria-hidden="true">
          <AlertTriangle size={22} />
        </div>
        <h2 id="hi0-demo-unsupported-title" className="hi0-demo-modal-title">
          {copy.unsupported.title}
        </h2>
        <p className="hi0-demo-modal-body">{reason || copy.unsupported.defaultBody}</p>
        <div className="hi0-demo-modal-actions">
          <a
            href={HI0_LANDING_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hi0-demo-btn hi0-demo-btn--primary"
          >
            <Download size={14} aria-hidden="true" />
            <span>{copy.promo.cta}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="hi0-demo-btn hi0-demo-btn--ghost"
            onClick={onClose}
          >
            {copy.close}
          </button>
        </div>
      </div>
    </div>
  );
}
