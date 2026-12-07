import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export interface ListSectionProps extends HTMLAttributes<HTMLDivElement> {
  label?: ReactNode;
  children?: ReactNode;
}

export function ListSection({ label, className, children, ...props }: ListSectionProps) {
  return (
    <div className={['hui-list-section', className].filter(Boolean).join(' ')} {...props}>
      {label ? <div className="hui-list-label">{label}</div> : null}
      {children}
    </div>
  );
}

export interface ListGroupProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

export function ListGroup({ className, children, ...props }: ListGroupProps) {
  return (
    <div className={['hui-list-group', className].filter(Boolean).join(' ')} {...props}>
      {children}
    </div>
  );
}

export interface ListRowProps {
  leading?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>['onClick'];
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

/**
 * Standard Hi0 grouped row used across System Settings, Apps, Environment, and Passwords.
 * Renders a native `<button>` when `onClick` is provided for guaranteed keyboard & screen-reader semantics.
 */
export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  disabled,
  className,
  'aria-label': ariaLabel,
}: ListRowProps) {
  const content = (
    <>
      {leading ? <span className="hui-list-row__leading">{leading}</span> : null}
      <span className="hui-list-row__body">
        <span className="hui-list-row__title">{title}</span>
        {subtitle ? <span className="hui-list-row__sub">{subtitle}</span> : null}
      </span>
      {trailing ? <span className="hui-list-row__trailing">{trailing}</span> : null}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={['hui-list-row', 'hui-list-row--interactive', className]
          .filter(Boolean)
          .join(' ')}
        onClick={onClick}
        disabled={disabled}
        aria-label={ariaLabel}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={['hui-list-row', className].filter(Boolean).join(' ')} aria-label={ariaLabel}>
      {content}
    </div>
  );
}
