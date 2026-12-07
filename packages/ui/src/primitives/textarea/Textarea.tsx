import * as React from 'react';
import {
  Field as SdkField,
  FieldDescription as SdkFieldDescription,
  FieldError as SdkFieldError,
  FieldLabel as SdkFieldLabel,
} from '@ui-sdk/react/field';
import { Textarea as SdkTextarea, type InputValueChangeReason } from '@ui-sdk/react/textarea';

export interface TextareaProps {
  id?: string;
  name?: string;
  label?: React.ReactNode;
  description?: React.ReactNode;
  error?: React.ReactNode;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string, reason: InputValueChangeReason) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  rows?: number;
  autoResize?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function Textarea({
  id,
  name,
  label,
  description,
  error,
  value,
  defaultValue,
  onValueChange,
  onSubmit,
  placeholder,
  rows = 3,
  autoResize = true,
  disabled = false,
  readOnly = false,
  required = false,
  className,
  'aria-label': ariaLabel,
}: TextareaProps) {
  const invalid = Boolean(error);

  return (
    <SdkField
      name={name}
      disabled={disabled}
      invalid={invalid}
      className={['hui-field', className].filter(Boolean).join(' ')}
    >
      {label ? <SdkFieldLabel className="hui-field__label">{label}</SdkFieldLabel> : null}

      <SdkTextarea
        id={id}
        className={['hui-textarea', invalid ? 'hui-textarea--invalid' : ''].filter(Boolean).join(' ')}
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange ? (next, details) => onValueChange(next, details.reason) : undefined}
        onSubmit={onSubmit ? (val) => onSubmit(val) : undefined}
        placeholder={placeholder}
        rows={rows}
        autoResize={autoResize}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        aria-label={!label ? ariaLabel ?? placeholder : ariaLabel}
      />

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
