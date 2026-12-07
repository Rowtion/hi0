import * as React from 'react';

export interface AppShellProps extends React.HTMLAttributes<HTMLDivElement> {
  sidebar?: React.ReactNode;
  header?: React.ReactNode;
  aside?: React.ReactNode;
  sidebarWidth?: number;
  children: React.ReactNode;
}

export function AppShell({
  sidebar,
  header,
  aside,
  sidebarWidth = 220,
  children,
  className,
  style,
  ...rest
}: AppShellProps) {
  return (
    <div
      className={['hui-shell', className].filter(Boolean).join(' ')}
      style={{ '--hui-sidebar-w': `${sidebarWidth}px`, ...style } as React.CSSProperties}
      {...rest}
    >
      {sidebar ? <aside className="hui-shell__sidebar">{sidebar}</aside> : null}
      <div className="hui-shell__main">
        {header ? <header className="hui-shell__header">{header}</header> : null}
        <div className="hui-shell__body">
          <div className="hui-shell__content">{children}</div>
          {aside ? <aside className="hui-shell__aside">{aside}</aside> : null}
        </div>
      </div>
    </div>
  );
}
