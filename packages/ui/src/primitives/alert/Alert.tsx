import * as React from 'react';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: AlertTone;
  title?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function Alert({
  tone = 'info',
  title,
  icon,
  action,
  children,
  className,
  ...rest
}: AlertProps) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={['hui-alert', `hui-alert--${tone}`, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {icon ? (
        <span className="hui-alert__icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <div className="hui-alert__body">
        {title ? <div className="hui-alert__title">{title}</div> : null}
        {children ? <div className="hui-alert__text">{children}</div> : null}
      </div>
      {action ? <div className="hui-alert__action">{action}</div> : null}
    </div>
  );
}
