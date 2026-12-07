import * as React from 'react';
import {
  Dialog as SdkDialog,
  DialogBackdrop as SdkDialogBackdrop,
  DialogContent as SdkDialogContent,
  DialogTitle as SdkDialogTitle,
} from '@ui-sdk/react/dialog';

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  description?: string;
  shortcut?: string;
  keywords?: readonly string[];
  icon?: React.ReactNode;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: readonly CommandItem[];
  placeholder?: string;
  emptyLabel?: string;
  title?: string;
}

export function CommandPalette({
  open,
  onOpenChange,
  items,
  placeholder = 'Search components, pages, or commands…',
  emptyLabel = 'No matching results.',
  title = 'Command Palette',
}: CommandPaletteProps) {
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false) ||
        (item.keywords?.some((k) => k.toLowerCase().includes(q)) ?? false),
    );
  }, [items, query]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, CommandItem[]>();
    for (const item of filtered) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return [...map.entries()];
  }, [filtered]);

  const flatOrder = React.useMemo(() => grouped.flatMap(([, list]) => list), [grouped]);

  const runItem = (item: CommandItem | undefined) => {
    if (!item) return;
    onOpenChange(false);
    item.onSelect();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (flatOrder.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatOrder.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatOrder.length) % flatOrder.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(flatOrder[activeIndex]);
    }
  };

  return (
    <SdkDialog open={open} onOpenChange={(next) => onOpenChange(next)}>
      <SdkDialogBackdrop className="hui-dialog__backdrop" />
      <SdkDialogContent className="hui-cmd" onKeyDown={handleKeyDown}>
        <SdkDialogTitle className="hui-sr-only">{title}</SdkDialogTitle>

        <div className="hui-cmd__head">
          <svg className="hui-cmd__search-icon" width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="7.25" cy="7.25" r="4.75" stroke="currentColor" strokeWidth="1.5" />
            <path d="M10.9 10.9L14 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            className="hui-cmd__input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={title}
          />
          <kbd className="hui-kbd">Esc</kbd>
        </div>

        <div className="hui-cmd__body" role="listbox" aria-label={title}>
          {grouped.length === 0 ? (
            <div className="hui-cmd__empty">{emptyLabel}</div>
          ) : (
            grouped.map(([groupName, list]) => (
              <div key={groupName} className="hui-cmd__group">
                <div className="hui-cmd__group-label">{groupName}</div>
                {list.map((item) => {
                  const idx = flatOrder.indexOf(item);
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-active={isActive ? 'true' : undefined}
                      className="hui-cmd__item"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => runItem(item)}
                    >
                      {item.icon ? (
                        <span className="hui-cmd__icon" aria-hidden="true">
                          {item.icon}
                        </span>
                      ) : null}
                      <span className="hui-cmd__item-text">
                        <span className="hui-cmd__item-label">{item.label}</span>
                        {item.description ? <span className="hui-cmd__item-desc">{item.description}</span> : null}
                      </span>
                      {item.shortcut ? <kbd className="hui-kbd">{item.shortcut}</kbd> : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </SdkDialogContent>
    </SdkDialog>
  );
}
