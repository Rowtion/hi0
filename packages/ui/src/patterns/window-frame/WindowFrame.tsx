import * as React from 'react';

export interface WindowFrameProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode;
  icon?: React.ReactNode;
  centerToolbar?: React.ReactNode;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose?: () => void;
  active?: boolean;
  children: React.ReactNode;
}

export function WindowFrame({
  title,
  icon,
  centerToolbar,
  onMinimize,
  onMaximize,
  onClose,
  active = true,
  children,
  className,
  ...rest
}: WindowFrameProps) {
  return (
    <div
      className={['hui-window', active ? 'hui-window--active' : '', className].filter(Boolean).join(' ')}
      {...rest}
    >
      <div className="hui-window__bar">
        <div className="hui-window__identity">
          {icon ? (
            <span className="hui-window__icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <span className="hui-window__title">{title}</span>
        </div>

        {centerToolbar ? <div className="hui-window__center">{centerToolbar}</div> : <div />}

        <div className="hui-window__controls">
          <button
            type="button"
            className="hui-window__ctrl"
            aria-label="Minimize"
            onClick={onMinimize}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2 5h6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="hui-window__ctrl"
            aria-label="Maximize"
            onClick={onMaximize}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <rect x="2.2" y="2.2" width="5.6" height="5.6" rx="1.1" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
          <button
            type="button"
            className="hui-window__ctrl hui-window__ctrl--close"
            aria-label="Close"
            onClick={onClose}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <div className="hui-window__content">{children}</div>
    </div>
  );
}
