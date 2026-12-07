import * as React from 'react';

export interface DockItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  running?: boolean;
  active?: boolean;
  badge?: number;
  separatorBefore?: boolean;
  onClick?: () => void;
}

export interface DockProps extends React.HTMLAttributes<HTMLElement> {
  items: readonly DockItem[];
  'aria-label'?: string;
}

export function Dock({ items, className, 'aria-label': ariaLabel = 'Dock', ...rest }: DockProps) {
  return (
    <nav aria-label={ariaLabel} className={['hui-dock', className].filter(Boolean).join(' ')} {...rest}>
      {items.map((item) => (
        <React.Fragment key={item.id}>
          {item.separatorBefore ? <span className="hui-dock__sep" aria-hidden="true" /> : null}
          <button
            type="button"
            className={['hui-dock__item', item.active ? 'hui-dock__item--active' : ''].filter(Boolean).join(' ')}
            aria-label={item.label}
            aria-current={item.active ? 'page' : undefined}
            title={item.label}
            onClick={item.onClick}
          >
            <span className="hui-dock__tile">
              {item.icon}
              {item.badge && item.badge > 0 ? (
                <span className="hui-dock__badge" aria-label={`${item.badge} notifications`}>
                  {item.badge > 9 ? '9+' : item.badge}
                </span>
              ) : null}
            </span>
            <span
              className={['hui-dock__dot', item.running || item.active ? 'hui-dock__dot--on' : '']
                .filter(Boolean)
                .join(' ')}
              aria-hidden="true"
            />
          </button>
        </React.Fragment>
      ))}
    </nav>
  );
}
