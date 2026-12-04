import { useEffect, useState, type ReactNode } from 'react';
import {
  Activity,
  CheckCircle2,
  FolderKanban,
  GalleryHorizontalEnd,
  Lightbulb,
  ListTree,
  X,
} from 'lucide-react';
import { useI18n, type MessageKey } from '../i18n';
import { getTourCueProgress, type TourCueId } from './first-run-tour';

export interface FirstRunContextualTourProps {
  activeCue: TourCueId | null;
  onAcknowledgeCue: (cue: TourCueId) => void;
  onDismissAll: () => void;
  onOpenGuide: () => void;
}

interface CueMeta {
  titleKey: MessageKey;
  bodyKey: MessageKey;
  icon: ReactNode;
  autoAdvanceMs?: number;
  arrow: 'top' | 'bottom' | 'none';
}

const CUE_META: Record<TourCueId, CueMeta> = {
  island: {
    titleKey: 'tour.l2.island.title',
    bodyKey: 'tour.l2.island.body',
    icon: <Activity size={14} strokeWidth={2} aria-hidden="true" />,
    autoAdvanceMs: 7500,
    arrow: 'top',
  },
  stage: {
    titleKey: 'tour.l2.stage.title',
    bodyKey: 'tour.l2.stage.body',
    icon: <GalleryHorizontalEnd size={14} strokeWidth={2} aria-hidden="true" />,
    autoAdvanceMs: 7500,
    arrow: 'none',
  },
  stream: {
    titleKey: 'tour.l2.stream.title',
    bodyKey: 'tour.l2.stream.body',
    icon: <ListTree size={14} strokeWidth={2} aria-hidden="true" />,
    autoAdvanceMs: 7500,
    arrow: 'bottom',
  },
  outputs: {
    titleKey: 'tour.l2.outputs.title',
    bodyKey: 'tour.l2.outputs.body',
    icon: <FolderKanban size={14} strokeWidth={2} aria-hidden="true" />,
    arrow: 'bottom',
  },
  outro: {
    titleKey: 'tour.l2.outro.title',
    bodyKey: 'tour.l2.outro.body',
    icon: <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />,
    arrow: 'top',
  },
};

export function FirstRunContextualTour({
  activeCue,
  onAcknowledgeCue,
  onDismissAll,
  onOpenGuide,
}: FirstRunContextualTourProps) {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);
  const [outputsLeftPx, setOutputsLeftPx] = useState<number | null>(null);

  // Dynamically anchor the 'outputs' cue right above the Dock Outputs Stack button when present
  useEffect(() => {
    if (activeCue !== 'outputs') {
      setOutputsLeftPx(null);
      return;
    }
    const measure = () => {
      const el = document.querySelector<HTMLElement>('.hi0-outputs-stack');
      if (!el) {
        setOutputsLeftPx(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const center = rect.left + rect.width / 2;
        const clamped = Math.max(176, Math.min(window.innerWidth - 176, center));
        setOutputsLeftPx(Math.round(clamped));
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [activeCue]);

  // Semi-automatic progression during live Agent Stage so beginners can keep watching the canvas
  useEffect(() => {
    if (!activeCue || paused) return;
    const ms = CUE_META[activeCue].autoAdvanceMs;
    if (!ms) return;
    const timer = window.setTimeout(() => {
      onAcknowledgeCue(activeCue);
    }, ms);
    return () => window.clearTimeout(timer);
  }, [activeCue, paused, onAcknowledgeCue]);

  if (!activeCue) return null;

  const meta = CUE_META[activeCue];
  const progress = getTourCueProgress(activeCue);
  const isOutro = activeCue === 'outro';

  const anchorStyle: React.CSSProperties | undefined =
    activeCue === 'outputs' && outputsLeftPx !== null
      ? { left: `${outputsLeftPx}px`, right: 'auto', transform: 'translateX(-50%)' }
      : undefined;

  return (
    <aside
      key={activeCue}
      className="hi0-tour-cue"
      data-cue={activeCue}
      data-arrow={meta.arrow}
      data-paused={paused}
      style={anchorStyle}
      role="status"
      aria-live="polite"
      aria-label={t(meta.titleKey)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="hi0-tour-cue__head">
        <span className="hi0-tour-cue__badge" aria-hidden="true">
          {meta.icon}
        </span>
        <strong className="hi0-tour-cue__title">{t(meta.titleKey)}</strong>
        {progress ? (
          <span className="hi0-tour-cue__step">
            {progress.current}/{progress.total}
          </span>
        ) : null}
        <button
          type="button"
          className="hi0-tour-cue__close"
          aria-label={t('tour.l2.skipAria')}
          title={t('tour.l2.skipAria')}
          onClick={onDismissAll}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      <p className="hi0-tour-cue__body">{t(meta.bodyKey)}</p>

      <div className="hi0-tour-cue__foot">
        {isOutro ? (
          <>
            <button
              type="button"
              className="hi0-tour-cue__btn hi0-tour-cue__btn--ghost"
              onClick={() => onAcknowledgeCue('outro')}
            >
              {t('tour.l2.gotIt')}
            </button>
            <button
              type="button"
              className="hi0-tour-cue__btn hi0-tour-cue__btn--primary"
              onClick={() => {
                onAcknowledgeCue('outro');
                onOpenGuide();
              }}
            >
              <Lightbulb size={12} aria-hidden="true" />
              <span>{t('tour.l2.openTips')}</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="hi0-tour-cue__btn hi0-tour-cue__btn--ghost"
              onClick={onDismissAll}
            >
              {t('tour.l2.skip')}
            </button>
            <button
              type="button"
              className="hi0-tour-cue__btn hi0-tour-cue__btn--primary"
              onClick={() => onAcknowledgeCue(activeCue)}
            >
              {activeCue === 'outputs' ? t('tour.l2.gotIt') : t('tour.l2.next')}
            </button>
          </>
        )}
      </div>

      {meta.autoAdvanceMs ? (
        <span
          className="hi0-tour-cue__timer"
          style={{ animationDuration: `${meta.autoAdvanceMs}ms` }}
          aria-hidden="true"
        />
      ) : null}
    </aside>
  );
}
