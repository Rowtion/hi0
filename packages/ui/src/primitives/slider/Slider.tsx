import * as React from 'react';
import {
  Slider as SdkSlider,
  SliderControl as SdkSliderControl,
  SliderIndicator as SdkSliderIndicator,
  SliderThumb as SdkSliderThumb,
  SliderTrack as SdkSliderTrack,
  SliderValue as SdkSliderValue,
  createSliderController,
  type SliderController,
} from '@ui-sdk/react/slider';

export interface SliderProps {
  label?: React.ReactNode;
  value?: number;
  defaultValue?: number;
  onValueChange?: (value: number) => void;
  onValueCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  ticks?: readonly number[];
  unit?: string;
  formatValue?: (val: number) => string;
  disabled?: boolean;
  name?: string;
  className?: string;
  controller?: SliderController<number>;
  'aria-label'?: string;
}

export function Slider({
  label,
  value,
  defaultValue = 50,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step = 1,
  ticks,
  unit,
  formatValue,
  disabled = false,
  name,
  className,
  controller,
  'aria-label': ariaLabel,
}: SliderProps) {
  return (
    <SdkSlider<number>
      className={['hui-slider', className].filter(Boolean).join(' ')}
      value={value}
      defaultValue={value === undefined ? defaultValue : undefined}
      onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
      onValueCommit={onValueCommit ? (next) => onValueCommit(next) : undefined}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      name={name}
      controller={controller}
    >
      {label ? (
        <div className="hui-slider__head">
          <span className="hui-slider__label">{label}</span>
          <SdkSliderValue className="hui-slider__val">
            {(state) => {
              const raw = Array.isArray(state.value) ? (state.value[0] ?? defaultValue) : state.value;
              if (formatValue) return formatValue(raw);
              return unit ? `${raw} ${unit}` : String(raw);
            }}
          </SdkSliderValue>
        </div>
      ) : null}

      <SdkSliderControl className="hui-slider__control">
        <SdkSliderTrack className="hui-slider__track">
          <SdkSliderIndicator className="hui-slider__fill" />
          <SdkSliderThumb
            index={0}
            className="hui-slider__thumb"
            aria-label={ariaLabel ?? (typeof label === 'string' ? label : 'Slider')}
          />
        </SdkSliderTrack>
      </SdkSliderControl>

      {ticks && ticks.length > 0 ? (
        <div className="hui-slider__ticks" aria-hidden="true">
          {ticks.map((t) => {
            const span = max - min || 1;
            const pct = Math.max(0, Math.min(100, ((t - min) / span) * 100));
            const alignClass =
              pct <= 2 ? 'hui-slider__tick--start' : pct >= 98 ? 'hui-slider__tick--end' : 'hui-slider__tick--mid';
            return (
              <span
                key={t}
                className={`hui-slider__tick ${alignClass}`}
                style={{ left: `${pct}%` }}
              >
                {unit ? `${t} ${unit}` : t}
              </span>
            );
          })}
        </div>
      ) : null}
    </SdkSlider>
  );
}

export { createSliderController };
export type { SliderController };
