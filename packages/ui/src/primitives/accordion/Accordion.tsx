import * as React from 'react';
import {
  Accordion as SdkAccordion,
  AccordionHeader as SdkAccordionHeader,
  AccordionItem as SdkAccordionItem,
  AccordionPanel as SdkAccordionPanel,
  AccordionTrigger as SdkAccordionTrigger,
  createAccordionController,
  type AccordionController,
} from '@ui-sdk/react/accordion';

export interface AccordionEntry<T extends string = string> {
  value: T;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  content: React.ReactNode;
  disabled?: boolean;
}

export interface AccordionProps<T extends string = string> {
  items: readonly AccordionEntry<T>[];
  value?: T[];
  defaultValue?: T[];
  onValueChange?: (value: T[]) => void;
  multiple?: boolean;
  collapsible?: boolean;
  className?: string;
  controller?: AccordionController<T>;
}

export function Accordion<T extends string = string>({
  items,
  value,
  defaultValue,
  onValueChange,
  multiple = false,
  collapsible = true,
  className,
  controller,
}: AccordionProps<T>) {
  return (
    <SdkAccordion<T>
      className={['hui-accordion', className].filter(Boolean).join(' ')}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
      multiple={multiple}
      collapsible={collapsible}
      controller={controller}
    >
      {items.map((item) => (
        <SdkAccordionItem key={item.value} value={item.value} disabled={item.disabled} className="hui-accordion__item">
          <SdkAccordionHeader className="hui-accordion__header">
            <SdkAccordionTrigger className="hui-accordion__trigger">
              <span className="hui-accordion__heading">
                <span className="hui-accordion__title">{item.title}</span>
                {item.subtitle ? <span className="hui-accordion__sub">{item.subtitle}</span> : null}
              </span>
              <svg
                className="hui-accordion__chev"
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
            </SdkAccordionTrigger>
          </SdkAccordionHeader>
          <SdkAccordionPanel className="hui-accordion__panel">
            <div className="hui-accordion__body">{item.content}</div>
          </SdkAccordionPanel>
        </SdkAccordionItem>
      ))}
    </SdkAccordion>
  );
}

export { createAccordionController };
export type { AccordionController };
