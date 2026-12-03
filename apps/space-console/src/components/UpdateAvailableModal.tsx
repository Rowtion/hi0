import { ArrowUpCircle, Download, ExternalLink } from 'lucide-react';
import { useI18n } from '../i18n';
import '../demo/demo-overlay.css';

export interface Hi0UpdateInfo {
  ok: boolean;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  prerelease: boolean;
  releaseName: string | null;
  releaseUrl: string;
  downloadUrl: string;
  publishedAt: string | null;
  notes: string | null;
  checkedAt: number;
  error?: string;
}

export const UPDATE_DISMISSED_VERSION_KEY = 'hi0.update.dismissedVersion';

export async function openUpdateExternalUrl(url: string) {
  try {
    const res = await fetch('/api/system/open-external', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (res.ok) return;
  } catch {
    // Fallback to browser window
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export interface UpdateAvailableModalProps {
  open: boolean;
  info: Hi0UpdateInfo | null;
  onLater: () => void;
  onSkipVersion: (version: string) => void;
}

export function UpdateAvailableModal({
  open,
  info,
  onLater,
  onSkipVersion,
}: UpdateAvailableModalProps) {
  const { locale } = useI18n();
  if (!open || !info || !info.updateAvailable || !info.latestVersion) return null;

  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  const latestLabel = `v${info.latestVersion}`;
  const currentLabel = `v${info.currentVersion}`;

  return (
    <div
      className="hi0-demo-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hi0-update-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onLater();
      }}
    >
      <div className="hi0-demo-modal-card">
        <div
          className="hi0-demo-modal-ico"
          style={{ background: 'rgba(37, 99, 235, 0.14)', color: '#2563eb' }}
          aria-hidden="true"
        >
          <ArrowUpCircle size={22} />
        </div>
        <h2 id="hi0-update-modal-title" className="hi0-demo-modal-title">
          {isZh ? `发现新版本 Hi0 ${latestLabel}` : `Hi0 ${latestLabel} is Available`}
        </h2>
        <p className="hi0-demo-modal-body">
          {isZh
            ? `当前版本 ${currentLabel} → 最新版本 ${latestLabel}`
            : `Current ${currentLabel} → Latest ${latestLabel}`}
        </p>
        {info.notes ? (
          <div
            style={{
              width: '100%',
              maxHeight: 132,
              overflowY: 'auto',
              padding: '10px 12px',
              borderRadius: 12,
              background: 'var(--hi0-surface-subtle, rgba(15, 23, 42, 0.04))',
              border: '1px solid var(--hi0-border-subtle, rgba(15, 23, 42, 0.08))',
              fontSize: 12,
              lineHeight: 1.5,
              textAlign: 'left',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {info.notes}
          </div>
        ) : null}
        <div className="hi0-demo-modal-actions">
          <button
            type="button"
            className="hi0-demo-btn hi0-demo-btn--primary"
            onClick={() => {
              void openUpdateExternalUrl(info.downloadUrl || info.releaseUrl);
              onLater();
            }}
          >
            <Download size={14} aria-hidden="true" />
            <span>{isZh ? '下载更新' : 'Download Update'}</span>
          </button>
          <button
            type="button"
            className="hi0-demo-btn hi0-demo-btn--ghost"
            onClick={onLater}
          >
            {isZh ? '稍后提醒' : 'Later'}
          </button>
        </div>
        <div style={{ display: 'flex', gap: 14, marginTop: 2 }}>
          <button
            type="button"
            style={{
              border: 0,
              background: 'transparent',
              color: 'var(--hi0-text-muted, #64748b)',
              fontSize: 12,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
            onClick={() => void openUpdateExternalUrl(info.releaseUrl)}
          >
            <span>{isZh ? '查看更新日志' : 'Release Notes'}</span>
            <ExternalLink size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            style={{
              border: 0,
              background: 'transparent',
              color: 'var(--hi0-text-muted, #64748b)',
              fontSize: 12,
              cursor: 'pointer',
            }}
            onClick={() => onSkipVersion(info.latestVersion!)}
          >
            {isZh ? '跳过此版本' : 'Skip This Version'}
          </button>
        </div>
      </div>
    </div>
  );
}
