import type { CSSProperties, ReactNode, WheelEventHandler } from 'react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';

export interface MacScrollAreaProps {
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
  onWheel?: WheelEventHandler<HTMLDivElement>;
  onScrollNearBottom?: () => void;
  nearBottomThreshold?: number;
}

export function MacScrollArea({
  className,
  style,
  children,
  onWheel,
  onScrollNearBottom,
  nearBottomThreshold = 120,
}: MacScrollAreaProps) {
  return (
    <OverlayScrollbarsComponent
      defer
      className={className}
      style={style}
      onWheel={onWheel}
      options={{
        overflow: {
          x: 'hidden',
          y: 'scroll',
        },
        scrollbars: {
          theme: 'os-theme-hi0',
          visibility: 'auto',
          autoHide: 'scroll',
          autoHideDelay: 800,
          autoHideSuspend: false,
          dragScroll: true,
          clickScroll: true,
        },
      }}
      events={
        onScrollNearBottom
          ? {
              scroll: (instance) => {
                const viewport = instance.elements().viewport;
                if (
                  viewport.scrollTop + viewport.clientHeight >=
                  viewport.scrollHeight - nearBottomThreshold
                ) {
                  onScrollNearBottom();
                }
              },
            }
          : undefined
      }
    >
      {children}
    </OverlayScrollbarsComponent>
  );
}
