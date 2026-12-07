import * as React from 'react';
import {
  Menu as SdkMenu,
  MenuContent as SdkMenuContent,
  MenuItem as SdkMenuItem,
  MenuSeparator as SdkMenuSeparator,
  MenuShortcut as SdkMenuShortcut,
  MenuTrigger as SdkMenuTrigger,
  createMenuController,
  type MenuController,
} from '@ui-sdk/react/menu';

export interface MenuActionItem {
  type?: 'item';
  value: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  destructive?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface MenuDividerItem {
  type: 'separator';
  id: string;
}

export type MenuEntry = MenuActionItem | MenuDividerItem;

export interface MenuProps {
  trigger: React.ReactNode;
  items: readonly MenuEntry[];
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  className?: string;
  controller?: MenuController;
}

export function Menu({
  trigger,
  items,
  side = 'bottom',
  align = 'start',
  sideOffset = 6,
  className,
  controller,
}: MenuProps) {
  return (
    <SdkMenu controller={controller}>
      <SdkMenuTrigger
        render={(props) =>
          React.isValidElement(trigger)
            ? React.cloneElement(trigger as React.ReactElement<Record<string, unknown>>, props)
            : <button type="button" {...props}>{trigger}</button>
        }
      />

      <SdkMenuContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={['hui-popup', 'hui-menu', className].filter(Boolean).join(' ')}
      >
        {items.map((entry) => {
          if (entry.type === 'separator') {
            return <SdkMenuSeparator key={entry.id} className="hui-menu__sep" />;
          }
          return (
            <SdkMenuItem
              key={entry.value}
              value={entry.value}
              label={entry.label}
              disabled={entry.disabled}
              destructive={entry.destructive}
              onSelect={entry.onSelect}
              className={['hui-menu-item', entry.destructive ? 'hui-menu-item--danger' : '']
                .filter(Boolean)
                .join(' ')}
            >
              {entry.icon ? (
                <span className="hui-menu-item__icon" aria-hidden="true">
                  {entry.icon}
                </span>
              ) : null}
              <span className="hui-menu-item__label">{entry.label}</span>
              {entry.shortcut ? (
                <SdkMenuShortcut className="hui-menu-item__kbd">{entry.shortcut}</SdkMenuShortcut>
              ) : null}
            </SdkMenuItem>
          );
        })}
      </SdkMenuContent>
    </SdkMenu>
  );
}

export {
  SdkMenu as MenuRoot,
  SdkMenuContent as MenuContent,
  SdkMenuItem as MenuItem,
  SdkMenuSeparator as MenuSeparator,
  SdkMenuShortcut as MenuShortcut,
  SdkMenuTrigger as MenuTrigger,
  createMenuController,
};
export type { MenuController };
