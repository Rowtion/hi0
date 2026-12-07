import * as React from 'react';
import {
  Field as SdkField,
  FieldDescription as SdkFieldDescription,
  FieldError as SdkFieldError,
  FieldLabel as SdkFieldLabel,
} from '@ui-sdk/react/field';
import {
  PasswordInput as SdkPasswordInput,
  PasswordInputControl as SdkPasswordInputControl,
  PasswordInputToggle as SdkPasswordInputToggle,
  type InputValueChangeReason,
} from '@ui-sdk/react/password-input';

export interface PasswordFieldProps {
  id?: string;
  name?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string, reason: InputValueChangeReason) => void;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  autoComplete?: string;
  className?: string;
  'aria-label'?: string;
}

export function PasswordField({
  id,
  name,
  label,
  description,
  error,
  value,
  defaultValue,
  onValueChange,
  placeholder = '••••••••',
  disabled = false,
  readOnly = false,
  required = false,
  autoComplete = 'current-password',
  className,
  'aria-label': ariaLabel,
}: PasswordFieldProps) {
  const invalid = Boolean(error);

  return (
    <SdkField
      name={name}
      disabled={disabled}
      invalid={invalid}
      className={['hui-field', className].filter(Boolean).join(' ')}
    >
      {label ? <SdkFieldLabel className="hui-field__label">{label}</SdkFieldLabel> : null}

      <SdkPasswordInput
        name={name}
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange ? (next, details) => onValueChange(next, details.reason) : undefined}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        autoComplete={autoComplete}
        className={['hui-input-box', invalid ? 'hui-input-box--invalid' : ''].filter(Boolean).join(' ')}
      >
        <SdkPasswordInputControl
          id={id}
          className="hui-input-box__control"
          placeholder={placeholder}
          aria-label={!label ? ariaLabel ?? 'Password' : ariaLabel}
        />
        <SdkPasswordInputToggle className="hui-pw-toggle" aria-label="Show password">
          {(state) =>
            state.visible ? (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.5 2.5l11 11M6.4 6.5A2.2 2.2 0 009.5 9.6M1.8 8s2.3-4.2 6.2-4.2c1.2 0 2.3.4 3.2 1M14.2 8s-1.2 2.2-3.2 3.4"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M1.8 8S4.1 3.8 8 3.8 14.2 8 14.2 8 11.9 12.2 8 12.2 1.8 8 1.8 8z"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.4" />
              </svg>
            )
          }
        </SdkPasswordInputToggle>
      </SdkPasswordInput>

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
