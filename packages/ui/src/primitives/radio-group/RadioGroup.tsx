import * as React from 'react';
import {
  Radio as SdkRadio,
  RadioGroup as SdkRadioGroup,
  RadioIndicator as SdkRadioIndicator,
  createRadioGroupController,
  type RadioGroupController,
  type RadioGroupValueChangeReason,
} from '@ui-sdk/react/radio';

export interface RadioOption<T extends string = string> {
  value: T;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<T extends string = string> {
  options: readonly RadioOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T, reason: RadioGroupValueChangeReason) => void;
  name?: string;
  disabled?: boolean;
  orientation?: 'vertical' | 'horizontal';
  className?: string;
  controller?: RadioGroupController<T>;
  'aria-label'?: string;
}

export function RadioGroup<T extends string = string>({
  options,
  value,
  defaultValue,
  onValueChange,
  name,
  disabled = false,
  orientation = 'vertical',
  className,
  controller,
  'aria-label': ariaLabel,
}: RadioGroupProps<T>) {
  return (
    <SdkRadioGroup<T>
      className={['hui-radio-group', orientation === 'horizontal' ? 'hui-radio-group--row' : '', className]
        .filter(Boolean)
        .join(' ')}
      value={value}
      defaultValue={defaultValue}
      onValueChange={
        onValueChange
          ? (next, details) => {
              if (next !== null) onValueChange(next, details.reason);
            }
          : undefined
      }
      name={name}
      disabled={disabled}
      controller={controller}
      aria-label={ariaLabel}
    >
      {options.map((opt) => (
        <label
          key={opt.value}
          className={['hui-radio-item', disabled || opt.disabled ? 'hui-radio-item--disabled' : '']
            .filter(Boolean)
            .join(' ')}
        >
          <SdkRadio value={opt.value} disabled={opt.disabled} className="hui-radio__dot">
            <SdkRadioIndicator className="hui-radio__inner" />
          </SdkRadio>
          <span className="hui-checkbox__text">
            <span className="hui-checkbox__label">{opt.label}</span>
            {opt.description ? <span className="hui-checkbox__desc">{opt.description}</span> : null}
          </span>
        </label>
      ))}
    </SdkRadioGroup>
  );
}

export { createRadioGroupController };
export type { RadioGroupController, RadioGroupValueChangeReason };
