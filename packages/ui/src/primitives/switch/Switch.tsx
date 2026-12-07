import {
  Switch as BaseSwitch,
  SwitchThumb as BaseSwitchThumb,
  createSwitchController,
  type SwitchCheckedChangeReason,
  type SwitchController,
} from '@ui-sdk/react/switch';

export interface SwitchProps {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean, details: { reason: SwitchCheckedChangeReason }) => void;
  disabled?: boolean;
  name?: string;
  value?: string;
  controller?: SwitchController;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  className?: string;
}

/**
 * Hi0 Switch powered by `@ui-sdk/react/switch`.
 * Includes hidden native checkbox integration, Space/Enter keyboard toggling,
 * deterministic `data-checked` state, and tactile thumb stretch on press.
 */
export function Switch({
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  name,
  value,
  controller,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  className,
}: SwitchProps) {
  return (
    <BaseSwitch
      className={['hui-switch', className].filter(Boolean).join(' ')}
      checked={checked}
      defaultChecked={defaultChecked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      name={name}
      value={value}
      controller={controller}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
    >
      <BaseSwitchThumb className="hui-switch__thumb" />
    </BaseSwitch>
  );
}

export { createSwitchController };
export type { SwitchCheckedChangeReason, SwitchController };
