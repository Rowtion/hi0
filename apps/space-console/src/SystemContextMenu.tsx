import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export type ContextMenuEntry =
  | {
      type: 'item';
      id: string;
      label: string;
      icon?: ReactNode;
      tone?: 'default' | 'danger';
      disabled?: boolean;
      onSelect: () => void;
    }
  | {
      type: 'separator';
      id: string;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

export interface SystemContextMenuProps {
  menu: ContextMenuState | null;
  onClose: () => void;
}

export function SystemContextMenu({ menu, onClose }: SystemContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!menu) {
      setPos(null);
      return;
    }
    const el = menuRef.current;
    const width = el?.offsetWidth ?? 196;
    const height = el?.offsetHeight ?? 180;
    const pad = 10;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - height - pad));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (menuRef.current && ev.target instanceof Node && menuRef.current.contains(ev.target)) {
        return;
      }
      onClose();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    const onScrollOrResize = () => onClose();

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('blur', onScrollOrResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('blur', onScrollOrResize);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  return (
    <div
      ref={menuRef}
      role="menu"
      className="hi0-ctx-menu arc-ui"
      style={{
        left: `${pos?.left ?? menu.x}px`,
        top: `${pos?.top ?? menu.y}px`,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onContextMenu={(ev) => ev.preventDefault()}
    >
      {menu.items.map((entry) => {
        if (entry.type === 'separator') {
          return <div key={entry.id} role="separator" className="hi0-ctx-menu__sep" />;
        }
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            className="hi0-ctx-menu__item"
            data-tone={entry.tone ?? 'default'}
            disabled={entry.disabled}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            {entry.icon ? <span className="hi0-ctx-menu__icon">{entry.icon}</span> : null}
            <span className="hi0-ctx-menu__label">{entry.label}</span>
          </button>
        );
      })}
    </div>
  );
}
