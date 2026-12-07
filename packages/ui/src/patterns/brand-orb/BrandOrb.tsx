import * as React from 'react';

export type BrandOrbSize = 'sm' | 'md' | 'lg';
export type BrandOrbStatus = 'online' | 'working' | 'offline';

export interface BrandOrbProps extends React.HTMLAttributes<HTMLDivElement> {
  label: string;
  icon: React.ReactNode;
  size?: BrandOrbSize;
  status?: BrandOrbStatus;
  interactive?: boolean;
  onClick?: () => void;
}

export function BrandOrb({
  label,
  icon,
  size = 'md',
  status,
  interactive,
  onClick,
  className,
  ...rest
}: BrandOrbProps) {
  const isBtn = Boolean(onClick) || Boolean(interactive);
  const classes = ['hui-orb', `hui-orb--${size}`, isBtn ? 'hui-orb--interactive' : '', className]
    .filter(Boolean)
    .join(' ');

  if (onClick) {
    return (
      <button type="button" className={classes} onClick={onClick} aria-label={label}>
        <span className="hui-orb__inner">{icon}</span>
        {status ? <span className={`hui-orb__dot hui-orb__dot--${status}`} aria-hidden="true" /> : null}
      </button>
    );
  }

  return (
    <div className={classes} role="img" aria-label={label} {...rest}>
      <span className="hui-orb__inner">{icon}</span>
      {status ? <span className={`hui-orb__dot hui-orb__dot--${status}`} aria-hidden="true" /> : null}
    </div>
  );
}
