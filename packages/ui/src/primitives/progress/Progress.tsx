import * as React from 'react';
import {
  Progress as SdkProgress,
  ProgressIndicator as SdkProgressIndicator,
  ProgressLabel as SdkProgressLabel,
  ProgressTrack as SdkProgressTrack,
  ProgressValue as SdkProgressValue,
} from '@ui-sdk/react/progress';

export type ProgressTone = 'accent' | 'success' | 'warning' | 'danger';

export interface ProgressProps {
  label?: React.ReactNode;
  value?: number | null;
  min?: number;
  max?: number;
  tone?: ProgressTone;
  showValue?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function Progress({
  label,
  value = null,
  min = 0,
  max = 100,
  tone = 'accent',
  showValue = true,
  className,
  'aria-label': ariaLabel,
}: ProgressProps) {
  return (
    <SdkProgress
      value={value}
      min={min}
      max={max}
      className={['hui-progress', `hui-progress--${tone}`, className].filter(Boolean).join(' ')}
      aria-label={!label ? ariaLabel ?? 'Progress' : ariaLabel}
    >
      {label || showValue ? (
        <div className="hui-progress__head">
          {label ? <SdkProgressLabel className="hui-progress__label">{label}</SdkProgressLabel> : <span />}
          {showValue && value !== null ? <SdkProgressValue className="hui-progress__val" /> : null}
        </div>
      ) : null}
      <SdkProgressTrack className="hui-progress__track">
        <SdkProgressIndicator className="hui-progress__bar" />
      </SdkProgressTrack>
    </SdkProgress>
  );
}
