import * as React from 'react';
import {
  Checkbox as SdkCheckbox,
  CheckboxIndicator as SdkCheckboxIndicator,
  createCheckboxController,
  type CheckboxCheckedChangeReason,
  type CheckboxController,
  type CheckedState,
} from '@ui-sdk/react/checkbox';

export interface CheckboxProps {
  checked?: CheckedState;
  defaultChecked?: CheckedState;
  onCheckedChange?: (checked: CheckedState, reason: CheckboxCheckedChangeReason) => void;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
  controller?: CheckboxController;
  'aria-label'?: string;
}

export function Checkbox({
  checked,
  defaultChecked,
  onCheckedChange,
  disabled = false,
  readOnly = false,
  required = false,
  name,
  value,
  label,
  description,
  className,
  controller,
  'aria-label': ariaLabel,
}: CheckboxProps) {
  const control = (
    <SdkCheckbox
      className="hui-checkbox__box"
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={onCheckedChange ? (next, details) => onCheckedChange(next, details.reason) : undefined}
      disabled={disabled}
      readOnly={readOnly}
      required={required}
      name={name}
      value={value}
      controller={controller}
      aria-label={!label ? ariaLabel : ariaLabel}
    >
      <SdkCheckboxIndicator className="hui-checkbox__ind">
        {(state) =>
          state.indeterminate ? (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 6h7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M2.4 6.3L4.9 8.8L9.6 3.5"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )
        }
      </SdkCheckboxIndicator>
    </SdkCheckbox>
  );

  if (!label && !description) {
    return <span className={['hui-checkbox', className].filter(Boolean).join(' ')}>{control}</span>;
  }

  return (
    <label className={['hui-checkbox', disabled ? 'hui-checkbox--disabled' : '', className].filter(Boolean).join(' ')}>
      {control}
      <span className="hui-checkbox__text">
        {label ? <span className="hui-checkbox__label">{label}</span> : null}
        {description ? <span className="hui-checkbox__desc">{description}</span> : null}
      </span>
    </label>
  );
}

export { createCheckboxController };
export type { CheckboxCheckedChangeReason, CheckboxController, CheckedState };
