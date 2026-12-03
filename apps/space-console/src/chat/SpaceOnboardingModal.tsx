import { FolderOpen } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useI18n } from '../i18n';
import {
  ArcAlert,
  ArcButton,
  ArcDialog,
  ArcDialogContent,
  ArcInput,
} from '../ui/arc';
import { selectSpaceDir } from './space-types';

export interface SpaceOnboardingModalProps {
  open: boolean;
  defaultSpaceDir: string;
  onCompleted: (spaceDir: string) => void;
}

export function SpaceOnboardingModal({
  open,
  defaultSpaceDir,
  onCompleted,
}: SpaceOnboardingModalProps) {
  const { t } = useI18n();
  const [spaceDir, setSpaceDir] = useState(defaultSpaceDir);
  const [submitting, setSubmitting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && defaultSpaceDir) {
      setSpaceDir(defaultSpaceDir);
      setError(null);
    }
  }, [open, defaultSpaceDir]);

  const canPickFolder = typeof window.hi0Native?.pickFolder === 'function';

  async function handlePickFolder() {
    if (!window.hi0Native?.pickFolder) return;
    setPicking(true);
    setError(null);
    try {
      const picked = await window.hi0Native.pickFolder();
      if (picked) {
        setSpaceDir(picked);
      }
    } catch {
      setError(t('chat.spaceOnboarding.pickError'));
    } finally {
      setPicking(false);
    }
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    const target = spaceDir.trim();
    if (!target || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await selectSpaceDir(target);
      if (!result.ok || !result.spaceDir) {
        setError(result.error ?? t('chat.spaceOnboarding.initError'));
        return;
      }
      onCompleted(result.spaceDir);
    } catch {
      setError(t('chat.spaceOnboarding.connectError'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ArcDialog open={open}>
      <ArcDialogContent
        title={t('chat.spaceOnboarding.title')}
        closeLabel={t('common.close')}
        className="hi0-onboarding-dialog"
        onEscapeKeyDown={(ev) => ev.preventDefault()}
        onPointerDownOutside={(ev) => ev.preventDefault()}
      >
        <form className="hi0-appstore-form" onSubmit={(ev) => void handleSubmit(ev)}>
          <div className="hi0-onboarding-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <ArcInput
                label={t('chat.spaceOnboarding.pathLabel')}
                value={spaceDir}
                onChange={(ev) => setSpaceDir(ev.target.value)}
                autoFocus
              />
            </div>
            {canPickFolder ? (
              <ArcButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={picking || submitting}
                onClick={() => void handlePickFolder()}
              >
                <FolderOpen size={14} aria-hidden="true" />
                <span>
                  {picking
                    ? t('chat.spaceOnboarding.picking')
                    : t('chat.spaceOnboarding.chooseFolder')}
                </span>
              </ArcButton>
            ) : null}
          </div>

          {error ? <ArcAlert tone="danger" title={error} /> : null}

          <div className="hi0-onboarding-actions">
            <ArcButton
              type="submit"
              size="sm"
              variant="primary"
              disabled={submitting || !spaceDir.trim()}
            >
              {submitting
                ? t('chat.spaceOnboarding.initializing')
                : t('chat.spaceOnboarding.confirmEnter')}
            </ArcButton>
          </div>
        </form>
      </ArcDialogContent>
    </ArcDialog>
  );
}
