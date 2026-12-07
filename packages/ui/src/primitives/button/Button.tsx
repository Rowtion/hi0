import { Button as BaseButton, type ButtonActionDetails } from '@ui-sdk/react/button';
import type { ComponentProps, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

type BaseButtonProps = ComponentProps<typeof BaseButton>;

export interface ButtonProps extends Omit<BaseButtonProps, 'className' | 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pill?: boolean;
  loading?: boolean;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
  className?: string;
  children?: ReactNode;
}

/**
 * Hi0 official Button powered by `@ui-sdk/react/button`.
 * Returning a Promise from `onClick` automatically enters pending state (`aria-busy`,
 * `data-pending`) and blocks duplicate presses until settled.
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  pill = false,
  loading = false,
  leadingIcon,
  trailingIcon,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const cls = [
    'hui-btn',
    `hui-btn--${variant}`,
    `hui-btn--${size}`,
    pill ? 'hui-btn--pill' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <BaseButton
      {...props}
      className={cls}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-pending={loading ? '' : undefined}
    >
      {loading ? <span className="hui-btn__spinner" aria-hidden="true" /> : leadingIcon}
      {children}
      {trailingIcon}
    </BaseButton>
  );
}

export type { ButtonActionDetails };
