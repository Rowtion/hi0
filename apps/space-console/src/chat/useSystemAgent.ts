import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type {
  ApprovalDecision,
  ApprovalRequest,
  HandoffState,
} from './security-helpers';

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

export interface AgentEchoThreadRef {
  threadId: string;
  spaceId: string;
  spaceName: string;
  title: string;
  summary: string;
}

export interface ZeroOnboardingState {
  completed: boolean;
  completedAt: string | null;
  userNickname: string;
  selfCheckAnswers: Record<string, string>;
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

export interface AgentChatMessage {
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
  messages: AgentChatMessage[];
}

export interface AgentStatusPayload {
  state: 'idle' | 'thinking' | 'acting' | 'error';
  configured: boolean;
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
  runtimeEngine?: 'fx-acp-container' | 'fx-acp-local' | 'libfx';
  runtimeVersion?: string | null;
  compacting?: boolean;
}

export interface AgentWindowActionPayload {
  action: 'focus' | 'snap' | 'maximize' | 'unmaximize' | 'fullscreen' | 'minimize' | 'pin' | 'close';
  target?: string;
  side?: 'left' | 'right' | 'center';
}

export interface DesktopNotificationPayload {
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

type AgentWsEvent =
  | { type: 'agent.status'; status: AgentStatusPayload }
  | { type: 'agent.delta'; turnId: string; text: string; threadId?: string }
  | { type: 'agent.thought'; turnId: string; text: string; threadId?: string }
  | { type: 'agent.compaction'; turnId: string; phase: 'start' | 'end'; message?: string; threadId?: string }
  | { type: 'agent.message'; message: AgentChatMessage; threadId?: string }
  | { type: 'agent.threads.updated'; spaces: AgentSpaceGroup[]; threads: AgentThreadSummary[] }
  | { type: 'agent.memory.updated'; revision: number }
  | { type: 'agent.inbox'; unreadCount: number; messageId?: string }
  | { type: 'agent.approval.requested'; request: ApprovalRequest }
  | { type: 'agent.approval.resolved'; id: string; decision: ApprovalDecision }
  | { type: 'agent.handoff'; active: boolean; reason?: string; app?: string; url?: string }
  | { type: 'agent.window_action'; action: AgentWindowActionPayload }
  | { type: 'agent.notify'; notification: DesktopNotificationPayload }
  | { type: 'vault.capture_prompt'; prompt: VaultCapturePromptPayload }
  | { type: 'vault.autofill_offer'; offer: VaultAutofillOfferPayload };

export interface UseSystemAgentCallbacks {
  enabled: boolean;
  agentRevision?: number;
  onApprovalRequested?: (request: ApprovalRequest) => void;
  onApprovalResolved?: (id: string, decision: ApprovalDecision) => void;
  onHandoffEvent?: (handoff: HandoffState) => void;
  onWindowAction?: (action: AgentWindowActionPayload) => void;
  onNotify?: (notification: DesktopNotificationPayload) => void;
  onVaultCapturePrompt?: (prompt: VaultCapturePromptPayload) => void;
  onVaultAutofillOffer?: (offer: VaultAutofillOfferPayload) => void;
  onAgentBusyChange?: (busy: boolean) => void;
  onWsConnected?: () => void;
}

export interface SystemAgentController {
  connected: boolean;
  status: AgentStatusPayload;
  onboarding: ZeroOnboardingState;
  onboardingLoaded: boolean;
  memoryReflectModel: string;
  memoryRevision: number;
  dailyMessages: AgentChatMessage[];
  dailyPreviewText: string;
  dailyDraft: string;
  setDailyDraft: (next: string) => void;
  dailyAttachments: AgentAttachment[];
  addDailyAttachment: (att: AgentAttachment) => void;
  removeDailyAttachment: (id: string) => void;
  spaces: AgentSpaceGroup[];
  threads: AgentThreadSummary[];
  threadMessagesById: Record<string, AgentChatMessage[]>;
  threadPreviewById: Record<string, string>;
  threadDraftById: Record<string, string>;
  setThreadDraft: (threadId: string, next: string) => void;
  threadAttachmentsById: Record<string, AgentAttachment[]>;
  addThreadAttachment: (threadId: string, att: AgentAttachment) => void;
  removeThreadAttachment: (threadId: string, id: string) => void;
  sendError: string | null;
  clearSendError: () => void;
  refreshState: () => Promise<void>;
  loadThread: (threadId: string) => Promise<AgentThreadRecord | null>;
  createSpace: (name: string) => Promise<AgentSpaceGroup | null>;
  createThread: (spaceId: string, title?: string) => Promise<AgentThreadRecord | null>;
  deleteThread: (threadId: string) => Promise<boolean>;
  uploadFile: (file: File) => Promise<AgentAttachment | null>;
  captureDesktopScreenshot: () => Promise<AgentAttachment | null>;
  sendDailyMessage: (overrideContent?: string, opts?: { dialogOpen?: boolean }) => Promise<boolean>;
  sendThreadMessage: (
    threadId: string,
    overrideContent?: string,
    overrideAttachments?: AgentAttachment[],
  ) => Promise<boolean>;
  triggerHiTap: (opts?: { dialogOpen?: boolean }) => Promise<void>;
  cancelTurn: () => Promise<void>;
  markDailyRead: (dialogOpen: boolean) => Promise<void>;
  completeOnboarding: (params: {
    name?: string;
    userNickname?: string;
    selfCheckAnswers?: Record<string, string>;
    skipped?: boolean;
    avatarBlob?: Blob | null;
    avatarMime?: string;
  }) => Promise<boolean>;
  undoMemoryReceipt: (receipt: MemoryReceipt) => Promise<boolean>;
  saveMemoryReflectModel: (model: string) => Promise<boolean>;
}

const DEFAULT_STATUS: AgentStatusPayload = {
  state: 'idle',
  configured: false,
  name: 'Zero',
  model: 'anthropic/claude-sonnet-4-5',
  hasAvatar: false,
  avatarUrl: null,
  activeTurnId: null,
  previewText: '',
  activeTool: null,
  inboxCount: 0,
  queuedCount: 0,
  lastError: null,
};

const DEFAULT_ONBOARDING: ZeroOnboardingState = {
  completed: true,
  completedAt: null,
  userNickname: '',
  selfCheckAnswers: {},
};

function getDefaultSpaces(): AgentSpaceGroup[] {
  return [
    { id: 'sp-research', name: t('chat.defaultSpace.research'), createdAt: '' },
    { id: 'sp-miniapp', name: t('chat.defaultSpace.miniapp'), createdAt: '' },
    { id: 'sp-life', name: t('chat.defaultSpace.life'), createdAt: '' },
    { id: 'sp-dev', name: t('chat.defaultSpace.dev'), createdAt: '' },
  ];
}

export function useSystemAgent({
  enabled,
  agentRevision = 0,
  onApprovalRequested,
  onApprovalResolved,
  onHandoffEvent,
  onWindowAction,
  onNotify,
  onAgentBusyChange,
  onWsConnected,
  onVaultCapturePrompt,
  onVaultAutofillOffer,
}: UseSystemAgentCallbacks): SystemAgentController {
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState<AgentStatusPayload>(DEFAULT_STATUS);
  const [onboarding, setOnboarding] = useState<ZeroOnboardingState>(DEFAULT_ONBOARDING);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);
  const [memoryReflectModel, setMemoryReflectModel] = useState('');
  const [memoryRevision, setMemoryRevision] = useState(0);
  const [dailyMessages, setDailyMessages] = useState<AgentChatMessage[]>([]);
  const [dailyPreviewText, setDailyPreviewText] = useState('');
  const [dailyDraft, setDailyDraft] = useState('');
  const [dailyAttachments, setDailyAttachments] = useState<AgentAttachment[]>([]);
  const [spaces, setSpaces] = useState<AgentSpaceGroup[]>(() => getDefaultSpaces());
  const [threads, setThreads] = useState<AgentThreadSummary[]>([]);
  const [threadMessagesById, setThreadMessagesById] = useState<Record<string, AgentChatMessage[]>>({});
  const [threadPreviewById, setThreadPreviewById] = useState<Record<string, string>>({});
  const [threadDraftById, setThreadDraftById] = useState<Record<string, string>>({});
  const [threadAttachmentsById, setThreadAttachmentsById] = useState<Record<string, AgentAttachment[]>>({});
  const [sendError, setSendError] = useState<string | null>(null);

  const cbRef = useRef({
    onApprovalRequested,
    onApprovalResolved,
    onHandoffEvent,
    onWindowAction,
    onNotify,
    onAgentBusyChange,
    onWsConnected,
    onVaultCapturePrompt,
    onVaultAutofillOffer,
  });
  cbRef.current = {
    onApprovalRequested,
    onApprovalResolved,
    onHandoffEvent,
    onWindowAction,
    onNotify,
    onAgentBusyChange,
    onWsConnected,
    onVaultCapturePrompt,
    onVaultAutofillOffer,
  };

  const dailyDraftRef = useRef(dailyDraft);
  dailyDraftRef.current = dailyDraft;
  const dailyAttachmentsRef = useRef(dailyAttachments);
  dailyAttachmentsRef.current = dailyAttachments;
  const threadDraftRef = useRef(threadDraftById);
  threadDraftRef.current = threadDraftById;
  const threadAttachmentsRef = useRef(threadAttachmentsById);
  threadAttachmentsRef.current = threadAttachmentsById;

  const refreshState = useCallback(async () => {
    if (!enabled) return;
    try {
      const res = await fetch('/api/agent/state');
      if (!res.ok) return;
      const body = (await res.json()) as {
        ok: boolean;
        status?: AgentStatusPayload;
        config?: {
          onboarding?: ZeroOnboardingState;
          memoryReflectModel?: string;
        };
        messages?: AgentChatMessage[];
        spaces?: AgentSpaceGroup[];
        threads?: AgentThreadSummary[];
      };
      if (!body.ok) return;
      setConnected(true);
      if (body.status) {
        setStatus(body.status);
        setDailyPreviewText(body.status.previewText ?? '');
      }
      if (body.config) {
        if (body.config.onboarding) {
          setOnboarding(body.config.onboarding);
        }
        setOnboardingLoaded(true);
        if (typeof body.config.memoryReflectModel === 'string') {
          setMemoryReflectModel(body.config.memoryReflectModel);
        }
      }
      if (Array.isArray(body.messages)) {
        setDailyMessages(body.messages);
      }
      if (Array.isArray(body.spaces) && body.spaces.length > 0) {
        setSpaces(body.spaces);
      }
      if (Array.isArray(body.threads)) {
        setThreads(body.threads);
      }
    } catch {
      // Hub booting
    }
  }, [enabled]);

  useEffect(() => {
    void refreshState();
  }, [refreshState, agentRevision]);

  useEffect(() => {
    if (!enabled) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${protocol}://${window.location.host}/ws/agent`);
      ws.onopen = () => {
        if (!closed) {
          setConnected(true);
          cbRef.current.onWsConnected?.();
        }
      };
      ws.onmessage = (ev) => {
        try {
          const event = JSON.parse(String(ev.data)) as AgentWsEvent;
          if (event.type === 'agent.status') {
            setStatus(event.status);
            if (event.status.state === 'idle' || event.status.state === 'error') {
              setDailyPreviewText('');
              setThreadPreviewById({});
            }
          } else if (event.type === 'agent.delta') {
            if (event.threadId) {
              setThreadPreviewById((prev) => ({ ...prev, [event.threadId!]: event.text }));
            } else {
              setDailyPreviewText(event.text);
            }
          } else if (event.type === 'agent.message') {
            const tid = event.threadId ?? event.message.threadId;
            if (tid) {
              setThreadMessagesById((prev) => {
                const list = prev[tid] ?? [];
                if (list.some((m) => m.id === event.message.id)) return prev;
                return { ...prev, [tid]: [...list, event.message] };
              });
              if (event.message.role === 'assistant') {
                setThreadPreviewById((prev) => ({ ...prev, [tid]: '' }));
              }
            } else {
              setDailyMessages((prev) =>
                prev.some((m) => m.id === event.message.id) ? prev : [...prev, event.message],
              );
              if (event.message.role === 'assistant') {
                setDailyPreviewText('');
              }
            }
          } else if (event.type === 'agent.threads.updated') {
            if (Array.isArray(event.spaces)) setSpaces(event.spaces);
            if (Array.isArray(event.threads)) setThreads(event.threads);
          } else if (event.type === 'agent.memory.updated') {
            setMemoryRevision((prev) => Math.max(prev + 1, Number(event.revision ?? 0)));
          } else if (event.type === 'agent.inbox') {
            setStatus((prev) => ({ ...prev, inboxCount: event.unreadCount }));
          } else if (event.type === 'agent.approval.requested' && event.request) {
            cbRef.current.onApprovalRequested?.(event.request);
          } else if (event.type === 'agent.approval.resolved' && event.id) {
            cbRef.current.onApprovalResolved?.(event.id, event.decision);
          } else if (event.type === 'agent.handoff') {
            cbRef.current.onHandoffEvent?.({
              active: Boolean(event.active),
              reason: event.reason,
              app: event.app,
              url: event.url,
            });
          } else if (event.type === 'agent.window_action' && event.action) {
            cbRef.current.onWindowAction?.(event.action);
          } else if (event.type === 'agent.notify' && event.notification) {
            cbRef.current.onNotify?.(event.notification);
          } else if (event.type === 'vault.capture_prompt' && event.prompt) {
            cbRef.current.onVaultCapturePrompt?.(event.prompt);
          } else if (event.type === 'vault.autofill_offer' && event.offer) {
            cbRef.current.onVaultAutofillOffer?.(event.offer);
          }
        } catch {
          // Ignore malformed WS frames
        }
      };
      ws.onclose = () => {
        if (!closed) {
          setConnected(false);
          reconnectTimer = window.setTimeout(connect, 1000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [enabled]);

  useEffect(() => {
    cbRef.current.onAgentBusyChange?.(status.state === 'thinking' || status.state === 'acting');
  }, [status.state]);

  const loadThread = useCallback(async (threadId: string): Promise<AgentThreadRecord | null> => {
    try {
      const res = await fetch(`/api/agent/threads/${encodeURIComponent(threadId)}`);
      if (!res.ok) return null;
      const body = (await res.json()) as { ok: boolean; thread?: AgentThreadRecord };
      if (!body.ok || !body.thread) return null;
      const rec = body.thread;
      setThreadMessagesById((prev) => ({ ...prev, [rec.id]: rec.messages }));
      setThreads((prev) =>
        prev.map((t) => (t.id === rec.id ? { ...t, unread: false, messageCount: rec.messages.length } : t)),
      );
      return rec;
    } catch {
      return null;
    }
  }, []);

  const createSpace = useCallback(async (name: string): Promise<AgentSpaceGroup | null> => {
    try {
      const res = await fetch('/api/agent/spaces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = (await res.json()) as {
        ok: boolean;
        space?: AgentSpaceGroup;
        spaces?: AgentSpaceGroup[];
      };
      if (!res.ok || !body.ok || !body.space) return null;
      if (Array.isArray(body.spaces)) setSpaces(body.spaces);
      return body.space;
    } catch {
      return null;
    }
  }, []);

  const createThread = useCallback(
    async (spaceId: string, title?: string): Promise<AgentThreadRecord | null> => {
      try {
        const res = await fetch('/api/agent/threads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ spaceId, title }),
        });
        const body = (await res.json()) as {
          ok: boolean;
          thread?: AgentThreadRecord;
          threads?: AgentThreadSummary[];
        };
        if (!res.ok || !body.ok || !body.thread) return null;
        if (Array.isArray(body.threads)) setThreads(body.threads);
        setThreadMessagesById((prev) => ({ ...prev, [body.thread!.id]: body.thread!.messages }));
        return body.thread;
      } catch {
        return null;
      }
    },
    [],
  );

  const deleteThread = useCallback(async (threadId: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/agent/threads/${encodeURIComponent(threadId)}`, {
        method: 'DELETE',
      });
      const body = (await res.json()) as { ok: boolean; threads?: AgentThreadSummary[] };
      if (!res.ok || !body.ok) return false;
      if (Array.isArray(body.threads)) setThreads(body.threads);
      setThreadMessagesById((prev) => {
        const next = { ...prev };
        delete next[threadId];
        return next;
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const uploadFile = useCallback(async (file: File): Promise<AgentAttachment | null> => {
    try {
      const bytes = await file.arrayBuffer();
      const res = await fetch('/api/agent/upload', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-File-Name': encodeURIComponent(file.name || 'attachment.bin'),
        },
        body: bytes,
      });
      const body = (await res.json()) as { ok: boolean; attachment?: AgentAttachment; error?: string };
      if (!res.ok || !body.ok || !body.attachment) {
        setSendError(body.error ?? t('chat.error.uploadFailed'));
        return null;
      }
      setSendError(null);
      return body.attachment;
    } catch {
      setSendError(t('chat.error.uploadFailed'));
      return null;
    }
  }, []);

  const captureDesktopScreenshot = useCallback(async (): Promise<AgentAttachment | null> => {
    try {
      const res = await fetch(`/api/agent/screenshot.png?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!res.ok || res.status === 204) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        setSendError(errBody?.error || t('chat.error.noDesktopFrame'));
        return null;
      }
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('image/')) {
        setSendError(t('chat.error.noDesktopFrame'));
        return null;
      }
      const blob = await res.blob();
      if (blob.size === 0) {
        setSendError(t('chat.error.noDesktopFrame'));
        return null;
      }
      const file = new File(
        [blob],
        `${t('chat.screenshot.filenamePrefix')}-${Date.now().toString(36)}.png`,
        {
          type: 'image/png',
        },
      );
      return await uploadFile(file);
    } catch {
      setSendError(t('chat.error.captureFailed'));
      return null;
    }
  }, [uploadFile]);

  const addDailyAttachment = useCallback((att: AgentAttachment) => {
    setDailyAttachments((prev) => (prev.some((a) => a.id === att.id) ? prev : [...prev, att]));
  }, []);

  const removeDailyAttachment = useCallback((id: string) => {
    setDailyAttachments((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const setThreadDraft = useCallback((threadId: string, next: string) => {
    setThreadDraftById((prev) => ({ ...prev, [threadId]: next }));
  }, []);

  const addThreadAttachment = useCallback((threadId: string, att: AgentAttachment) => {
    setThreadAttachmentsById((prev) => {
      const list = prev[threadId] ?? [];
      if (list.some((a) => a.id === att.id)) return prev;
      return { ...prev, [threadId]: [...list, att] };
    });
  }, []);

  const removeThreadAttachment = useCallback((threadId: string, id: string) => {
    setThreadAttachmentsById((prev) => ({
      ...prev,
      [threadId]: (prev[threadId] ?? []).filter((a) => a.id !== id),
    }));
  }, []);

  const sendDailyMessage = useCallback(
    async (overrideContent?: string, opts?: { dialogOpen?: boolean }): Promise<boolean> => {
      const raw = overrideContent !== undefined ? overrideContent : dailyDraftRef.current;
      const content = raw.trim();
      const atts = overrideContent !== undefined ? [] : dailyAttachmentsRef.current;
      if (!content && atts.length === 0) return false;

      if (overrideContent === undefined) {
        setDailyDraft('');
        setDailyAttachments([]);
      }
      setSendError(null);

      try {
        const res = await fetch('/api/agent/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content,
            dialogOpen: opts?.dialogOpen ?? true,
            ...(atts.length > 0 ? { attachments: atts } : {}),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          if (overrideContent === undefined) {
            setDailyDraft(raw);
            setDailyAttachments(atts);
          }
          setSendError(err.error ?? t('chat.error.sendFailed'));
          return false;
        }
        const data = (await res.json()) as {
          userMessage?: AgentChatMessage;
          status?: AgentStatusPayload;
        };
        if (data.userMessage) {
          setDailyMessages((prev) =>
            prev.some((m) => m.id === data.userMessage!.id) ? prev : [...prev, data.userMessage!],
          );
        }
        if (data.status) setStatus(data.status);
        return true;
      } catch {
        if (overrideContent === undefined) {
          setDailyDraft(raw);
          setDailyAttachments(atts);
        }
        setSendError(t('chat.error.serviceUnavailable'));
        return false;
      }
    },
    [],
  );

  const sendThreadMessage = useCallback(
    async (
      threadId: string,
      overrideContent?: string,
      overrideAttachments?: AgentAttachment[],
    ): Promise<boolean> => {
      const raw =
        overrideContent !== undefined ? overrideContent : (threadDraftRef.current[threadId] ?? '');
      const content = raw.trim();
      const atts =
        overrideAttachments !== undefined
          ? overrideAttachments
          : overrideContent !== undefined
            ? []
            : (threadAttachmentsRef.current[threadId] ?? []);
      if (!content && atts.length === 0) return false;

      if (overrideContent === undefined && overrideAttachments === undefined) {
        setThreadDraftById((prev) => ({ ...prev, [threadId]: '' }));
        setThreadAttachmentsById((prev) => ({ ...prev, [threadId]: [] }));
      }
      setSendError(null);

      try {
        const res = await fetch('/api/agent/messages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            content,
            threadId,
            dialogOpen: true,
            ...(atts.length > 0 ? { attachments: atts } : {}),
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          if (overrideContent === undefined) {
            setThreadDraftById((prev) => ({ ...prev, [threadId]: raw }));
            setThreadAttachmentsById((prev) => ({ ...prev, [threadId]: atts }));
          }
          setSendError(err.error ?? t('chat.error.sendFailed'));
          return false;
        }
        const data = (await res.json()) as {
          userMessage?: AgentChatMessage;
          status?: AgentStatusPayload;
        };
        if (data.userMessage) {
          setThreadMessagesById((prev) => {
            const list = prev[threadId] ?? [];
            if (list.some((m) => m.id === data.userMessage!.id)) return prev;
            return { ...prev, [threadId]: [...list, data.userMessage!] };
          });
        }
        if (data.status) setStatus(data.status);
        return true;
      } catch {
        if (overrideContent === undefined) {
          setThreadDraftById((prev) => ({ ...prev, [threadId]: raw }));
          setThreadAttachmentsById((prev) => ({ ...prev, [threadId]: atts }));
        }
        setSendError(t('chat.error.serviceUnavailable'));
        return false;
      }
    },
    [],
  );

  const triggerHiTap = useCallback(async (opts?: { dialogOpen?: boolean }) => {
    setSendError(null);
    try {
      await fetch('/api/agent/hi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dialogOpen: opts?.dialogOpen ?? true }),
      });
    } catch {
      setSendError(t('chat.error.serviceUnavailable'));
    }
  }, []);

  const cancelTurn = useCallback(async () => {
    await fetch('/api/agent/cancel', { method: 'POST' }).catch(() => null);
  }, []);

  const markDailyRead = useCallback(async (dialogOpen: boolean) => {
    await fetch('/api/agent/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dialogOpen }),
    }).catch(() => null);
    if (dialogOpen) {
      setStatus((prev) => ({ ...prev, inboxCount: 0 }));
    }
  }, []);

  const completeOnboarding = useCallback(
    async (params: {
      name?: string;
      userNickname?: string;
      selfCheckAnswers?: Record<string, string>;
      skipped?: boolean;
      avatarBlob?: Blob | null;
      avatarMime?: string;
    }): Promise<boolean> => {
      try {
        if (params.avatarBlob) {
          await fetch('/api/agent/avatar', {
            method: 'POST',
            headers: { 'Content-Type': params.avatarMime || params.avatarBlob.type || 'image/png' },
            body: params.avatarBlob,
          }).catch(() => null);
        }
        const res = await fetch('/api/agent/onboarding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: params.name,
            userNickname: params.userNickname,
            selfCheckAnswers: params.selfCheckAnswers,
            skipped: params.skipped,
          }),
        });
        if (!res.ok) return false;
        const body = (await res.json()) as {
          ok: boolean;
          status?: AgentStatusPayload;
          config?: { onboarding?: ZeroOnboardingState };
        };
        if (!body.ok) return false;
        if (body.status) setStatus(body.status);
        if (body.config?.onboarding) {
          setOnboarding(body.config.onboarding);
        } else {
          setOnboarding((prev) => ({ ...prev, completed: true, completedAt: new Date().toISOString() }));
        }
        setOnboardingLoaded(true);
        setMemoryRevision((v) => v + 1);
        return true;
      } catch {
        return false;
      }
    },
    [],
  );

  const undoMemoryReceipt = useCallback(async (receipt: MemoryReceipt): Promise<boolean> => {
    try {
      const res = await fetch('/api/agent/memory/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ receipt }),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { ok: boolean; undone?: boolean };
      if (body.ok && body.undone) {
        setMemoryRevision((v) => v + 1);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const saveMemoryReflectModel = useCallback(async (model: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/agent/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memoryReflectModel: model.trim() }),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { ok: boolean; config?: { memoryReflectModel?: string } };
      if (body.ok) {
        setMemoryReflectModel(body.config?.memoryReflectModel ?? model.trim());
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  return {
    connected,
    status,
    onboarding,
    onboardingLoaded,
    memoryReflectModel,
    memoryRevision,
    dailyMessages,
    dailyPreviewText,
    dailyDraft,
    setDailyDraft,
    dailyAttachments,
    addDailyAttachment,
    removeDailyAttachment,
    spaces,
    threads,
    threadMessagesById,
    threadPreviewById,
    threadDraftById,
    setThreadDraft,
    threadAttachmentsById,
    addThreadAttachment,
    removeThreadAttachment,
    sendError,
    clearSendError: () => setSendError(null),
    refreshState,
    loadThread,
    createSpace,
    createThread,
    deleteThread,
    uploadFile,
    captureDesktopScreenshot,
    sendDailyMessage,
    sendThreadMessage,
    triggerHiTap,
    cancelTurn,
    markDailyRead,
    completeOnboarding,
    undoMemoryReceipt,
    saveMemoryReflectModel,
  };
}
