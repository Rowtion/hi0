import * as React from 'react';
import {
  Tooltip as SdkTooltip,
  TooltipContent as SdkTooltipContent,
  TooltipShortcut as SdkTooltipShortcut,
  TooltipTrigger as SdkTooltipTrigger,
  createTooltipController,
  type TooltipController,
} from '@ui-sdk/react/tooltip';

export interface TooltipProps {
  content: React.ReactNode;
  shortcut?: string;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  delay?: number;
  controller?: TooltipController;
}

export function Tooltip({
  content,
  shortcut,
  children,
  side = 'top',
  align = 'center',
  sideOffset = 6,
  delay = 280,
  controller,
}: TooltipProps) {
  return (
    <SdkTooltip delay={delay} controller={controller}>
      <SdkTooltipTrigger
        render={(props) =>
          React.isValidElement(children)
            ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, props)
            : <button type="button" {...props}>{children}</button>
        }
      />

      <SdkTooltipContent side={side} align={align} sideOffset={sideOffset} className="hui-tooltip">
        <span>{content}</span>
        {shortcut ? <SdkTooltipShortcut className="hui-tooltip__kbd">{shortcut}</SdkTooltipShortcut> : null}
      </SdkTooltipContent>
    </SdkTooltip>
  );
}

export { createTooltipController };
export type { TooltipController };
