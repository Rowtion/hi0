import * as React from 'react';
import {
  Tabs as SdkTabs,
  TabsIndicator as SdkTabsIndicator,
  TabsList as SdkTabsList,
  TabsPanel as SdkTabsPanel,
  TabsTab as SdkTabsTab,
  createTabsController,
  type TabsController,
} from '@ui-sdk/react/tabs';

export interface TabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  disabled?: boolean;
  content: React.ReactNode;
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  variant?: 'underline' | 'pill';
  className?: string;
  controller?: TabsController<T>;
  'aria-label'?: string;
}

export function Tabs<T extends string = string>({
  items,
  value,
  defaultValue,
  onValueChange,
  variant = 'underline',
  className,
  controller,
  'aria-label': ariaLabel,
}: TabsProps<T>) {
  const initialDefault = value === undefined ? (defaultValue ?? items[0]?.value) : undefined;

  return (
    <SdkTabs<T>
      className={['hui-tabs', `hui-tabs--${variant}`, className].filter(Boolean).join(' ')}
      value={value}
      defaultValue={initialDefault}
      onValueChange={
        onValueChange
          ? (next) => {
              if (next !== null) onValueChange(next);
            }
          : undefined
      }
      controller={controller}
    >
      <SdkTabsList className="hui-tabs__list" aria-label={ariaLabel}>
        <SdkTabsIndicator className="hui-tabs__indicator" />
        {items.map((item) => (
          <SdkTabsTab key={item.value} value={item.value} disabled={item.disabled} className="hui-tabs__tab">
            {item.icon ? (
              <span className="hui-tabs__icon" aria-hidden="true">
                {item.icon}
              </span>
            ) : null}
            <span>{item.label}</span>
            {item.badge !== undefined ? <span className="hui-tabs__badge">{item.badge}</span> : null}
          </SdkTabsTab>
        ))}
      </SdkTabsList>

      {items.map((item) => (
        <SdkTabsPanel key={item.value} value={item.value} className="hui-tabs__panel">
          {item.content}
        </SdkTabsPanel>
      ))}
    </SdkTabs>
  );
}

export {
  SdkTabs as TabsRoot,
  SdkTabsList as TabsList,
  SdkTabsTab as TabsTab,
  SdkTabsIndicator as TabsIndicator,
  SdkTabsPanel as TabsPanel,
  createTabsController,
};
export type { TabsController };
