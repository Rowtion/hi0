import * as React from 'react';
import {
  Select as SdkSelect,
  SelectContent as SdkSelectContent,
  SelectItem as SdkSelectItem,
  SelectItemIndicator as SdkSelectItemIndicator,
  SelectItemText as SdkSelectItemText,
  SelectLabel as SdkSelectLabel,
  SelectList as SdkSelectList,
  SelectTrigger as SdkSelectTrigger,
  SelectValue as SdkSelectValue,
  createSelectController,
  type SelectController,
} from '@ui-sdk/react/select';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  label?: React.ReactNode;
  options: readonly SelectOption<T>[];
  value?: T;
  defaultValue?: T;
  onValueChange?: (value: T) => void;
  placeholder?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
  controller?: SelectController<T, false>;
  'aria-label'?: string;
}

export function Select<T extends string = string>({
  label,
  options,
  value,
  defaultValue,
  onValueChange,
  placeholder = 'Select…',
  disabled = false,
  name,
  className,
  controller,
  'aria-label': ariaLabel,
}: SelectProps<T>) {
  return (
    <div className={['hui-field', className].filter(Boolean).join(' ')}>
      <SdkSelect<T, false>
        value={value}
        defaultValue={defaultValue}
        onValueChange={
          onValueChange
            ? (next) => {
                if (next !== null) onValueChange(next);
              }
            : undefined
        }
        disabled={disabled}
        name={name}
        controller={controller}
      >
        {label ? <SdkSelectLabel className="hui-field__label">{label}</SdkSelectLabel> : null}

        <SdkSelectTrigger
          className="hui-select__trigger"
          aria-label={!label ? ariaLabel ?? placeholder : ariaLabel}
        >
          <SdkSelectValue className="hui-select__value" placeholder={placeholder} />
          <svg
            className="hui-select__chev"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4.5 6.2L8 9.7l3.5-3.5"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </SdkSelectTrigger>

        <SdkSelectContent sideOffset={6} className="hui-popup hui-select__content">
          <SdkSelectList className="hui-select__list">
            {options.map((opt) => (
              <SdkSelectItem
                key={opt.value}
                value={opt.value}
                label={opt.label}
                disabled={opt.disabled}
                className="hui-menu-item"
              >
                <span className="hui-menu-item__body">
                  <SdkSelectItemText className="hui-menu-item__label">{opt.label}</SdkSelectItemText>
                  {opt.description ? <span className="hui-menu-item__sub">{opt.description}</span> : null}
                </span>
                <SdkSelectItemIndicator className="hui-menu-item__check">
                  <svg width="13" height="13" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                    <path
                      d="M2.8 7.3L5.6 10.1L11.2 4.1"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </SdkSelectItemIndicator>
              </SdkSelectItem>
            ))}
          </SdkSelectList>
        </SdkSelectContent>
      </SdkSelect>
    </div>
  );
}

export { createSelectController };
export type { SelectController };
