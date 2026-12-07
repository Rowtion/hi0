// @hi0/ui — Official Hi0 OS Component Library (UI SDK Behavior Core + Cloud & Abyss Tokens)
// Consumer apps should import `@hi0/ui/styles.css` once at their entrypoint.

// ── Inputs & Controls ──
export { Button } from './primitives/button/Button';
export type { ButtonActionDetails, ButtonProps, ButtonSize, ButtonVariant } from './primitives/button/Button';

export { Input } from './primitives/input/Input';
export type { TextFieldProps, TextFieldSize } from './primitives/input/Input';

export { PasswordField } from './primitives/password-field/PasswordField';
export type { PasswordFieldProps } from './primitives/password-field/PasswordField';

export { Textarea } from './primitives/textarea/Textarea';
export type { TextareaProps } from './primitives/textarea/Textarea';

export { SearchField, createInputController } from './primitives/search-field/SearchField';
export type {
  InputController,
  InputValueChangeReason,
  SearchFieldProps,
} from './primitives/search-field/SearchField';

export { Checkbox, createCheckboxController } from './primitives/checkbox/Checkbox';
export type {
  CheckboxCheckedChangeReason,
  CheckboxController,
  CheckboxProps,
  CheckedState,
} from './primitives/checkbox/Checkbox';

export { RadioGroup, createRadioGroupController } from './primitives/radio-group/RadioGroup';
export type {
  RadioGroupController,
  RadioGroupProps,
  RadioGroupValueChangeReason,
  RadioOption,
} from './primitives/radio-group/RadioGroup';

export { Switch, createSwitchController } from './primitives/switch/Switch';
export type { SwitchCheckedChangeReason, SwitchController, SwitchProps } from './primitives/switch/Switch';

export { Slider, createSliderController } from './primitives/slider/Slider';
export type { SliderController, SliderProps } from './primitives/slider/Slider';

export { Select, createSelectController } from './primitives/select/Select';
export type { SelectController, SelectOption, SelectProps } from './primitives/select/Select';

// ── Navigation & Overlays ──
export {
  Tabs,
  TabsIndicator,
  TabsList,
  TabsPanel,
  TabsRoot,
  TabsTab,
  createTabsController,
} from './primitives/tabs/Tabs';
export type { TabItem, TabsController, TabsProps } from './primitives/tabs/Tabs';

export {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
  SegmentedControlRoot,
  createSegmentedControlController,
} from './primitives/segmented-control/SegmentedControl';
export type {
  SegmentedControlController,
  SegmentedControlProps,
  SegmentedControlValueChangeReason,
  SegmentedOption,
} from './primitives/segmented-control/SegmentedControl';

export { Accordion, createAccordionController } from './primitives/accordion/Accordion';
export type { AccordionController, AccordionEntry, AccordionProps } from './primitives/accordion/Accordion';

export {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
  createDialogController,
} from './primitives/dialog/Dialog';
export type { DialogController, DialogProps } from './primitives/dialog/Dialog';

export {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverDescription,
  PopoverRoot,
  PopoverTitle,
  PopoverTrigger,
  createPopoverController,
} from './primitives/popover/Popover';
export type { PopoverController, PopoverProps } from './primitives/popover/Popover';

export {
  Menu,
  MenuContent,
  MenuItem,
  MenuRoot,
  MenuSeparator,
  MenuShortcut,
  MenuTrigger,
  createMenuController,
} from './primitives/menu/Menu';
export type { MenuActionItem, MenuController, MenuDividerItem, MenuEntry, MenuProps } from './primitives/menu/Menu';

export { Tooltip, createTooltipController } from './primitives/tooltip/Tooltip';
export type { TooltipController, TooltipProps } from './primitives/tooltip/Tooltip';

// ── Feedback & Display ──
export { ToastViewport, createToaster, toast } from './primitives/toast/Toast';
export type { ToastData, ToastViewportProps, Toaster } from './primitives/toast/Toast';

export { Progress } from './primitives/progress/Progress';
export type { ProgressProps, ProgressTone } from './primitives/progress/Progress';

export { Badge } from './primitives/badge/Badge';
export type { BadgeProps, BadgeTone } from './primitives/badge/Badge';

export { Alert } from './primitives/alert/Alert';
export type { AlertProps, AlertTone } from './primitives/alert/Alert';

export { Kbd } from './primitives/kbd/Kbd';
export type { KbdProps } from './primitives/kbd/Kbd';

export { Skeleton } from './primitives/skeleton/Skeleton';
export type { SkeletonProps, SkeletonVariant } from './primitives/skeleton/Skeleton';

// ── Hi0 OS Patterns ──
export { Surface } from './patterns/surface/Surface';
export type { SurfaceElevation, SurfacePadding, SurfaceProps } from './patterns/surface/Surface';

export { ListGroup, ListRow, ListSection } from './patterns/list-group/ListGroup';
export type { ListGroupProps, ListRowProps, ListSectionProps } from './patterns/list-group/ListGroup';

export { StatusPill } from './patterns/status-pill/StatusPill';
export type { StatusPillProps, StatusPillState } from './patterns/status-pill/StatusPill';

export { BrandOrb } from './patterns/brand-orb/BrandOrb';
export type { BrandOrbProps, BrandOrbSize, BrandOrbStatus } from './patterns/brand-orb/BrandOrb';

export { EmptyState } from './patterns/empty-state/EmptyState';
export type { EmptyStateProps } from './patterns/empty-state/EmptyState';

export { WindowFrame } from './patterns/window-frame/WindowFrame';
export type { WindowFrameProps } from './patterns/window-frame/WindowFrame';

export { ActionButton } from './patterns/action-button/ActionButton';
export type { ActionButtonProps, ActionButtonStatus } from './patterns/action-button/ActionButton';

export { DynamicIsland } from './patterns/dynamic-island/DynamicIsland';
export type {
  DynamicIslandActivity,
  DynamicIslandOutput,
  DynamicIslandProps,
  DynamicIslandState,
} from './patterns/dynamic-island/DynamicIsland';

export { AiComposer } from './patterns/ai-composer/AiComposer';
export type { AiComposerProps } from './patterns/ai-composer/AiComposer';

export { AdaptiveToolbar } from './patterns/adaptive-toolbar/AdaptiveToolbar';
export type { AdaptiveToolbarAction, AdaptiveToolbarProps } from './patterns/adaptive-toolbar/AdaptiveToolbar';

export { CommandPalette } from './patterns/command-palette/CommandPalette';
export type { CommandItem, CommandPaletteProps } from './patterns/command-palette/CommandPalette';

export { AppShell } from './patterns/app-shell/AppShell';
export type { AppShellProps } from './patterns/app-shell/AppShell';

export { DataTable } from './patterns/data-table/DataTable';
export type { DataTableColumn, DataTableProps } from './patterns/data-table/DataTable';

export { Dock } from './patterns/dock/Dock';
export type { DockItem, DockProps } from './patterns/dock/Dock';

// ── Agent Bridge ──
export { agentTools, createAgent, registerTools } from './agent/index';
export type {
  AgentAction,
  AgentChange,
  AgentComponent,
  AgentStep,
  ObservedChange,
} from './agent/index';
