import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { motionTokens } from '../components/arc/lib/motion-tokens';
import { useI18n } from '../i18n';
import { ArcAlert, ArcBadge, ArcButton } from '../ui/arc';
import {
  getRiskDisplay,
  type ApprovalDecision,
  type ApprovalRequest,
} from './security-helpers';

export interface ApprovalBannerProps {
  pending: readonly ApprovalRequest[];
  handoffVisible?: boolean;
  onResolved: (id: string, decision: ApprovalDecision) => void;
}

export function ApprovalBanner({
  pending,
  handoffVisible = false,
  onResolved,
}: ApprovalBannerProps) {
  const { t } = useI18n();
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();

  const current = pending[0] ?? null;

  async function handleResolve(decision: ApprovalDecision) {
    if (!current || resolvingId === current.id) return;
    setResolvingId(current.id);
    setError(null);
    try {
      const res = await fetch('/api/agent/approvals/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: current.id, decision }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? t('security.approval.handleFailed'));
        return;
      }
      onResolved(current.id, decision);
    } catch {
      setError(t('security.approval.serviceUnavailable'));
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <AnimatePresence>
      {current ? (
        <motion.section
          key={current.id}
          className="hi0-approval-card arc-ui"
          data-handoff-offset={handoffVisible}
          data-tone={getRiskDisplay(current.risk).tone}
          role="alertdialog"
          aria-modal="false"
          aria-labelledby="hi0-approval-title"
          aria-describedby="hi0-approval-summary"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reduced
              ? { opacity: 0 }
              : { opacity: 0, y: -6, scale: 0.98, transition: { duration: motionTokens.duration.fast } }
          }
          transition={
            reduced
              ? { duration: motionTokens.duration.instant }
              : { default: motionTokens.spring.snappy, opacity: { duration: motionTokens.duration.fast } }
          }
        >
          {(() => {
            const risk = getRiskDisplay(current.risk);
            const busy = resolvingId === current.id;
            const badgeTone = risk.tone === 'danger' ? 'danger' : 'warning';
            return (
              <>
                <div className="hi0-approval-card__head">
                  <ArcBadge
                    size="sm"
                    tone={badgeTone}
                    icon={<ShieldAlert size={12} aria-hidden="true" />}
                  >
                    {risk.label}
                  </ArcBadge>
                  <span className="hi0-approval-tool">{current.tool}</span>
                  {pending.length > 1 ? (
                    <span
                      className="hi0-approval-count"
                      aria-label={t('security.approval.pendingCountAria', { count: pending.length })}
                    >
                      1 / {pending.length}
                    </span>
                  ) : null}
                </div>

                <h3 id="hi0-approval-title" className="hi0-approval-card__title">
                  {current.title}
                </h3>

                <p id="hi0-approval-summary" className="hi0-approval-card__summary">
                  {current.summary}
                </p>

                {current.target ? (
                  <code className="hi0-approval-card__target">{current.target}</code>
                ) : null}

                {error ? <ArcAlert tone="danger" title={error} /> : null}

                <div className="hi0-approval-card__actions">
                  <ArcButton
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleResolve('deny')}
                  >
                    {t('security.approval.deny')}
                  </ArcButton>
                  <ArcButton
                    size="sm"
                    variant={risk.tone === 'danger' ? 'danger' : 'primary'}
                    disabled={busy}
                    onClick={() => void handleResolve('approve')}
                  >
                    {busy ? t('security.approval.resolving') : t('security.approval.allowOnce')}
                  </ArcButton>
                </div>
              </>
            );
          })()}
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
