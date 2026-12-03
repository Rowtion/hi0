// Official ARC components. Keep product-specific behavior outside vendored source.
import type { ComponentProps } from "react";
import { Button } from "../components/arc/button/button";
import { Input } from "../components/arc/input/input";
import { Textarea } from "../components/arc/textarea/textarea";
import { SearchField } from "../components/arc/search-field/search-field";
import { Switch } from "../components/arc/switch/switch";
import { Checkbox } from "../components/arc/checkbox/checkbox";
import { RadioGroup } from "../components/arc/radio-group/radio-group";
import { Progress } from "../components/arc/progress/progress";
import { Skeleton } from "../components/arc/skeleton/skeleton";
import { EmptyState } from "../components/arc/empty-state/empty-state";
import SegmentedControl from "../components/arc/segmented-control/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/arc/tabs/tabs";
import { CopyButton } from "../components/arc/copy-button/copy-button";
import { CodeBlock } from "../components/arc/code-block/code-block";
import { InlineEdit } from "../components/arc/inline-edit/inline-edit";
import { ExpandableCard } from "../components/arc/expandable-card/expandable-card";
import { ScrollArea } from "../components/arc/scroll-area/scroll-area";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "../components/arc/dialog/dialog";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "../components/arc/popover/popover";
import { Tooltip } from "../components/arc/tooltip/tooltip";
import { DropdownMenu } from "../components/arc/dropdown-menu/dropdown-menu";
import { Combobox } from "../components/arc/combobox/combobox";
import { FileDropzone } from "../components/arc/file-dropzone/file-dropzone";
import Toast from "../components/arc/toast/toast";
import { ThemeSwitch } from "../components/arc/theme-switch/theme-switch";
import { ActionButton } from "../components/arc/action-button/action-button";
import { Badge } from "../vendor/arc/registry/components/badge/badge";
import { Accordion } from "../vendor/arc/registry/components/accordion/accordion";
import { Select } from "../vendor/arc/registry/components/select/select";
import { PasswordField } from "../vendor/arc/registry/components/password-field/password-field";
import { Card } from "../vendor/arc/registry/components/card/card";
import { Stepper } from "../vendor/arc/registry/components/stepper/stepper";
import { Alert } from "../vendor/arc/registry/components/alert/alert";
import { RadioCards } from "../vendor/arc/registry/components/radio-cards/radio-cards";
import "./arc.css";

export function ArcButton({ className, ...props }: ComponentProps<typeof Button>) { return <Button {...props} className={["arc-ui", className].filter(Boolean).join(" ")} />; }
export function ArcBadge({ className, ...props }: ComponentProps<typeof Badge>) { return <Badge {...props} className={["arc-ui", className].filter(Boolean).join(" ")} />; }
export function ArcAccordion(props: ComponentProps<typeof Accordion>) { return <div className="arc-ui"><Accordion {...props} /></div>; }
export function ArcSelect(props: ComponentProps<typeof Select>) { return <div className="arc-ui"><Select {...props} /></div>; }
export function ArcPasswordField(props: ComponentProps<typeof PasswordField>) { return <div className="arc-ui"><PasswordField {...props} /></div>; }
export function ArcCard(props: ComponentProps<typeof Card>) { return <div className="arc-ui"><Card {...props} /></div>; }
export function ArcStepper(props: ComponentProps<typeof Stepper>) { return <div className="arc-ui"><Stepper {...props} /></div>; }
export function ArcAlert(props: ComponentProps<typeof Alert>) { return <div className="arc-ui"><Alert {...props} /></div>; }
export function ArcRadioCards(props: ComponentProps<typeof RadioCards>) { return <div className="arc-ui"><RadioCards {...props} /></div>; }

export function ArcInput(props: ComponentProps<typeof Input>) { return <div className="arc-ui"><Input {...props} /></div>; }
export function ArcTextarea(props: ComponentProps<typeof Textarea>) { return <div className="arc-ui"><Textarea {...props} /></div>; }
export function ArcSearchField(props: ComponentProps<typeof SearchField>) { return <div className="arc-ui"><SearchField {...props} /></div>; }
export function ArcSwitch(props: ComponentProps<typeof Switch>) { return <div className="arc-ui"><Switch {...props} /></div>; }
export function ArcCheckbox(props: ComponentProps<typeof Checkbox>) { return <div className="arc-ui"><Checkbox {...props} /></div>; }
export function ArcRadioGroup(props: ComponentProps<typeof RadioGroup>) { return <div className="arc-ui"><RadioGroup {...props} /></div>; }
export function ArcProgress(props: ComponentProps<typeof Progress>) { return <div className="arc-ui"><Progress {...props} /></div>; }
export function ArcSkeleton(props: ComponentProps<typeof Skeleton>) { return <div className="arc-ui"><Skeleton {...props} /></div>; }
export function ArcEmptyState(props: ComponentProps<typeof EmptyState>) { return <div className="arc-ui"><EmptyState {...props} /></div>; }
export function ArcSegmentedControl(props: ComponentProps<typeof SegmentedControl>) { return <div className="arc-ui"><SegmentedControl {...props} /></div>; }
export function ArcTabs(props: ComponentProps<typeof Tabs>) { return <div className="arc-ui"><Tabs {...props} /></div>; }
export { TabsContent as ArcTabsContent, TabsList as ArcTabsList, TabsTrigger as ArcTabsTrigger };
export function ArcCopyButton(props: ComponentProps<typeof CopyButton>) { return <div className="arc-ui"><CopyButton {...props} /></div>; }
export function ArcCodeBlock(props: ComponentProps<typeof CodeBlock>) { return <div className="arc-ui"><CodeBlock {...props} /></div>; }
export function ArcInlineEdit(props: ComponentProps<typeof InlineEdit>) { return <div className="arc-ui"><InlineEdit {...props} /></div>; }
export function ArcExpandableCard(props: ComponentProps<typeof ExpandableCard>) { return <div className="arc-ui"><ExpandableCard {...props} /></div>; }
export function ArcScrollArea({ className, ...props }: ComponentProps<typeof ScrollArea>) { return <ScrollArea {...props} className={["arc-ui", className].filter(Boolean).join(" ")} />; }
export function ArcDialog(props: ComponentProps<typeof Dialog>) { return <Dialog {...props} />; }
export function ArcDialogContent({ className, ...props }: ComponentProps<typeof DialogContent>) { return <DialogContent {...props} className={["arc-ui", className].filter(Boolean).join(" ")} />; }
export { DialogClose as ArcDialogClose, DialogTrigger as ArcDialogTrigger };
export function ArcPopoverContent({ className, ...props }: ComponentProps<typeof PopoverContent>) { return <PopoverContent {...props} className={["arc-ui", "arc-menu", className].filter(Boolean).join(" ")} />; }
export { Popover as ArcPopover, PopoverClose as ArcPopoverClose, PopoverTrigger as ArcPopoverTrigger };
export function ArcTooltip(props: ComponentProps<typeof Tooltip>) { return <div className="arc-ui"><Tooltip {...props} /></div>; }
export function ArcDropdownMenu(props: ComponentProps<typeof DropdownMenu>) { return <div className="arc-ui"><DropdownMenu {...props} /></div>; }
export function ArcCombobox(props: ComponentProps<typeof Combobox>) { return <div className="arc-ui"><Combobox {...props} /></div>; }
export function ArcFileDropzone(props: ComponentProps<typeof FileDropzone>) { return <div className="arc-ui"><FileDropzone {...props} /></div>; }
export function ArcToast(props: ComponentProps<typeof Toast>) { return <div className="arc-ui"><Toast {...props} /></div>; }
export function ArcThemeSwitch(props: ComponentProps<typeof ThemeSwitch>) { return <div className="arc-ui"><ThemeSwitch {...props} /></div>; }
export function ArcActionButton(props: ComponentProps<typeof ActionButton>) { return <div className="arc-ui"><ActionButton {...props} /></div>; }
