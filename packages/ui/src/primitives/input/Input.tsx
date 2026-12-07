import * as React from 'react';
import {
  Field as SdkField,
  FieldDescription as SdkFieldDescription,
  FieldError as SdkFieldError,
  FieldLabel as SdkFieldLabel,
} from '@ui-sdk/react/field';
import {
  Input as SdkInput,
  InputClear as SdkInputClear,
  InputGroup as SdkInputGroup,
  type InputValueChangeReason,
} from '@ui-sdk/react/input';

export type TextFieldSize = 'sm' | 'md';

export interface TextFieldProps {
  id?: string;
  name?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string, reason: InputValueChangeReason) => void;
  placeholder?: string;
  type?: React.HTMLInputTypeAttribute;
  size?: TextFieldSize;
  leadingIcon?: React.ReactNode;
  trailingAddon?: React.ReactNode;
  clearable?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  autoComplete?: string;
  className?: string;
  'aria-label'?: string;
}

export function Input({
  id,
  name,
  label,
  description,
  error,
  value,
  defaultValue,
  onValueChange,
  placeholder,
  type = 'text',
  size = 'md',
  leadingIcon,
  trailingAddon,
  clearable = false,
  disabled = false,
  readOnly = false,
  required = false,
  autoComplete,
  className,
  'aria-label': ariaLabel,
}: TextFieldProps) {
  const invalid = Boolean(error);

  return (
    <SdkField
      name={name}
      disabled={disabled}
      invalid={invalid}
      className={['hui-field', className].filter(Boolean).join(' ')}
    >
      {label ? (
        <SdkFieldLabel className="hui-field__label">
          {label}
          {required ? (
            <span className="hui-field__req" aria-hidden="true">
              *
            </span>
          ) : null}
        </SdkFieldLabel>
      ) : null}

      <SdkInputGroup
        className={['hui-input-box', size === 'sm' ? 'hui-input-box--sm' : '', invalid ? 'hui-input-box--invalid' : '']
          .filter(Boolean)
          .join(' ')}
      >
        {leadingIcon ? (
          <span className="hui-input-box__icon" aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}

        <SdkInput
          id={id}
          type={type}
          className="hui-input-box__control"
          value={value}
          defaultValue={defaultValue}
          onValueChange={onValueChange ? (next, details) => onValueChange(next, details.reason) : undefined}
          placeholder={placeholder}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          autoComplete={autoComplete}
          aria-label={!label ? ariaLabel ?? placeholder : ariaLabel}
        />

        {clearable ? (
          <SdkInputClear className="hui-search__clear" aria-label="Clear">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path
                d="M3 3l6 6M9 3L3 9"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </SdkInputClear>
        ) : null}

        {trailingAddon ? <span className="hui-input-box__addon">{trailingAddon}</span> : null}
      </SdkInputGroup>

      {error ? (
        <SdkFieldError match className="hui-field__error">
          {error}
        </SdkFieldError>
      ) : description ? (
        <SdkFieldDescription className="hui-field__desc">{description}</SdkFieldDescription>
      ) : null}
    </SdkField>
  );
}
