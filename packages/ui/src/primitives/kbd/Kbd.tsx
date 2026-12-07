import * as React from 'react';

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  keys?: readonly string[];
  children?: React.ReactNode;
}

export function Kbd({ keys, children, className, ...rest }: KbdProps) {
  if (keys && keys.length > 0) {
    return (
      <span className={['hui-kbd-group', className].filter(Boolean).join(' ')} {...rest}>
        {keys.map((k, idx) => (
          <kbd key={`${k}-${idx}`} className="hui-kbd">
            {k}
          </kbd>
        ))}
      </span>
    );
  }

  return (
    <kbd className={['hui-kbd', className].filter(Boolean).join(' ')} {...rest}>
      {children}
    </kbd>
  );
}
