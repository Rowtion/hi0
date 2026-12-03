import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { FxAgentHostTool } from 'libfx';
import { createSkillsAdapter, loadSkillFile, type LoadedSkill } from 'libfx/skills/node';
import {
  getProviderPreset,
  isLoopbackUrl,
  isValidProviderId,
  PROVIDER_PRESETS,
} from './providers.js';
import { DEFAULT_SOUL_TEMPLATE, SpaceMemoryEngine } from './memory-engine.js';
import { writeFileAtomic } from './vault.js';
import type {
  AgentAttachment,
  AgentConfig,
  AgentMemorySnapshot,
  AgentMessage,
  AgentProviderKind,
  AgentPublicConfig,
  AgentSkillSummary,
  AgentSpaceGroup,
  AgentThreadRecord,
  AgentThreadSummary,
  ProviderCredentialEntry,
  ProviderCredentialSource,
  ProviderId,
  ProviderOAuthCredentials,
  ProviderPublicState,
  ZeroOnboardingState,
} from './types.js';

const execFileAsync = promisify(execFile);

const MAX_MESSAGES = 500;
export const MAX_AVATAR_BYTES = 15 * 1024 * 1024;

const AVATAR_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.gif': 'image/gif',
};

const AVATAR_EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/heic': '.heic',
  'image/gif': '.gif',
};

const SPACE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'text/typescript; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.zip': 'application/zip',
};

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif']);

export function lookupMimeType(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return SPACE_MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function isImageExtension(filePath: string): boolean {
  return IMAGE_EXTENSIONS.has(extname(filePath).toLowerCase());
}

const DEFAULT_IDENTITY_TEMPLATE = DEFAULT_SOUL_TEMPLATE;

const DEFAULT_MEMORY_TEMPLATE = [
  '# Space Memory',
  '',
  'Durable facts, owner preferences, and ongoing context for this Space.',
  '',
].join('\n');

const DEFAULT_STARTER_SKILL_MD = [
  '---',
  'name: desktop-workflow',
  'description: Disciplined workflow for Hi0 Space desktop tasks, browser work, and Space file outputs.',
  '---',
  'When working in the Hi0 Space:',
  '1. Inspect `/workspace/input/`, `/workspace/downloads/`, and `/workspace/out/` before starting file tasks.',
  '2. Prefer `shell_exec` and `workspace_files` for file processing, scripts, and data inspection.',
  '3. Prefer `ui_observe` and `ui_act` (CDP or AT-SPI2) over raw coordinates; save visual outputs to `/workspace/out/`.',
  '4. Hand control back cleanly with `human_takeover` whenever login, 2FA, CAPTCHA, or human review is required.',
  '',
].join('\n');

export function seedSpaceDirectory(spaceDir: string): void {
  const root = resolve(spaceDir);
  const hi0Dir = join(root, '.hi0');
  const skillsDir = join(hi0Dir, 'skills');
  const identityPath = join(hi0Dir, 'IDENTITY.md');
  const memoryPath = join(hi0Dir, 'MEMORY.md');

  for (const dir of [
    root,
    join(root, 'input'),
    join(root, 'downloads'),
    join(root, 'out'),
    hi0Dir,
    skillsDir,
  ]) {
    mkdirSync(dir, { recursive: true });
  }
  if (!existsSync(identityPath)) {
    writeFileSync(identityPath, DEFAULT_IDENTITY_TEMPLATE, 'utf8');
  }
  if (!existsSync(memoryPath)) {
    writeFileSync(memoryPath, DEFAULT_MEMORY_TEMPLATE, 'utf8');
  }
  const existingSkills = readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => {
    if (entry.isDirectory()) {
      return existsSync(join(skillsDir, entry.name, 'SKILL.md'));
    }
    return entry.isFile() && entry.name.endsWith('.md');
  });
  if (existingSkills.length === 0) {
    const starterDir = join(skillsDir, 'desktop-workflow');
    mkdirSync(starterDir, { recursive: true });
    writeFileSync(join(starterDir, 'SKILL.md'), DEFAULT_STARTER_SKILL_MD, 'utf8');
  }
}

export interface LoadedSpaceSkills {
  skillsDir: string;
  skills: AgentSkillSummary[];
  instructions: string;
  tools: FxAgentHostTool[];
}

interface SessionMeta {
  fxSessionId: string | null;
  acpSessionId?: string | null;
}

export interface UpdateProviderPatch {
  apiKey?: string;
  clearApiKey?: boolean;
  baseUrl?: string;
  model?: string;
  oauth?: ProviderOAuthCredentials;
  clearOAuth?: boolean;
}

function maskSecret(secret: string): string | null {
  const trimmed = secret.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return `${trimmed.slice(0, 2)}••••`;
  return `${trimmed.slice(0, 5)}••••${trimmed.slice(-4)}`;
}

function defaultProviderIdFromEnv(): ProviderId {
  for (const preset of PROVIDER_PRESETS) {
    if (preset.envVars.some((name) => Boolean(process.env[name]?.trim()))) {
      return preset.id;
    }
  }
  return 'openrouter';
}

const DEFAULT_SPACE_GROUPS: readonly { id: string; name: string }[] = [
  { id: 'sp-research', name: '产品与调研' },
  { id: 'sp-miniapp', name: '桌面小应用' },
  { id: 'sp-life', name: '生活与灵感' },
  { id: 'sp-dev', name: 'Hi0 研发' },
];

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export class AgentSpaceStore {
  readonly agentDir: string;
  readonly checkpointsDir: string;
  readonly threadsDir: string;
  readonly memoryEngine: SpaceMemoryEngine;
  private readonly configPath: string;
  private readonly messagesPath: string;
  private readonly sessionPath: string;
  private readonly spacesPath: string;
  private spaceDirValue: string;

  constructor(agentDir: string, options?: { spaceDir?: string }) {
    this.agentDir = agentDir;
    this.checkpointsDir = join(agentDir, 'checkpoints');
    this.threadsDir = join(agentDir, 'threads');
    this.configPath = join(agentDir, 'config.json');
    this.messagesPath = join(agentDir, 'messages.json');
    this.sessionPath = join(agentDir, 'session.json');
    this.spacesPath = join(agentDir, 'spaces.json');
    this.spaceDirValue = options?.spaceDir ? resolve(options.spaceDir) : resolve(agentDir);
    this.ensureDirs();
    this.seedSpaceFiles();
    this.memoryEngine = new SpaceMemoryEngine(this.spaceDirValue);
  }

  get spaceDir(): string {
    return this.spaceDirValue;
  }

  get hi0Dir(): string {
    return join(this.spaceDirValue, '.hi0');
  }

  get identityPath(): string {
    return join(this.hi0Dir, 'IDENTITY.md');
  }

  get memoryPath(): string {
    return join(this.hi0Dir, 'MEMORY.md');
  }

  get skillsDir(): string {
    return join(this.hi0Dir, 'skills');
  }

  setSpaceDir(nextSpaceDir: string): void {
    this.spaceDirValue = resolve(nextSpaceDir);
    this.seedSpaceFiles();
    this.memoryEngine.setSpaceDir(this.spaceDirValue);
  }

  seedSpaceFiles(): void {
    seedSpaceDirectory(this.spaceDirValue);
  }

  getMemorySnapshot(): AgentMemorySnapshot {
    this.seedSpaceFiles();
    const identity = existsSync(this.identityPath)
      ? readFileSync(this.identityPath, 'utf8')
      : DEFAULT_IDENTITY_TEMPLATE;
    const memory = existsSync(this.memoryPath)
      ? readFileSync(this.memoryPath, 'utf8')
      : DEFAULT_MEMORY_TEMPLATE;
    return {
      identity,
      memory,
      identityPath: this.identityPath,
      memoryPath: this.memoryPath,
    };
  }

  updateMemory(patch: { identity?: string; memory?: string }): AgentMemorySnapshot {
    this.seedSpaceFiles();
    if (typeof patch.identity === 'string') {
      writeFileSync(this.identityPath, patch.identity, 'utf8');
    }
    if (typeof patch.memory === 'string') {
      writeFileSync(this.memoryPath, patch.memory, 'utf8');
    }
    return this.getMemorySnapshot();
  }

  writeMemoryEntry(params: {
    target: 'memory' | 'identity';
    mode: 'append' | 'replace';
    content: string;
  }): { path: string; bytes: number } {
    this.seedSpaceFiles();
    const filePath = params.target === 'identity' ? this.identityPath : this.memoryPath;
    let nextContent = params.content;
    if (params.mode === 'append') {
      const existing = existsSync(filePath) ? readFileSync(filePath, 'utf8').trimEnd() : '';
      const addition = params.content.trim();
      nextContent = existing ? (addition ? `${existing}\n\n${addition}\n` : `${existing}\n`) : `${addition}\n`;
    }
    writeFileSync(filePath, nextContent, 'utf8');
    return {
      path: filePath,
      bytes: Buffer.byteLength(nextContent, 'utf8'),
    };
  }

  async loadSkills(): Promise<LoadedSpaceSkills> {
    this.seedSpaceFiles();
    const entries = readdirSync(this.skillsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));

    const loaded: LoadedSkill[] = [];
    const skillPaths: string[] = [];
    const skillIds: string[] = [];
    const seenNames = new Set<string>();

    for (const dirName of entries) {
      if (loaded.length >= 64) break;
      const skillFile = join(this.skillsDir, dirName, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      try {
        const record = await loadSkillFile(skillFile);
        const skillName = record.name.trim() || dirName;
        if (seenNames.has(skillName)) continue;
        seenNames.add(skillName);
        loaded.push({ ...record, name: skillName });
        skillPaths.push(skillFile);
        skillIds.push(dirName);
      } catch {
        // Skip malformed skill file so Space remains operational
      }
    }

    const adapter = createSkillsAdapter(loaded);
    const normalizedTools: FxAgentHostTool[] = [];
    for (const tool of adapter.tools) {
      if ('providerExecuted' in tool && tool.providerExecuted) continue;
      const hostTool = tool as Partial<FxAgentHostTool>;
      if (typeof hostTool.name !== 'string' || typeof hostTool.execute !== 'function') continue;
      normalizedTools.push({
        name: hostTool.name,
        description: hostTool.description ?? '',
        inputSchema: hostTool.inputSchema ?? { type: 'object', properties: {} },
        idempotent: Boolean(hostTool.idempotent),
        execute: hostTool.execute,
      });
    }

    return {
      skillsDir: this.skillsDir,
      skills: loaded.map((skill, idx) => ({
        id: skillIds[idx],
        name: skill.name,
        description: skill.description,
        instructions: skill.instructions,
        path: skillPaths[idx],
        filePath: skillPaths[idx],
      })),
      instructions: adapter.instructions,
      tools: normalizedTools,
    };
  }

  private ensureDirs(): void {
    mkdirSync(this.agentDir, { recursive: true });
    mkdirSync(this.checkpointsDir, { recursive: true });
  }

  private writeConfigFile(cfg: AgentConfig): void {
    this.ensureDirs();
    writeFileAtomic(this.configPath, `${JSON.stringify(cfg, null, 2)}\n`, 0o600);
  }

  private normalizeConfig(raw: Partial<AgentConfig>): AgentConfig {
    const legacyBaseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/, '') : '';
    const legacyApiKey = typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '';
    const legacyModel = typeof raw.model === 'string' ? raw.model.trim() : '';

    let activeProvider: ProviderId =
      typeof raw.activeProvider === 'string' && isValidProviderId(raw.activeProvider)
        ? raw.activeProvider
        : legacyBaseUrl
          ? 'custom'
          : legacyApiKey
            ? 'gateway'
            : defaultProviderIdFromEnv();

    const rawProviders =
      raw.providers && typeof raw.providers === 'object' && !Array.isArray(raw.providers)
        ? raw.providers
        : {};

    const providers: Partial<Record<ProviderId, ProviderCredentialEntry>> = {};
    for (const preset of PROVIDER_PRESETS) {
      const entry = rawProviders[preset.id];
      if (!entry || typeof entry !== 'object') continue;
      const cleanEntry: ProviderCredentialEntry = {};
      if (typeof entry.apiKey === 'string' && entry.apiKey.trim()) {
        cleanEntry.apiKey = entry.apiKey.trim();
      }
      if (typeof entry.baseUrl === 'string' && entry.baseUrl.trim()) {
        cleanEntry.baseUrl = entry.baseUrl.trim().replace(/\/+$/, '');
      }
      if (typeof entry.model === 'string' && entry.model.trim()) {
        cleanEntry.model = entry.model.trim();
      }
      if (entry.oauth && typeof entry.oauth === 'object' && typeof entry.oauth.accessToken === 'string') {
        cleanEntry.oauth = {
          accessToken: entry.oauth.accessToken,
          ...(typeof entry.oauth.refreshToken === 'string' ? { refreshToken: entry.oauth.refreshToken } : {}),
          ...(typeof entry.oauth.accountId === 'string' ? { accountId: entry.oauth.accountId } : {}),
          ...(typeof entry.oauth.expiresAt === 'number' ? { expiresAt: entry.oauth.expiresAt } : {}),
        };
      }
      if (Object.keys(cleanEntry).length > 0) {
        providers[preset.id] = cleanEntry;
      }
    }

    // Migrate legacy flat config into active provider vault slot if absent
    const activeEntry = providers[activeProvider] ?? {};
    if (legacyApiKey && !activeEntry.apiKey) {
      activeEntry.apiKey = legacyApiKey;
    }
    if (legacyBaseUrl && !activeEntry.baseUrl) {
      activeEntry.baseUrl = legacyBaseUrl;
    }
    if (legacyModel && !activeEntry.model) {
      activeEntry.model = legacyModel;
    }
    if (Object.keys(activeEntry).length > 0) {
      providers[activeProvider] = activeEntry;
    }

    const activePreset = getProviderPreset(activeProvider);
    const resolvedBaseUrl = activeEntry.baseUrl ?? activePreset.defaultBaseUrl;
    const resolvedModel = activeEntry.model ?? (legacyModel || activePreset.defaultModel);
    const resolvedKey = activeEntry.apiKey ?? '';

    const rawOnboarding =
      raw.onboarding && typeof raw.onboarding === 'object' ? raw.onboarding : undefined;
    const onboarding: ZeroOnboardingState = {
      completed: Boolean(rawOnboarding?.completed),
      completedAt:
        typeof rawOnboarding?.completedAt === 'string' ? rawOnboarding.completedAt : null,
      userNickname:
        typeof rawOnboarding?.userNickname === 'string' ? rawOnboarding.userNickname.trim() : '',
      selfCheckAnswers:
        rawOnboarding?.selfCheckAnswers &&
        typeof rawOnboarding.selfCheckAnswers === 'object' &&
        !Array.isArray(rawOnboarding.selfCheckAnswers)
          ? Object.fromEntries(
              Object.entries(rawOnboarding.selfCheckAnswers).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string',
              ),
            )
          : {},
    };

    return {
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Zero',
      activeProvider,
      model: resolvedModel,
      apiKey: resolvedKey,
      baseUrl: resolvedBaseUrl,
      persona: typeof raw.persona === 'string' ? raw.persona.trim() : '',
      memoryReflectModel:
        typeof raw.memoryReflectModel === 'string' ? raw.memoryReflectModel.trim() : '',
      onboarding,
      providers,
    };
  }

  getConfig(): AgentConfig {
    if (!existsSync(this.configPath)) {
      return this.normalizeConfig({});
    }
    try {
      const raw = JSON.parse(readFileSync(this.configPath, 'utf8')) as Partial<AgentConfig>;
      return this.normalizeConfig(raw);
    } catch {
      return this.normalizeConfig({});
    }
  }

  getProviderEntry(providerId: ProviderId): ProviderCredentialEntry {
    return this.getConfig().providers?.[providerId] ?? {};
  }

  resolveProviderApiKey(providerId: ProviderId): { apiKey: string; source: 'stored' | 'env' | 'none' } {
    const entry = this.getProviderEntry(providerId);
    if (entry.apiKey?.trim()) {
      return { apiKey: entry.apiKey.trim(), source: 'stored' };
    }
    const preset = getProviderPreset(providerId);
    for (const envName of preset.envVars) {
      const val = process.env[envName]?.trim();
      if (val) {
        return { apiKey: val, source: 'env' };
      }
    }
    return { apiKey: '', source: 'none' };
  }

  resolveProviderOAuth(providerId: ProviderId): ProviderOAuthCredentials | null {
    const oauth = this.getProviderEntry(providerId).oauth;
    return oauth?.accessToken ? oauth : null;
  }

  resolveProviderBaseUrl(providerId: ProviderId): string {
    const preset = getProviderPreset(providerId);
    const entry = this.getProviderEntry(providerId);
    return (entry.baseUrl ?? '').trim() || preset.defaultBaseUrl;
  }

  resolveProviderModel(providerId: ProviderId): string {
    const preset = getProviderPreset(providerId);
    const entry = this.getProviderEntry(providerId);
    return (entry.model ?? '').trim() || preset.defaultModel;
  }

  isProviderConfigured(providerId: ProviderId): boolean {
    const cfg = this.getConfig();
    const preset = getProviderPreset(providerId);
    const entry = cfg.providers?.[providerId];
    if (preset.authMode === 'oauth_pkce' || preset.authMode === 'oauth_device') {
      return Boolean(entry?.oauth?.accessToken);
    }
    if (preset.authMode === 'optional_key') {
      const baseUrl = this.resolveProviderBaseUrl(providerId);
      const { apiKey } = this.resolveProviderApiKey(providerId);
      return Boolean(apiKey || (baseUrl && (entry !== undefined || cfg.activeProvider === providerId)));
    }
    const baseUrl = this.resolveProviderBaseUrl(providerId);
    const { apiKey } = this.resolveProviderApiKey(providerId);
    if (apiKey) return true;
    return Boolean(providerId === 'custom' && baseUrl && isLoopbackUrl(baseUrl));
  }

  getResolvedApiKey(): string {
    const cfg = this.getConfig();
    return this.resolveProviderApiKey(cfg.activeProvider).apiKey;
  }

  getPublicProviders(): ProviderPublicState[] {
    const cfg = this.getConfig();
    return PROVIDER_PRESETS.map((preset) => {
      const entry = cfg.providers?.[preset.id];
      const baseUrl = (entry?.baseUrl ?? '').trim() || preset.defaultBaseUrl;
      const model = (entry?.model ?? '').trim() || preset.defaultModel;

      let source: ProviderCredentialSource = 'none';
      let keyPreview: string | null = null;
      let accountId: string | null = null;
      let configured = false;

      if (preset.authMode === 'oauth_pkce' || preset.authMode === 'oauth_device') {
        if (entry?.oauth?.accessToken) {
          source = 'oauth';
          configured = true;
          accountId = entry.oauth.accountId ?? null;
          keyPreview = maskSecret(entry.oauth.accessToken);
        }
      } else {
        const resolved = this.resolveProviderApiKey(preset.id);
        if (resolved.source === 'stored') {
          source = 'stored';
          configured = true;
          keyPreview = maskSecret(resolved.apiKey);
        } else if (resolved.source === 'env') {
          source = 'env';
          configured = true;
          keyPreview = '环境变量已配置';
        } else if (
          (preset.authMode === 'optional_key' && (entry !== undefined || cfg.activeProvider === preset.id)) ||
          (preset.id === 'custom' && baseUrl && isLoopbackUrl(baseUrl))
        ) {
          source = 'local';
          configured = true;
        }
      }

      return {
        id: preset.id,
        label: preset.label,
        authMode: preset.authMode,
        defaultBaseUrl: preset.defaultBaseUrl,
        defaultModel: preset.defaultModel,
        suggestedModels: preset.suggestedModels,
        editableBaseUrl: preset.editableBaseUrl,
        baseUrl,
        model,
        configured,
        source,
        keyPreview,
        accountId,
      };
    });
  }

  getPublicConfig(): AgentPublicConfig {
    const cfg = this.getConfig();
    const providers = this.getPublicProviders();
    const activeState =
      providers.find((p) => p.id === cfg.activeProvider) ?? providers[0];
    const providerKind: AgentProviderKind =
      cfg.activeProvider === 'gateway'
        ? 'gateway'
        : cfg.activeProvider === 'codex'
          ? 'codex'
          : cfg.activeProvider === 'grok'
            ? 'grok'
            : 'custom';

    return {
      name: cfg.name,
      activeProvider: cfg.activeProvider,
      model: activeState.model,
      baseUrl: activeState.baseUrl,
      persona: cfg.persona ?? '',
      memoryReflectModel: cfg.memoryReflectModel ?? '',
      onboarding: cfg.onboarding ?? {
        completed: false,
        completedAt: null,
        userNickname: '',
        selfCheckAnswers: {},
      },
      hasApiKey: activeState.configured,
      apiKeyPreview: activeState.keyPreview,
      providerKind,
      providers,
    };
  }

  updateProvider(
    providerId: ProviderId,
    patch: UpdateProviderPatch,
    options?: { setActive?: boolean },
  ): AgentConfig {
    const prev = this.getConfig();
    const providers: Partial<Record<ProviderId, ProviderCredentialEntry>> = {
      ...(prev.providers ?? {}),
    };
    const preset = getProviderPreset(providerId);
    const existing: ProviderCredentialEntry = { ...(providers[providerId] ?? {}) };

    if (patch.clearApiKey) {
      delete existing.apiKey;
    } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
      existing.apiKey = patch.apiKey.trim();
    }

    if (typeof patch.baseUrl === 'string') {
      const cleanUrl = patch.baseUrl.trim().replace(/\/+$/, '');
      if (cleanUrl) {
        existing.baseUrl = cleanUrl;
      } else {
        delete existing.baseUrl;
      }
    }

    if (typeof patch.model === 'string') {
      const cleanModel = patch.model.trim();
      if (cleanModel) {
        existing.model = cleanModel;
      } else {
        delete existing.model;
      }
    }

    if (patch.clearOAuth) {
      delete existing.oauth;
    } else if (patch.oauth) {
      existing.oauth = patch.oauth;
    }

    if (Object.keys(existing).length > 0) {
      providers[providerId] = existing;
    } else {
      delete providers[providerId];
    }

    const activeProvider = options?.setActive ? providerId : prev.activeProvider;
    const activeEntry = providers[activeProvider] ?? {};
    const activePreset = getProviderPreset(activeProvider);

    const next: AgentConfig = {
      name: prev.name,
      activeProvider,
      model: activeEntry.model ?? activePreset.defaultModel,
      apiKey: activeEntry.apiKey ?? '',
      baseUrl: activeEntry.baseUrl ?? activePreset.defaultBaseUrl,
      persona: prev.persona ?? '',
      memoryReflectModel: prev.memoryReflectModel ?? '',
      onboarding: prev.onboarding,
      providers,
    };

    // Ensure optional-key provider appears active once explicitly chosen
    if (options?.setActive && preset.authMode === 'optional_key' && !providers[providerId]) {
      providers[providerId] = { model: next.model, baseUrl: next.baseUrl };
    }

    this.writeConfigFile(next);
    return next;
  }

  setActiveProvider(providerId: ProviderId): AgentConfig {
    return this.updateProvider(providerId, {}, { setActive: true });
  }

  updateConfig(
    patch: Partial<AgentConfig> & {
      providerId?: ProviderId;
      clearApiKey?: boolean;
      clearOAuth?: boolean;
    },
  ): AgentConfig {
    const prev = this.getConfig();
    const targetProvider: ProviderId =
      patch.providerId && isValidProviderId(patch.providerId)
        ? patch.providerId
        : patch.activeProvider && isValidProviderId(patch.activeProvider)
          ? patch.activeProvider
          : prev.activeProvider;

    const updated = this.updateProvider(
      targetProvider,
      {
        ...(typeof patch.apiKey === 'string' && patch.apiKey.trim()
          ? { apiKey: patch.apiKey }
          : {}),
        ...(patch.clearApiKey ? { clearApiKey: true } : {}),
        ...(typeof patch.baseUrl === 'string' ? { baseUrl: patch.baseUrl } : {}),
        ...(typeof patch.model === 'string' ? { model: patch.model } : {}),
        ...(patch.clearOAuth ? { clearOAuth: true } : {}),
      },
      {
        setActive:
          Boolean(patch.activeProvider && isValidProviderId(patch.activeProvider)) ||
          patch.providerId === targetProvider,
      },
    );

    const next: AgentConfig = {
      ...updated,
      name:
        typeof patch.name === 'string'
          ? patch.name.trim() || 'Zero'
          : updated.name,
      persona:
        typeof patch.persona === 'string'
          ? patch.persona.trim()
          : updated.persona ?? '',
      memoryReflectModel:
        typeof patch.memoryReflectModel === 'string'
          ? patch.memoryReflectModel.trim()
          : updated.memoryReflectModel ?? '',
      onboarding: patch.onboarding
        ? {
            completed: Boolean(patch.onboarding.completed),
            completedAt:
              patch.onboarding.completedAt ??
              (patch.onboarding.completed ? new Date().toISOString() : null),
            userNickname:
              typeof patch.onboarding.userNickname === 'string'
                ? patch.onboarding.userNickname.trim()
                : updated.onboarding?.userNickname ?? '',
            selfCheckAnswers:
              patch.onboarding.selfCheckAnswers ?? updated.onboarding?.selfCheckAnswers ?? {},
          }
        : updated.onboarding,
    };

    this.writeConfigFile(next);
    return next;
  }

  completeOnboarding(params: {
    name?: string;
    userNickname?: string;
    selfCheckAnswers?: Record<string, string>;
    skipped?: boolean;
  }): AgentConfig {
    const cleanName = typeof params.name === 'string' && params.name.trim() ? params.name.trim() : 'Zero';
    const nickname = typeof params.userNickname === 'string' ? params.userNickname.trim() : '';
    const answers = params.selfCheckAnswers ?? {};

    const updated = this.updateConfig({
      name: cleanName,
      onboarding: {
        completed: true,
        completedAt: new Date().toISOString(),
        userNickname: nickname,
        selfCheckAnswers: answers,
      },
    });

    if (nickname) {
      this.memoryEngine.rememberCard({
        title: '对你的称呼',
        content: `平时称呼用户为「${nickname}」。`,
        kind: 'preference',
        scope: 'global',
        provenance: 'user_confirmed',
        pinned: true,
      });
    }

    const answerLines: string[] = [];
    if (nickname) answerLines.push(`- 称呼：${nickname}`);
    for (const [k, v] of Object.entries(answers)) {
      if (!v.trim()) continue;
      answerLines.push(`- ${k}：${v.trim()}`);
      this.memoryEngine.rememberCard({
        title: k,
        content: v.trim(),
        kind: 'preference',
        scope: 'global',
        provenance: 'user_confirmed',
        pinned: false,
      });
    }

    if (answerLines.length > 0) {
      this.memoryEngine.updateSoulAndUser({
        user: ['# 关于你', '', ...answerLines, ''].join('\n'),
      });
    }

    return updated;
  }

  private readSessionMeta(): SessionMeta {
    if (!existsSync(this.sessionPath)) {
      return { fxSessionId: null, acpSessionId: null };
    }
    try {
      const raw = JSON.parse(readFileSync(this.sessionPath, 'utf8')) as Partial<SessionMeta>;
      return {
        fxSessionId:
          typeof raw.fxSessionId === 'string' && raw.fxSessionId.trim()
            ? raw.fxSessionId.trim()
            : null,
        acpSessionId:
          typeof raw.acpSessionId === 'string' && raw.acpSessionId.trim()
            ? raw.acpSessionId.trim()
            : null,
      };
    } catch {
      return { fxSessionId: null, acpSessionId: null };
    }
  }

  private writeSessionMeta(meta: SessionMeta): void {
    this.ensureDirs();
    writeFileAtomic(this.sessionPath, `${JSON.stringify(meta, null, 2)}\n`, 0o600);
  }

  getFxSessionId(): string | null {
    return this.readSessionMeta().fxSessionId;
  }

  setFxSessionId(fxSessionId: string | null): void {
    const prev = this.readSessionMeta();
    this.writeSessionMeta({ ...prev, fxSessionId });
  }

  getAcpSessionId(): string | null {
    return this.readSessionMeta().acpSessionId ?? null;
  }

  setAcpSessionId(acpSessionId: string | null): void {
    const prev = this.readSessionMeta();
    this.writeSessionMeta({ ...prev, acpSessionId });
  }

  listMessages(limit?: number): AgentMessage[] {
    if (!existsSync(this.messagesPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.messagesPath, 'utf8'));
      if (!Array.isArray(parsed)) return [];
      const items = parsed.filter(
        (m): m is AgentMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string',
      );
      if (typeof limit === 'number' && limit > 0 && items.length > limit) {
        return items.slice(items.length - limit);
      }
      return items;
    } catch {
      return [];
    }
  }

  private saveMessages(messages: AgentMessage[]): void {
    this.ensureDirs();
    const bounded =
      messages.length > MAX_MESSAGES
        ? messages.slice(messages.length - MAX_MESSAGES)
        : messages;
    writeFileAtomic(this.messagesPath, `${JSON.stringify(bounded, null, 2)}\n`, 0o600);
  }

  appendMessage(message: AgentMessage): AgentMessage {
    const messages = this.listMessages();
    messages.push(message);
    this.saveMessages(messages);
    return message;
  }

  markAllRead(): number {
    const messages = this.listMessages();
    let changed = false;
    const next = messages.map((msg) => {
      if (!msg.read) {
        changed = true;
        return { ...msg, read: true };
      }
      return msg;
    });
    if (changed) {
      this.saveMessages(next);
    }
    return 0;
  }

  getUnreadCount(): number {
    return this.listMessages().filter((msg) => msg.role === 'assistant' && !msg.read).length;
  }

  searchMessages(query: string): AgentMessage[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return this.listMessages();
    return this.listMessages().filter((msg) => msg.content.toLowerCase().includes(needle));
  }

  clearHistory(): void {
    this.saveMessages([]);
    this.writeSessionMeta({ fxSessionId: null, acpSessionId: null });
  }

  getAvatar(): { path: string; mime: string; mtimeMs: number } | null {
    if (!existsSync(this.agentDir)) return null;
    for (const name of readdirSync(this.agentDir)) {
      if (!/^avatar\.(jpg|jpeg|png|webp|avif|heic|gif)$/i.test(name)) continue;
      const ext = extname(name).toLowerCase();
      const mime = AVATAR_MIME_BY_EXT[ext];
      if (!mime) continue;
      const full = join(this.agentDir, name);
      const st = statSync(full);
      if (st.isFile()) {
        return { path: full, mime, mtimeMs: st.mtimeMs };
      }
    }
    return null;
  }

  clearAvatar(): void {
    if (!existsSync(this.agentDir)) return;
    for (const name of readdirSync(this.agentDir)) {
      if (/^avatar\.(jpg|jpeg|png|webp|avif|heic|gif)$/i.test(name)) {
        unlinkSync(join(this.agentDir, name));
      }
    }
  }

  async saveAvatar(bytes: Buffer, contentType: string): Promise<{ url: string; updatedAt: number }> {
    const rawMime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    const ext = AVATAR_EXT_BY_MIME[rawMime];
    if (!ext) {
      throw new Error('Unsupported avatar image format');
    }
    if (bytes.length === 0) {
      throw new Error('Empty avatar payload');
    }
    if (bytes.length > MAX_AVATAR_BYTES) {
      throw new Error('Avatar exceeds 15 MB limit');
    }
    this.ensureDirs();
    this.clearAvatar();
    let finalDest = join(this.agentDir, `avatar${ext}`);
    writeFileSync(finalDest, bytes);

    if (ext === '.heic') {
      const jpgDest = join(this.agentDir, 'avatar.jpg');
      try {
        await execFileAsync(
          'sips',
          ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', '-Z', '1024', finalDest, '--out', jpgDest],
          { timeout: 15_000 },
        );
        if (existsSync(jpgDest)) {
          unlinkSync(finalDest);
          finalDest = jpgDest;
        }
      } catch {
        // Keep original HEIC if sips unavailable
      }
    }

    const updatedAt = Math.round(statSync(finalDest).mtimeMs);
    return { url: `/api/agent/avatar?v=${updatedAt}`, updatedAt };
  }

  /* =========================================================================
     Spaces & Project Threads Persistence
     ========================================================================= */

  private ensureThreadsDir(): void {
    this.ensureDirs();
    mkdirSync(this.threadsDir, { recursive: true });
  }

  listSpaces(): AgentSpaceGroup[] {
    if (!existsSync(this.spacesPath)) {
      const now = new Date().toISOString();
      const seeded: AgentSpaceGroup[] = DEFAULT_SPACE_GROUPS.map((g) => ({
        id: g.id,
        name: g.name,
        createdAt: now,
      }));
      this.ensureDirs();
      writeFileAtomic(this.spacesPath, `${JSON.stringify(seeded, null, 2)}\n`, 0o600);
      return seeded;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.spacesPath, 'utf8'));
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter(
          (item): item is AgentSpaceGroup =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof item.id === 'string' &&
            typeof item.name === 'string',
        );
      }
    } catch {
      // Fall through to seed defaults
    }
    const now = new Date().toISOString();
    return DEFAULT_SPACE_GROUPS.map((g) => ({ id: g.id, name: g.name, createdAt: now }));
  }

  createSpace(rawName: string): AgentSpaceGroup {
    const name = rawName.trim().slice(0, 40);
    if (!name) {
      throw new Error('专题空间名称不能为空');
    }
    const spaces = this.listSpaces();
    const created: AgentSpaceGroup = {
      id: `sp_${randomUUID().slice(0, 8)}`,
      name,
      createdAt: new Date().toISOString(),
    };
    spaces.push(created);
    this.ensureDirs();
    writeFileAtomic(this.spacesPath, `${JSON.stringify(spaces, null, 2)}\n`, 0o600);
    return created;
  }

  private threadFilePath(threadId: string): string {
    const safe = threadId.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!safe) throw new Error('Invalid threadId');
    return join(this.threadsDir, `${safe}.json`);
  }

  private summarizeThread(record: AgentThreadRecord): AgentThreadSummary {
    const last = record.messages[record.messages.length - 1];
    const artifactCount = record.messages.reduce(
      (sum, m) => sum + (m.attachments?.length ?? 0),
      0,
    );
    return {
      id: record.id,
      spaceId: record.spaceId,
      title: record.title,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      unread: record.unread,
      messageCount: record.messages.length,
      lastPreview: last ? last.content.replace(/\s+/g, ' ').slice(0, 80) : '',
      artifactCount,
    };
  }

  private writeThreadRecord(record: AgentThreadRecord): AgentThreadRecord {
    this.ensureThreadsDir();
    const bounded: AgentThreadRecord = {
      ...record,
      messages:
        record.messages.length > MAX_MESSAGES
          ? record.messages.slice(record.messages.length - MAX_MESSAGES)
          : record.messages,
    };
    writeFileAtomic(
      this.threadFilePath(record.id),
      `${JSON.stringify(bounded, null, 2)}\n`,
      0o600,
    );
    return bounded;
  }

  getThread(threadId: string): AgentThreadRecord | null {
    try {
      const file = this.threadFilePath(threadId);
      if (!existsSync(file)) return null;
      const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<AgentThreadRecord>;
      if (!raw || typeof raw.id !== 'string' || typeof raw.spaceId !== 'string') return null;
      const messages = Array.isArray(raw.messages) ? raw.messages : [];
      const record: AgentThreadRecord = {
        id: raw.id,
        spaceId: raw.spaceId,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : '未命名专题',
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
        unread: Boolean(raw.unread),
        acpSessionId: typeof raw.acpSessionId === 'string' ? raw.acpSessionId : null,
        messages,
        messageCount: messages.length,
        lastPreview: '',
        artifactCount: 0,
      };
      const summary = this.summarizeThread(record);
      return { ...record, ...summary };
    } catch {
      return null;
    }
  }

  listThreads(): AgentThreadSummary[] {
    this.ensureThreadsDir();
    const results: AgentThreadSummary[] = [];
    for (const file of readdirSync(this.threadsDir)) {
      if (!file.endsWith('.json')) continue;
      const rec = this.getThread(file.slice(0, -5));
      if (rec) results.push(this.summarizeThread(rec));
    }
    results.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return results;
  }

  createThread(params: { spaceId?: string; title?: string }): AgentThreadRecord {
    const spaces = this.listSpaces();
    const space = spaces.find((s) => s.id === params.spaceId) ?? spaces[0];
    const now = new Date().toISOString();
    const title = (params.title ?? '').trim().slice(0, 60) || '新专题';
    const record: AgentThreadRecord = {
      id: `th_${randomUUID().slice(0, 10)}`,
      spaceId: space.id,
      title,
      createdAt: now,
      updatedAt: now,
      unread: false,
      acpSessionId: null,
      messages: [],
      messageCount: 0,
      lastPreview: '',
      artifactCount: 0,
    };
    return this.writeThreadRecord(record);
  }

  deleteThread(threadId: string): boolean {
    try {
      const file = this.threadFilePath(threadId);
      if (!existsSync(file)) return false;
      unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  }

  appendThreadMessage(
    threadId: string,
    message: AgentMessage,
    opts?: { markUnread?: boolean },
  ): AgentThreadRecord | null {
    const rec = this.getThread(threadId);
    if (!rec) return null;
    const nextMsg: AgentMessage = { ...message, threadId };
    rec.messages.push(nextMsg);
    rec.updatedAt = nextMsg.createdAt || new Date().toISOString();
    if (opts?.markUnread) rec.unread = true;
    const summary = this.summarizeThread(rec);
    return this.writeThreadRecord({ ...rec, ...summary });
  }

  markThreadRead(threadId: string): AgentThreadRecord | null {
    const rec = this.getThread(threadId);
    if (!rec) return null;
    if (!rec.unread) return rec;
    rec.unread = false;
    return this.writeThreadRecord(rec);
  }

  setThreadAcpSessionId(threadId: string, acpSessionId: string | null): void {
    const rec = this.getThread(threadId);
    if (!rec) return;
    rec.acpSessionId = acpSessionId;
    this.writeThreadRecord(rec);
  }

  close(): void {
    this.memoryEngine.close();
  }

  saveInputAttachment(rawFileName: string, bytes: Buffer): AgentAttachment {
    if (bytes.length === 0) {
      throw new Error('附件内容为空');
    }
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw new Error('附件超过 25 MB 限制');
    }
    this.seedSpaceFiles();
    const cleanedBase = basename(rawFileName || 'attachment.bin').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_');
    const stamp = Date.now().toString(36);
    const finalName = `${stamp}-${cleanedBase || 'file.bin'}`;
    const relPath = `input/${finalName}`;
    const fullPath = join(this.spaceDirValue, relPath);
    mkdirSync(join(this.spaceDirValue, 'input'), { recursive: true });
    writeFileSync(fullPath, bytes);
    const kind: AgentAttachment['kind'] = isImageExtension(fullPath) ? 'image' : 'file';
    return {
      id: `att_${randomUUID().slice(0, 8)}`,
      kind,
      name: cleanedBase || finalName,
      relPath,
      url: `/api/space/file?path=${encodeURIComponent(relPath)}`,
      mime: lookupMimeType(fullPath),
      sizeBytes: bytes.length,
    };
  }
}
