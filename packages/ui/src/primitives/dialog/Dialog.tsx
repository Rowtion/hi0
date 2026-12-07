import * as React from 'react';
import {
  Dialog as SdkDialog,
  DialogBackdrop as SdkDialogBackdrop,
  DialogClose as SdkDialogClose,
  DialogContent as SdkDialogContent,
  DialogDescription as SdkDialogDescription,
  DialogTitle as SdkDialogTitle,
  DialogTrigger as SdkDialogTrigger,
  createDialogController,
  type DialogController,
} from '@ui-sdk/react/dialog';

export interface DialogProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  dismissible?: boolean;
  controller?: DialogController;
}

export function Dialog({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  controller,
}: DialogProps) {
  return (
    <SdkDialog
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      dismissible={dismissible}
      controller={controller}
    >
      {trigger ? (
        <SdkDialogTrigger
          render={(props) =>
            React.isValidElement(trigger)
              ? React.cloneElement(trigger as React.ReactElement<Record<string, unknown>>, props)
              : <button type="button" {...props}>{trigger}</button>
          }
        />
      ) : null}

      <SdkDialogBackdrop className="hui-dialog__backdrop" />

      <SdkDialogContent className={['hui-dialog__content', `hui-dialog__content--${size}`].join(' ')}>
        <div className="hui-dialog__head">
          <div className="hui-dialog__titles">
            <SdkDialogTitle className="hui-dialog__title">{title}</SdkDialogTitle>
            {description ? <SdkDialogDescription className="hui-dialog__desc">{description}</SdkDialogDescription> : null}
          </div>
          {dismissible ? (
            <SdkDialogClose className="hui-dialog__close" aria-label="Close">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path
                  d="M3.5 3.5l7 7M10.5 3.5l-7 7"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </SdkDialogClose>
          ) : null}
        </div>

        {children ? <div className="hui-dialog__body">{children}</div> : null}
        {footer ? <div className="hui-dialog__foot">{footer}</div> : null}
      </SdkDialogContent>
    </SdkDialog>
  );
}

export {
  SdkDialog as DialogRoot,
  SdkDialogBackdrop as DialogBackdrop,
  SdkDialogClose as DialogClose,
  SdkDialogContent as DialogContent,
  SdkDialogDescription as DialogDescription,
  SdkDialogTitle as DialogTitle,
  SdkDialogTrigger as DialogTrigger,
  createDialogController,
};
export type { DialogController };
