import * as React from 'react';
import {
  Toast as SdkToast,
  ToastAction as SdkToastAction,
  ToastClose as SdkToastClose,
  ToastDescription as SdkToastDescription,
  ToastRegion as SdkToastRegion,
  ToastTitle as SdkToastTitle,
  createToaster,
  toast,
  type ToastData,
  type ToastRegionProps,
  type Toaster,
} from '@ui-sdk/react/toast';

export interface ToastViewportProps {
  toaster?: Toaster<React.ReactNode>;
  side?: ToastRegionProps['side'];
  align?: ToastRegionProps['align'];
  maxVisible?: number;
  'aria-label'?: string;
}

export function ToastViewport({
  toaster,
  side = 'bottom',
  align = 'end',
  maxVisible = 3,
  'aria-label': ariaLabel = 'Notifications',
}: ToastViewportProps) {
  return (
    <SdkToastRegion
      toaster={toaster}
      side={side}
      align={align}
      maxVisible={maxVisible}
      aria-label={ariaLabel}
      className="hui-toast-region"
    >
      {(item: ToastData<React.ReactNode>) => (
        <SdkToast
          key={item.id}
          className={['hui-toast', item.type ? `hui-toast--${item.type}` : ''].filter(Boolean).join(' ')}
        >
          <div className="hui-toast__body">
            {item.title ? <SdkToastTitle className="hui-toast__title">{item.title}</SdkToastTitle> : null}
            {item.description ? (
              <SdkToastDescription className="hui-toast__desc">{item.description}</SdkToastDescription>
            ) : null}
          </div>
          <div className="hui-toast__actions">
            {item.action ? (
              <SdkToastAction className="hui-toast__action" onAction={item.action.onAction}>
                {item.action.label}
              </SdkToastAction>
            ) : null}
            <SdkToastClose className="hui-toast__close" aria-label="Dismiss">
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M3 3l6 6M9 3L3 9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </SdkToastClose>
          </div>
        </SdkToast>
      )}
    </SdkToastRegion>
  );
}

export { createToaster, toast };
export type { ToastData, Toaster };
