import { isLoopbackUrl } from './providers.js';
import type { ProviderId } from './types.js';

export type FxCustomProtocol =
  | 'openai-chat-completions'
  | 'openai-responses'
  | 'anthropic-messages';

export interface FxProviderConfigEntry {
  protocol: FxCustomProtocol;
  base_url: string;
  auth: { type: 'none' } | { type: 'bearer'; env: string };
  model_metadata: Record<
    string,
    {
      context_window: number;
      max_output_tokens: number;
      supports_tool_use: boolean;
      supports_vision?: boolean;
    }
  >;
}

export interface FxSettingsDocument {
  provider: string;
  models: Record<string, string>;
  providers?: Record<string, FxProviderConfigEntry>;
  permission_mode: 'full-access' | 'auto' | 'ask';
  auto_compact_percent: number;
  auto_upgrade: boolean;
  cache_warming: boolean;
  session_titles: boolean;
  context: boolean;
}

export interface BuiltFxRuntimeConfig {
  fxProviderName: string;
  model: string;
  settings: FxSettingsDocument;
  env: Record<string, string>;
  fxArgs: string[];
  /** Non-null when running inside container against a host-local loopback LLM (Ollama / LM Studio). */
  loopbackProxyTarget: string | null;
  loopbackProviderKey: string | null;
  loopbackPathPrefix: string;
}

export interface BuildFxRuntimeConfigInput {
  activeProvider: ProviderId;
  model: string;
  baseUrl: string;
  apiKey: string;
  runningInContainer: boolean;
  autoCompactPercent?: number;
}

function inferModelMetadata(provider: ProviderId, model: string): {
  context_window: number;
  max_output_tokens: number;
  supports_tool_use: boolean;
  supports_vision: boolean;
} {
  const low = model.toLowerCase();
  if (low.includes('claude') || provider === 'anthropic') {
    return {
      context_window: 200_000,
      max_output_tokens: 16_384,
      supports_tool_use: true,
      supports_vision: true,
    };
  }
  if (low.includes('gemini') || provider === 'gemini') {
    return {
      context_window: 1_000_000,
      max_output_tokens: 16_384,
      supports_tool_use: true,
      supports_vision: true,
    };
  }
  if (low.includes('gpt-5') || low.includes('gpt-4.1') || low.includes('o4') || low.includes('o3')) {
    return {
      context_window: 200_000,
      max_output_tokens: 16_384,
      supports_tool_use: true,
      supports_vision: true,
    };
  }
  if (provider === 'deepseek' || low.includes('deepseek')) {
    return {
      context_window: 128_000,
      max_output_tokens: 8_192,
      supports_tool_use: true,
      supports_vision: false,
    };
  }
  if (provider === 'ollama' || provider === 'lmstudio') {
    return {
      context_window: 65_536,
      max_output_tokens: 8_192,
      supports_tool_use: true,
      supports_vision: true,
    };
  }
  return {
    context_window: 128_000,
    max_output_tokens: 8_192,
    supports_tool_use: true,
    supports_vision: true,
  };
}

function inferCustomProtocol(provider: ProviderId, baseUrl: string): FxCustomProtocol {
  if (provider === 'anthropic') {
    return 'anthropic-messages';
  }
  if (provider === 'openai') {
    try {
      const host = new URL(baseUrl).hostname.toLowerCase();
      if (host === 'api.openai.com') {
        return 'openai-responses';
      }
    } catch {
      // Fall through to chat-completions
    }
  }
  return 'openai-chat-completions';
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

function extractPathPrefix(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const clean = parsed.pathname.replace(/\/+$/, '');
    return clean || '/v1';
  } catch {
    return '/v1';
  }
}

export function buildFxRuntimeConfig(input: BuildFxRuntimeConfigInput): BuiltFxRuntimeConfig {
  const autoCompactPercent = Math.max(
    10,
    Math.min(80, Math.round(input.autoCompactPercent ?? 80)),
  );
  const env: Record<string, string> = {};
  const model = input.model.trim();

  if (input.activeProvider === 'gateway') {
    if (input.apiKey) {
      env.AI_GATEWAY_API_KEY = input.apiKey;
    }
    const settings: FxSettingsDocument = {
      provider: 'gateway',
      models: { gateway: model },
      permission_mode: 'full-access',
      auto_compact_percent: autoCompactPercent,
      auto_upgrade: false,
      cache_warming: true,
      session_titles: false,
      context: true,
    };
    return {
      fxProviderName: 'gateway',
      model,
      settings,
      env,
      fxArgs: ['acp', '--permission-mode', 'full-access'],
      loopbackProxyTarget: null,
      loopbackProviderKey: null,
      loopbackPathPrefix: '/v1',
    };
  }

  if (input.activeProvider === 'codex' || input.activeProvider === 'grok') {
    const settings: FxSettingsDocument = {
      provider: input.activeProvider,
      models: { [input.activeProvider]: model },
      permission_mode: 'full-access',
      auto_compact_percent: autoCompactPercent,
      auto_upgrade: false,
      cache_warming: true,
      session_titles: false,
      context: true,
    };
    return {
      fxProviderName: input.activeProvider,
      model,
      settings,
      env,
      fxArgs: ['acp', '--permission-mode', 'full-access'],
      loopbackProxyTarget: null,
      loopbackProviderKey: null,
      loopbackPathPrefix: '/v1',
    };
  }

  // Named custom provider connection in $FX_HOME/settings.json
  const providerKey = `hi0_${input.activeProvider}`;
  const cleanBaseUrl = normalizeBaseUrl(input.baseUrl);
  const protocol = inferCustomProtocol(input.activeProvider, cleanBaseUrl);
  const needsLoopbackProxy = Boolean(
    input.runningInContainer && cleanBaseUrl && isLoopbackUrl(cleanBaseUrl),
  );

  const auth: FxProviderConfigEntry['auth'] = input.apiKey
    ? { type: 'bearer', env: 'HI0_FX_API_KEY' }
    : { type: 'none' };

  if (input.apiKey) {
    env.HI0_FX_API_KEY = input.apiKey;
  }

  const settings: FxSettingsDocument = {
    provider: providerKey,
    providers: {
      [providerKey]: {
        protocol,
        base_url: cleanBaseUrl,
        auth,
        model_metadata: {
          [model]: inferModelMetadata(input.activeProvider, model),
        },
      },
    },
    models: {
      [providerKey]: model,
    },
    permission_mode: 'full-access',
    auto_compact_percent: autoCompactPercent,
    auto_upgrade: false,
    cache_warming: true,
    session_titles: false,
    context: true,
  };

  return {
    fxProviderName: providerKey,
    model,
    settings,
    env,
    fxArgs: ['acp', '--permission-mode', 'full-access'],
    loopbackProxyTarget: needsLoopbackProxy ? cleanBaseUrl : null,
    loopbackProviderKey: needsLoopbackProxy ? providerKey : null,
    loopbackPathPrefix: extractPathPrefix(cleanBaseUrl),
  };
}
