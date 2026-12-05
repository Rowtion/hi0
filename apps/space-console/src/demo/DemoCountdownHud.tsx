import { AlertTriangle, ArrowUpRight, Clock, Download, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { getDemoCopy, HI0_LANDING_PAGE_URL } from './demo-helpers';
import './demo-overlay.css';

export interface DemoCountdownHudProps {
  expiresAt: number | null;
}

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DemoCountdownHud({ expiresAt }: DemoCountdownHudProps) {
  const { locale } = useI18n();
  const copy = getDemoCopy(locale);

  const fallbackExpiryRef = useRef<number>(Date.now() + 30 * 60_000);
  const effectiveExpiresAt =
    typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt > 0
      ? expiresAt
      : fallbackExpiryRef.current;

  const [now, setNow] = useState<number>(() => Date.now());
  const [pulseWarn, setPulseWarn] = useState(false);
  const [milestoneToast, setMilestoneToast] = useState<number | null>(null);
  const [fiveMinModalOpen, setFiveMinModalOpen] = useState(false);
  const [expiredModalOpen, setExpiredModalOpen] = useState(false);

  const fired20Ref = useRef(false);
  const fired10Ref = useRef(false);
  const fired5Ref = useRef(false);
  const fired0Ref = useRef(false);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const remainingMs = Math.max(0, effectiveExpiresAt - now);
  const remainingSec = Math.ceil(remainingMs / 1000);

  useEffect(() => {
    const trigger10MinHighlight = (minutesLeft: number) => {
      setPulseWarn(true);
      setMilestoneToast(minutesLeft);
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
      pulseTimerRef.current = window.setTimeout(() => {
        setPulseWarn(false);
        setMilestoneToast(null);
        pulseTimerRef.current = null;
      }, 9000);
    };

    if (remainingSec <= 0 && !fired0Ref.current) {
      fired0Ref.current = true;
      setFiveMinModalOpen(false);
      setExpiredModalOpen(true);
      return;
    }

    if (remainingSec <= 5 * 60 && remainingSec > 0 && !fired5Ref.current) {
      fired5Ref.current = true;
      fired10Ref.current = true;
      fired20Ref.current = true;
      setFiveMinModalOpen(true);
      setPulseWarn(true);
      return;
    }

    if (remainingSec <= 10 * 60 && remainingSec > 5 * 60 && !fired10Ref.current) {
      fired10Ref.current = true;
      fired20Ref.current = true;
      trigger10MinHighlight(10);
      return;
    }

    if (remainingSec <= 20 * 60 && remainingSec > 10 * 60 && !fired20Ref.current) {
      fired20Ref.current = true;
      trigger10MinHighlight(20);
    }
  }, [remainingSec]);

  const mmss = formatCountdown(remainingMs);
  const tone: 'normal' | 'warn' | 'urgent' =
    remainingSec <= 5 * 60 ? 'urgent' : pulseWarn || remainingSec <= 10 * 60 ? 'warn' : 'normal';

  return (
    <>
      <div className="hi0-demo-hud" role="timer" aria-label={copy.countdown.ariaLabel(mmss)}>
        <div
          className="hi0-demo-pill"
          data-tone={tone}
          data-pulse={pulseWarn ? 'true' : undefined}
        >
          <Clock size={13} strokeWidth={2.2} aria-hidden="true" />
          <span className="hi0-demo-pill__label">{copy.countdown.label}</span>
          <span className="hi0-demo-pill__time">{mmss}</span>
        </div>

        {milestoneToast !== null ? (
          <div className="hi0-demo-toast" role="status" aria-live="polite">
            <AlertTriangle size={14} strokeWidth={2.1} aria-hidden="true" />
            <div className="hi0-demo-toast__copy">
              <strong>{copy.countdown.warn10mTitle(milestoneToast)}</strong>
              <span>{copy.countdown.warn10mSub}</span>
            </div>
            <button
              type="button"
              className="hi0-demo-toast__close"
              aria-label={copy.close}
              onClick={() => {
                setMilestoneToast(null);
                setPulseWarn(false);
              }}
            >
              <X size={12} />
            </button>
          </div>
        ) : null}
      </div>

      {fiveMinModalOpen ? (
        <div
          className="hi0-demo-modal-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hi0-demo-5m-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFiveMinModalOpen(false);
          }}
        >
          <div className="hi0-demo-modal-card" data-tone="urgent">
            <div className="hi0-demo-modal-ico" aria-hidden="true">
              <AlertTriangle size={22} />
            </div>
            <h2 id="hi0-demo-5m-title" className="hi0-demo-modal-title">
              {copy.countdown.modal5mTitle}
            </h2>
            <p className="hi0-demo-modal-body">{copy.countdown.modal5mBody}</p>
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
                onClick={() => setFiveMinModalOpen(false)}
              >
                {copy.continueDemo}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {expiredModalOpen ? (
        <div
          className="hi0-demo-modal-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="hi0-demo-exp-title"
        >
          <div className="hi0-demo-modal-card" data-tone="urgent">
            <div className="hi0-demo-modal-ico" aria-hidden="true">
              <Clock size={22} />
            </div>
            <h2 id="hi0-demo-exp-title" className="hi0-demo-modal-title">
              {copy.countdown.modalExpiredTitle}
            </h2>
            <p className="hi0-demo-modal-body">{copy.countdown.modalExpiredBody}</p>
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
                onClick={() => {
                  window.location.href = '/start?fresh=1';
                }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                <span>{copy.restartDemo}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
