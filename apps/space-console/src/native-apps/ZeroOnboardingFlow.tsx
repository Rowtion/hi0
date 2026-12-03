import {
  AppWindow,
  Bot,
  Brain,
  CalendarClock,
  Check,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LoaderCircle,
  PlugZap,
  Server,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import claudeColorIconUrl from '../assets/ai-icons/claude-color.svg';
import deepseekColorIconUrl from '../assets/ai-icons/deepseek-color.svg';
import geminiColorIconUrl from '../assets/ai-icons/geminicli-color.svg';
import openaiIconUrl from '../assets/ai-icons/openai.svg';
import type { AgentPublicConfigPayload, ProviderPublicState } from '../chat/AgentSettingsSection';

export interface ZeroOnboardingResult {
  name: string;
  userNickname: string;
  selfCheckAnswers: Record<string, string>;
  skipped?: boolean;
  avatarBlob?: Blob | null;
  avatarMime?: string;
}

export interface ZeroOnboardingFlowProps {
  initialName?: string;
  initialNickname?: string;
  initialAvatarUrl?: string | null;
  configured: boolean;
  onOpenSettings: () => void;
  onConfigChanged?: () => void;
  onComplete: (result: ZeroOnboardingResult) => Promise<boolean>;
}

type ProviderGroupId = 'oauth' | 'cloud' | 'local';

interface ProviderMeta {
  group: ProviderGroupId;
  tag: string;
  keyPlaceholder?: string;
  domain: string;
  iconUrl?: string;
  invertIcon?: boolean;
}

const PROVIDER_GROUPS: readonly { id: ProviderGroupId; label: string }[] = [
  { id: 'oauth', label: '订阅免 Key' },
  { id: 'cloud', label: '官方与聚合' },
  { id: 'local', label: '本机与自定义' },
];

const PROVIDER_ORDER = [
  'codex',
  'grok',
  'openrouter',
  'openai',
  'anthropic',
  'gemini',
  'deepseek',
  'gateway',
  'ollama',
  'lmstudio',
  'custom',
] as const;

const PROVIDER_META: Record<string, ProviderMeta> = {
  codex: {
    group: 'oauth',
    tag: 'OAuth',
    domain: 'chatgpt.com',
    iconUrl: openaiIconUrl,
    invertIcon: true,
  },
  grok: {
    group: 'oauth',
    tag: 'OAuth',
    domain: 'x.ai',
  },
  openrouter: {
    group: 'cloud',
    tag: '聚合',
    keyPlaceholder: 'sk-or-v1-...',
    domain: 'openrouter.ai',
  },
  openai: {
    group: 'cloud',
    tag: 'API',
    keyPlaceholder: 'sk-proj-...',
    domain: 'api.openai.com',
    iconUrl: openaiIconUrl,
    invertIcon: true,
  },
  anthropic: {
    group: 'cloud',
    tag: 'API',
    keyPlaceholder: 'sk-ant-...',
    domain: 'api.anthropic.com',
    iconUrl: claudeColorIconUrl,
  },
  gemini: {
    group: 'cloud',
    tag: 'API',
    keyPlaceholder: 'AIza...',
    domain: 'generativelanguage.googleapis.com',
    iconUrl: geminiColorIconUrl,
  },
  deepseek: {
    group: 'cloud',
    tag: 'API',
    keyPlaceholder: 'sk-...',
    domain: 'api.deepseek.com',
    iconUrl: deepseekColorIconUrl,
  },
  gateway: {
    group: 'cloud',
    tag: '聚合',
    keyPlaceholder: 'vck_...',
    domain: 'ai-gateway.vercel.sh',
  },
  ollama: {
    group: 'local',
    tag: '本机',
    domain: '127.0.0.1:11434',
  },
  lmstudio: {
    group: 'local',
    tag: '本机',
    domain: '127.0.0.1:1234',
  },
  custom: {
    group: 'local',
    tag: '自定义',
    keyPlaceholder: 'sk-...',
    domain: 'custom-llm',
  },
};

const FALLBACK_PROVIDERS: readonly ProviderPublicState[] = [
  {
    id: 'codex',
    label: 'ChatGPT 订阅',
    authMode: 'oauth_pkce',
    defaultBaseUrl: '',
    defaultModel: 'gpt-5',
    suggestedModels: ['gpt-5', 'gpt-5-codex', 'o4-mini'],
    editableBaseUrl: false,
    baseUrl: '',
    model: 'gpt-5',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'grok',
    label: 'Grok 订阅',
    authMode: 'oauth_device',
    defaultBaseUrl: '',
    defaultModel: 'grok-4',
    suggestedModels: ['grok-4', 'grok-3'],
    editableBaseUrl: false,
    baseUrl: '',
    model: 'grok-4',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    authMode: 'api_key',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    suggestedModels: [
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-5',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-chat-v3',
    ],
    editableBaseUrl: true,
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'anthropic/claude-sonnet-4.5',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5',
    suggestedModels: ['gpt-5', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini'],
    editableBaseUrl: true,
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-5',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    suggestedModels: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
    editableBaseUrl: true,
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-5',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    authMode: 'api_key',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-pro',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    editableBaseUrl: true,
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-pro',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    editableBaseUrl: true,
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'gateway',
    label: 'AI Gateway',
    authMode: 'api_key',
    defaultBaseUrl: '',
    defaultModel: 'anthropic/claude-sonnet-4-5',
    suggestedModels: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5', 'google/gemini-2.5-pro'],
    editableBaseUrl: false,
    baseUrl: '',
    model: 'anthropic/claude-sonnet-4-5',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'ollama',
    label: 'Ollama 本机',
    authMode: 'optional_key',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5-coder:14b',
    suggestedModels: ['qwen2.5-coder:14b', 'llama3.3:70b', 'deepseek-r1:14b'],
    editableBaseUrl: true,
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5-coder:14b',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    authMode: 'optional_key',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'default',
    suggestedModels: ['default'],
    editableBaseUrl: true,
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'default',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
  {
    id: 'custom',
    label: '自定义',
    authMode: 'api_key',
    defaultBaseUrl: '',
    defaultModel: 'gpt-4.1',
    suggestedModels: [],
    editableBaseUrl: true,
    baseUrl: '',
    model: 'gpt-4.1',
    configured: false,
    source: 'none',
    keyPreview: null,
    accountId: null,
  },
];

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

interface VaultSaveOffer {
  providerLabel: string;
  domain: string;
  secret: string;
  preview: string;
}

function maskKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
}

function extractDomain(baseUrl: string, fallback: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    return parsed.host || fallback;
  } catch {
    return fallback;
  }
}

function detectImageMime(file: File): string {
  const lower = file.name.toLowerCase();
  if (file.type && file.type !== 'application/octet-stream') return file.type;
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function getProviderMeta(id: string): ProviderMeta {
  return PROVIDER_META[id] ?? { group: 'local', tag: 'API', domain: id };
}

function renderProviderIcon(id: string, size = 13) {
  const meta = getProviderMeta(id);
  if (meta.iconUrl) {
    return (
      <span className={meta.invertIcon ? 'zob-picon zob-picon--dark' : 'zob-picon'}>
        <img src={meta.iconUrl} alt="" className={meta.invertIcon ? 'zob-pimg--invert' : ''} />
      </span>
    );
  }
  if (id === 'ollama' || id === 'lmstudio') {
    return (
      <span className="zob-picon">
        <Cpu size={size} />
      </span>
    );
  }
  if (id === 'grok') {
    return (
      <span className="zob-picon">
        <Cpu size={size} />
      </span>
    );
  }
  if (id === 'custom') {
    return (
      <span className="zob-picon">
        <Server size={size} />
      </span>
    );
  }
  return (
    <span className="zob-picon">
      <Globe size={size} />
    </span>
  );
}

function OnboardingAvatar({
  src,
  alt,
  iconSize = 34,
}: {
  src: string | null;
  alt?: string;
  iconSize?: number;
}) {
  if (src) {
    return <img src={src} alt={alt ?? ''} className="zob-av-img" />;
  }
  return (
    <span className="zob-av-bot" aria-hidden="true">
      <Bot size={iconSize} strokeWidth={1.75} />
    </span>
  );
}

export function ZeroOnboardingFlow({
  initialName = 'Zero',
  initialNickname = '',
  initialAvatarUrl = null,
  configured,
  onConfigChanged,
  onComplete,
}: ZeroOnboardingFlowProps) {
  const [step, setStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [name, setName] = useState(initialName.trim() || 'Zero');
  const [nickname, setNickname] = useState(initialNickname);
  const [customFile, setCustomFile] = useState<File | null>(null);
  const [customPreviewUrl, setCustomPreviewUrl] = useState<string | null>(null);

  const [providers, setProviders] = useState<ProviderPublicState[]>([...FALLBACK_PROVIDERS]);
  const [selectedProviderId, setSelectedProviderId] = useState<string>('codex');
  const [model, setModel] = useState<string>('gpt-5');
  const [apiKey, setApiKey] = useState<string>('');
  const [baseUrl, setBaseUrl] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showBaseUrl, setShowBaseUrl] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<Record<string, string[]>>({});
  const [probing, setProbing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [modelReady, setModelReady] = useState<boolean>(configured);
  const [connectedSummary, setConnectedSummary] = useState<string | null>(null);

  const [oauthFlow, setOauthFlow] = useState<OAuthFlowState | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);

  const [vaultOffer, setVaultOffer] = useState<VaultSaveOffer | null>(null);
  const [vaultSaving, setVaultSaving] = useState(false);
  const [savedToVault, setSavedToVault] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nickInputRef = useRef<HTMLInputElement>(null);

  const displayName = name.trim() || 'Zero';
  const activeAvatarSrc = customPreviewUrl ?? initialAvatarUrl;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2600);
  }, []);

  const orderedProviders = useMemo(() => {
    const map = new Map<string, ProviderPublicState>();
    for (const p of providers) map.set(p.id, p);
    const list: ProviderPublicState[] = [];
    for (const id of PROVIDER_ORDER) {
      const found = map.get(id);
      if (found) {
        list.push(found);
        map.delete(id);
      }
    }
    for (const rest of map.values()) list.push(rest);
    return list;
  }, [providers]);

  const activeProvider = useMemo(
    () => orderedProviders.find((p) => p.id === selectedProviderId) ?? orderedProviders[0],
    [orderedProviders, selectedProviderId],
  );

  const activeModelSuggestions = useMemo(() => {
    const discovered = discoveredModels[activeProvider.id] ?? [];
    const merged = [...discovered, ...activeProvider.suggestedModels];
    return [...new Set(merged)].slice(0, 6);
  }, [activeProvider, discoveredModels]);

  // Hydrate real providers & config state from /api/agent/state
  const hydrateProviders = useCallback(async () => {
    try {
      const res = await fetch('/api/agent/state');
      if (!res.ok) return;
      const body = (await res.json()) as {
        ok?: boolean;
        config?: AgentPublicConfigPayload;
        status?: { configured?: boolean };
      };
      if (!body.ok || !body.config) return;
      const list = Array.isArray(body.config.providers) && body.config.providers.length > 0
        ? body.config.providers
        : [...FALLBACK_PROVIDERS];
      setProviders(list);
      const isAlreadyConfigured = Boolean(body.status?.configured || configured);
      const preferredId = isAlreadyConfigured
        ? body.config.activeProvider || 'codex'
        : 'codex';
      const entry = list.find((p) => p.id === preferredId) ?? list[0];
      if (entry) {
        setSelectedProviderId(entry.id);
        setModel(entry.model || entry.defaultModel || body.config.model || '');
        setBaseUrl(entry.baseUrl || entry.defaultBaseUrl || '');
        setShowBaseUrl(entry.id === 'custom' || entry.authMode === 'optional_key');
        if (entry.configured || isAlreadyConfigured) {
          setModelReady(true);
          setConnectedSummary(`${entry.label} · ${entry.model || entry.defaultModel}`);
        }
      }
    } catch {
      // Hub booting — fallback presets remain usable
    }
  }, [configured]);

  useEffect(() => {
    void hydrateProviders();
  }, [hydrateProviders]);

  useEffect(() => {
    if (configured) setModelReady(true);
  }, [configured]);

  useEffect(() => {
    if (step === 2) {
      const id = window.setTimeout(() => {
        nameInputRef.current?.focus();
        nameInputRef.current?.select();
      }, 200);
      return () => window.clearTimeout(id);
    }
    if (step === 3) {
      const id = window.setTimeout(() => nickInputRef.current?.focus(), 200);
      return () => window.clearTimeout(id);
    }
  }, [step]);

  useEffect(() => {
    return () => {
      if (customPreviewUrl) URL.revokeObjectURL(customPreviewUrl);
    };
  }, [customPreviewUrl]);

  const applyServerConfig = useCallback(
    (cfg: AgentPublicConfigPayload) => {
      if (Array.isArray(cfg.providers) && cfg.providers.length > 0) {
        setProviders(cfg.providers);
      }
      const target = (cfg.providers ?? []).find((p) => p.id === cfg.activeProvider);
      if (target) {
        setSelectedProviderId(target.id);
        setModel(target.model || target.defaultModel || cfg.model);
        setBaseUrl(target.baseUrl || target.defaultBaseUrl || '');
        setConnectedSummary(`${target.label} · ${target.model || target.defaultModel}`);
      }
      setModelReady(true);
      onConfigChanged?.();
    },
    [onConfigChanged],
  );

  const selectProvider = (provider: ProviderPublicState) => {
    setSelectedProviderId(provider.id);
    setModel(provider.model || provider.defaultModel);
    setBaseUrl(provider.baseUrl || provider.defaultBaseUrl);
    setApiKey('');
    setShowBaseUrl(provider.id === 'custom' || provider.authMode === 'optional_key');
    setStatusMessage(null);
    setOauthFlow(null);
    setVaultOffer(null);
  };

  const handleProbeAndSave = async () => {
    if (probing) return;
    setStatusMessage(null);
    const trimmedKey = apiKey.trim();
    const trimmedUrl = baseUrl.trim();
    const trimmedModel = model.trim() || activeProvider.defaultModel;

    if (activeProvider.authMode === 'api_key' && !trimmedKey && !activeProvider.configured) {
      setStatusMessage({ ok: false, text: `请填写 ${activeProvider.label} API Key` });
      return;
    }
    if (activeProvider.id === 'custom' && !trimmedUrl) {
      setStatusMessage({ ok: false, text: '请填写 Base URL' });
      return;
    }

    setProbing(true);
    try {
      const probeRes = await fetch('/api/agent/providers/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: activeProvider.id,
          ...(trimmedKey ? { apiKey: trimmedKey } : {}),
          ...(trimmedUrl ? { baseUrl: trimmedUrl } : {}),
          ...(trimmedModel ? { model: trimmedModel } : {}),
        }),
      });
      const probeData = (await probeRes.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        models?: string[];
        latencyMs?: number;
        error?: string;
      };
      if (!probeData.ok) {
        setStatusMessage({ ok: false, text: probeData.error ?? '连接检查失败，请核对凭证或网络' });
        return;
      }

      const foundModels = Array.isArray(probeData.models) ? probeData.models : [];
      if (foundModels.length > 0) {
        setDiscoveredModels((prev) => ({ ...prev, [activeProvider.id]: foundModels }));
      }
      const chosenModel = trimmedModel || foundModels[0] || activeProvider.defaultModel || 'default';
      setModel(chosenModel);

      // Persist active provider & key immediately so Zero is ready to run
      const saveRes = await fetch('/api/agent/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: displayName,
          activeProvider: activeProvider.id,
          providerId: activeProvider.id,
          model: chosenModel,
          ...(activeProvider.editableBaseUrl ? { baseUrl: trimmedUrl } : {}),
          ...(trimmedKey ? { apiKey: trimmedKey } : {}),
        }),
      });
      const saveData = (await saveRes.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        config?: AgentPublicConfigPayload;
        error?: string;
      };
      if (!saveRes.ok || !saveData.ok) {
        setStatusMessage({ ok: false, text: saveData.error ?? '保存模型配置失败' });
        return;
      }

      if (saveData.config) {
        applyServerConfig(saveData.config);
      } else {
        setModelReady(true);
        setConnectedSummary(`${activeProvider.label} · ${chosenModel}`);
        onConfigChanged?.();
      }

      const latencyPart = typeof probeData.latencyMs === 'number' ? ` · ${probeData.latencyMs} ms` : '';
      setStatusMessage({ ok: true, text: `已连接 · ${chosenModel}${latencyPart}` });

      if (trimmedKey && activeProvider.authMode === 'api_key') {
        const meta = getProviderMeta(activeProvider.id);
        setSavedToVault(false);
        setVaultOffer({
          providerLabel: activeProvider.label,
          domain: extractDomain(trimmedUrl || activeProvider.defaultBaseUrl, meta.domain),
          secret: trimmedKey,
          preview: `API Key (${maskKey(trimmedKey)})`,
        });
      }
      setApiKey('');
    } catch {
      setStatusMessage({ ok: false, text: '无法连接本地 Hi0 服务' });
    } finally {
      setProbing(false);
    }
  };

  const handleOAuthStart = async () => {
    if (oauthBusy || (activeProvider.id !== 'codex' && activeProvider.id !== 'grok')) return;
    setOauthBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/agent/oauth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId: activeProvider.id }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as
        | { ok: true; flowId: string; providerId: 'codex' | 'grok'; mode: 'pkce'; url: string }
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
        setStatusMessage({ ok: false, text: data.error ?? '启动授权失败' });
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
      setStatusMessage({ ok: false, text: '无法连接本地 Hi0 服务' });
    } finally {
      setOauthBusy(false);
    }
  };

  const handleOAuthFinish = async () => {
    if (!oauthFlow || oauthFlow.mode !== 'pkce' || oauthBusy) return;
    setOauthBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/agent/oauth/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flowId: oauthFlow.flowId,
          callbackUrl: oauthFlow.callbackUrl,
        }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        error?: string;
        config?: AgentPublicConfigPayload;
      };
      if (!data.ok) {
        setStatusMessage({ ok: false, text: data.error ?? '完成授权失败' });
        return;
      }
      setOauthFlow(null);
      if (data.config) applyServerConfig(data.config);
      else setModelReady(true);
      setStatusMessage({ ok: true, text: `已授权 · ${model || activeProvider.defaultModel}` });
    } finally {
      setOauthBusy(false);
    }
  };

  const handleOAuthPoll = async () => {
    if (!oauthFlow || oauthFlow.mode !== 'device' || oauthBusy) return;
    setOauthBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/agent/oauth/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flowId: oauthFlow.flowId }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as {
        ok?: boolean;
        status?: 'pending' | 'authorized';
        error?: string;
        config?: AgentPublicConfigPayload;
      };
      if (!data.ok) {
        setStatusMessage({ ok: false, text: data.error ?? '检查授权失败' });
        return;
      }
      if (data.status === 'authorized') {
        setOauthFlow(null);
        if (data.config) applyServerConfig(data.config);
        else setModelReady(true);
        setStatusMessage({ ok: true, text: `已授权 · ${model || activeProvider.defaultModel}` });
      } else {
        setStatusMessage({ ok: false, text: '尚未完成网页授权，确认后再点一次' });
      }
    } finally {
      setOauthBusy(false);
    }
  };

  const handleCommitVault = async () => {
    if (!vaultOffer || vaultSaving) return;
    setVaultSaving(true);
    try {
      const res = await fetch('/api/agent/vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: `${vaultOffer.providerLabel} API Key`,
          domain: vaultOffer.domain,
          username: '',
          secret: vaultOffer.secret,
          kind: 'token',
        }),
      });
      const data = (await res.json().catch(() => ({ ok: false }))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        const label = vaultOffer.providerLabel;
        setVaultOffer(null);
        setSavedToVault(true);
        notify(`已保存「${label}」到 Hi0 密码`);
      } else {
        notify(data.error ?? '保存到 Hi0 密码失败');
      }
    } catch {
      notify('无法连接 Hi0 密码服务');
    } finally {
      setVaultSaving(false);
    }
  };

  const handleAvatarFileChange = (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setCustomFile(file);
    const url = URL.createObjectURL(file);
    setCustomPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  };

  const handleFinish = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onComplete({
        name: displayName,
        userNickname: nickname.trim(),
        selfCheckAnswers: {},
        skipped: false,
        avatarBlob: customFile,
        avatarMime: customFile ? detectImageMime(customFile) : undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="zob-root">
      {/* Top Switch-2 progress dots + active capsule (forward clicks blocked) */}
      <nav className="zob-rail" aria-label="引导进度">
        {[0, 1, 2, 3, 4].map((idx) => {
          const canJumpBack = idx < step;
          return (
            <button
              key={idx}
              type="button"
              className="zob-seg"
              data-state={idx === step ? 'active' : canJumpBack ? 'done' : 'future'}
              aria-label={`步骤 ${idx + 1}`}
              disabled={!canJumpBack}
              onClick={() => {
                if (canJumpBack) setStep(idx as 0 | 1 | 2 | 3 | 4);
              }}
            />
          );
        })}
      </nav>

      {/* Hi0 OS-Native System Save-to-Passwords Prompt */}
      {vaultOffer ? (
        <div className="zob-vault-prompt" role="dialog" aria-label="保存到 Hi0 密码">
          <div className="zob-vault-head">
            <span className="zob-vault-ico" aria-hidden="true">
              <KeyRound size={15} />
            </span>
            <div className="zob-vault-copy">
              <strong className="zob-vault-title">保存到 Hi0 密码</strong>
              <p className="zob-vault-desc">
                {vaultOffer.providerLabel} · {vaultOffer.preview}
              </p>
            </div>
            <button
              type="button"
              className="zob-vault-close"
              aria-label="暂不保存"
              onClick={() => setVaultOffer(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="zob-vault-actions">
            <button
              type="button"
              className="zob-vault-btn"
              disabled={vaultSaving}
              onClick={() => setVaultOffer(null)}
            >
              暂不
            </button>
            <button
              type="button"
              className="zob-vault-btn zob-vault-btn--primary"
              disabled={vaultSaving}
              onClick={() => void handleCommitVault()}
            >
              {vaultSaving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>
      ) : null}

      {toast ? <div className="zob-toast">{toast}</div> : null}

      <div className="zob-stage">
        {/* STEP 0: Native macOS-style System App Welcome */}
        <section
          className="zob-step"
          data-pos={step === 0 ? 'active' : 'prev'}
          aria-hidden={step !== 0}
        >
          <div className="zob-sys-welcome">
            <h1 className="zob-sys-title">欢迎使用 Hi0 Agent</h1>

            <ul className="zob-sys-features">
              <li className="zob-sys-row">
                <span className="zob-sys-ico zob-sys-ico--blue" aria-hidden="true">
                  <AppWindow size={24} strokeWidth={1.75} />
                </span>
                <div className="zob-sys-copy">
                  <div className="zob-sys-name">系统级掌控 Hi0 OS</div>
                  <div className="zob-sys-desc">
                    原生直驱窗口、应用、文件、终端与系统能力，在 Hi0 空间内无所不能，且随时由你接管。
                  </div>
                </div>
              </li>

              <li className="zob-sys-row">
                <span className="zob-sys-ico zob-sys-ico--indigo" aria-hidden="true">
                  <Brain size={24} strokeWidth={1.75} />
                </span>
                <div className="zob-sys-copy">
                  <div className="zob-sys-name">长期透明记忆</div>
                  <div className="zob-sys-desc">
                    跨对话记住你的习惯与上下文，以卡片落盘本机，随时可查可改。
                  </div>
                </div>
              </li>

              <li className="zob-sys-row">
                <span className="zob-sys-ico zob-sys-ico--teal" aria-hidden="true">
                  <CalendarClock size={24} strokeWidth={1.75} />
                </span>
                <div className="zob-sys-copy">
                  <div className="zob-sys-name">专题并行与定时计划</div>
                  <div className="zob-sys-desc">
                    日常主线与多个项目空间互不串台，支持按时提醒与自动跟进。
                  </div>
                </div>
              </li>

              <li className="zob-sys-row">
                <span className="zob-sys-ico zob-sys-ico--green" aria-hidden="true">
                  <ShieldCheck size={24} strokeWidth={1.75} />
                </span>
                <div className="zob-sys-copy">
                  <div className="zob-sys-name">空间隔离与凭证保护</div>
                  <div className="zob-sys-desc">
                    不越界触碰宿主机，高危动作可控审批，密钥归「Hi0 密码」隔离。
                  </div>
                </div>
              </li>
            </ul>

            <div className="zob-actions">
              <button type="button" className="zob-btn zob-btn--primary" onClick={() => setStep(1)}>
                继续
              </button>
            </div>
          </div>
        </section>

        {/* STEP 1: CC-Switch Style 2-Pane Model Configuration (OAuth Subscriptions First) */}
        <section
          className="zob-step"
          data-pos={step === 1 ? 'active' : step > 1 ? 'prev' : 'next'}
          aria-hidden={step !== 1}
        >
          <h1 className="zob-heading zob-heading--compact">为 {displayName} 配置模型</h1>

          <div className="zob-cc-board">
            <aside className="zob-cc-sidebar" role="radiogroup" aria-label="模型服务商列表">
              {PROVIDER_GROUPS.map((grp) => {
                const items = orderedProviders.filter((p) => getProviderMeta(p.id).group === grp.id);
                if (items.length === 0) return null;
                return (
                  <div key={grp.id} className="zob-cc-group">
                    <div className="zob-cc-group-label">{grp.label}</div>
                    {items.map((p) => {
                      const active = activeProvider.id === p.id;
                      const meta = getProviderMeta(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className="zob-cc-item"
                          data-active={active}
                          onClick={() => selectProvider(p)}
                        >
                          {renderProviderIcon(p.id, 13)}
                          <span className="zob-cc-item-name">{p.label}</span>
                          {p.configured ? (
                            <span className="zob-cc-linked-dot" title="已配置" />
                          ) : (
                            <span className="zob-cc-item-tag">{meta.tag}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </aside>

            <div className="zob-cc-detail">
              <div className="zob-cc-detail-head">
                <div className="zob-cc-detail-brand">
                  <span className="zob-cc-detail-ico">{renderProviderIcon(activeProvider.id, 16)}</span>
                  <div className="zob-cc-detail-title">{activeProvider.label}</div>
                </div>
              </div>

              <div className="zob-cc-fields">
                {activeProvider.authMode === 'oauth_pkce' ||
                activeProvider.authMode === 'oauth_device' ? (
                  <div className="zob-cc-field">
                    <span className="zob-cc-label">账号授权</span>
                    <div className="zob-cc-oauth-box">
                      <span>
                        {activeProvider.configured
                          ? activeProvider.accountId || '已授权'
                          : activeProvider.label}
                      </span>
                      <button
                        type="button"
                        className="zob-action-btn"
                        data-ok={activeProvider.configured}
                        disabled={oauthBusy}
                        onClick={() => void handleOAuthStart()}
                      >
                        {oauthBusy ? (
                          <LoaderCircle size={14} className="zob-spin" />
                        ) : activeProvider.configured ? (
                          <Check size={14} />
                        ) : (
                          <ExternalLink size={14} />
                        )}
                        <span>
                          {oauthBusy ? '启动中…' : activeProvider.configured ? '重新授权' : '前往登录'}
                        </span>
                      </button>
                    </div>

                    {oauthFlow && oauthFlow.mode === 'pkce' ? (
                      <div className="zob-oauth-step">
                        <input
                          type="text"
                          className="zob-input zob-input--mono"
                          aria-label="登录回调 URL"
                          value={oauthFlow.callbackUrl}
                          placeholder="粘贴登录完成后的回调 URL"
                          spellCheck={false}
                          onChange={(e) =>
                            setOauthFlow((prev) =>
                              prev && prev.mode === 'pkce'
                                ? { ...prev, callbackUrl: e.target.value }
                                : prev,
                            )
                          }
                        />
                        <button
                          type="button"
                          className="zob-action-btn"
                          disabled={oauthBusy || !oauthFlow.callbackUrl.trim()}
                          onClick={() => void handleOAuthFinish()}
                        >
                          完成授权
                        </button>
                      </div>
                    ) : null}

                    {oauthFlow && oauthFlow.mode === 'device' ? (
                      <div className="zob-oauth-step">
                        <span className="zob-device-code">{oauthFlow.userCode}</span>
                        <button
                          type="button"
                          className="zob-action-btn"
                          disabled={oauthBusy}
                          onClick={() => void handleOAuthPoll()}
                        >
                          检查授权状态
                        </button>
                      </div>
                    ) : null}
                  </div>
                ) : activeProvider.authMode === 'optional_key' ? (
                  <div className="zob-cc-field">
                    <label className="zob-cc-label" htmlFor="zob-local-url">
                      本机地址
                    </label>
                    <input
                      id="zob-local-url"
                      type="text"
                      className="zob-input zob-input--mono"
                      value={baseUrl}
                      placeholder={activeProvider.defaultBaseUrl}
                      spellCheck={false}
                      onChange={(e) => setBaseUrl(e.target.value)}
                    />
                  </div>
                ) : (
                  <div className="zob-cc-field">
                    <div className="zob-cc-label-row">
                      <label className="zob-cc-label" htmlFor="zob-api-key">
                        API Key
                      </label>
                      {activeProvider.editableBaseUrl && activeProvider.id !== 'custom' ? (
                        <button
                          type="button"
                          className="zob-adv-btn"
                          onClick={() => setShowBaseUrl((v) => !v)}
                        >
                          {showBaseUrl ? '收起 Base URL' : '自定义 Base URL'}
                        </button>
                      ) : null}
                    </div>
                    <div className="zob-key-box">
                      <input
                        id="zob-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        className="zob-input zob-input--mono"
                        value={apiKey}
                        placeholder={
                          activeProvider.keyPreview
                            ? `已保存 (${activeProvider.keyPreview})`
                            : (getProviderMeta(activeProvider.id).keyPlaceholder ?? 'sk-...')
                        }
                        spellCheck={false}
                        onChange={(e) => setApiKey(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleProbeAndSave();
                        }}
                      />
                      <button
                        type="button"
                        className="zob-eye"
                        aria-label={showApiKey ? '隐藏密钥' : '显示密钥'}
                        onClick={() => setShowApiKey((v) => !v)}
                      >
                        {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                )}

                {activeProvider.authMode === 'api_key' &&
                activeProvider.editableBaseUrl &&
                (showBaseUrl || activeProvider.id === 'custom') ? (
                  <div className="zob-cc-field">
                    <label className="zob-cc-label" htmlFor="zob-base-url">
                      Base URL
                    </label>
                    <input
                      id="zob-base-url"
                      type="text"
                      className="zob-input zob-input--mono"
                      value={baseUrl}
                      placeholder="https://api.example.com/v1"
                      spellCheck={false}
                      onChange={(e) => setBaseUrl(e.target.value)}
                    />
                  </div>
                ) : null}

                <div className="zob-cc-field">
                  <label className="zob-cc-label" htmlFor="zob-model">
                    模型
                  </label>
                  {activeModelSuggestions.length > 0 ? (
                    <div className="zob-cc-model-grid">
                      {activeModelSuggestions.map((m) => {
                        const active = model === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            className="zob-cc-model-chip"
                            data-active={active}
                            onClick={() => setModel(m)}
                          >
                            <span>{m}</span>
                            {active ? <Check size={12} /> : null}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <input
                      id="zob-model"
                      type="text"
                      className="zob-input zob-input--mono"
                      value={model}
                      placeholder="gpt-4.1"
                      spellCheck={false}
                      onChange={(e) => setModel(e.target.value)}
                    />
                  )}
                </div>
              </div>

              <div className="zob-cc-foot">
                <div className="zob-cc-foot-status">
                  {statusMessage ? (
                    <span className={statusMessage.ok ? 'zob-status zob-status--ok' : 'zob-status zob-status--err'}>
                      {statusMessage.ok ? <span className="zob-dot" /> : null}
                      <span>{statusMessage.text}</span>
                      {statusMessage.ok && savedToVault ? (
                        <span className="zob-vault-badge">Hi0 密码</span>
                      ) : null}
                    </span>
                  ) : activeProvider.configured ? (
                    <span className="zob-status zob-status--ok">
                      <span className="zob-dot" />
                      <span>已配置 · {activeProvider.model || activeProvider.defaultModel}</span>
                    </span>
                  ) : null}
                </div>

                {activeProvider.authMode !== 'oauth_pkce' &&
                activeProvider.authMode !== 'oauth_device' ? (
                  <button
                    type="button"
                    className="zob-action-btn"
                    data-ok={Boolean(statusMessage?.ok || activeProvider.configured)}
                    disabled={probing}
                    onClick={() => void handleProbeAndSave()}
                  >
                    {probing ? (
                      <LoaderCircle size={14} className="zob-spin" />
                    ) : statusMessage?.ok || activeProvider.configured ? (
                      <Check size={14} />
                    ) : (
                      <PlugZap size={14} />
                    )}
                    <span>
                      {probing
                        ? '检测中…'
                        : activeProvider.authMode === 'optional_key'
                          ? '探测本机'
                          : '测试并连接'}
                    </span>
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <div className="zob-actions">
            <button
              type="button"
              className="zob-btn zob-btn--primary"
              disabled={!modelReady}
              onClick={() => setStep(2)}
            >
              继续
            </button>
            <div className="zob-sub-actions">
              <button type="button" className="zob-link" onClick={() => setStep(0)}>
                ← 返回
              </button>
            </div>
          </div>
        </section>

        {/* STEP 2: Agent Name (default "Zero") + Click-to-Upload Avatar (default Bot icon) */}
        <section
          className="zob-step"
          data-pos={step === 2 ? 'active' : step > 2 ? 'prev' : 'next'}
          aria-hidden={step !== 2}
        >
          <button
            type="button"
            className="zob-avatar-upload"
            title="点击上传自定义头像"
            aria-label="上传自定义头像"
            onClick={() => fileInputRef.current?.click()}
          >
            <OnboardingAvatar src={activeAvatarSrc} alt={displayName} iconSize={34} />
            <span className="zob-avatar-upload-mask" aria-hidden="true">
              <Upload size={18} />
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={handleAvatarFileChange}
          />

          <h1 className="zob-heading zob-heading--spacious">给伙伴起个名字</h1>

          <div className="zob-line-wrap">
            <input
              ref={nameInputRef}
              type="text"
              className="zob-line-input"
              aria-label="伙伴名字"
              value={name}
              maxLength={24}
              placeholder="Zero"
              onChange={(e) => setName(e.target.value)}
              onBlur={() => {
                if (!name.trim()) setName('Zero');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (!name.trim()) setName('Zero');
                  setStep(3);
                }
              }}
            />
          </div>

          <div className="zob-actions">
            <button
              type="button"
              className="zob-btn zob-btn--primary"
              onClick={() => {
                if (!name.trim()) setName('Zero');
                setStep(3);
              }}
            >
              继续
            </button>
            <div className="zob-sub-actions">
              <button type="button" className="zob-link" onClick={() => setStep(1)}>
                ← 返回
              </button>
            </div>
          </div>
        </section>

        {/* STEP 3: How should {displayName} address you */}
        <section
          className="zob-step"
          data-pos={step === 3 ? 'active' : step > 3 ? 'prev' : 'next'}
          aria-hidden={step !== 3}
        >
          <h1 className="zob-heading zob-heading--spacious">希望 {displayName} 这样称呼你</h1>

          <div className="zob-line-wrap">
            <input
              ref={nickInputRef}
              type="text"
              className="zob-line-input"
              aria-label="你的称呼"
              value={nickname}
              maxLength={24}
              placeholder="输入你的称呼"
              onChange={(e) => setNickname(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setStep(4);
              }}
            />
          </div>

          <div className="zob-actions">
            <button type="button" className="zob-btn zob-btn--primary" onClick={() => setStep(4)}>
              继续
            </button>
            <div className="zob-sub-actions">
              <button type="button" className="zob-link" onClick={() => setStep(2)}>
                ← 返回
              </button>
              <button
                type="button"
                className="zob-link"
                onClick={() => {
                  setNickname('');
                  setStep(4);
                }}
              >
                跳过
              </button>
            </div>
          </div>
        </section>

        {/* STEP 4: Ready */}
        <section
          className="zob-step"
          data-pos={step === 4 ? 'active' : 'next'}
          aria-hidden={step !== 4}
        >
          <div className="zob-ready-av">
            <OnboardingAvatar src={activeAvatarSrc} alt={displayName} iconSize={36} />
          </div>
          <h1 className="zob-heading">
            {nickname.trim() ? `${nickname.trim()}，${displayName} 已就绪` : `${displayName} 已就绪`}
          </h1>

          <div className="zob-ready-chips">
            <div className="zob-model-pill zob-model-pill--ok">
              <span className="zob-dot" />
              <span>{connectedSummary ?? `${activeProvider.label} · ${model || activeProvider.defaultModel}`}</span>
              {savedToVault ? <span className="zob-vault-badge">Hi0 密码</span> : null}
            </div>
          </div>

          <div className="zob-actions">
            <button
              type="button"
              className="zob-btn zob-btn--primary"
              disabled={submitting}
              onClick={() => void handleFinish()}
            >
              {submitting ? '正在进入…' : `开始使用 ${displayName}`}
            </button>
            <div className="zob-sub-actions">
              <button
                type="button"
                className="zob-link"
                disabled={submitting}
                onClick={() => setStep(3)}
              >
                ← 返回
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
