import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { FolderGit2 } from 'lucide-react';
import { useState } from 'react';
import { motionTokens } from '../components/arc/lib/motion-tokens';
import { useI18n } from '../i18n';
import { ArcAlert, ArcBadge, ArcButton } from '../ui/arc';
import {
  resolveFolderLinkRequest,
  type PendingHostFolderLinkRequest,
} from './space-types';

export interface HostFolderApprovalBannerProps {
  pending: readonly PendingHostFolderLinkRequest[];
  offsetBelowApproval?: boolean;
  onResolved: (id: string, decision: 'allow' | 'deny') => void;
}

export function HostFolderApprovalBanner({
  pending,
  offsetBelowApproval = false,
  onResolved,
}: HostFolderApprovalBannerProps) {
  const { t } = useI18n();
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reduced = useReducedMotion();

  const current = pending[0] ?? null;

  async function handleDecision(decision: 'allow' | 'deny') {
    if (!current || resolvingId === current.id) return;
    setResolvingId(current.id);
    setError(null);
    const res = await resolveFolderLinkRequest(current.id, decision);
    setResolvingId(null);
    if (!res.ok) {
      setError(res.error ?? t('security.approval.handleFailed'));
      return;
    }
    onResolved(current.id, decision);
  }

  return (
    <AnimatePresence>
      {current ? (
        <motion.section
          key={current.id}
          className="hi0-approval-card arc-ui"
          data-handoff-offset={offsetBelowApproval}
          data-tone="warning"
          role="alertdialog"
          aria-modal="false"
          aria-labelledby="hi0-folder-approval-title"
          aria-describedby="hi0-folder-approval-summary"
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={
            reduced
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  y: -6,
                  scale: 0.98,
                  transition: { duration: motionTokens.duration.fast },
                }
          }
          transition={
            reduced
              ? { duration: motionTokens.duration.instant }
              : {
                  default: motionTokens.spring.snappy,
                  opacity: { duration: motionTokens.duration.fast },
                }
          }
        >
          <div className="hi0-approval-card__head">
            <ArcBadge
              size="sm"
              tone="warning"
              icon={<FolderGit2 size={12} aria-hidden="true" />}
            >
              {t('security.folderApproval.badge')}
            </ArcBadge>
            <span className="hi0-approval-tool">{current.client}</span>
            {pending.length > 1 ? (
              <span
                className="hi0-approval-count"
                aria-label={t('security.approval.pendingCountAria', { count: pending.length })}
              >
                1 / {pending.length}
              </span>
            ) : null}
          </div>

          <h3 id="hi0-folder-approval-title" className="hi0-approval-card__title">
            {t('security.folderApproval.title', { name: current.name })}
          </h3>

          <p id="hi0-folder-approval-summary" className="hi0-approval-card__summary">
            {current.reason
              ? t('security.folderApproval.summaryWithReason', { reason: current.reason })
              : t('security.folderApproval.summaryDefault')}
          </p>

          <code className="hi0-approval-card__target">{current.hostPath}</code>

          {error ? <ArcAlert tone="danger" title={error} /> : null}

          <div className="hi0-approval-card__actions">
            <ArcButton
              size="sm"
              variant="secondary"
              disabled={resolvingId === current.id}
              onClick={() => void handleDecision('deny')}
            >
              {t('security.approval.deny')}
            </ArcButton>
            <ArcButton
              size="sm"
              variant="primary"
              disabled={resolvingId === current.id}
              onClick={() => void handleDecision('allow')}
            >
              {resolvingId === current.id
                ? t('security.folderApproval.linking')
                : t('security.folderApproval.allow')}
            </ArcButton>
          </div>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
