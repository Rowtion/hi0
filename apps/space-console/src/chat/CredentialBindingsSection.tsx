import { Check, Copy, KeyRound, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { ArcBadge, ArcButton } from '../ui/arc';

interface EgressViolationDto {
  id: string;
  timestamp: number;
  method: string;
  host: string;
  port: number;
  reason: string;
  detail: string;
}

interface CredentialBindingDto {
  id: string;
  envVar: string;
  sentinel: string;
  allowedHosts: string[];
  allowedMethods: string[];
  updatedAt: number;
}

export interface CredentialBindingsSectionProps {
  active: boolean;
  demoMode?: boolean;
  onQuickAllowDomain?: (host: string) => Promise<void> | void;
}

export function CredentialBindingsSection({
  active,
  demoMode = false,
  onQuickAllowDomain,
}: CredentialBindingsSectionProps) {
  const { t } = useI18n();
  const [violations, setViolations] = useState<EgressViolationDto[]>([]);
  const [bindings, setBindings] = useState<CredentialBindingDto[]>([]);
  const [envVar, setEnvVar] = useState('');
  const [hostsDraft, setHostsDraft] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [vRes, bRes] = await Promise.all([
        fetch('/api/system/egress/violations?limit=10'),
        fetch('/api/credentials/bindings'),
      ]);
      if (vRes.ok) {
        const vj = (await vRes.json()) as { ok?: boolean; violations?: EgressViolationDto[] };
        if (vj.ok && Array.isArray(vj.violations)) {
          setViolations(vj.violations);
        }
      }
      if (bRes.ok) {
        const bj = (await bRes.json()) as { ok?: boolean; bindings?: CredentialBindingDto[] };
        if (bj.ok && Array.isArray(bj.bindings)) {
          setBindings(bj.bindings);
        }
      }
    } catch {
      // Transient fetch error
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadData();
    const timer = window.setInterval(() => {
      void loadData();
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [active, loadData]);

  const handleClearViolations = async () => {
    if (demoMode) return;
    await fetch('/api/system/egress/violations', { method: 'DELETE' }).catch(() => null);
    setViolations([]);
  };

  const handleAddBinding = async () => {
    if (demoMode || saving) return;
    const cleanEnv = envVar.trim().toUpperCase();
    const hosts = hostsDraft
      .split(/[\s,;]+/)
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean);
    const val = secretValue.trim();
    if (!cleanEnv || hosts.length === 0 || !val) {
      setErrorMsg(t('settings.credentials.validationError'));
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/credentials/bindings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: cleanEnv.toLowerCase(),
          envVar: cleanEnv,
          realValue: val,
          allowedHosts: hosts,
        }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        setErrorMsg(json?.error || t('settings.credentials.saveFailed'));
        return;
      }
      setEnvVar('');
      setHostsDraft('');
      setSecretValue('');
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBinding = async (id: string) => {
    if (demoMode || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await fetch(`/api/credentials/bindings/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadData();
    } finally {
      setSaving(false);
    }
  };

  const handleCopySentinel = async (binding: CredentialBindingDto) => {
    try {
      await navigator.clipboard.writeText(binding.sentinel);
      setCopiedId(binding.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === binding.id ? null : cur));
      }, 1_500);
    } catch {
      // Ignore clipboard failure
    }
  };

  // Deduplicate blocked domains by host for clean 1-click allow UI
  const uniqueBlockedHosts = Array.from(
    new Map(violations.map((v) => [v.host, v])).values(),
  ).slice(0, 8);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {uniqueBlockedHosts.length > 0 ? (
        <div>
          <div
            className="hi0-macset__section-label"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldAlert size={13} aria-hidden="true" />
              <span>{t('settings.network.blockedDomains')}</span>
            </span>
            {!demoMode ? (
              <button
                type="button"
                className="hi0-macset__pill-btn"
                onClick={() => void handleClearViolations()}
              >
                {t('settings.network.clearViolations')}
              </button>
            ) : null}
          </div>
          <div className="hi0-macset__group">
            {uniqueBlockedHosts.map((v) => (
              <div key={v.id} className="hi0-macset__row" style={{ alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                  <span className="hi0-macset__row-title hi0-macset__mono">{v.host}</span>
                  <span className="hi0-macset__row-sub">{v.reason}</span>
                </div>
                {v.reason === 'domain_not_allowlisted' && onQuickAllowDomain && !demoMode ? (
                  <button
                    type="button"
                    className="hi0-macset__pill-btn"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    onClick={() => {
                      void Promise.resolve(onQuickAllowDomain(v.host)).then(() => loadData());
                    }}
                  >
                    <Plus size={12} aria-hidden="true" />
                    <span>{t('settings.network.addDomain')}</span>
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <div
          className="hi0-macset__section-label"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <KeyRound size={13} aria-hidden="true" />
            <span>{t('settings.credentials.section')}</span>
          </span>
          {bindings.length > 0 ? (
            <ArcBadge size="sm" tone="neutral">
              {bindings.length}
            </ArcBadge>
          ) : null}
        </div>

        <div className="hi0-macset__group">
          {bindings.map((b) => (
            <div key={b.id} className="hi0-macset__row" style={{ alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, flex: 1 }}>
                <span className="hi0-macset__row-title hi0-macset__mono">{b.envVar}</span>
                <span className="hi0-macset__row-sub hi0-macset__mono">
                  {b.allowedHosts.join(', ')}
                </span>
              </div>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                <button
                  type="button"
                  className="hi0-macset__pill-btn"
                  title={t('settings.credentials.copySentinel')}
                  aria-label={t('settings.credentials.copySentinel')}
                  onClick={() => void handleCopySentinel(b)}
                >
                  {copiedId === b.id ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                </button>
                {!demoMode ? (
                  <button
                    type="button"
                    className="hi0-macset__pill-btn"
                    disabled={saving}
                    title={t('settings.credentials.revoke')}
                    aria-label={t('settings.credentials.revoke')}
                    onClick={() => void handleDeleteBinding(b.id)}
                  >
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>
          ))}

          {!demoMode ? (
            <div className="hi0-macset__row hi0-macset__row--col" style={{ gap: 8 }}>
              <div style={{ display: 'flex', gap: 8, width: '100%', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="hi0-macset__inline-input hi0-macset__mono"
                  style={{ flex: '1 1 130px' }}
                  value={envVar}
                  disabled={saving}
                  placeholder={t('settings.credentials.envVarPlaceholder')}
                  aria-label={t('settings.credentials.envVarPlaceholder')}
                  onChange={(ev) => setEnvVar(ev.currentTarget.value)}
                />
                <input
                  type="text"
                  className="hi0-macset__inline-input hi0-macset__mono"
                  style={{ flex: '2 1 180px' }}
                  value={hostsDraft}
                  disabled={saving}
                  placeholder={t('settings.credentials.hostsPlaceholder')}
                  aria-label={t('settings.credentials.hostsPlaceholder')}
                  onChange={(ev) => setHostsDraft(ev.currentTarget.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, width: '100%' }}>
                <input
                  type="password"
                  className="hi0-macset__inline-input hi0-macset__mono"
                  style={{ flex: 1 }}
                  value={secretValue}
                  disabled={saving}
                  autoComplete="off"
                  placeholder={t('settings.credentials.secretPlaceholder')}
                  aria-label={t('settings.credentials.secretPlaceholder')}
                  onChange={(ev) => setSecretValue(ev.currentTarget.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter') {
                      ev.preventDefault();
                      void handleAddBinding();
                    }
                  }}
                />
                <ArcButton
                  size="sm"
                  variant="primary"
                  loading={saving}
                  disabled={!envVar.trim() || !hostsDraft.trim() || !secretValue.trim()}
                  onClick={() => void handleAddBinding()}
                >
                  {t('settings.credentials.add')}
                </ArcButton>
              </div>
            </div>
          ) : null}

          {errorMsg ? (
            <div className="hi0-macset__row">
              <span className="hi0-macset__row-sub" role="alert" style={{ color: 'var(--hi0-danger)' }}>
                {errorMsg}
              </span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
