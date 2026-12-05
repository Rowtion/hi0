import { useCallback, useEffect, useState } from 'react';
import { ArrowUpCircle, Download, ExternalLink, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';
import '../demo/demo-overlay.css';

export interface Hi0UpdateInfo {
  ok: boolean;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  canSelfUpdate?: boolean;
  prerelease: boolean;
  releaseName: string | null;
  releaseUrl: string;
  downloadUrl: string;
  sha256?: string | null;
  sizeBytes?: number | null;
  publishedAt: string | null;
  notes: string | null;
  checkedAt: number;
  error?: string;
}

export interface Hi0AppUpdateSnapshot {
  phase: 'idle' | 'downloading' | 'verifying' | 'ready_to_restart' | 'applying' | 'error';
  targetVersion: string | null;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  speedBps: number;
  stagedAppPath: string | null;
  error: string | null;
  updatedAt: number;
}

export function formatUpdateSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  const mbps = bps / (1024 * 1024);
  if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`;
  return `${Math.round(bps / 1024)} KB/s`;
}

export function useInAppUpdater(active: boolean) {
  const [updater, setUpdater] = useState<Hi0AppUpdateSnapshot | null>(null);
  const [canSelfUpdate, setCanSelfUpdate] = useState(false);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/system/update-status');
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        canSelfUpdate?: boolean;
        updater?: Hi0AppUpdateSnapshot;
      };
      if (data.ok) {
        if (typeof data.canSelfUpdate === 'boolean') setCanSelfUpdate(data.canSelfUpdate);
        if (data.updater) setUpdater(data.updater);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void refreshStatus();
  }, [active, refreshStatus]);

  useEffect(() => {
    if (!active || (updater?.phase !== 'downloading' && updater?.phase !== 'verifying')) {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 350);
    return () => window.clearInterval(timer);
  }, [active, updater?.phase, refreshStatus]);

  const startDownload = useCallback(async (info: Hi0UpdateInfo) => {
    try {
      const res = await fetch('/api/system/update-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version: info.latestVersion,
          url: info.downloadUrl,
          sha256: info.sha256 ?? null,
          sizeBytes: info.sizeBytes ?? null,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        updater?: Hi0AppUpdateSnapshot;
        error?: string;
      };
      if (res.ok && data.ok && data.updater) {
        setUpdater(data.updater);
        return true;
      }
      setUpdater({
        phase: 'error',
        targetVersion: info.latestVersion,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        speedBps: 0,
        stagedAppPath: null,
        error: data.error || 'Failed to start update download',
        updatedAt: Date.now(),
      });
      return false;
    } catch {
      setUpdater({
        phase: 'error',
        targetVersion: info.latestVersion,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        speedBps: 0,
        stagedAppPath: null,
        error: 'Network error while starting update download',
        updatedAt: Date.now(),
      });
      return false;
    }
  }, []);

  const applyAndRestart = useCallback(async () => {
    try {
      const res = await fetch('/api/system/update-apply', { method: 'POST' });
      const data = (await res.json()) as {
        ok?: boolean;
        updater?: Hi0AppUpdateSnapshot;
        error?: string;
      };
      if (res.ok && data.ok && data.updater) {
        setUpdater(data.updater);
        window.setTimeout(() => {
          window.hi0Native?.quitForUpdate?.();
        }, 120);
        return true;
      }
      setUpdater((prev) => ({
        phase: 'error',
        targetVersion: prev?.targetVersion ?? null,
        downloadedBytes: prev?.downloadedBytes ?? 0,
        totalBytes: prev?.totalBytes ?? 0,
        percent: prev?.percent ?? 0,
        speedBps: 0,
        stagedAppPath: null,
        error: data.error || 'Failed to apply update',
        updatedAt: Date.now(),
      }));
      return false;
    } catch {
      return false;
    }
  }, []);

  return { updater, canSelfUpdate, startDownload, applyAndRestart, refreshStatus };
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
  const { updater, canSelfUpdate: hubSelfUpdate, startDownload, applyAndRestart } = useInAppUpdater(open);
  if (!open || !info || !info.updateAvailable || !info.latestVersion) return null;

  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  const latestLabel = `v${info.latestVersion}`;
  const currentLabel = `v${info.currentVersion}`;
  const selfUpdateSupported = Boolean(info.canSelfUpdate || hubSelfUpdate);
  const phase = updater?.phase ?? 'idle';
  const isBusy = phase === 'downloading' || phase === 'verifying' || phase === 'applying';
  const isReady = phase === 'ready_to_restart';
  const speedText = updater ? formatUpdateSpeed(updater.speedBps) : '';

  return (
    <div
      className="hi0-demo-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hi0-update-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) onLater();
      }}
    >
      <div className="hi0-demo-modal-card">
        <div
          className="hi0-demo-modal-ico"
          style={{ background: 'var(--hi0-accent-soft, rgba(37, 99, 235, 0.14))', color: 'var(--hi0-accent, #2563eb)' }}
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

        {selfUpdateSupported && (phase === 'downloading' || phase === 'verifying') ? (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div
              style={{
                width: '100%',
                height: 5,
                borderRadius: 999,
                overflow: 'hidden',
                background: 'var(--hi0-sunken, rgba(15, 23, 42, 0.08))',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${Math.max(4, updater?.percent ?? 0)}%`,
                  borderRadius: 999,
                  background: 'var(--hi0-accent, #1868C4)',
                  transition: 'width 180ms ease',
                }}
              />
            </div>
            <div style={{ fontSize: 12, color: 'var(--hi0-ink-secondary, #4E5E70)' }}>
              {phase === 'downloading'
                ? isZh
                  ? `正在下载 ${updater?.percent ?? 0}%${speedText ? ` · ${speedText}` : ''}`
                  : `Downloading ${updater?.percent ?? 0}%${speedText ? ` · ${speedText}` : ''}`
                : isZh
                  ? '正在校验 Apple 官方签名与完整性…'
                  : 'Verifying Apple signature…'}
            </div>
          </div>
        ) : null}

        {selfUpdateSupported && phase === 'error' && updater?.error ? (
          <p style={{ margin: 0, fontSize: 12, color: 'var(--hi0-danger, #C93838)' }}>
            {updater.error}
          </p>
        ) : null}

        <div className="hi0-demo-modal-actions">
          {selfUpdateSupported ? (
            isReady ? (
              <button
                type="button"
                className="hi0-demo-btn hi0-demo-btn--primary"
                onClick={() => void applyAndRestart()}
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>{isZh ? '重启以完成更新' : 'Restart to Update'}</span>
              </button>
            ) : (
              <button
                type="button"
                className="hi0-demo-btn hi0-demo-btn--primary"
                disabled={isBusy}
                onClick={() => void startDownload(info)}
              >
                <Download size={14} aria-hidden="true" />
                <span>
                  {phase === 'downloading'
                    ? isZh
                      ? `下载中 ${updater?.percent ?? 0}%…`
                      : `Downloading ${updater?.percent ?? 0}%…`
                    : phase === 'verifying'
                      ? isZh
                        ? '校验签名中…'
                        : 'Verifying…'
                      : phase === 'applying'
                        ? isZh
                          ? '正在重启安装…'
                          : 'Restarting…'
                        : isZh
                          ? '立即更新'
                          : 'Update Now'}
                </span>
              </button>
            )
          ) : (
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
          )}
          <button
            type="button"
            className="hi0-demo-btn hi0-demo-btn--ghost"
            disabled={isBusy}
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
