export type ProviderId =
  | 'openrouter'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'gateway'
  | 'codex'
  | 'grok'
  | 'ollama'
  | 'lmstudio'
  | 'custom';

export type ProviderAuthMode = 'api_key' | 'oauth_pkce' | 'oauth_device' | 'optional_key';

export type ProviderCredentialSource = 'stored' | 'env' | 'oauth' | 'local' | 'none';

export interface ProviderOAuthCredentials {
  accessToken: string;
  refreshToken?: string;
  accountId?: string;
  expiresAt?: number;
}

export interface ProviderCredentialEntry {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  oauth?: ProviderOAuthCredentials;
}

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  authMode: ProviderAuthMode;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: readonly string[];
  envVars: readonly string[];
  editableBaseUrl: boolean;
}

export interface ProviderPublicState {
  id: ProviderId;
  label: string;
  authMode: ProviderAuthMode;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: readonly string[];
  editableBaseUrl: boolean;
  baseUrl: string;
  model: string;
  configured: boolean;
  source: ProviderCredentialSource;
  keyPreview: string | null;
  accountId: string | null;
}

export type AgentRunState = 'idle' | 'thinking' | 'acting' | 'error';

export type AgentProviderKind = 'gateway' | 'custom' | 'codex' | 'grok';

export interface ZeroOnboardingState {
  completed: boolean;
  completedAt: string | null;
  userNickname: string;
  selfCheckAnswers: Record<string, string>;
}

export interface AgentConfig {
  name: string;
  activeProvider: ProviderId;
  model: string;
  apiKey: string;
  baseUrl?: string;
  persona?: string;
  memoryReflectModel?: string;
  onboarding?: ZeroOnboardingState;
  providers?: Partial<Record<ProviderId, ProviderCredentialEntry>>;
}

export interface AgentPublicConfig {
  name: string;
  activeProvider: ProviderId;
  model: string;
  baseUrl: string;
  persona: string;
  memoryReflectModel: string;
  onboarding: ZeroOnboardingState;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
  providerKind: AgentProviderKind;
  providers: ProviderPublicState[];
}

export interface AgentToolTrace {
  id: string;
  tool: string;
  summary: string;
  ok: boolean;
  elapsedMs: number;
}

export interface AgentAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  relPath: string;
  url: string;
  mime?: string;
  sizeBytes?: number;
}

export type MemoryCardKind = 'constraint' | 'preference' | 'relational' | 'fact' | 'foresight';

export type MemoryProvenance =
  | 'user_confirmed'
  | 'user_explicit'
  | 'screen_observed'
  | 'agent_inferred'
  | 'external_untrusted';

export type MemoryCardStatus = 'active' | 'tentative' | 'superseded' | 'expired' | 'forgotten';

export interface MemoryCard {
  id: string;
  title: string;
  content: string;
  kind: MemoryCardKind;
  scope: string;
  provenance: MemoryProvenance;
  status: MemoryCardStatus;
  pinned: boolean;
  confidence: number;
  evidenceCount: number;
  recallCount: number;
  validFrom: string;
  validUntil: string | null;
  createdAt: string;
  updatedAt: string;
  supersededBy: string | null;
  sourceAnchor: string | null;
  verbatimQuote: string | null;
  relPath: string;
}

export interface MemoryReceipt {
  id: string;
  action: 'remembered' | 'updated' | 'forgotten';
  cardId: string;
  title: string;
  summary: string;
  previousContent?: string;
  supersededCardId?: string | null;
  undoable: boolean;
}

export interface AgentEchoThreadRef {
  threadId: string;
  spaceId: string;
  spaceName: string;
  title: string;
  summary: string;
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  kind: 'chat' | 'hi' | 'inbox';
  read: boolean;
  threadId?: string;
  toolCalls?: AgentToolTrace[];
  attachments?: AgentAttachment[];
  echoThread?: AgentEchoThreadRef;
  memoryReceipts?: MemoryReceipt[];
  error?: string;
}

export interface AgentSpaceGroup {
  id: string;
  name: string;
  createdAt: string;
}

export interface AgentThreadSummary {
  id: string;
  spaceId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  unread: boolean;
  messageCount: number;
  lastPreview: string;
  artifactCount: number;
}

export interface AgentThreadRecord extends AgentThreadSummary {
  acpSessionId?: string | null;
  messages: AgentMessage[];
}

export type ReminderSchedule =
  | { kind: 'once'; runAt: string }
  | { kind: 'interval'; everyMinutes: number };

export interface AgentReminder {
  id: string;
  title: string;
  prompt: string;
  schedule: ReminderSchedule;
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
}

export interface AgentSkillSummary {
  id: string;
  name: string;
  description: string;
  instructions: string;
  path: string;
  filePath: string;
}

export interface AgentMemorySnapshot {
  identity: string;
  memory: string;
  identityPath: string;
  memoryPath: string;
}

export type AgentRuntimeEngine = 'fx-acp-container' | 'fx-acp-local' | 'libfx';

export interface AgentRuntimeCapabilities {
  subagents: boolean;
  compaction: boolean;
  steering: boolean;
  containerRoot: boolean;
  nativeShell: boolean;
}

export interface AgentStatusSnapshot {
  state: AgentRunState;
  configured: boolean;
  activeProvider: ProviderId;
  providerLabel: string;
  name: string;
  model: string;
  hasAvatar: boolean;
  avatarUrl: string | null;
  activeTurnId: string | null;
  previewText: string;
  activeTool: string | null;
  inboxCount: number;
  queuedCount: number;
  lastError: string | null;
  runtimeEngine?: AgentRuntimeEngine;
  runtimeVersion?: string | null;
  capabilities?: AgentRuntimeCapabilities;
  compacting?: boolean;
}

export interface DesktopWindowSummary {
  key: string;
  appId: string;
  title: string;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
  fullscreen: boolean;
  pinned?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AgentWindowAction {
  action: 'focus' | 'snap' | 'maximize' | 'unmaximize' | 'fullscreen' | 'minimize' | 'pin' | 'close';
  target?: string;
  side?: 'left' | 'right' | 'center';
}

export interface DesktopNotification {
  id: string;
  title: string;
  body?: string;
  tone: 'info' | 'success' | 'warning';
  createdAt: string;
}

export interface VaultCapturePromptPayload {
  promptId: string;
  domain: string;
  label: string;
  username: string;
  url: string;
  isUpdate: boolean;
  existingId?: string;
}

export interface VaultAutofillOfferPayload {
  offerId: string;
  domain: string;
  targetUrl: string;
  credentials: Array<{
    id: string;
    label: string;
    username: string;
  }>;
}

export type AgentStreamEvent =
  | { type: 'agent.status'; status: AgentStatusSnapshot }
  | { type: 'agent.delta'; turnId: string; text: string; threadId?: string }
  | { type: 'agent.thought'; turnId: string; text: string; threadId?: string }
  | { type: 'agent.compaction'; turnId: string; phase: 'start' | 'end'; message?: string; threadId?: string }
  | {
      type: 'agent.tool';
      turnId: string;
      phase: 'start' | 'end';
      tool: string;
      summary?: string;
      ok?: boolean;
      elapsedMs?: number;
      threadId?: string;
    }
  | { type: 'agent.message'; message: AgentMessage; threadId?: string }
  | { type: 'agent.threads.updated'; spaces: AgentSpaceGroup[]; threads: AgentThreadSummary[] }
  | { type: 'agent.memory.updated'; revision: number }
  | { type: 'agent.inbox'; unreadCount: number; messageId?: string }
  | { type: 'agent.approval.requested'; request: ApprovalRequest }
  | { type: 'agent.approval.resolved'; id: string; decision: 'approve' | 'deny' }
  | { type: 'agent.handoff'; active: boolean; reason: string; app?: string; url?: string }
  | { type: 'agent.window_action'; action: AgentWindowAction }
  | { type: 'agent.notify'; notification: DesktopNotification }
  | { type: 'vault.capture_prompt'; prompt: VaultCapturePromptPayload }
  | { type: 'vault.autofill_offer'; offer: VaultAutofillOfferPayload };

export interface ExternalMcpServerConfig {
  id: string;
  name: string;
  transport: 'http' | 'stdio';
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  enabled: boolean;
  lastError?: string | null;
  toolCount?: number;
}

export type ApprovalRiskKind = 'delete' | 'payment' | 'install' | 'outbound' | 'privileged';

export type ApprovalPolicyMode = 'strict' | 'permissive' | 'full-access';

export interface ApprovalRequest {
  id: string;
  tool: string;
  risk: ApprovalRiskKind;
  title: string;
  summary: string;
  target?: string;
  createdAt: string;
}

export type VaultCredentialKind = 'login' | 'token' | 'note';

export interface VaultCredentialSummary {
  id: string;
  label: string;
  domain: string;
  username: string;
  kind: VaultCredentialKind;
  updatedAt: string;
}

export interface AgentHandoffState {
  active: boolean;
  reason: string;
  app?: string;
  url?: string;
}
