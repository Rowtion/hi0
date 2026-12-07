import * as React from 'react';

export type StatusPillState = 'ready' | 'working' | 'human' | 'locked' | 'danger';

export interface StatusPillProps extends React.HTMLAttributes<HTMLSpanElement> {
  state: StatusPillState;
  label?: React.ReactNode;
  pulse?: boolean;
}

const DEFAULT_LABELS: Record<StatusPillState, string> = {
  ready: 'Ready',
  working: 'Working',
  human: 'Human',
  locked: 'Locked',
  danger: 'Offline',
};

export function StatusPill({
  state,
  label,
  pulse,
  className,
  ...rest
}: StatusPillProps) {
  const isPulsing = pulse ?? (state === 'working' || state === 'human');

  return (
    <span
      className={['hui-status-pill', `hui-status-pill--${state}`, className].filter(Boolean).join(' ')}
      data-state={state}
      {...rest}
    >
      <span
        className={['hui-status-pill__dot', isPulsing ? 'hui-status-pill__dot--pulse' : ''].filter(Boolean).join(' ')}
        aria-hidden="true"
      />
      <span>{label ?? DEFAULT_LABELS[state]}</span>
    </span>
  );
}
