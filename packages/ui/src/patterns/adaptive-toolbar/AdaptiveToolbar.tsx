import * as React from 'react';
import { Menu, type MenuEntry } from '../../primitives/menu/Menu';

export interface AdaptiveToolbarAction {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  destructive?: boolean;
  active?: boolean;
  onSelect: () => void;
}

export interface AdaptiveToolbarProps {
  actions: readonly AdaptiveToolbarAction[];
  /** Approximate width budget per visible item in px (used for responsive overflow calculation). */
  itemWidthPx?: number;
  className?: string;
  'aria-label'?: string;
}

export function AdaptiveToolbar({
  actions,
  itemWidthPx = 104,
  className,
  'aria-label': ariaLabel = 'Toolbar',
}: AdaptiveToolbarProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [visibleCount, setVisibleCount] = React.useState(actions.length);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const recalc = (width: number) => {
      if (width <= 0) return;
      const totalNeeded = actions.length * itemWidthPx;
      if (totalNeeded <= width) {
        setVisibleCount(actions.length);
      } else {
        const reserveForMore = 44;
        const fit = Math.max(1, Math.floor((width - reserveForMore) / itemWidthPx));
        setVisibleCount(Math.min(actions.length, fit));
      }
    };

    recalc(el.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        recalc(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [actions.length, itemWidthPx]);

  const visible = actions.slice(0, visibleCount);
  const overflow = actions.slice(visibleCount);

  const overflowEntries: MenuEntry[] = overflow.map((act) => ({
    value: act.id,
    label: act.label,
    icon: act.icon,
    shortcut: act.shortcut,
    destructive: act.destructive,
    onSelect: act.onSelect,
  }));

  return (
    <div
      ref={containerRef}
      role="toolbar"
      aria-label={ariaLabel}
      className={['hui-adaptive-bar', className].filter(Boolean).join(' ')}
    >
      {visible.map((act) => (
        <button
          key={act.id}
          type="button"
          onClick={act.onSelect}
          data-active={act.active ? 'true' : undefined}
          className={['hui-adaptive-bar__btn', act.destructive ? 'hui-adaptive-bar__btn--danger' : '']
            .filter(Boolean)
            .join(' ')}
        >
          {act.icon ? (
            <span className="hui-adaptive-bar__icon" aria-hidden="true">
              {act.icon}
            </span>
          ) : null}
          <span>{act.label}</span>
        </button>
      ))}

      {overflowEntries.length > 0 ? (
        <Menu
          align="end"
          items={overflowEntries}
          trigger={
            <button type="button" className="hui-adaptive-bar__more" aria-label={`More actions (${overflowEntries.length})`}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <circle cx="3.5" cy="8" r="1.3" />
                <circle cx="8" cy="8" r="1.3" />
                <circle cx="12.5" cy="8" r="1.3" />
              </svg>
            </button>
          }
        />
      ) : null}
    </div>
  );
}
