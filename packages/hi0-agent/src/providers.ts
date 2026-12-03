import { listModels } from 'libfx';
import { refreshCredentials as refreshChatgptCredentials } from 'libfx/chatgpt';
import { refreshCredentials as refreshGrokCredentials } from 'libfx/grok';
import type {
  ProviderId,
  ProviderOAuthCredentials,
  ProviderPreset,
} from './types.js';

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    authMode: 'api_key',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    suggestedModels: [
      'anthropic/claude-sonnet-4.5',
      'anthropic/claude-opus-4.1',
      'openai/gpt-5',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-chat-v3',
    ],
    envVars: ['OPENROUTER_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'openai',
    label: 'OpenAI',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    suggestedModels: ['gpt-5', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini'],
    envVars: ['OPENAI_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    suggestedModels: [
      'claude-sonnet-4-5',
      'claude-opus-4-1',
      'claude-haiku-4-5',
    ],
    envVars: ['ANTHROPIC_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    authMode: 'api_key',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-pro',
    suggestedModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    envVars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    authMode: 'api_key',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    envVars: ['DEEPSEEK_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'gateway',
    label: 'AI Gateway',
    authMode: 'api_key',
    defaultBaseUrl: '',
    defaultModel: 'anthropic/claude-sonnet-4-5',
    suggestedModels: [
      'anthropic/claude-sonnet-4-5',
      'anthropic/claude-haiku-4-5',
      'openai/gpt-5',
      'google/gemini-2.5-pro',
    ],
    envVars: ['AI_GATEWAY_API_KEY'],
    editableBaseUrl: false,
  },
  {
    id: 'codex',
    label: 'ChatGPT 订阅',
    authMode: 'oauth_pkce',
    defaultBaseUrl: '',
    defaultModel: 'gpt-5',
    suggestedModels: ['gpt-5', 'gpt-5-codex', 'o4-mini'],
    envVars: [],
    editableBaseUrl: false,
  },
  {
    id: 'grok',
    label: 'Grok 订阅',
    authMode: 'oauth_device',
    defaultBaseUrl: '',
    defaultModel: 'grok-4',
    suggestedModels: ['grok-4', 'grok-3'],
    envVars: [],
    editableBaseUrl: false,
  },
  {
    id: 'ollama',
    label: 'Ollama 本机',
    authMode: 'optional_key',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5-coder:14b',
    suggestedModels: ['qwen2.5-coder:14b', 'llama3.3:70b', 'deepseek-r1:14b'],
    envVars: ['OLLAMA_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    authMode: 'optional_key',
    defaultBaseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'default',
    suggestedModels: ['default'],
    envVars: ['LMSTUDIO_API_KEY'],
    editableBaseUrl: true,
  },
  {
    id: 'custom',
    label: '自定义',
    authMode: 'api_key',
    defaultBaseUrl: '',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: [],
    envVars: ['OPENAI_API_KEY'],
    editableBaseUrl: true,
  },
];

const PRESET_MAP = new Map<ProviderId, ProviderPreset>(
  PROVIDER_PRESETS.map((p) => [p.id, p]),
);

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isValidProviderId(value: string): value is ProviderId {
  return PRESET_MAP.has(value as ProviderId);
}

export function getProviderPreset(id: ProviderId): ProviderPreset {
  return PRESET_MAP.get(id) ?? PROVIDER_PRESETS[0];
}

export function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

export function validateProviderBaseUrl(rawUrl: string): { ok: true; url: string } | { ok: false; error: string } {
  const cleaned = rawUrl.trim().replace(/\/+$/, '');
  if (!cleaned) {
    return { ok: false, error: '请填写接口地址' };
  }
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { ok: false, error: '接口地址必须是完整 URL（如 https://... 或 http://127.0.0.1:...）' };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { ok: false, error: '接口地址不能包含用户名、查询参数或锚点' };
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname))) {
    return { ok: false, error: '远程接口必须使用 https://，仅本机 localhost / 127.0.0.1 允许 http://' };
  }
  return { ok: true, url: cleaned };
}

function mapHttpError(status: number, bodyText: string): string {
  const detail = bodyText.trim().slice(0, 140);
  if (status === 401 || status === 403) {
    return 'API Key 无效或没有访问权限';
  }
  if (status === 402) {
    return '账号余额或额度不足';
  }
  if (status === 429) {
    return '请求频率受限，请稍后再试';
  }
  return detail ? `服务返回 ${status}: ${detail}` : `服务返回 HTTP ${status}`;
}

export interface ProbeProviderOptions {
  providerId: ProviderId;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  oauthCredentials?: ProviderOAuthCredentials | null;
  fetchImpl?: typeof fetch;
}

export interface ProbeProviderResult {
  ok: boolean;
  providerId: ProviderId;
  models: string[];
  latencyMs: number;
  error?: string;
  refreshedCredentials?: ProviderOAuthCredentials;
}

export async function probeProvider(options: ProbeProviderOptions): Promise<ProbeProviderResult> {
  const startedAt = Date.now();
  const preset = getProviderPreset(options.providerId);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;

  if (options.providerId === 'gateway') {
    const apiKey = (options.apiKey ?? '').trim();
    if (!apiKey) {
      return {
        ok: false,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        error: '请填写 AI Gateway API Key',
      };
    }
    try {
      const models = await listModels({
        apiKey,
        ...(options.fetchImpl
          ? {
              fetch: (input: string, init: RequestInit) => fetchFn(input, init),
            }
          : {}),
      });
      return {
        ok: true,
        providerId: options.providerId,
        models: models.length > 0 ? models : [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        ok: false,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        error: /401|403|unauthorized/i.test(msg) ? 'API Key 无效或没有访问权限' : msg,
      };
    }
  }

  if (options.providerId === 'codex' || options.providerId === 'grok') {
    const oauth = options.oauthCredentials;
    if (!oauth?.accessToken) {
      return {
        ok: false,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        error: '尚未登录账号，请先完成 OAuth 授权',
      };
    }
    try {
      const needsRefresh =
        Boolean(oauth.refreshToken) &&
        typeof oauth.expiresAt === 'number' &&
        oauth.expiresAt - Date.now() < 60_000;
      const refreshed = needsRefresh
        ? options.providerId === 'codex'
          ? await refreshChatgptCredentials(oauth)
          : await refreshGrokCredentials(oauth)
        : undefined;
      return {
        ok: true,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        ...(refreshed ? { refreshedCredentials: refreshed } : {}),
      };
    } catch (err) {
      return {
        ok: false,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : '订阅凭据校验失败，请重新登录',
      };
    }
  }

  const rawBaseUrl = (options.baseUrl ?? '').trim() || preset.defaultBaseUrl;
  const validated = validateProviderBaseUrl(rawBaseUrl);
  if (!validated.ok) {
    return {
      ok: false,
      providerId: options.providerId,
      models: [...preset.suggestedModels],
      latencyMs: Date.now() - startedAt,
      error: validated.error,
    };
  }

  const apiKey = (options.apiKey ?? '').trim();
  if (preset.authMode !== 'optional_key' && !apiKey && !isLoopbackUrl(validated.url)) {
    return {
      ok: false,
      providerId: options.providerId,
      models: [...preset.suggestedModels],
      latencyMs: Date.now() - startedAt,
      error: '请填写 API Key',
    };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    if (options.providerId === 'anthropic') {
      headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const modelsRes = await fetchFn(`${validated.url}/models`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (modelsRes.ok) {
      const payload = (await modelsRes.json().catch(() => ({}))) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      const discovered = new Set<string>();
      if (Array.isArray(payload.data)) {
        for (const item of payload.data) {
          if (typeof item?.id === 'string' && item.id.trim()) {
            discovered.add(item.id.trim());
          }
        }
      } else if (Array.isArray(payload.models)) {
        for (const item of payload.models) {
          const id = item?.id ?? item?.name;
          if (typeof id === 'string' && id.trim()) {
            discovered.add(id.trim());
          }
        }
      }
      const models = Array.from(discovered).sort((a, b) => a.localeCompare(b));
      return {
        ok: true,
        providerId: options.providerId,
        models: models.length > 0 ? models : [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
      };
    }

    const modelsErrText = await modelsRes.text().catch(() => '');
    // Some minimal relays omit GET /models (404/405); try minimal chat completions probe
    if (modelsRes.status === 404 || modelsRes.status === 405) {
      const probeModel = (options.model ?? '').trim() || preset.defaultModel || 'gpt-4o-mini';
      const chatRes = await fetchFn(`${validated.url}/chat/completions`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: probeModel,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: controller.signal,
      });
      if (chatRes.ok) {
        return {
          ok: true,
          providerId: options.providerId,
          models: preset.suggestedModels.includes(probeModel)
            ? [...preset.suggestedModels]
            : [probeModel, ...preset.suggestedModels],
          latencyMs: Date.now() - startedAt,
        };
      }
      const chatErrText = await chatRes.text().catch(() => '');
      return {
        ok: false,
        providerId: options.providerId,
        models: [...preset.suggestedModels],
        latencyMs: Date.now() - startedAt,
        error: mapHttpError(chatRes.status, chatErrText),
      };
    }

    return {
      ok: false,
      providerId: options.providerId,
      models: [...preset.suggestedModels],
      latencyMs: Date.now() - startedAt,
      error: mapHttpError(modelsRes.status, modelsErrText),
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      providerId: options.providerId,
      models: [...preset.suggestedModels],
      latencyMs: Date.now() - startedAt,
      error: isAbort
        ? '连接超时，请检查网络或代理设置'
        : '无法连接到接口地址，请检查网络或本地服务是否已启动',
    };
  } finally {
    clearTimeout(timer);
  }
}
