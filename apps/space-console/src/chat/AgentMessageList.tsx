import {
  BookmarkCheck,
  ChevronRight,
  FileText,
  FolderOpen,
  Image,
  LoaderCircle,
  RotateCcw,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n';
import { SafeMarkdown } from './SafeMarkdown';
import { messageDay, messageTime } from './message-time';
import { shortBubbles } from './short-bubbles';
import { openInFinder } from './space-types';
import type {
  AgentAttachment,
  AgentChatMessage,
  AgentStatusPayload,
  MemoryReceipt,
} from './useSystemAgent';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function Bubbles({ lines }: { lines: readonly string[] }) {
  const { t } = useI18n();
  return (
    <div className="talk__bubbles" role="group" aria-label={t('chat.message.replyAria')}>
      {lines.map((line, idx) => (
        <div className="talk__bubble" key={idx}>
          <SafeMarkdown text={line} />
        </div>
      ))}
    </div>
  );
}

function AssistantBody({ text }: { text: string }) {
  const bubbles = shortBubbles(text);
  if (bubbles) return <Bubbles lines={bubbles} />;
  return (
    <div className="talk__text talk__text--prose">
      <SafeMarkdown text={text} />
    </div>
  );
}

function CollapsibleToolTraces({
  traces,
}: {
  traces: NonNullable<AgentChatMessage['toolCalls']>;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const allOk = traces.every((tr) => tr.ok);
  const totalMs = traces.reduce((acc, tr) => acc + tr.elapsedMs, 0);
  const durLabel = totalMs >= 1000 ? `${(totalMs / 1000).toFixed(1)}s` : `${totalMs}ms`;

  return (
    <div className="hi0-trace-box" data-open={open}>
      <button
        type="button"
        className="hi0-trace-box__head"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="hi0-trace-box__left">
          <span className="hi0-trace-box__dot" data-ok={allOk} />
          <span>
            {t('chat.trace.completedSteps', { count: traces.length, duration: durLabel })}
          </span>
        </span>
        <span className="hi0-trace-box__toggle">
          {open ? t('chat.trace.collapse') : t('chat.trace.expand')}
        </span>
      </button>
      {open ? (
        <div className="hi0-trace-box__body">
          {traces.map((tc) => (
            <div key={tc.id} className="hi0-trace-box__step">
              <span className="hi0-trace-box__name">{tc.summary || tc.tool}</span>
              <span className="hi0-trace-box__status" data-ok={tc.ok}>
                {tc.ok ? t('chat.trace.done') : t('chat.trace.failed')}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export interface AgentMessageListProps {
  messages: AgentChatMessage[];
  previewText: string;
  status: AgentStatusPayload;
  onOpenSettings: () => void;
  onOpenThread?: (threadId: string) => void;
  onUndoMemoryReceipt?: (receipt: MemoryReceipt) => Promise<boolean>;
  onRevealError?: (msg: string) => void;
  emptyHint?: string;
}

export function AgentMessageList({
  messages,
  previewText,
  status,
  onOpenSettings,
  onOpenThread,
  onUndoMemoryReceipt,
  onRevealError,
  emptyHint,
}: AgentMessageListProps) {
  const { t } = useI18n();
  const [lightboxImage, setLightboxImage] = useState<AgentAttachment | null>(null);
  const [undoneReceiptIds, setUndoneReceiptIds] = useState<Record<string, boolean>>({});
  const [undoingReceiptId, setUndoingReceiptId] = useState<string | null>(null);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setLightboxImage(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  async function handleUndoReceipt(receipt: MemoryReceipt) {
    if (!onUndoMemoryReceipt || undoneReceiptIds[receipt.id] || undoingReceiptId === receipt.id) return;
    setUndoingReceiptId(receipt.id);
    const ok = await onUndoMemoryReceipt(receipt);
    setUndoingReceiptId(null);
    if (ok) {
      setUndoneReceiptIds((prev) => ({ ...prev, [receipt.id]: true }));
    }
  }

  async function handleRevealAttachment(relPath: string) {
    const ok = await openInFinder(relPath);
    if (!ok) {
      onRevealError?.(t('chat.attachment.revealError'));
    }
  }

  return (
    <>
      {!status.configured ? (
        <button
          type="button"
          className="hi0-chat-setup-pill"
          onClick={onOpenSettings}
        >
          {t('chat.setup.configurePill')}
        </button>
      ) : null}

      {messages.length === 0 && !previewText && emptyHint ? (
        <div className="hi0-chat-empty">{emptyHint}</div>
      ) : null}

      {messages.map((msg, idx) => {
        const prevDay = idx > 0 ? messageDay(messages[idx - 1].createdAt) : null;
        const currentDay = messageDay(msg.createdAt);
        const showDay = currentDay && currentDay !== prevDay;
        const time = messageTime(msg.createdAt)?.time;

        return (
          <Fragment key={msg.id}>
            {showDay ? <span className="talk__day">{currentDay}</span> : null}
            <article
              className={`talk__turn ${
                msg.role === 'user' ? 'talk__turn--user' : 'talk__turn--assistant'
              }`}
            >
              {msg.role === 'user' ? (
                <div className="talk__text">
                  {msg.attachments && msg.attachments.length > 0 ? (
                    <div className="hi0-user-atts">
                      {msg.attachments.map((att) => (
                        <span key={att.id} className="hi0-user-att-chip">
                          {att.kind === 'image' ? (
                            <Image size={14} aria-hidden="true" />
                          ) : (
                            <FileText size={14} aria-hidden="true" />
                          )}
                          <span>{att.name}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {msg.content}
                </div>
              ) : (
                <>
                  {msg.toolCalls && msg.toolCalls.length > 0 ? (
                    <CollapsibleToolTraces traces={msg.toolCalls} />
                  ) : null}
                  {msg.content.trim() || (!msg.attachments?.length && !msg.echoThread) ? (
                    <AssistantBody text={msg.content} />
                  ) : null}
                  {msg.echoThread ? (
                    <button
                      type="button"
                      className="hi0-echo-card"
                      onClick={() => onOpenThread?.(msg.echoThread!.threadId)}
                    >
                      <span className="hi0-echo-card__icon">
                        <FolderOpen size={16} aria-hidden="true" />
                      </span>
                      <span className="hi0-echo-card__body">
                        <span className="hi0-echo-card__title">{msg.echoThread.title}</span>
                        <span className="hi0-echo-card__sub">
                          {msg.echoThread.spaceName} · {msg.echoThread.summary}
                        </span>
                      </span>
                      <ChevronRight size={15} className="hi0-echo-card__arrow" aria-hidden="true" />
                    </button>
                  ) : null}
                  {msg.attachments && msg.attachments.length > 0 ? (
                    <div className="hi0-chat-attachments">
                      {msg.attachments.map((att) =>
                        att.kind === 'image' ? (
                          <button
                            key={att.id}
                            type="button"
                            className="hi0-chat-att-image"
                            aria-label={t('chat.attachment.previewAria', { name: att.name })}
                            onClick={() => setLightboxImage(att)}
                          >
                            <img src={att.url} alt={att.name} loading="lazy" />
                          </button>
                        ) : (
                          <div key={att.id} className="hi0-chat-att-file">
                            <FileText
                              size={16}
                              className="hi0-chat-att-file__icon"
                              aria-hidden="true"
                            />
                            <div className="hi0-chat-att-file__info">
                              <span className="hi0-chat-att-file__name" title={att.name}>
                                {att.name}
                              </span>
                              <span
                                className="hi0-chat-att-file__path"
                                title={att.relPath}
                              >
                                {att.relPath}
                                {typeof att.sizeBytes === 'number'
                                  ? ` · ${formatBytes(att.sizeBytes)}`
                                  : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              className="hi0-chat-att-file__btn"
                              aria-label={t('chat.attachment.revealInFinderAria', {
                                name: att.name,
                              })}
                              onClick={() => void handleRevealAttachment(att.relPath)}
                            >
                              <FolderOpen size={13} aria-hidden="true" />
                              <span>{t('chat.attachment.reveal')}</span>
                            </button>
                          </div>
                        ),
                      )}
                    </div>
                  ) : null}
                  {msg.memoryReceipts && msg.memoryReceipts.length > 0 ? (
                    <div
                      className="hi0-mem-receipts"
                      role="status"
                      aria-label={t('chat.memory.receiptsAria')}
                    >
                      {msg.memoryReceipts.map((rcpt) => {
                        const isUndone = Boolean(undoneReceiptIds[rcpt.id]);
                        return (
                          <div key={rcpt.id} className="hi0-mem-receipt" data-undone={isUndone}>
                            <BookmarkCheck size={11.5} aria-hidden="true" />
                            <span className="hi0-mem-receipt__text">
                              {isUndone
                                ? t('chat.memory.undone', { title: rcpt.title })
                                : rcpt.summary}
                            </span>
                            {rcpt.undoable && onUndoMemoryReceipt && !isUndone ? (
                              <button
                                type="button"
                                className="hi0-mem-receipt__undo"
                                disabled={undoingReceiptId === rcpt.id}
                                onClick={() => void handleUndoReceipt(rcpt)}
                              >
                                <RotateCcw size={11} aria-hidden="true" />
                                <span>
                                  {undoingReceiptId === rcpt.id
                                    ? t('chat.memory.undoing')
                                    : t('chat.memory.undo')}
                                </span>
                              </button>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              )}
              {time ? <span className="talk__time">{time}</span> : null}
            </article>
          </Fragment>
        );
      })}

      {status.state === 'acting' && status.activeTool ? (
        <div className="hi0-chat-live-tool">
          <LoaderCircle size={13} className="hi0-spin" aria-hidden="true" />
          <span>{status.activeTool}</span>
        </div>
      ) : null}

      {previewText ? (
        <article className="talk__turn talk__turn--assistant">
          <AssistantBody text={previewText} />
        </article>
      ) : null}

      {lightboxImage
        ? createPortal(
            <div
              className="hi0-chat-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label={lightboxImage.name}
              onClick={(ev) => {
                if (ev.target === ev.currentTarget) setLightboxImage(null);
              }}
            >
              <div className="hi0-chat-lightbox__card">
                <button
                  type="button"
                  className="hi0-chat-lightbox__close"
                  aria-label={t('chat.lightbox.closeAria')}
                  onClick={() => setLightboxImage(null)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
                <img
                  className="hi0-chat-lightbox__img"
                  src={lightboxImage.url}
                  alt={lightboxImage.name}
                />
                <div className="hi0-chat-lightbox__bar">
                  <span className="hi0-chat-lightbox__name">{lightboxImage.name}</span>
                  <button
                    type="button"
                    className="hi0-chat-att-file__btn"
                    onClick={() => void handleRevealAttachment(lightboxImage.relPath)}
                  >
                    <FolderOpen size={13} aria-hidden="true" />
                    <span>{t('chat.lightbox.revealInFinder')}</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
