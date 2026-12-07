import * as React from 'react';
import { Textarea as SdkTextarea } from '@ui-sdk/react/textarea';

export interface AiComposerProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  onSend?: (value: string) => void;
  onStop?: () => void;
  streaming?: boolean;
  placeholder?: string;
  modelLabel?: string;
  leadingTools?: React.ReactNode;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function AiComposer({
  value,
  defaultValue = '',
  onValueChange,
  onSend,
  onStop,
  streaming = false,
  placeholder = 'Ask agent to inspect, edit, or launch an app…',
  modelLabel = 'Hi0 Runtime · MCP',
  leadingTools,
  disabled = false,
  className,
  'aria-label': ariaLabel = 'Prompt composer',
}: AiComposerProps) {
  const [inner, setInner] = React.useState(defaultValue);
  const current = value !== undefined ? value : inner;
  const trimmed = current.trim();

  const update = (next: string) => {
    if (value === undefined) setInner(next);
    onValueChange?.(next);
  };

  const triggerSend = () => {
    if (!trimmed || disabled) return;
    onSend?.(trimmed);
    if (value === undefined) setInner('');
  };

  return (
    <div
      className={['hui-composer', streaming ? 'hui-composer--streaming' : '', className].filter(Boolean).join(' ')}
    >
      <SdkTextarea
        className="hui-composer__input"
        value={current}
        onValueChange={(next) => update(next)}
        onSubmit={() => triggerSend()}
        placeholder={placeholder}
        rows={2}
        autoResize
        disabled={disabled}
        aria-label={ariaLabel}
      />

      <div className="hui-composer__bar">
        <div className="hui-composer__left">
          {leadingTools}
          {modelLabel ? <span className="hui-composer__model">{modelLabel}</span> : null}
        </div>

        <div className="hui-composer__right">
          <span className="hui-composer__hint">⌘↵</span>
          {streaming ? (
            <button
              type="button"
              className="hui-composer__send hui-composer__send--stop"
              aria-label="Stop generation"
              onClick={onStop}
            >
              <svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <rect x="2" y="2" width="8" height="8" rx="1.8" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              className="hui-composer__send"
              aria-label="Send prompt"
              disabled={!trimmed || disabled}
              onClick={triggerSend}
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 12.5V3.5M8 3.5L4.2 7.3M8 3.5L11.8 7.3"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
