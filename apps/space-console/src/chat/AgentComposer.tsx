import {
  ArrowUp,
  FileText,
  Image,
  LoaderCircle,
  Mic,
  Plus,
  Square,
  X,
} from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { HiCommandButton } from '../space/HiCommandButton';
import { useI18n } from '../i18n';
import type { AgentAttachment } from './useSystemAgent';

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export interface AgentComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  onHiTap?: () => void;
  quickChips?: readonly string[];
  onQuickChip?: (text: string) => void;
  attachments: AgentAttachment[];
  onUploadFile: (file: File) => Promise<void>;
  onRemoveAttachment: (id: string) => void;
  busy: boolean;
  queuedCount: number;
  onCancel: () => void;
  placeholder: string;
  contextSlot?: ReactNode;
  errorText?: string | null;
  compact?: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export function AgentComposer({
  value,
  onChange,
  onSubmit,
  onHiTap,
  quickChips = [],
  onQuickChip,
  attachments,
  onUploadFile,
  onRemoveAttachment,
  busy,
  queuedCount,
  onCancel,
  placeholder,
  contextSlot,
  errorText,
  compact = false,
  inputRef: externalInputRef,
}: AgentComposerProps) {
  const { t, locale } = useI18n();
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalInputRef ?? internalRef;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speechRef = useRef<SpeechRecLike | null>(null);
  const [uploading, setUploading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceHint, setVoiceHint] = useState<string | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const max = compact ? 104 : 124;
    const nextH = Math.min(el.scrollHeight, max);
    el.style.height = `${Math.max(24, nextH)}px`;
    el.style.overflowY = el.scrollHeight > max ? 'auto' : 'hidden';
  }, [value, compact, textareaRef]);

  useEffect(() => {
    return () => {
      speechRef.current?.stop();
    };
  }, []);

  function handleKeyDown(ev: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      ev.key === 'Enter' &&
      !ev.shiftKey &&
      !ev.nativeEvent.isComposing &&
      ev.keyCode !== 229
    ) {
      ev.preventDefault();
      if (value.trim() || attachments.length > 0) {
        onSubmit();
      }
    }
  }

  async function handleFileChange(ev: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(ev.target.files ?? []);
    ev.target.value = '';
    if (files.length === 0) return;
    setUploading(true);
    try {
      for (const f of files) {
        await onUploadFile(f);
      }
    } finally {
      setUploading(false);
    }
  }

  function handleToggleDictation() {
    setVoiceHint(null);
    if (listening) {
      speechRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceHint(t('chat.voice.unsupported'));
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = locale === 'zh-Hans' ? 'zh-CN' : locale === 'zh-Hant' ? 'zh-TW' : locale;
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (ev) => {
        const res = ev.results?.[0]?.[0]?.transcript?.trim();
        if (res) {
          onChange(value ? `${value} ${res}` : res);
        }
      };
      rec.onerror = () => {
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      speechRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceHint(t('chat.voice.startError'));
    }
  }

  const canSend = value.trim().length > 0 || attachments.length > 0;
  const showQuickBar = Boolean(onHiTap || quickChips.length > 0);

  return (
    <div className="hi0-v4-composer-root" data-compact={compact}>
      {showQuickBar ? (
        <div className="hi0-v4-quick-bar">
          {onHiTap ? (
            <HiCommandButton
              type="button"
              className="hi0-v4-hi-btn"
              aria-label={t('chat.hiTap.label')}
              title={t('chat.hiTap.title')}
              onClick={onHiTap}
            />
          ) : null}
          {quickChips.map((chip) => (
            <button
              key={chip}
              type="button"
              className="hi0-v4-quick-chip"
              onClick={() => onQuickChip?.(chip)}
            >
              {chip}
            </button>
          ))}
        </div>
      ) : null}

      <form
        className="hi0-v4-composer-card"
        onSubmit={(ev) => {
          ev.preventDefault();
          if (canSend) onSubmit();
        }}
      >
        {contextSlot ? <div className="hi0-v4-composer-ctx">{contextSlot}</div> : null}

        {attachments.length > 0 ? (
          <div className="hi0-v4-att-strip">
            {attachments.map((att) => (
              <span key={att.id} className="hi0-v4-att-pill">
                {att.kind === 'image' ? (
                  <Image size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                ) : (
                  <FileText size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
                )}
                <span className="hi0-v4-att-pill__name">{att.name}</span>
                <button
                  type="button"
                  aria-label={t('chat.composer.removeAttachmentAria', { name: att.name })}
                  onClick={() => onRemoveAttachment(att.id)}
                >
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {listening ? (
          <div className="hi0-v4-voice-bar">
            <span className="hi0-v4-voice-waves" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span>{t('chat.voice.listening')}</span>
            <button type="button" onClick={handleToggleDictation}>
              {t('chat.voice.done')}
            </button>
          </div>
        ) : null}

        <textarea
          ref={textareaRef}
          className="hi0-v4-composer-input"
          rows={1}
          value={value}
          onChange={(ev) => {
            const next = ev.target.value === '\n' ? '' : ev.target.value;
            onChange(next);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={t('chat.composer.inputAria')}
        />

        <div className="hi0-v4-composer-toolbar">
          <div className="hi0-v4-composer-left">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(ev) => void handleFileChange(ev)}
            />
            <button
              type="button"
              className="hi0-v4-tool-btn"
              title={t('chat.composer.attachFile')}
              aria-label={t('chat.composer.attachFile')}
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploading ? (
                <LoaderCircle size={15} className="hi0-spin" aria-hidden="true" />
              ) : (
                <Plus size={16} aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="hi0-v4-composer-right">
            {queuedCount > 0 ? (
              <span className="chat-composer__queue">
                {t('chat.composer.queued', { count: queuedCount })}
              </span>
            ) : null}
            <button
              type="button"
              className="hi0-v4-tool-btn"
              data-active={listening}
              title={listening ? t('chat.voice.stop') : t('chat.voice.start')}
              aria-label={listening ? t('chat.voice.stop') : t('chat.voice.start')}
              onClick={handleToggleDictation}
            >
              <Mic size={15} aria-hidden="true" />
            </button>
            {busy ? (
              <button
                type="button"
                className="hi0-v4-stop-btn"
                title={t('chat.composer.stop')}
                aria-label={t('chat.composer.stop')}
                onClick={onCancel}
              >
                <Square size={12} aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                className="hi0-v4-send-btn"
                title={t('chat.composer.send')}
                aria-label={t('chat.composer.send')}
                disabled={!canSend}
              >
                <ArrowUp size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </form>

      {voiceHint || errorText ? (
        <p className="chat-composer__error" role="alert">
          {voiceHint ?? errorText}
        </p>
      ) : null}
    </div>
  );
}
