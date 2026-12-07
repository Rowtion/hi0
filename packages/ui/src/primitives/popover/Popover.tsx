import * as React from 'react';
import {
  Popover as SdkPopover,
  PopoverClose as SdkPopoverClose,
  PopoverContent as SdkPopoverContent,
  PopoverDescription as SdkPopoverDescription,
  PopoverTitle as SdkPopoverTitle,
  PopoverTrigger as SdkPopoverTrigger,
  createPopoverController,
  type PopoverController,
} from '@ui-sdk/react/popover';

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  className?: string;
  controller?: PopoverController;
}

export function Popover({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  side = 'bottom',
  align = 'center',
  sideOffset = 8,
  className,
  controller,
}: PopoverProps) {
  return (
    <SdkPopover
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      controller={controller}
    >
      <SdkPopoverTrigger
        render={(props) =>
          React.isValidElement(trigger)
            ? React.cloneElement(trigger as React.ReactElement<Record<string, unknown>>, props)
            : <button type="button" {...props}>{trigger}</button>
        }
      />

      <SdkPopoverContent
        side={side}
        align={align}
        sideOffset={sideOffset}
        className={['hui-popup', 'hui-popover', className].filter(Boolean).join(' ')}
      >
        {title ? <SdkPopoverTitle className="hui-popover__title">{title}</SdkPopoverTitle> : null}
        {description ? <SdkPopoverDescription className="hui-popover__desc">{description}</SdkPopoverDescription> : null}
        <div className="hui-popover__body">{children}</div>
      </SdkPopoverContent>
    </SdkPopover>
  );
}

export {
  SdkPopover as PopoverRoot,
  SdkPopoverClose as PopoverClose,
  SdkPopoverContent as PopoverContent,
  SdkPopoverDescription as PopoverDescription,
  SdkPopoverTitle as PopoverTitle,
  SdkPopoverTrigger as PopoverTrigger,
  createPopoverController,
};
export type { PopoverController };
