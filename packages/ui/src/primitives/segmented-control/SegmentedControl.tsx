import {
  SegmentedControl as BaseSegmentedControl,
  SegmentedControlIndicator as BaseSegmentedControlIndicator,
  SegmentedControlItem as BaseSegmentedControlItem,
  createSegmentedControlController,
  type SegmentedControlController,
  type SegmentedControlValueChangeReason,
} from '@ui-sdk/react/segmented-control';
import type { ReactNode } from 'react';

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T, details: { reason: SegmentedControlValueChangeReason }) => void;
  size?: 'sm' | 'md';
  pill?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
  name?: string;
  controller?: SegmentedControlController<T>;
  'aria-label'?: string;
  className?: string;
}

/**
 * Hi0 SegmentedControl powered by `@ui-sdk/react/segmented-control`.
 * Measures the checked segment automatically and glides a solid Cloud/Abyss indicator pill
 * behind it, with full roving keyboard navigation and hidden native radio form integration.
 */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  size = 'md',
  pill = false,
  fullWidth = false,
  disabled = false,
  name,
  controller,
  'aria-label': ariaLabel,
  className,
}: SegmentedControlProps<T>) {
  const cls = [
    'hui-seg',
    size === 'sm' ? 'hui-seg--sm' : '',
    pill ? 'hui-seg--pill' : '',
    fullWidth ? 'hui-seg--full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <BaseSegmentedControl
      className={cls}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange
          ? (next, details) => {
              if (next !== null) onValueChange(next, details);
            }
          : undefined
      }
      disabled={disabled}
      name={name}
      controller={controller}
      aria-label={ariaLabel}
    >
      <BaseSegmentedControlIndicator className="hui-seg__indicator" />
      {options.map((opt) => (
        <BaseSegmentedControlItem
          key={opt.value}
          value={opt.value}
          disabled={opt.disabled}
          className="hui-seg__item"
        >
          {opt.icon}
          <span>{opt.label}</span>
        </BaseSegmentedControlItem>
      ))}
    </BaseSegmentedControl>
  );
}

export {
  BaseSegmentedControl as SegmentedControlRoot,
  BaseSegmentedControlIndicator as SegmentedControlIndicator,
  BaseSegmentedControlItem as SegmentedControlItem,
  createSegmentedControlController,
};
export type { SegmentedControlController, SegmentedControlValueChangeReason };
