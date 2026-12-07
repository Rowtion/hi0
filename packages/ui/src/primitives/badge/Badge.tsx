import * as React from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  dot?: boolean;
  size?: 'sm' | 'md';
}

export function Badge({
  tone = 'neutral',
  dot = false,
  size = 'md',
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={['hui-badge', `hui-badge--${tone}`, size === 'sm' ? 'hui-badge--sm' : '', className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {dot ? <span className="hui-badge__dot" aria-hidden="true" /> : null}
      <span>{children}</span>
    </span>
  );
}
