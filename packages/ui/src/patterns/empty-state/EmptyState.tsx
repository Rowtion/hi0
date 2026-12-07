import * as React from 'react';

export interface EmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  ...rest
}: EmptyStateProps) {
  return (
    <div className={['hui-empty', className].filter(Boolean).join(' ')} {...rest}>
      {icon ? (
        <div className="hui-empty__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <div className="hui-empty__title">{title}</div>
      {description ? <div className="hui-empty__desc">{description}</div> : null}
      {action ? <div className="hui-empty__action">{action}</div> : null}
    </div>
  );
}
