import {
  ChevronDown,
  ExternalLink,
  Minus,
  Search,
  X,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AgentAvatar } from './AgentAvatar';
import { AgentComposer } from './AgentComposer';
import { AgentMessageList } from './AgentMessageList';
import { useI18n } from '../i18n';
import { useChatDrag } from './useChatDrag';
import { useChatResize } from './useChatResize';
import type { SystemAgentController } from './useSystemAgent';

export type {
  AgentAttachment,
  AgentChatMessage,
  AgentStatusPayload,
  AgentToolTrace,
  AgentWindowActionPayload,
  DesktopNotificationPayload,
} from './useSystemAgent';

export interface AgentChatOverlayProps {
  controller: SystemAgentController;
  suppressed?: boolean;
  onOpenSettings: () => void;
  onOpenNativeApp: (targetRoute?: { type: 'daily' } | { type: 'thread'; id: string }) => void;
  externalPrompt?: { id: number; text: string; autoSend?: boolean } | null;
}

export function AgentChatOverlay({
  controller,
  suppressed = false,
  onOpenSettings,
  onOpenNativeApp,
  externalPrompt = null,
}: AgentChatOverlayProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const panelRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const followBottomRef = useRef(true);
  const openRef = useRef(open);
  openRef.current = open;
  const lastExternalPromptIdRef = useRef(0);

  const drag = useChatDrag(panelRef);
  const resize = useChatResize(panelRef);

  const {
    connected,
    status,
    dailyMessages,
    dailyPreviewText,
    dailyDraft,
    setDailyDraft,
    dailyAttachments,
    addDailyAttachment,
    removeDailyAttachment,
    sendError,
    uploadFile,
    sendDailyMessage,
    triggerHiTap,
    cancelTurn,
    markDailyRead,
  } = controller;

  useEffect(() => {
    if (suppressed && open) {
      setOpen(false);
    }
  }, [suppressed, open]);

  useEffect(() => {
    void markDailyRead(open);
    if (open) {
      followBottomRef.current = true;
      requestAnimationFrame(() => {
        const el = bodyRef.current;
        if (el) el.scrollTop = el.scrollHeight;
        inputRef.current?.focus();
      });
    }
  }, [open, markDailyRead]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = bodyRef.current;
    if (el && followBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setAwayFromBottom(false);
    }
  }, [open, dailyMessages.length, dailyPreviewText]);

  useEffect(() => {
    if (!externalPrompt || externalPrompt.id === lastExternalPromptIdRef.current) return;
    lastExternalPromptIdRef.current = externalPrompt.id;
    setOpen(true);
    openRef.current = true;
    const content = externalPrompt.text.trim();
    if (!content) return;
    if (externalPrompt.autoSend) {
      void sendDailyMessage(content, { dialogOpen: true });
    } else {
      setDailyDraft(content);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(content.length, content.length);
        }
      });
    }
  }, [externalPrompt, sendDailyMessage, setDailyDraft]);

  const displayedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dailyMessages;
    return dailyMessages.filter((m) => m.content.toLowerCase().includes(q));
  }, [dailyMessages, searchQuery]);

  function handleBodyScroll() {
    const el = bodyRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    followBottomRef.current = distance < 36;
    setAwayFromBottom(distance > 120);
  }

  const dailyQuickChips = useMemo(
    () => [
      t('chat.quickChip.summarizeScreen'),
      t('chat.quickChip.organizeFiles'),
      t('chat.quickChip.checkBackground'),
    ],
    [t],
  );

  const busy = status.state === 'thinking' || status.state === 'acting';
  const headerTone = busy ? 'active' : status.state === 'error' ? 'error' : 'idle';
  const statusLabel =
    status.state === 'acting'
      ? `${status.activeTool ?? t('chat.status.operatingDesktop')}…`
      : status.state === 'thinking'
        ? dailyPreviewText
          ? t('chat.status.typing')
          : t('chat.status.thinking')
        : !status.configured
          ? t('chat.status.unconfigured')
          : t('chat.status.online');

  if (suppressed) {
    return null;
  }

  return (
    <>
      {!open ? (
        <button
          type="button"
          className="hi0-agent-fab"
          data-busy={busy}
          data-configured={status.configured}
          data-connected={connected}
          data-state={status.state}
          aria-label={t('chat.fab.openAria', { name: status.name })}
          title={status.name}
          onClick={() => setOpen(true)}
        >
          <AgentAvatar src={status.avatarUrl} />
          {status.inboxCount > 0 ? (
            <span className="hi0-agent-fab__badge">
              {status.inboxCount > 99 ? '99+' : status.inboxCount}
            </span>
          ) : null}
        </button>
      ) : null}

      <section
        ref={panelRef}
        className="space-chat-page"
        hidden={!open}
        aria-label={t('chat.panel.aria', { name: status.name })}
        onPointerDown={drag.onPointerDown}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onLostPointerCapture={drag.onLostPointerCapture}
      >
        <div
          className="chat-resize-handle chat-resize-handle--left"
          aria-hidden="true"
          {...resize.getHandleProps('left')}
        />
        <div
          className="chat-resize-handle chat-resize-handle--top"
          aria-hidden="true"
          {...resize.getHandleProps('top')}
        />
        <div
          className="chat-resize-handle chat-resize-handle--top-left"
          aria-hidden="true"
          {...resize.getHandleProps('top-left')}
        />

        <header className="chat-header" data-tone={headerTone}>
          <div className="chat-header__identity">
            <div className="chat-header__avatar">
              <AgentAvatar src={status.avatarUrl} />
            </div>
            <div className="chat-header__info">
              <strong className="chat-header__name" title={status.name}>
                {status.name}
              </strong>
              <p className="chat-header__status" role="status" aria-live="polite">
                <span className="chat-header__dot" aria-hidden="true" />
                <span>{statusLabel}</span>
              </p>
            </div>
          </div>

          <div className="chat-header__actions" role="group" aria-label={t('chat.header.toolsAria')}>
            <button
              type="button"
              className="chat-header__action"
              aria-label={t('chat.header.searchMessages')}
              aria-expanded={searchOpen}
              title={t('chat.header.searchMessages')}
              onClick={() => {
                setSearchOpen((v) => !v);
                setSearchQuery('');
              }}
            >
              <Search size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="chat-header__action"
              aria-label={t('chat.header.openWindow')}
              title={t('chat.header.openWindow')}
              onClick={() => onOpenNativeApp({ type: 'daily' })}
            >
              <ExternalLink size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="chat-header__action"
              aria-label={t('chat.header.collapseAria')}
              title={t('chat.header.collapseTitle')}
              onClick={() => setOpen(false)}
            >
              <Minus size={17} aria-hidden="true" />
            </button>
          </div>
        </header>

        {searchOpen ? (
          <div className="chat-record-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              placeholder={t('chat.search.placeholder')}
              aria-label={t('chat.search.placeholder')}
              value={searchQuery}
              onChange={(ev) => setSearchQuery(ev.target.value)}
            />
            {searchQuery ? (
              <button
                type="button"
                className="chat-header__action"
                aria-label={t('chat.search.clearAria')}
                onClick={() => setSearchQuery('')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="talk">
          <div ref={bodyRef} className="talk__body" onScroll={handleBodyScroll}>
            <AgentMessageList
              messages={displayedMessages}
              previewText={dailyPreviewText}
              status={status}
              onOpenSettings={onOpenSettings}
              onOpenThread={(threadId) => onOpenNativeApp({ type: 'thread', id: threadId })}
              onUndoMemoryReceipt={controller.undoMemoryReceipt}
              onRevealError={setLocalError}
            />
          </div>

          {awayFromBottom ? (
            <button
              type="button"
              className="talk__latest"
              aria-label={t('chat.scroll.toBottomAria')}
              onClick={() => {
                followBottomRef.current = true;
                if (bodyRef.current) {
                  bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
                }
                setAwayFromBottom(false);
              }}
            >
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <footer className="chat-page__composer hi0-v4-float-footer">
          <AgentComposer
            compact
            inputRef={inputRef}
            value={dailyDraft}
            onChange={setDailyDraft}
            onSubmit={() => {
              followBottomRef.current = true;
              setLocalError(null);
              void sendDailyMessage(undefined, { dialogOpen: openRef.current });
            }}
            onHiTap={() => {
              followBottomRef.current = true;
              setLocalError(null);
              void triggerHiTap({ dialogOpen: openRef.current });
            }}
            quickChips={dailyQuickChips}
            onQuickChip={(text) => {
              followBottomRef.current = true;
              setLocalError(null);
              void sendDailyMessage(text, { dialogOpen: openRef.current });
            }}
            attachments={dailyAttachments}
            onUploadFile={async (file) => {
              const att = await uploadFile(file);
              if (att) addDailyAttachment(att);
            }}
            onRemoveAttachment={removeDailyAttachment}
            busy={busy}
            queuedCount={status.queuedCount}
            onCancel={() => void cancelTurn()}
            placeholder={t('chat.composer.dailyPlaceholder')}
            errorText={localError ?? sendError}
          />
        </footer>
      </section>
    </>
  );
}
