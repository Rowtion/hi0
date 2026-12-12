"use client";

import { forwardRef, type CSSProperties, type HTMLAttributes } from 'react';

export type SurfaceElevation = 'low' | 'air' | 'high';
export type SurfaceTheme = 'light' | 'dark';
export interface FloatingSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  /** Contact + diffuse shadow. Default: air, the original Hi0 Computer surface. */
  elevation?: SurfaceElevation;
  /** Omit to inherit the nearest data-float-theme container; defaults to light. */
  theme?: SurfaceTheme;
  /** Lift on hover and keyboard focus within. Default: false. */
  lift?: boolean;
  /** Corner radius in pixels. Default: 20. */
  radius?: number;
}

/** A visual surface, not a button. Put semantic controls inside it. Import float-surface/style.css once. */
export const FloatingSurface = forwardRef<HTMLDivElement, FloatingSurfaceProps>(
  function FloatingSurface({ elevation = 'air', theme, lift = false, radius,
    className = '', style, ...props }, ref) {
    const radiusStyle = radius === undefined ? {} : { '--float-radius': `${Math.max(0, radius)}px` };
    const trimmedClass = className.trim();
    return <div {...props} ref={ref} className={trimmedClass ? `float-surface ${trimmedClass}` : 'float-surface'}
      data-float-elevation={elevation} data-float-theme={theme}
      data-float-lift={lift ? '' : undefined}
      style={{ ...radiusStyle, ...style } as CSSProperties} />;
  },
);
