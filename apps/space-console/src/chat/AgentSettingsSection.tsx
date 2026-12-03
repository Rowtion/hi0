import { ExternalLink, LoaderCircle, PlugZap } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import {
  ArcAlert,
  ArcBadge,
  ArcButton,
  ArcInput,
  ArcPasswordField,
  ArcSegmentedControl,
  ArcSelect,
} from '../ui/arc';
import { AgentAvatar } from './AgentAvatar';
import type { ApprovalPolicyMode } from './security-helpers';

export interface ProviderPublicState {
  id: string;
  label: string;
  authMode: 'api_key' | 'oauth_pkce' | 'oauth_device' | 'optional_key';
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  editableBaseUrl: boolean;
  baseUrl: string;
  model: string;
  configured: boolean;
  source: 'stored' | 'env' | 'oauth' | 'local' | 'none';
  keyPreview: string | null;
  accountId: string | null;
}

export interface AgentPublicConfigPayload {
  name: string;
  activeProvider: string;
  model: string;
  baseUrl: string;
  persona: string;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  providers: ProviderPublicState[];
}

type OAuthFlowState =
  | {
      flowId: string;
      providerId: 'codex' | 'grok';
      mode: 'pkce';
      url: string;
      callbackUrl: string;
    }
  | {
      flowId: string;
      providerId: 'grok';
      mode: 'device';
      verificationUrl: string;
      userCode: string;
    };

export interface AgentSettingsSectionProps {
  settingsOpen: boolean;
  onChanged: () => void;
}

function detectImageMime(file: File): string {
  const lowerName = file.name.toLowerCase();
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  if (lowerName.endsWith('.heic') || lowerName.endsWith('.heif')) return 'image/heic';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

let cachedPolicyMode: ApprovalPolicyMode | null = null;

export function AgentSettingsSection({
  settingsOpen,
  onChanged,
}: AgentSettingsSectionProps) {
  const { t } = useI18n();
  const [name, setName] = useState('Hi0');
  const [providers, setProviders] = useState<ProviderPublicState[]>([]);
  const [selectedProvider, setSelectedProvider] = useState('openrouter');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});
  const [policyMode, setPolicyMode] = useState<ApprovalPolicyMode | null>(cachedPolicyMode);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState<string | null>(null);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeState, setProbeState] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [oauthFlow, setOauthFlow] = useState<OAuthFlowState | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement>(null);

  const hydrateFromServer = useCallback(async () => {
    try {
      const [res, approvalsRes] = await Promise.all([
        fetch('/api/agent/state').catch(() => null),
        fetch('/api/agent/approvals').catch(() => null),
      ]);
      if (approvalsRes?.ok) {
        const data = (await approvalsRes.json().catch(() => null)) as {
          ok?: boolean;
          policyMode?: ApprovalPolicyMode;
        } | null;
        if (
          data?.ok &&
          (data.policyMode === 'full-access' ||
            data.policyMode === 'strict' ||
            data.policyMode === 'permissive')
        ) {
          cachedPolicyMode = data.policyMode;
          setPolicyMode(data.policyMode);
        } else if (!cachedPolicyMode) {
          cachedPolicyMode = 'strict';
          setPolicyMode('strict');
        }
      } else if (!cachedPolicyMode) {
        cachedPolicyMode = 'strict';
        setPolicyMode('strict');
      }
      if (!res?.ok) return;
      const body = (await res.json()) as {
        ok: boolean;
        config?: AgentPublicConfigPayload;
        status?: { avatarUrl?: string | null };
      };
      if (!body.ok) return;
      if (body.status) {
        setAvatarUrl(body.status.avatarUrl ?? null);
      }
      if (body.config) {
        setName(body.config.name);
        const list = Array.isArray(body.config.providers) ? body.config.providers : [];
        setProviders(list);
        const activeId = body.config.activeProvider || list[0]?.id || 'openrouter';
        setSelectedProvider(activeId);
        const activeEntry = list.find((p) => p.id === activeId);
        setModel(activeEntry?.model ?? body.config.model ?? '');
        setBaseUrl(activeEntry?.baseUrl ?? body.config.baseUrl ?? '');
        setApiKey('');
      }
    } catch {
      // Hub booting
    }
  }, []);

  useEffect(() => {
    if (settingsOpen) {
      setProbeState(null);
      setOauthError(null);
      setPolicyError(null);
      void hydrateFromServer();
    }
  }, [settingsOpen, hydrateFromServer]);

  async function handlePolicyChange(mode: ApprovalPolicyMode) {
    if (savingPolicy || mode === policyMode) return;
    const prev = policyMode;
    setPolicyMode(mode);
    cachedPolicyMode = mode;
    setSavingPolicy(true);
    setPolicyError(null);
    try {
      const res = await fetch('/api/agent/approvals/policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        if (prev) {
          setPolicyMode(prev);
          cachedPolicyMode = prev;
        }
        setPolicyError(data.error ?? t('settings.security.policySwitchError'));
        return;
      }
      onChanged();
    } catch {
      if (prev) {
        setPolicyMode(prev);
        cachedPolicyMode = prev;
      }
      setPolicyError(t('settings.mcp.cannotReachService'));
    } finally {
      setSavingPolicy(false);
    }
  }

  const activePreset = useMemo(
    () => providers.find((p) => p.id === selectedProvider) ?? providers[0] ?? null,
    [providers, selectedProvider],
  );

  function selectProvider(providerId: string) {
    setSelectedProvider(providerId);
    const target = providers.find((p) => p.id === providerId);
    if (target) {
      setModel(target.model || target.defaultModel);
      setBaseUrl(target.baseUrl || target.defaultBaseUrl);
    }
    setApiKey('');
    setProbeState(null);
    setOauthError(null);
    setOauthFlow(null);
  }

  function applyPublicConfig(config: AgentPublicConfigPayload, avatar?: string | null) {
    setName(config.name);
    setProviders(config.providers ?? []);
    const target = (config.providers ?? []).find((p) => p.id === config.activeProvider);
    setSelectedProvider(config.activeProvider);
    setModel(target?.model ?? config.model);
    setBaseUrl(target?.baseUrl ?? config.baseUrl);
    setApiKey('');
    if (avatar !== undefined) setAvatarUrl(avatar);
    onChanged();
  }

  async function handleAvatarFile(file: File | undefined) {
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const res = await fetch('/api/agent/avatar', {
        method: 'POST',
        headers: { 'Content-Type': detectImageMime(file) },
        body: file,
      });
      if (!res.ok) return;
      const body = (await res.json()) as { ok: boolean; url?: string };
      if (body.ok && body.url) {
        setAvatarUrl(body.url);
        onChanged();
      }
    } finally {
      setUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  }

  async function handleRemoveAvatar() {
    await fetch('/api/agent/avatar', { method: 'DELETE' });
    setAvatarUrl(null);
    onChanged();
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch('/api/agent/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          activeProvider: selectedProvider,
          providerId: selectedProvider,
          model,
          ...(activePreset?.editableBaseUrl ? { baseUrl } : {}),
          ...(apiKey.trim() ? { apiKey } : {}),
        }),
      });
      if (!res.ok) return;
      const body = (await res.json()) as {
        ok: boolean;
        config?: AgentPublicConfigPayload;
      };
      if (body.ok && body.config) {
        applyPublicConfig(body.config);
        setProbeState({ ok: true, message: t('settings.agent.savedNotice') });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleClearStoredKey() {
    const res = await fetch('/api/agent/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: selectedProvider,
        clearApiKey: true,
      }),
    });
    if (!res.ok) return;
    const body = (await res.json()) as { ok: boolean; config?: AgentPublicConfigPayload };
    if (body.ok && body.config) {
      applyPublicConfig(body.config);
      setProbeState(null);
    }
  }

  async function handleProbe() {
    setProbing(true);
    setProbeState(null);
    try {
      const res = await fetch('/api/agent/providers/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: selectedProvider,
          ...(apiKey.trim() ? { apiKey } : {}),
          ...(baseUrl.trim() ? { baseUrl } : {}),
          ...(model.trim() ? { model } : {}),
        }),
      });
      const body = (await res.json()) as {
        ok: boolean;
        models?: string[];
        latencyMs?: number;
        error?: string;
      };
      if (body.ok) {
        const models = Array.isArray(body.models) ? body.models : [];
        if (models.length > 0) {
          setDiscoveredModels((prev) => ({ ...prev, [selectedProvider]: models }));
          if (!model.trim()) {
            setModel(models[0]);
          }
        }
        setProbeState({
          ok: true,
          message: t('settings.agent.probeConnected', {
            models:
              models.length > 0
                ? t('settings.agent.probeModelsSuffix', { count: models.length })
                : '',
            latency: typeof body.latencyMs === 'number' ? ` · ${body.latencyMs}ms` : '',
          }),
        });
      } else {
        setProbeState({
          ok: false,
          message: body.error ?? t('settings.agent.probeFailed'),
        });
      }
    } catch {
      setProbeState({ ok: false, message: t('settings.agent.probeUnreachable') });
    } finally {
      setProbing(false);
    }
  }

  async function handleOAuthStart() {
    if (selectedProvider !== 'codex' && selectedProvider !== 'grok') return;
    setOauthBusy(true);
    setOauthError(null);
    try {
      const res = await fetch('/api/agent/oauth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: selectedProvider }),
      });
      const data = (await res.json()) as
        | {
            ok: true;
            flowId: string;
            providerId: 'codex' | 'grok';
            mode: 'pkce';
            url: string;
          }
        | {
            ok: true;
            flowId: string;
            providerId: 'grok';
            mode: 'device';
            verificationUrl: string;
            userCode: string;
          }
        | { ok: false; error?: string };

      if (!data.ok) {
        setOauthError(data.error ?? t('settings.agent.oauthStartError'));
        return;
      }

      if (data.mode === 'pkce') {
        setOauthFlow({
          flowId: data.flowId,
          providerId: data.providerId,
          mode: 'pkce',
          url: data.url,
          callbackUrl: '',
        });
        await fetch('/api/system/open-external', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: data.url }),
        }).catch(() => null);
      } else {
        setOauthFlow({
          flowId: data.flowId,
          providerId: 'grok',
          mode: 'device',
          verificationUrl: data.verificationUrl,
          userCode: data.userCode,
        });
        await fetch('/api/system/open-external', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: data.verificationUrl }),
        }).catch(() => null);
      }
    } catch {
      setOauthError(t('settings.agent.oauthStartUnavailable'));
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleOAuthFinish() {
    if (!oauthFlow || oauthFlow.mode !== 'pkce') return;
    setOauthBusy(true);
    setOauthError(null);
    try {
      const res = await fetch('/api/agent/oauth/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: oauthFlow.flowId,
          callbackUrl: oauthFlow.callbackUrl,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        config?: AgentPublicConfigPayload;
      };
      if (!data.ok) {
        setOauthError(data.error ?? t('settings.agent.oauthFinishError'));
        return;
      }
      setOauthFlow(null);
      if (data.config) applyPublicConfig(data.config);
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleOAuthPoll() {
    if (!oauthFlow || oauthFlow.mode !== 'device') return;
    setOauthBusy(true);
    setOauthError(null);
    try {
      const res = await fetch('/api/agent/oauth/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId: oauthFlow.flowId }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        status?: 'pending' | 'authorized';
        error?: string;
        config?: AgentPublicConfigPayload;
      };
      if (!data.ok) {
        setOauthError(data.error ?? t('settings.agent.oauthPollError'));
        return;
      }
      if (data.status === 'authorized') {
        setOauthFlow(null);
        if (data.config) applyPublicConfig(data.config);
      } else {
        setOauthError(t('settings.agent.oauthPending'));
      }
    } finally {
      setOauthBusy(false);
    }
  }

  async function handleOAuthDisconnect() {
    if (selectedProvider !== 'codex' && selectedProvider !== 'grok') return;
    const res = await fetch('/api/agent/oauth/disconnect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ providerId: selectedProvider }),
    });
    const data = (await res.json()) as {
      ok: boolean;
      config?: AgentPublicConfigPayload;
    };
    if (data.ok && data.config) {
      applyPublicConfig(data.config);
    }
  }

  async function handleClearHistory() {
    await fetch('/api/agent/messages', { method: 'DELETE' });
    onChanged();
    setProbeState({ ok: true, message: t('settings.agent.historyCleared') });
  }

  const modelOptions = useMemo(() => {
    const merged = new Set<string>([
      ...(discoveredModels[selectedProvider] ?? []),
      ...(activePreset?.suggestedModels ?? []),
    ]);
    return Array.from(merged);
  }, [discoveredModels, selectedProvider, activePreset]);

  const providerSelectOptions = useMemo(
    () =>
      providers.map((p) => ({
        value: p.id,
        label: p.configured ? t('settings.agent.providerConnected', { label: p.label }) : p.label,
      })),
    [providers, t],
  );

  const isOAuth =
    activePreset?.authMode === 'oauth_pkce' || activePreset?.authMode === 'oauth_device';

  const keyPlaceholder =
    activePreset?.source === 'stored'
      ? activePreset.keyPreview ?? t('settings.agent.keySavedPlaceholder')
      : activePreset?.source === 'env'
        ? t('settings.agent.keyEnvPlaceholder')
        : activePreset?.authMode === 'optional_key'
          ? t('settings.agent.keyOptionalPlaceholder')
          : t('settings.agent.keyInputPlaceholder');

  return (
    <div className="hi0-pref-stack">
      <div className="hi0-pref-card">
        <div className="hi0-pref-card__head">
          <h3 className="hi0-pref-card__title">{t('settings.agent.identityCardTitle')}</h3>
        </div>

        <div className="hi0-settings-avatar-row">
          <div className="hi0-settings-avatar-preview">
            <AgentAvatar src={avatarUrl} />
          </div>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(ev) => void handleAvatarFile(ev.target.files?.[0])}
          />
          <div className="hi0-settings__actions">
            <ArcButton
              size="sm"
              variant="secondary"
              disabled={uploadingAvatar}
              onClick={() => avatarInputRef.current?.click()}
            >
              {uploadingAvatar ? t('settings.agent.uploading') : t('settings.agent.changeAvatar')}
            </ArcButton>
            {avatarUrl ? (
              <ArcButton
                size="sm"
                variant="ghost"
                onClick={() => void handleRemoveAvatar()}
              >
                {t('settings.agent.removeAvatar')}
              </ArcButton>
            ) : null}
          </div>
        </div>

        <ArcInput
          label={t('settings.agent.nameLabel')}
          value={name}
          onChange={(ev) => setName(ev.target.value)}
        />
      </div>

      <div className="hi0-pref-card">
        <div className="hi0-pref-card__head">
          <h3 className="hi0-pref-card__title">{t('settings.agent.modelCardTitle')}</h3>
          {activePreset?.configured ? (
            <ArcBadge size="sm" tone="success">
              {t('settings.agent.configured')}
            </ArcBadge>
          ) : (
            <ArcBadge size="sm" tone="neutral">
              {t('settings.agent.notConnected')}
            </ArcBadge>
          )}
        </div>

        {providerSelectOptions.length > 0 ? (
          <ArcSelect
            label={t('settings.agent.providerLabel')}
            value={selectedProvider}
            options={providerSelectOptions}
            onValueChange={selectProvider}
          />
        ) : null}

        {isOAuth ? (
          <div className="hi0-settings-field">
            <span className="hi0-pref-field-label">{t('settings.agent.oauthSectionLabel')}</span>
            {activePreset?.configured ? (
              <div className="hi0-byok-oauth-box">
                <ArcBadge size="sm" tone="success">
                  {t('settings.agent.connectedBadge', {
                    account: activePreset.accountId ? ` · ${activePreset.accountId}` : '',
                  })}
                </ArcBadge>
                <ArcButton
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleOAuthDisconnect()}
                >
                  {t('settings.agent.signOut')}
                </ArcButton>
              </div>
            ) : (
              <div className="hi0-byok-oauth-stack">
                <div className="hi0-settings__actions">
                  <ArcButton
                    size="sm"
                    variant="secondary"
                    disabled={oauthBusy}
                    onClick={() => void handleOAuthStart()}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>
                      {oauthBusy
                        ? t('settings.agent.preparing')
                        : t('settings.agent.signInWith', { provider: activePreset?.label ?? '' })}
                    </span>
                  </ArcButton>
                </div>

                {oauthFlow?.mode === 'pkce' ? (
                  <div className="hi0-byok-oauth-stack">
                    <ArcInput
                      label={t('settings.agent.callbackUrlLabel')}
                      placeholder={t('settings.agent.callbackUrlPlaceholder')}
                      value={oauthFlow.callbackUrl}
                      onChange={(ev) =>
                        setOauthFlow({ ...oauthFlow, callbackUrl: ev.target.value })
                      }
                    />
                    <div className="hi0-settings__actions">
                      <ArcButton
                        size="sm"
                        variant="primary"
                        disabled={oauthBusy || !oauthFlow.callbackUrl.trim()}
                        onClick={() => void handleOAuthFinish()}
                      >
                        {t('settings.agent.finishSignIn')}
                      </ArcButton>
                    </div>
                  </div>
                ) : null}

                {oauthFlow?.mode === 'device' ? (
                  <div className="hi0-byok-oauth-stack">
                    <div className="hi0-byok-oauth-box">
                      <span>{t('settings.agent.verificationCode')}</span>
                      <code>{oauthFlow.userCode}</code>
                    </div>
                    <div className="hi0-settings__actions">
                      <ArcButton
                        size="sm"
                        variant="primary"
                        disabled={oauthBusy}
                        onClick={() => void handleOAuthPoll()}
                      >
                        {t('settings.agent.checkAuthStatus')}
                      </ArcButton>
                    </div>
                  </div>
                ) : null}

                {oauthError ? <ArcAlert tone="danger" title={oauthError} /> : null}
              </div>
            )}
          </div>
        ) : (
          <div className="hi0-byok-key-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <ArcPasswordField
                label="API Key"
                placeholder={keyPlaceholder}
                value={apiKey}
                messages={{
                  showPassword: t('settings.agent.showKey'),
                  hidePassword: t('settings.agent.hideKey'),
                }}
                onChange={(ev) => setApiKey(ev.target.value)}
              />
            </div>
            {activePreset?.source === 'stored' ? (
              <ArcButton
                size="sm"
                variant="secondary"
                onClick={() => void handleClearStoredKey()}
              >
                {t('settings.agent.clearKey')}
              </ArcButton>
            ) : null}
          </div>
        )}

        {activePreset?.editableBaseUrl ? (
          <ArcInput
            label={t('settings.agent.baseUrlLabel')}
            placeholder={activePreset.defaultBaseUrl || 'https://api.example.com/v1'}
            value={baseUrl}
            onChange={(ev) => setBaseUrl(ev.target.value)}
          />
        ) : null}

        <div className="hi0-settings-field">
          <ArcInput
            label={t('settings.agent.modelIdLabel')}
            list="hi0-byok-model-list"
            value={model}
            onChange={(ev) => setModel(ev.target.value)}
          />
          <datalist id="hi0-byok-model-list">
            {modelOptions.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          {modelOptions.length > 0 ? (
            <div className="hi0-byok-model-chips">
              {modelOptions.slice(0, 6).map((item) => (
                <button
                  key={item}
                  type="button"
                  className="hi0-byok-chip"
                  data-selected={model === item}
                  onClick={() => setModel(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {probeState ? (
          <ArcAlert
            tone={probeState.ok ? 'success' : 'danger'}
            title={probeState.message}
          />
        ) : null}

        <div className="hi0-settings__actions">
          <ArcButton
            size="sm"
            variant="primary"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? t('common.saving') : t('settings.agent.saveAndEnable')}
          </ArcButton>
          <ArcButton
            size="sm"
            variant="secondary"
            disabled={probing}
            onClick={() => void handleProbe()}
          >
            {probing ? (
              <LoaderCircle size={14} className="hi0-spin" aria-hidden="true" />
            ) : (
              <PlugZap size={14} aria-hidden="true" />
            )}
            <span>
              {probing ? t('settings.agent.probing') : t('settings.agent.testConnection')}
            </span>
          </ArcButton>
          <ArcButton
            size="sm"
            variant="ghost"
            onClick={() => void handleClearHistory()}
          >
            {t('settings.agent.clearHistory')}
          </ArcButton>
        </div>
      </div>

      <div className="hi0-pref-card">
        <div className="hi0-pref-card__head">
          <h3 className="hi0-pref-card__title">{t('settings.security.approvalMode')}</h3>
          {policyMode ? (
            <ArcSegmentedControl
              label={t('settings.security.approvalMode')}
              value={policyMode}
              onValueChange={(next) => {
                if (!savingPolicy) void handlePolicyChange(next as ApprovalPolicyMode);
              }}
              options={[
                { value: 'full-access', label: t('settings.security.policyFullAccess') },
                { value: 'permissive', label: t('settings.security.policyPermissive') },
                { value: 'strict', label: t('settings.security.policyStrict') },
              ]}
            />
          ) : (
            <span style={{ fontSize: 12, opacity: 0.55 }}>{t('settings.security.loading')}</span>
          )}
        </div>
        {policyError ? (
          <ArcAlert tone="danger" title={t('settings.security.opFailed')}>
            {policyError}
          </ArcAlert>
        ) : null}
      </div>
    </div>
  );
}
