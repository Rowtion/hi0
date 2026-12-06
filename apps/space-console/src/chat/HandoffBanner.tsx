import type { ControlState } from '@hi0/protocol';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ExternalLink, Globe, Hand, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { motionTokens } from '../ui';
import { useI18n } from '../i18n';
import type { BuiltinClientId } from '../onboarding/ai-agents';
import { ArcBadge, ArcButton } from '../ui/arc';
import {
  isHandoffVisible,
  resolveHandoffTargetApp,
  type HandoffState,
} from './security-helpers';

export interface HandoffBannerProps {
  controlState: ControlState;
  handoff: HandoffState | null;
  takeoverReason?: string | null;
  externalClient?: { id: BuiltinClientId; name: string } | null;
  externalWaiting?: boolean;
  onFocusTarget?: (appId: string) => void;
  onResumed: (mode?: 'builtin_resumed' | 'external_ready' | 'external_resumed') => void;
}

export function HandoffBanner({
  controlState,
  handoff,
  takeoverReason,
  externalClient = null,
  externalWaiting = false,
  onFocusTarget,
  onResumed,
}: HandoffBannerProps) {
  const { t } = useI18n();
  const [resuming, setResuming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();

  const visible = isHandoffVisible(controlState, handoff);
  const isExternalHandoff = !handoff?.active && controlState === 'AWAITING_HUMAN';
  const reason =
    handoff?.reason?.trim() || takeoverReason?.trim() || t('security.handoff.defaultReason');
  const targetApp = resolveHandoffTargetApp(handoff, 'chromium');
  const targetMeta = handoff?.url?.trim() || handoff?.app?.trim() || null;

  async function handleResume() {
    if (resuming) return;
    setResuming(true);
    setError(null);
    try {
      const res = await fetch('/api/agent/handoff/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isExternalHandoff ? { mode: 'external_ready' } : {}),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        mode?: 'builtin_resumed' | 'external_ready' | 'external_resumed';
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('security.handoff.resumeFailed'));
        return;
      }
      if (data.mode === 'external_ready' && externalClient) {
        void fetch(`/api/mcp/clients/${encodeURIComponent(externalClient.id)}/open`, {
          method: 'POST',
        }).catch(() => null);
      }
      onResumed(data.mode);
    } catch {
      setError(t('security.approval.serviceUnavailable'));
    } finally {
      setResuming(false);
    }
  }

  const ctaLabel = resuming
    ? t('security.handoff.resuming')
    : isExternalHandoff && !externalWaiting
      ? externalClient
        ? t('security.handoff.doneOpenClient', { name: externalClient.name })
        : t('security.handoff.doneExternal')
      : t('security.handoff.doneResume');

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="hi0-handoff-pill"
          className="hi0-handoff-bar arc-ui"
          role="status"
          aria-live="polite"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, y: -8, scale: 0.97, transition: { duration: motionTokens.duration.fast } }
          }
          transition={
            reduced
              ? { duration: motionTokens.duration.instant }
              : { default: motionTokens.spring.snappy, opacity: { duration: motionTokens.duration.fast } }
          }
        >
          <ArcBadge size="sm" tone="warning" icon={<Hand size={12} aria-hidden="true" />}>
            {t('security.handoff.awaitingBadge')}
          </ArcBadge>

          <span className="hi0-handoff-bar__reason">{reason}</span>

          {targetMeta ? (
            <button
              type="button"
              className="hi0-handoff-bar__target"
              title={targetMeta}
              onClick={() => onFocusTarget?.(targetApp)}
            >
              <Globe size={12} aria-hidden="true" />
              <span>{targetMeta}</span>
            </button>
          ) : null}

          {error ? (
            <span className="hi0-handoff-bar__error" role="alert">
              {error}
            </span>
          ) : null}

          <ArcButton
            size="sm"
            variant="primary"
            className="hi0-handoff-bar__cta"
            disabled={resuming}
            onClick={() => void handleResume()}
          >
            {resuming ? <LoaderCircle size={12} className="hi0-spin" aria-hidden="true" /> : null}
            <span>{ctaLabel}</span>
            {!resuming && isExternalHandoff && !externalWaiting && externalClient ? (
              <ExternalLink size={11} aria-hidden="true" />
            ) : null}
          </ArcButton>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
