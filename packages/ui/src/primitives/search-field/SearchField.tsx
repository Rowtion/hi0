import { isComposing } from '@ui-sdk/core';
import {
  Input as BaseInput,
  InputClear as BaseInputClear,
  InputGroup as BaseInputGroup,
  createInputController,
  type InputController,
  type InputValueChangeReason,
} from '@ui-sdk/react/input';
import type { KeyboardEvent, ReactNode } from 'react';

export interface SearchFieldProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string, details: { reason: InputValueChangeReason }) => void;
  onSubmit?: (value: string) => void;
  placeholder?: string;
  /** Accessible name (required when no visible `<label>` is paired). */
  'aria-label': string;
  clearLabel?: string;
  shortcutHint?: string;
  leadingIcon?: ReactNode;
  size?: 'sm' | 'md';
  pill?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  controller?: InputController;
  className?: string;
}

function DefaultSearchIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function DefaultClearIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

/**
 * Hi0 SearchField powered by `@ui-sdk/react/input` (`InputGroup` + `Input` + `InputClear`).
 * - Pressing the icon/padding focuses the input automatically.
 * - Clear button appears only while non-empty and returns focus to the input on clear.
 * - Respects CJK IME composition (`isComposing`) before firing `onSubmit` on Enter.
 */
export function SearchField({
  value,
  defaultValue,
  onValueChange,
  onSubmit,
  placeholder,
  'aria-label': ariaLabel,
  clearLabel = 'Clear',
  shortcutHint,
  leadingIcon,
  size = 'md',
  pill = true,
  disabled = false,
  autoFocus,
  controller,
  className,
}: SearchFieldProps) {
  const cls = [
    'hui-search',
    size === 'sm' ? 'hui-search--sm' : '',
    pill ? 'hui-search--pill' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const handleKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'Enter' && onSubmit && !isComposing(ev.nativeEvent)) {
      ev.preventDefault();
      onSubmit(ev.currentTarget.value);
    }
  };

  return (
    <BaseInputGroup className={cls} data-disabled={disabled ? '' : undefined}>
      <span className="hui-search__icon">{leadingIcon ?? <DefaultSearchIcon />}</span>
      <BaseInput
        type="search"
        className="hui-search__input"
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        autoFocus={autoFocus}
        controller={controller}
      />
      <BaseInputClear className="hui-search__clear" aria-label={clearLabel}>
        <DefaultClearIcon />
      </BaseInputClear>
      {shortcutHint ? (
        <kbd className="hui-search__kbd" aria-hidden="true">
          {shortcutHint}
        </kbd>
      ) : null}
    </BaseInputGroup>
  );
}

export { createInputController };
export type { InputController, InputValueChangeReason };
