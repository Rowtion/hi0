import type { HTMLAttributes, ReactNode } from 'react';

export type SurfaceElevation = 'canvas' | 'sunken' | 'card' | 'float';
export type SurfacePadding = 'none' | 'sm' | 'md' | 'lg';

export interface SurfaceProps extends HTMLAttributes<HTMLDivElement> {
  /** Optical Cloud & Abyss elevation level. */
  elevation?: SurfaceElevation;
  /** Internal padding preset aligned to the 4px spacing grid. */
  padding?: SurfacePadding;
  children?: ReactNode;
}

/**
 * Cloud & Abyss solid optical surface.
 * Light mode renders pure white cloud faces with a 90% top rim and soft cold shadows;
 * Dark mode renders Abyssal obsidian gradients with a 14% moonlit top rim and zero border bleed.
 */
export function Surface({
  elevation = 'card',
  padding = 'md',
  className,
  children,
  ...props
}: SurfaceProps) {
  const cls = [
    'hui-surface',
    `hui-surface--${elevation}`,
    `hui-surface--pad-${padding}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={cls} data-elevation={elevation} {...props}>
      {children}
    </div>
  );
}
