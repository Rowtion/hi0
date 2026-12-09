import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ArcBadge, ArcButton } from '../ui/arc';
import { useI18n, type LocaleId } from '../i18n';
import type { RuntimeGpuInfo, RuntimeResourcesInfo } from './SettingsModal';
import './settings-macos.css';

interface PreferencesResponse {
  ok?: boolean;
  preferences?: {
    language: LocaleId;
    resourceQuota: {
      cpuCores: number;
      memoryGb: number;
    };
  };
  limits?: {
    maxCpuCores: number;
    maxMemoryGb: number;
    hostCpuCores: number;
    hostMemoryGb: number;
  };
  restartRequired?: boolean;
}

export interface ResourcesSettingsSectionProps {
  active: boolean;
  demoMode?: boolean;
  resources?: RuntimeResourcesInfo | null;
  gpu?: RuntimeGpuInfo | null;
  resetting?: boolean;
  onResetVm?: () => void;
}

export function ResourcesSettingsSection({
  active,
  demoMode = false,
  resources = null,
  gpu = null,
  resetting = false,
  onResetVm,
}: ResourcesSettingsSectionProps) {
  const { t, locale } = useI18n();
  const [quotaCpu, setQuotaCpu] = useState(4);
  const [quotaMemGb, setQuotaMemGb] = useState(4);
  const [limits, setLimits] = useState({
    maxCpuCores: 8,
    maxMemoryGb: 16,
    hostCpuCores: 8,
    hostMemoryGb: 16,
  });
  const [restartRequired, setRestartRequired] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await fetch('/api/system/preferences');
      if (!res.ok) return;
      const data = (await res.json()) as PreferencesResponse;
      if (data.ok && data.preferences) {
        setQuotaCpu(data.preferences.resourceQuota.cpuCores);
        setQuotaMemGb(data.preferences.resourceQuota.memoryGb);
        setRestartRequired(Boolean(data.restartRequired));
      }
      if (data.limits) setLimits(data.limits);
    } catch {
      // Ignore while booting
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadPreferences();
  }, [active, loadPreferences]);

  const saveQuota = async (next: { cpuCores?: number; memoryGb?: number }) => {
    if (demoMode) return;
    setSavingPrefs(true);
    try {
      const res = await fetch('/api/system/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: locale,
          resourceQuota: {
            cpuCores: next.cpuCores ?? quotaCpu,
            memoryGb: next.memoryGb ?? quotaMemGb,
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as PreferencesResponse;
      if (data.ok && data.preferences) {
        setQuotaCpu(data.preferences.resourceQuota.cpuCores);
        setQuotaMemGb(data.preferences.resourceQuota.memoryGb);
        setRestartRequired(Boolean(data.restartRequired));
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const memUsedMb = resources ? Math.max(0, resources.memoryTotalMb - resources.memoryAvailableMb) : 0;
  const memRatio =
    resources && resources.memoryTotalMb > 0
      ? Math.min(100, Math.round((memUsedMb / resources.memoryTotalMb) * 100))
      : 0;
  const diskUsedGb = resources
    ? Math.max(0, Number((resources.diskTotalGb - resources.diskFreeGb).toFixed(1)))
    : 0;
  const diskRatio =
    resources && resources.diskTotalGb > 0
      ? Math.min(100, Math.round((diskUsedGb / resources.diskTotalGb) * 100))
      : 0;

  const cpuOptions = useMemo(() => {
    const opts = [2, 4, 6, 8, 12, 16].filter((n) => n <= limits.maxCpuCores);
    if (!opts.includes(quotaCpu) && quotaCpu <= limits.maxCpuCores) opts.push(quotaCpu);
    return opts.sort((a, b) => a - b);
  }, [limits.maxCpuCores, quotaCpu]);

  const memOptions = useMemo(() => {
    const opts = [2, 4, 8, 16, 24, 32].filter((n) => n <= limits.maxMemoryGb);
    if (!opts.includes(quotaMemGb) && quotaMemGb <= limits.maxMemoryGb) opts.push(quotaMemGb);
    return opts.sort((a, b) => a - b);
  }, [limits.maxMemoryGb, quotaMemGb]);

  const cpuIdx = Math.max(0, cpuOptions.indexOf(quotaCpu));
  const cpuPct = cpuOptions.length > 1 ? (cpuIdx / (cpuOptions.length - 1)) * 100 : 100;
  const memIdx = Math.max(0, memOptions.indexOf(quotaMemGb));
  const memPct = memOptions.length > 1 ? (memIdx / (memOptions.length - 1)) * 100 : 100;

  return (
    <div className="hi0-macset__stack">
      <div>
        <div className="hi0-macset__section-label">{t('settings.resources.liveSection')}</div>
        <div className="hi0-macset__group">
          <div className="hi0-macset__row">
            <span className="hi0-macset__row-title">{t('settings.resources.containerVcpu')}</span>
            <span className="hi0-macset__row-right hi0-macset__mono">
              {resources ? t('settings.resources.coresValue', { count: resources.cpuCores }) : '—'}
            </span>
          </div>

          <div
            className="hi0-macset__row"
            style={{ flexDirection: 'column', alignItems: 'stretch' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="hi0-macset__row-title">{t('settings.resources.memoryUsage')}</span>
              <span className="hi0-macset__row-right hi0-macset__mono">
                {resources
                  ? `${(memUsedMb / 1024).toFixed(2)} / ${(resources.memoryTotalMb / 1024).toFixed(2)} GB (${memRatio}%)`
                  : '—'}
              </span>
            </div>
            <div className="hi0-macset__meter">
              <div
                className="hi0-macset__meter-fill"
                data-warn={memRatio >= 82}
                style={{ width: `${memRatio}%` }}
              />
            </div>
          </div>

          <div
            className="hi0-macset__row"
            style={{ flexDirection: 'column', alignItems: 'stretch' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="hi0-macset__row-title">{t('settings.resources.workspaceDisk')}</span>
              <span className="hi0-macset__row-right hi0-macset__mono">
                {resources
                  ? t('settings.resources.diskFreeOfTotal', {
                      free: resources.diskFreeGb,
                      total: resources.diskTotalGb,
                    })
                  : '—'}
              </span>
            </div>
            <div className="hi0-macset__meter">
              <div
                className="hi0-macset__meter-fill"
                data-warn={diskRatio >= 88}
                style={{ width: `${diskRatio}%` }}
              />
            </div>
          </div>

          {gpu?.active ? (
            <div className="hi0-macset__row">
              <span className="hi0-macset__row-title">GPU</span>
              <span className="hi0-macset__row-right hi0-macset__mono">
                {`${gpu.adapter || 'DirectX 12 (WSL2)'}${gpu.cudaAvailable ? ' · CUDA' : ''}`}
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div>
        <div
          className="hi0-macset__section-label"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span>
            {t('settings.resources.quotaSection', {
              cores: limits.hostCpuCores,
              mem: limits.hostMemoryGb,
            })}
          </span>
          {demoMode ? (
            <ArcBadge size="sm" tone="neutral">
              {locale.startsWith('zh') ? '预览已锁定' : 'Locked in Preview'}
            </ArcBadge>
          ) : null}
        </div>

        <div className="hi0-macset__group">
          <div className="hi0-macset__row hi0-macset__row--col">
            <div className="hi0-macset__slider-head">
              <label className="hi0-macset__row-title" htmlFor="hi0-act-quota-cpu-slider">
                {t('settings.resources.cpuCores')}
              </label>
              <span className="hi0-macset__slider-badge hi0-macset__mono">
                {t('settings.resources.coreOption', { count: quotaCpu })}
              </span>
            </div>
            <div className="hi0-macset__discrete-slider">
              <input
                id="hi0-act-quota-cpu-slider"
                type="range"
                className="hi0-macset__range"
                min={0}
                max={Math.max(0, cpuOptions.length - 1)}
                step={1}
                disabled={demoMode || savingPrefs || cpuOptions.length <= 1}
                value={cpuIdx}
                style={{ '--hi0-range-pct': `${cpuPct}%` } as CSSProperties}
                onChange={(ev) => {
                  if (demoMode) return;
                  const nextVal = cpuOptions[Number(ev.currentTarget.value)];
                  if (nextVal !== undefined && !savingPrefs) {
                    void saveQuota({ cpuCores: nextVal });
                  }
                }}
              />
              <div className="hi0-macset__range-ticks">
                {cpuOptions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className="hi0-macset__range-tick"
                    data-active={c === quotaCpu}
                    disabled={demoMode || savingPrefs}
                    onClick={() => {
                      if (!demoMode && !savingPrefs && c !== quotaCpu) {
                        void saveQuota({ cpuCores: c });
                      }
                    }}
                  >
                    {t('settings.resources.coreOption', { count: c })}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="hi0-macset__row hi0-macset__row--col">
            <div className="hi0-macset__slider-head">
              <label className="hi0-macset__row-title" htmlFor="hi0-act-quota-mem-slider">
                {t('settings.resources.memoryLimit')}
              </label>
              <span className="hi0-macset__slider-badge hi0-macset__mono">{quotaMemGb} GB</span>
            </div>
            <div className="hi0-macset__discrete-slider">
              <input
                id="hi0-act-quota-mem-slider"
                type="range"
                className="hi0-macset__range"
                min={0}
                max={Math.max(0, memOptions.length - 1)}
                step={1}
                disabled={demoMode || savingPrefs || memOptions.length <= 1}
                value={memIdx}
                style={{ '--hi0-range-pct': `${memPct}%` } as CSSProperties}
                onChange={(ev) => {
                  if (demoMode) return;
                  const nextVal = memOptions[Number(ev.currentTarget.value)];
                  if (nextVal !== undefined && !savingPrefs) {
                    void saveQuota({ memoryGb: nextVal });
                  }
                }}
              />
              <div className="hi0-macset__range-ticks">
                {memOptions.map((gb) => (
                  <button
                    key={gb}
                    type="button"
                    className="hi0-macset__range-tick"
                    data-active={gb === quotaMemGb}
                    disabled={demoMode || savingPrefs}
                    onClick={() => {
                      if (!demoMode && !savingPrefs && gb !== quotaMemGb) {
                        void saveQuota({ memoryGb: gb });
                      }
                    }}
                  >
                    {gb}G
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {!demoMode && restartRequired && onResetVm ? (
        <div className="hi0-macset__notice">
          <span>{t('settings.resources.restartNotice')}</span>
          <ArcButton
            size="sm"
            variant="primary"
            loading={resetting}
            onClick={() => {
              setRestartRequired(false);
              onResetVm();
            }}
          >
            {t('settings.resources.applyRestart')}
          </ArcButton>
        </div>
      ) : null}
    </div>
  );
}
