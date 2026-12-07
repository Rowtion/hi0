import * as React from 'react';

export type ActionButtonStatus = 'idle' | 'pending' | 'success' | 'error';

export interface ActionButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'> {
  idleLabel: React.ReactNode;
  pendingLabel?: React.ReactNode;
  successLabel?: React.ReactNode;
  errorLabel?: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  pill?: boolean;
  resetAfterMs?: number;
  onAction: () => void | Promise<void>;
}

export function ActionButton({
  idleLabel,
  pendingLabel = 'Working…',
  successLabel = 'Done',
  errorLabel = 'Failed',
  variant = 'primary',
  size = 'md',
  pill = false,
  resetAfterMs = 1800,
  onAction,
  disabled = false,
  className,
  ...rest
}: ActionButtonProps) {
  const [status, setStatus] = React.useState<ActionButtonStatus>('idle');
  const timerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleClick = async () => {
    if (disabled || status === 'pending') return;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    setStatus('pending');
    try {
      await onAction();
      setStatus('success');
    } catch {
      setStatus('error');
    }

    if (resetAfterMs > 0 && typeof window !== 'undefined') {
      timerRef.current = window.setTimeout(() => {
        setStatus('idle');
        timerRef.current = null;
      }, resetAfterMs);
    }
  };

  return (
    <button
      type="button"
      disabled={disabled || status === 'pending'}
      data-status={status}
      aria-busy={status === 'pending'}
      onClick={handleClick}
      className={[
        'hui-btn',
        `hui-btn--${variant}`,
        `hui-btn--${size}`,
        pill ? 'hui-btn--pill' : '',
        'hui-action-btn',
        `hui-action-btn--${status}`,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      <span className="hui-action-btn__live" aria-live="polite">
        {status === 'pending' ? (
          <>
            <span className="hui-btn__spinner" aria-hidden="true" />
            <span>{pendingLabel}</span>
          </>
        ) : status === 'success' ? (
          <>
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M2.6 7.3L5.5 10.2L11.4 3.9"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{successLabel}</span>
          </>
        ) : status === 'error' ? (
          <>
            <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path
                d="M3.5 3.5l7 7M10.5 3.5l-7 7"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
            <span>{errorLabel}</span>
          </>
        ) : (
          <span>{idleLabel}</span>
        )}
      </span>
    </button>
  );
}
