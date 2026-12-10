import * as React from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Copy,
  Cpu,
  FolderOpen,
  Globe,
  Info,
  Layers,
  Mail,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Accordion,
  ActionButton,
  AdaptiveToolbar,
  AiComposer,
  Alert,
  AppShell,
  Badge,
  BrandOrb,
  Button,
  Checkbox,
  CommandPalette,
  DataTable,
  Dialog,
  DialogClose,
  Dock,
  DynamicIsland,
  EmptyState,
  Input,
  Kbd,
  ListGroup,
  ListRow,
  ListSection,
  Menu,
  PasswordField,
  Popover,
  Progress,
  RadioGroup,
  SearchField,
  SegmentedControl,
  Select,
  Skeleton,
  Slider,
  StatusPill,
  Surface,
  Switch,
  Tabs,
  Textarea,
  Tooltip,
  WindowFrame,
  toast,
  type ButtonSize,
  type ButtonVariant,
  type CheckedState,
  type DynamicIslandState,
  type ProgressTone,
  type StatusPillState,
  type SurfaceElevation,
} from '@hi0/ui';
import type { StudioPropDoc } from '../components/StudioCanvas';

export type ComponentId =
  | 'action-button'
  | 'dynamic-island'
  | 'dock'
  | 'ai-composer'
  | 'adaptive-toolbar'
  | 'command-palette'
  | 'app-shell'
  | 'data-table'
  | 'surface'
  | 'list-group'
  | 'status-pill'
  | 'brand-orb'
  | 'empty-state'
  | 'window-frame'
  | 'button'
  | 'input'
  | 'password-field'
  | 'textarea'
  | 'search-field'
  | 'checkbox'
  | 'radio-group'
  | 'switch'
  | 'slider'
  | 'select'
  | 'tabs'
  | 'segmented-control'
  | 'accordion'
  | 'dialog'
  | 'popover'
  | 'menu'
  | 'tooltip'
  | 'toast'
  | 'progress'
  | 'skeleton'
  | 'badge'
  | 'alert'
  | 'kbd';

export type ComponentGroup = 'Unique & OS' | 'Inputs & Forms' | 'Navigation & Overlays' | 'Feedback & Display';

export interface StudioComponentMeta {
  id: ComponentId;
  num: string;
  label: string;
  group: ComponentGroup;
  badge?: string;
  desc: string;
}

export const STUDIO_COMPONENTS: readonly StudioComponentMeta[] = [
  // Unique & OS (14)
  { id: 'action-button', num: '01', label: 'ActionButton', group: 'Unique & OS', badge: 'UNIQUE', desc: 'idle → pending → success/error state machine' },
  { id: 'dynamic-island', num: '02', label: 'DynamicIsland', group: 'Unique & OS', badge: 'OS', desc: 'Ready / Working / Human / Locked + timeline' },
  { id: 'dock', num: '03', label: 'Dock', group: 'Unique & OS', badge: 'OS', desc: 'Floating bottom launcher with active indicators' },
  { id: 'ai-composer', num: '04', label: 'AiComposer', group: 'Unique & OS', badge: 'UNIQUE', desc: 'Auto-grow prompt composer · send/stop morph' },
  { id: 'adaptive-toolbar', num: '05', label: 'AdaptiveToolbar', group: 'Unique & OS', badge: 'UNIQUE', desc: 'ResizeObserver overflow to Menu' },
  { id: 'command-palette', num: '06', label: 'CommandPalette', group: 'Unique & OS', badge: 'SDK', desc: '⌘K spotlight search & keyboard nav' },
  { id: 'app-shell', num: '07', label: 'AppShell', group: 'Unique & OS', badge: 'OS', desc: 'Calm 2/3-pane application layout skeleton' },
  { id: 'data-table', num: '08', label: 'DataTable', group: 'Unique & OS', badge: 'OS', desc: 'Scannable rows for ports, mounts & traces' },
  { id: 'window-frame', num: '09', label: 'WindowFrame', group: 'Unique & OS', badge: 'OS', desc: 'HIG 2.0 desktop window chrome' },
  { id: 'status-pill', num: '10', label: 'StatusPill', group: 'Unique & OS', badge: 'OS', desc: '5-state agent & session status pill' },
  { id: 'brand-orb', num: '11', label: 'BrandOrb', group: 'Unique & OS', badge: 'OS', desc: 'Hover-only Switch 2 iridescent orb' },
  { id: 'surface', num: '12', label: 'Surface', group: 'Unique & OS', badge: 'OS', desc: '4-tier Cloud & Abyss optical elevation' },
  { id: 'list-group', num: '13', label: 'ListGroup', group: 'Unique & OS', badge: 'OS', desc: 'Settings & grouped data rows' },
  { id: 'empty-state', num: '14', label: 'EmptyState', group: 'Unique & OS', badge: 'OS', desc: 'Zero-fluff icon well + single CTA' },

  // Inputs & Forms (10)
  { id: 'button', num: '12', label: 'Button', group: 'Inputs & Forms', badge: 'SDK', desc: 'Promise pending · Switch 2 hover rim' },
  { id: 'input', num: '13', label: 'Input', group: 'Inputs & Forms', badge: 'SDK', desc: 'Field label · description · error · clearable' },
  { id: 'password-field', num: '14', label: 'PasswordField', group: 'Inputs & Forms', badge: 'SDK', desc: 'Inline reveal toggle with aria-pressed' },
  { id: 'textarea', num: '15', label: 'Textarea', group: 'Inputs & Forms', badge: 'SDK', desc: 'Auto-resize · ⌘+Enter submit' },
  { id: 'search-field', num: '16', label: 'SearchField', group: 'Inputs & Forms', badge: 'SDK', desc: 'IME-safe · auto clear & focus restore' },
  { id: 'checkbox', num: '17', label: 'Checkbox', group: 'Inputs & Forms', badge: 'SDK', desc: 'Tri-state checked / indeterminate' },
  { id: 'radio-group', num: '18', label: 'RadioGroup', group: 'Inputs & Forms', badge: 'SDK', desc: 'Roving focus native radio group' },
  { id: 'switch', num: '19', label: 'Switch', group: 'Inputs & Forms', badge: 'SDK', desc: 'Tactile thumb toggle' },
  { id: 'slider', num: '20', label: 'Slider', group: 'Inputs & Forms', badge: 'SDK', desc: 'Proportional ticks · live value pill' },
  { id: 'select', num: '21', label: 'Select', group: 'Inputs & Forms', badge: 'SDK', desc: 'Floating menu · keyboard typeahead' },

  // Navigation & Overlays (7)
  { id: 'tabs', num: '22', label: 'Tabs', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Measured sliding indicator' },
  { id: 'segmented-control', num: '23', label: 'SegmentedControl', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Measured sliding lens capsule' },
  { id: 'accordion', num: '24', label: 'Accordion', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Single or multi-open disclosure' },
  { id: 'dialog', num: '25', label: 'Dialog', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Top-layer modal · focus trap' },
  { id: 'popover', num: '26', label: 'Popover', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Anchored inspector panel' },
  { id: 'menu', num: '27', label: 'Menu', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Desktop command menu + shortcuts' },
  { id: 'tooltip', num: '28', label: 'Tooltip', group: 'Navigation & Overlays', badge: 'SDK', desc: 'Compact 8px hint + shortcut' },

  // Feedback & Display (6)
  { id: 'toast', num: '29', label: 'Toast', group: 'Feedback & Display', badge: 'SDK', desc: 'Imperative notification stack' },
  { id: 'progress', num: '30', label: 'Progress', group: 'Feedback & Display', badge: 'SDK', desc: 'Determinate & indeterminate bars' },
  { id: 'skeleton', num: '31', label: 'Skeleton', group: 'Feedback & Display', desc: 'Calm breathing loading placeholders' },
  { id: 'badge', num: '32', label: 'Badge', group: 'Feedback & Display', desc: 'Semantic 5-tone status pills' },
  { id: 'alert', num: '33', label: 'Alert', group: 'Feedback & Display', desc: 'Inline 4-tone banners + action' },
  { id: 'kbd', num: '34', label: 'Kbd', group: 'Feedback & Display', desc: 'Desktop keycaps & shortcut chords' },
];

export interface StudioDemoPayload {
  stage: React.ReactNode;
  controls?: React.ReactNode;
  hint?: string;
  code: string;
  propsDocs?: readonly StudioPropDoc[];
}

export function useStudioDemo(id: ComponentId, onNavigate: (next: ComponentId) => void): StudioDemoPayload {
  // Interactive demo state shared cleanly across detail views
  const [islandState, setIslandState] = React.useState<DynamicIslandState>('working');
  const [streaming, setStreaming] = React.useState(false);
  const [sentCount, setSentCount] = React.useState(0);
  const [barWidth, setBarWidth] = React.useState(440);
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [btnVariant, setBtnVariant] = React.useState<ButtonVariant>('primary');
  const [btnSize, setBtnSize] = React.useState<ButtonSize>('md');
  const [btnPill, setBtnPill] = React.useState(false);
  const [inputErr, setInputErr] = React.useState(false);
  const [cbA, setCbA] = React.useState<CheckedState>(true);
  const [cbB, setCbB] = React.useState<CheckedState>(false);
  const [radioVal, setRadioVal] = React.useState<'local' | 'hybrid' | 'cloud'>('local');
  const [swOn, setSwOn] = React.useState(true);
  const [ram, setRam] = React.useState(8);
  const [selAgent, setSelAgent] = React.useState<'agy' | 'claude' | 'codex'>('agy');
  const [tabsVar, setTabsVar] = React.useState<'underline' | 'pill'>('underline');
  const [segVal, setSegVal] = React.useState<'cloud' | 'abyss'>('cloud');
  const [progVal, setProgVal] = React.useState(68);
  const [progTone, setProgTone] = React.useState<ProgressTone>('accent');
  const [surfElev, setSurfElev] = React.useState<SurfaceElevation>('card');
  const [pillState, setPillState] = React.useState<StatusPillState>('working');

  const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

  switch (id) {
    case 'action-button':
      return {
        hint: 'Click any button to trigger the live async state machine (idle → pending → success / error).',
        code: `import { ActionButton } from '@hi0/ui';

<ActionButton
  idleLabel="Save Changes"
  pendingLabel="Saving…"
  successLabel="Saved"
  onAction={async () => {
    await saveWorkspaceConfig();
  }}
/>`,
        propsDocs: [
          { name: 'idleLabel', type: 'ReactNode', defaultVal: 'required', desc: 'Default button label' },
          { name: 'pendingLabel', type: 'ReactNode', defaultVal: '"Working…"', desc: 'Label while Promise settles' },
          { name: 'successLabel', type: 'ReactNode', defaultVal: '"Done"', desc: 'Brief confirmation state' },
          { name: 'errorLabel', type: 'ReactNode', defaultVal: '"Failed"', desc: 'Shown when onAction rejects' },
          { name: 'resetAfterMs', type: 'number', defaultVal: '1800', desc: 'Auto-reset delay back to idle' },
        ],
        stage: (
          <div className="docs-row-flex" style={{ gap: 12 }}>
            <ActionButton
              variant="primary"
              idleLabel="Save Changes"
              pendingLabel="Saving…"
              successLabel="Saved"
              onAction={() => sleep(800)}
            />
            <ActionButton
              variant="secondary"
              idleLabel="Sync Space"
              pendingLabel="Syncing…"
              successLabel="Synced"
              onAction={() => sleep(700)}
            />
            <ActionButton
              variant="danger"
              idleLabel="Simulate Error"
              pendingLabel="Retrying…"
              errorLabel="Failed"
              onAction={async () => {
                await sleep(650);
                throw new Error('simulated');
              }}
            />
          </div>
        ),
      };

    case 'dynamic-island':
      return {
        hint: 'Matches Hi0 backend states: Ready, Working, Human, Locked, and Blocked.',
        code: `import { DynamicIsland } from '@hi0/ui';

<DynamicIsland
  state="${islandState}"
  agentName="Antigravity"
  activeApp="Files"
  actionText="Checking layout"
  blockedActionText="Requested click on Save"
  activities={[
    { id: '1', time: '17:01', actor: 'Agent', action: 'Opened /workspace/packages/ui', status: 'done' },
    { id: '2', time: '17:02', actor: 'Agent', action: 'Verified Cloud & Abyss surfaces', status: 'active' },
  ]}
  outputs={[
    { id: 'o1', kind: 'trace', label: 'trace-1702.webm', meta: '14 steps · 18.4s' },
    { id: 'o2', kind: 'patch', label: 'DynamicIsland.tsx', meta: 'Floating capsule · +42 / -18' },
  ]}
  onTakeover={() => setState('human')}
  onResumeAgent={() => setState('working')}
  onLock={() => setState('locked')}
  onUnlock={() => setState('ready')}
  onDismissBlocked={() => setState('locked')}
/>`,
        propsDocs: [
          { name: 'state', type: "'ready' | 'working' | 'human' | 'locked' | 'blocked'", defaultVal: 'required', desc: 'Maps 1:1 to Hi0 islandState' },
          { name: 'blockedActionText', type: 'string', defaultVal: '"Requested desktop input"', desc: 'Intercepted request shown in blocked state' },
          { name: 'activities', type: 'DynamicIslandActivity[]', defaultVal: '[]', desc: 'Execution & activity timeline rows' },
          { name: 'outputs', type: 'DynamicIslandOutput[]', defaultVal: '[]', desc: 'Produced files, traces, or patches' },
        ],
        controls: (
          <SegmentedControl
            size="sm"
            aria-label="DynamicIsland state"
            value={islandState}
            onValueChange={(v) => setIslandState(v)}
            options={[
              { value: 'ready', label: 'Ready' },
              { value: 'working', label: 'Working' },
              { value: 'human', label: 'Human' },
              { value: 'locked', label: 'Locked' },
              { value: 'blocked', label: 'Blocked' },
            ]}
          />
        ),
        stage: (
          <div className="st-island-screen">
            <DynamicIsland
              state={islandState}
              agentName="Antigravity"
              activeApp="Files"
              actionText="Checking layout"
              blockedActionText="Requested click on Save"
              defaultExpanded
              onTakeover={() => setIslandState('human')}
              onResumeAgent={() => setIslandState('working')}
              onLock={() => setIslandState('locked')}
              onUnlock={() => setIslandState('ready')}
              onDismissBlocked={() => setIslandState('locked')}
              activities={[
                { id: '1', time: '17:01', actor: 'Agent', action: 'Opened /workspace/packages/ui', status: 'done' },
                {
                  id: '2',
                  time: '17:02',
                  actor: 'Agent',
                  action: islandState === 'blocked' ? 'Click on Save (blocked while locked)' : 'Verified Cloud & Abyss surfaces',
                  status: islandState === 'blocked' ? 'blocked' : islandState === 'working' ? 'active' : 'done',
                },
              ]}
              outputs={[
                {
                  id: 'o1',
                  kind: 'trace',
                  label: 'trace-1702.webm',
                  meta: '14 steps · 18.4s · Privacy guard active',
                  onOpen: () => toast({ title: 'Opened trace-1702.webm' }),
                },
                {
                  id: 'o2',
                  kind: 'patch',
                  label: 'DynamicIsland.tsx',
                  meta: 'Floating capsule polish',
                  onOpen: () => toast({ title: 'Opened DynamicIsland.tsx' }),
                },
              ]}
            />
          </div>
        ),
      };

    case 'dock':
      return {
        code: `import { Dock } from '@hi0/ui';\n\n<Dock items={[{ id: 'files', label: 'Files', icon: <FolderOpen size={19} />, active: true }]} />`,
        stage: (
          <Dock
            items={[
              { id: 'files', label: 'Files', icon: <FolderOpen size={19} />, active: true, running: true },
              { id: 'term', label: 'Terminal', icon: <Terminal size={19} />, running: true },
              { id: 'agent', label: 'Agent', icon: <Bot size={19} />, separatorBefore: true, running: true },
              { id: 'prefs', label: 'Settings', icon: <Settings2 size={19} /> },
            ]}
          />
        ),
      };

    case 'app-shell':
      return {
        code: `import { AppShell } from '@hi0/ui';\n\n<AppShell sidebar={<nav>…</nav>} header={<h2>General</h2>}>…</AppShell>`,
        stage: (
          <div style={{ width: 'min(580px, 88vw)' }}>
            <AppShell
              sidebarWidth={150}
              sidebar={
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
                  <div style={{ padding: '6px 10px', borderRadius: 8, background: 'var(--hi0-sunken)', fontWeight: 560 }}>General</div>
                  <div style={{ padding: '6px 10px', color: 'var(--hi0-ink-secondary)' }}>Trace</div>
                  <div style={{ padding: '6px 10px', color: 'var(--hi0-ink-secondary)' }}>Compute</div>
                </div>
              }
              header={<span style={{ fontSize: 14, fontWeight: 560 }}>Workspace</span>}
              style={{ minHeight: 240 }}
            >
              <div style={{ fontSize: 14, color: 'var(--hi0-ink-secondary)', lineHeight: 1.6 }}>
                Spacious, calm main surface with clear sidebar separation.
              </div>
            </AppShell>
          </div>
        ),
      };

    case 'data-table':
      return {
        code: `import { DataTable } from '@hi0/ui';\n\n<DataTable rows={ports} rowKey={(r) => r.id} columns={[...]} />`,
        stage: (
          <div style={{ width: 'min(500px, 88vw)' }}>
            <DataTable
              rows={[
                { id: '1', name: 'UI Studio', port: ':4181', status: 'Connected' },
                { id: '2', name: 'Space Console', port: ':4179', status: 'Connected' },
              ]}
              rowKey={(r) => r.id}
              columns={[
                { key: 'name', header: 'Service', render: (r) => <span style={{ fontWeight: 560 }}>{r.name}</span> },
                { key: 'port', header: 'Port', mono: true, render: (r) => r.port },
                { key: 'status', header: 'Status', align: 'right', render: (r) => <Badge tone="success" dot>{r.status}</Badge> },
              ]}
            />
          </div>
        ),
      };

    case 'skeleton':
      return {
        code: `import { Skeleton } from '@hi0/ui';\n\n<Skeleton variant="circle" width={36} height={36} />\n<Skeleton variant="line" width="60%" />`,
        stage: (
          <div style={{ width: 'min(320px, 84vw)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Skeleton variant="circle" width={36} height={36} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Skeleton variant="line" width="58%" />
                <Skeleton variant="line" width="84%" />
              </div>
            </div>
            <Skeleton variant="rect" height={64} />
          </div>
        ),
      };

    case 'ai-composer':
      return {
        hint: 'Type a prompt and press ⌘+Enter or click Send to watch the morphing Stop state.',
        code: `import { AiComposer } from '@hi0/ui';

<AiComposer
  streaming={streaming}
  modelLabel="Hi0 Runtime · MCP"
  onSend={(prompt) => startRun(prompt)}
  onStop={() => abortRun()}
/>`,
        propsDocs: [
          { name: 'streaming', type: 'boolean', defaultVal: 'false', desc: 'Morphs Send button into Stop button' },
          { name: 'onSend', type: '(value: string) => void', defaultVal: '—', desc: 'Fired on click or ⌘+Enter' },
          { name: 'onStop', type: '() => void', defaultVal: '—', desc: 'Fired when Stop is clicked' },
        ],
        controls: (
          <div className="docs-ctrl-row">
            <span className="docs-ctrl-label">Streaming</span>
            <Switch checked={streaming} onCheckedChange={setStreaming} aria-label="Toggle streaming" />
            <span className="docs-meta-pill">Sent: {sentCount}</span>
          </div>
        ),
        stage: (
          <div style={{ width: 'min(480px, 84vw)' }}>
            <AiComposer
              streaming={streaming}
              defaultValue="Audit contrast across Cloud & Abyss and launch the preview server."
              onSend={() => {
                setSentCount((c) => c + 1);
                setStreaming(true);
                window.setTimeout(() => setStreaming(false), 1600);
              }}
              onStop={() => setStreaming(false)}
            />
          </div>
        ),
      };

    case 'adaptive-toolbar':
      return {
        hint: 'Drag the width slider below — actions smoothly overflow into the trailing Menu button.',
        code: `import { AdaptiveToolbar } from '@hi0/ui';

<AdaptiveToolbar
  actions={[
    { id: 'files', label: 'Files', onSelect: () => {} },
    { id: 'terminal', label: 'Terminal', onSelect: () => {} },
    { id: 'preview', label: 'Preview', onSelect: () => {} },
    { id: 'settings', label: 'Settings', onSelect: () => {} },
    { id: 'reset', label: 'Reset', destructive: true, onSelect: () => {} },
  ]}
/>`,
        propsDocs: [
          { name: 'actions', type: 'AdaptiveToolbarAction[]', defaultVal: 'required', desc: 'Ordered toolbar commands' },
          { name: 'itemWidthPx', type: 'number', defaultVal: '104', desc: 'Width budget per visible item' },
        ],
        controls: (
          <div style={{ width: 240 }}>
            <Slider label="Container Width" value={barWidth} onValueChange={setBarWidth} min={180} max={560} step={20} unit="px" />
          </div>
        ),
        stage: (
          <div style={{ width: Math.min(barWidth, 560), maxWidth: '88vw', transition: 'width 120ms ease' }}>
            <AdaptiveToolbar
              actions={[
                { id: 'files', label: 'Files', icon: <FolderOpen size={13} />, active: true, onSelect: () => toast({ title: 'Files focused' }) },
                { id: 'term', label: 'Terminal', icon: <Terminal size={13} />, onSelect: () => toast({ title: 'Terminal opened' }) },
                { id: 'sync', label: 'Sync', icon: <RefreshCw size={13} />, shortcut: '⌘R', onSelect: () => toast({ title: 'Synced' }) },
                { id: 'prefs', label: 'Settings', icon: <SlidersHorizontal size={13} />, onSelect: () => toast({ title: 'Settings opened' }) },
                { id: 'reset', label: 'Reset', icon: <Trash2 size={13} />, destructive: true, onSelect: () => toast({ title: 'Reset cancelled', type: 'error' }) },
              ]}
            />
          </div>
        ),
      };

    case 'command-palette':
      return {
        hint: 'Click the button below or press ⌘K anywhere in Hi0 UI Studio.',
        code: `import { CommandPalette } from '@hi0/ui';

<CommandPalette
  open={open}
  onOpenChange={setOpen}
  items={[
    { id: 'files', label: 'Open Workspace', group: 'Actions', shortcut: '⌘O', onSelect: () => {} },
  ]}
/>`,
        propsDocs: [
          { name: 'open', type: 'boolean', defaultVal: 'required', desc: 'Controlled open state' },
          { name: 'items', type: 'CommandItem[]', defaultVal: 'required', desc: 'Grouped searchable items' },
        ],
        stage: (
          <>
            <Button variant="secondary" onClick={() => setCmdOpen(true)} trailingIcon={<Kbd keys={['⌘', 'K']} />}>
              Open Command Palette
            </Button>
            <CommandPalette
              open={cmdOpen}
              onOpenChange={setCmdOpen}
              items={[
                { id: '1', label: 'DynamicIsland', group: 'Unique & OS', description: 'Hi0 top-center capsule', onSelect: () => onNavigate('dynamic-island') },
                { id: '2', label: 'ActionButton', group: 'Unique & OS', description: 'Async state machine', onSelect: () => onNavigate('action-button') },
                { id: '3', label: 'Slider', group: 'Inputs & Forms', description: 'Proportional compute ticks', onSelect: () => onNavigate('slider') },
                { id: '4', label: 'Trigger Success Toast', group: 'Actions', shortcut: '⌘T', onSelect: () => toast({ title: 'Executed from ⌘K', type: 'success' }) },
              ]}
            />
          </>
        ),
      };

    case 'window-frame':
      return {
        code: `import { WindowFrame, SegmentedControl } from '@hi0/ui';

<WindowFrame title="Workspace Explorer" icon={<FolderOpen size={12} />}>
  <div>/workspace/packages/ui</div>
</WindowFrame>`,
        stage: (
          <div style={{ width: 'min(500px, 86vw)' }}>
            <WindowFrame
              title="Workspace Explorer"
              icon={<FolderOpen size={12} />}
              centerToolbar={
                <SegmentedControl
                  size="sm"
                  pill
                  aria-label="Window view"
                  value={segVal}
                  onValueChange={(v) => setSegVal(v)}
                  options={[
                    { value: 'cloud', label: 'Files' },
                    { value: 'abyss', label: 'Logs' },
                  ]}
                />
              }
            >
              <div style={{ fontSize: 13, color: 'var(--hi0-ink-secondary)' }}>
                {segVal === 'cloud' ? '/workspace/packages/ui — 33 Cloud & Abyss components' : '[wland-hub] 120.0 FPS · 0 dropped frames'}
              </div>
            </WindowFrame>
          </div>
        ),
      };

    case 'status-pill':
      return {
        code: `import { StatusPill } from '@hi0/ui';\n\n<StatusPill state="${pillState}" />`,
        controls: (
          <SegmentedControl
            size="sm"
            aria-label="Status pill state"
            value={pillState}
            onValueChange={(v) => setPillState(v)}
            options={[
              { value: 'ready', label: 'Ready' },
              { value: 'working', label: 'Working' },
              { value: 'human', label: 'Human' },
              { value: 'locked', label: 'Locked' },
              { value: 'danger', label: 'Offline' },
            ]}
          />
        ),
        stage: <StatusPill state={pillState} />,
      };

    case 'brand-orb':
      return {
        hint: 'Hover any orb to reveal the Switch 2 iridescent focus ring.',
        code: `import { BrandOrb } from '@hi0/ui';\n\n<BrandOrb label="Antigravity" icon={<Cpu size={18} />} status="online" interactive />`,
        stage: (
          <div className="docs-row-flex" style={{ gap: 18 }}>
            <BrandOrb label="Antigravity" icon={<Cpu size={16} />} size="sm" status="online" onClick={() => undefined} />
            <BrandOrb label="Claude Code" icon={<Bot size={19} />} size="md" status="working" onClick={() => undefined} />
            <BrandOrb label="Terminal" icon={<Terminal size={22} />} size="lg" status="online" onClick={() => undefined} />
            <BrandOrb label="Space" icon={<Layers size={19} />} size="md" status="offline" onClick={() => undefined} />
          </div>
        ),
      };

    case 'surface':
      return {
        code: `import { Surface } from '@hi0/ui';\n\n<Surface elevation="${surfElev}" padding="lg">...</Surface>`,
        controls: (
          <SegmentedControl
            size="sm"
            aria-label="Surface elevation"
            value={surfElev}
            onValueChange={(v) => setSurfElev(v)}
            options={[
              { value: 'canvas', label: 'Canvas' },
              { value: 'sunken', label: 'Sunken' },
              { value: 'card', label: 'Card' },
              { value: 'float', label: 'Float' },
            ]}
          />
        ),
        stage: (
          <Surface elevation={surfElev} padding="lg" style={{ width: 'min(360px, 84vw)' }}>
            <div style={{ fontSize: 14, fontWeight: 640, color: 'var(--hi0-ink-strong)' }}>
              {surfElev.toUpperCase()} Elevation
            </div>
            <div style={{ fontSize: 12, color: 'var(--hi0-ink-tertiary)', marginTop: 4 }}>
              HIG 2.0 Cloud &amp; Abyss · glassBlur: 0px
            </div>
          </Surface>
        ),
      };

    case 'list-group':
      return {
        code: `import { ListSection, ListGroup, ListRow, Switch } from '@hi0/ui';\n\n<ListSection label="Runtime">\n  <ListGroup>\n    <ListRow title="Auto-start Space" trailing={<Switch defaultChecked />} />\n  </ListGroup>\n</ListSection>`,
        stage: (
          <div style={{ width: 'min(420px, 86vw)' }}>
            <ListSection label="Runtime">
              <ListGroup>
                <ListRow
                  title="Auto-start Space"
                  subtitle="Boot isolated container on login"
                  trailing={<Switch checked={swOn} onCheckedChange={setSwOn} aria-label="Auto-start Space" />}
                />
                <ListRow title="Storage & Volumes" subtitle="/workspace · 12.4 GB free" trailing="›" onClick={() => toast({ title: 'Storage inspected' })} />
              </ListGroup>
            </ListSection>
          </div>
        ),
      };

    case 'empty-state':
      return {
        code: `import { EmptyState, Button } from '@hi0/ui';\n\n<EmptyState icon={<FolderOpen size={20} />} title="No apps running" action={<Button variant="primary" size="sm">Install App</Button>} />`,
        stage: (
          <div style={{ width: 'min(380px, 86vw)' }}>
            <EmptyState
              icon={<FolderOpen size={20} />}
              title="No apps running"
              description="Launch an app from Store or let your coding agent open one via MCP."
              action={<Button variant="primary" size="sm" leadingIcon={<Plus size={13} />}>Install App</Button>}
            />
          </div>
        ),
      };

    case 'button':
      return {
        hint: 'Hover to preview the Switch 2 iridescent rim; click to run a Promise pending lock.',
        code: `import { Button } from '@hi0/ui';\n\n<Button variant="${btnVariant}" size="${btnSize}"${btnPill ? ' pill' : ''} onClick={async () => await sync()}>\n  Sync Space\n</Button>`,
        propsDocs: [
          { name: 'variant', type: "'primary' | 'secondary' | 'ghost' | 'danger'", defaultVal: "'secondary'", desc: 'Visual intent' },
          { name: 'size', type: "'sm' | 'md' | 'lg'", defaultVal: "'md'", desc: '28 / 34 / 40px height' },
          { name: 'pill', type: 'boolean', defaultVal: 'false', desc: 'Full capsule radius' },
          { name: 'onClick', type: '() => void | Promise<void>', defaultVal: '—', desc: 'Auto-locks while Promise runs' },
        ],
        controls: (
          <>
            <SegmentedControl
              size="sm"
              aria-label="Button variant"
              value={btnVariant}
              onValueChange={(v) => setBtnVariant(v)}
              options={[
                { value: 'primary', label: 'Primary' },
                { value: 'secondary', label: 'Secondary' },
                { value: 'ghost', label: 'Ghost' },
                { value: 'danger', label: 'Danger' },
              ]}
            />
            <SegmentedControl
              size="sm"
              aria-label="Button size"
              value={btnSize}
              onValueChange={(v) => setBtnSize(v)}
              options={[
                { value: 'sm', label: 'SM' },
                { value: 'md', label: 'MD' },
                { value: 'lg', label: 'LG' },
              ]}
            />
            <div className="docs-ctrl-row">
              <span className="docs-ctrl-label">Pill</span>
              <Switch checked={btnPill} onCheckedChange={setBtnPill} aria-label="Pill shape" />
            </div>
          </>
        ),
        stage: (
          <Button variant={btnVariant} size={btnSize} pill={btnPill} onClick={() => sleep(800)}>
            Sync Space
          </Button>
        ),
      };

    case 'input':
      return {
        code: `import { Input } from '@hi0/ui';\n\n<Input label="Workspace Name" defaultValue="hi0-computer" clearable />`,
        controls: (
          <div className="docs-ctrl-row">
            <span className="docs-ctrl-label">Error</span>
            <Switch checked={inputErr} onCheckedChange={setInputErr} aria-label="Toggle error" />
          </div>
        ),
        stage: (
          <div style={{ width: 'min(340px, 84vw)', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Input
              label="Workspace Name"
              defaultValue="hi0-computer"
              leadingIcon={<Globe size={14} />}
              clearable
              required
              description="Mounted at /workspace inside the container."
              error={inputErr ? 'Must be lowercase alphanumeric.' : undefined}
            />
            <Input label="Relay" size="sm" placeholder="agent@hi0.dev" leadingIcon={<Mail size={13} />} trailingAddon=".dev" />
          </div>
        ),
      };

    case 'password-field':
      return {
        code: `import { PasswordField } from '@hi0/ui';\n\n<PasswordField label="MCP Gateway Token" defaultValue="hi0_live_9f8a21c4" />`,
        stage: (
          <div style={{ width: 'min(340px, 84vw)' }}>
            <PasswordField label="MCP Gateway Token" defaultValue="hi0_live_9f8a21c4" description="Stored in macOS Keychain." />
          </div>
        ),
      };

    case 'textarea':
      return {
        code: `import { Textarea } from '@hi0/ui';\n\n<Textarea label="System Rules" autoResize onSubmit={(v) => save(v)} />`,
        stage: (
          <div style={{ width: 'min(400px, 86vw)' }}>
            <Textarea
              label="Agent System Instructions"
              defaultValue="Verify zero console errors and WCAG AA contrast before merging."
              onSubmit={() => toast({ title: 'Submitted via ⌘+Enter', type: 'success' })}
              description="Auto-resizes with content · Press ⌘+Enter to submit."
            />
          </div>
        ),
      };

    case 'search-field':
      return {
        code: `import { SearchField } from '@hi0/ui';\n\n<SearchField aria-label="Search apps" placeholder="Search apps…" shortcutHint="⌘K" />`,
        stage: (
          <div style={{ width: 'min(320px, 84vw)' }}>
            <SearchField aria-label="Search apps" placeholder="Search apps…" shortcutHint="⌘K" pill />
          </div>
        ),
      };

    case 'checkbox': {
      const all: CheckedState = cbA === true && cbB === true ? true : cbA === true || cbB === true ? 'indeterminate' : false;
      return {
        code: `import { Checkbox } from '@hi0/ui';\n\n<Checkbox checked={all} onCheckedChange={toggleAll} label="Enable all guards" />`,
        stage: (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Checkbox
              checked={all}
              onCheckedChange={(n) => {
                const v = n === true;
                setCbA(v);
                setCbB(v);
              }}
              label="All sandbox protections"
              description="Tri-state indeterminate when partially enabled."
            />
            <div style={{ paddingLeft: 26, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Checkbox checked={cbA} onCheckedChange={setCbA} label="Isolate host filesystem" />
              <Checkbox checked={cbB} onCheckedChange={setCbB} label="Approve outbound network" />
            </div>
          </div>
        ),
      };
    }

    case 'radio-group':
      return {
        code: `import { RadioGroup } from '@hi0/ui';\n\n<RadioGroup value="${radioVal}" options={[...]} />`,
        stage: (
          <RadioGroup
            aria-label="Execution mode"
            value={radioVal}
            onValueChange={(v) => setRadioVal(v)}
            options={[
              { value: 'local', label: 'Local Container', description: 'Zero-latency 120 FPS wland' },
              { value: 'hybrid', label: 'Hybrid Mesh', description: 'Local UI + burst compute' },
              { value: 'cloud', label: 'Cloud Pod', description: 'Ephemeral cloud sandbox' },
            ]}
          />
        ),
      };

    case 'switch':
      return {
        code: `import { Switch } from '@hi0/ui';\n\n<Switch checked={enabled} onCheckedChange={setEnabled} aria-label="120 FPS stream" />`,
        stage: (
          <div className="docs-row-flex" style={{ gap: 12 }}>
            <Switch checked={swOn} onCheckedChange={setSwOn} aria-label="120 FPS stream" />
            <span style={{ fontSize: 13, fontWeight: 560 }}>{swOn ? 'Enabled' : 'Disabled'}</span>
          </div>
        ),
      };

    case 'slider':
      return {
        code: `import { Slider } from '@hi0/ui';\n\n<Slider label="Memory Allocation" value={${ram}} min={2} max={32} step={2} unit="GB" ticks={[2, 8, 16, 24, 32]} />`,
        stage: (
          <div style={{ width: 'min(380px, 84vw)' }}>
            <Slider label="Memory Allocation" value={ram} onValueChange={setRam} min={2} max={32} step={2} unit="GB" ticks={[2, 8, 16, 24, 32]} />
          </div>
        ),
      };

    case 'select':
      return {
        code: `import { Select } from '@hi0/ui';\n\n<Select label="Coding Agent" value="${selAgent}" options={[...]} />`,
        stage: (
          <div style={{ width: 'min(280px, 84vw)' }}>
            <Select
              label="Primary Coding Agent"
              value={selAgent}
              onValueChange={(v) => setSelAgent(v)}
              options={[
                { value: 'agy', label: 'Antigravity', description: 'MCP + native wland bridge' },
                { value: 'claude', label: 'Claude Code', description: 'CLI agent via stdio MCP' },
                { value: 'codex', label: 'Codex', description: 'Sandboxed code runner' },
              ]}
            />
          </div>
        ),
      };

    case 'tabs':
      return {
        code: `import { Tabs } from '@hi0/ui';\n\n<Tabs variant="${tabsVar}" defaultValue="runtime" items={[...]} />`,
        controls: (
          <SegmentedControl
            size="sm"
            aria-label="Tabs variant"
            value={tabsVar}
            onValueChange={(v) => setTabsVar(v)}
            options={[
              { value: 'underline', label: 'Underline' },
              { value: 'pill', label: 'Pill' },
            ]}
          />
        ),
        stage: (
          <div style={{ width: 'min(440px, 86vw)' }}>
            <Tabs
              variant={tabsVar}
              defaultValue="runtime"
              items={[
                { value: 'runtime', label: 'Runtime', badge: 'Live', content: '120 FPS Wayland surface stream + AT-SPI tree.' },
                { value: 'network', label: 'Network', content: 'Per-app outbound proxy with zero host socket bleed.' },
                { value: 'storage', label: 'Storage', content: 'OverlayFS /workspace mount with clean reset.' },
              ]}
            />
          </div>
        ),
      };

    case 'segmented-control':
      return {
        code: `import { SegmentedControl } from '@hi0/ui';\n\n<SegmentedControl value="${segVal}" options={[{ value: 'cloud', label: 'Cloud' }, { value: 'abyss', label: 'Abyss' }]} />`,
        stage: (
          <SegmentedControl
            aria-label="Theme mode"
            value={segVal}
            onValueChange={(v) => setSegVal(v)}
            options={[
              { value: 'cloud', label: 'Cloud' },
              { value: 'abyss', label: 'Abyss' },
            ]}
          />
        ),
      };

    case 'accordion':
      return {
        code: `import { Accordion } from '@hi0/ui';\n\n<Accordion defaultValue={['sdk']} items={[...]} />`,
        stage: (
          <div style={{ width: 'min(440px, 86vw)' }}>
            <Accordion
              defaultValue={['sdk']}
              items={[
                { value: 'sdk', title: 'UI SDK Headless Core', subtitle: 'State machine + WAI-ARIA', content: 'All interactive primitives delegate focus and keyboard navigation to @ui-sdk/core.' },
                { value: 'tokens', title: 'HIG 2.0 Cloud & Abyss', subtitle: 'glassBlur: 0px', content: 'Pure neutral Cloud white and deep Abyss obsidian from one tokens.json.' },
              ]}
            />
          </div>
        ),
      };

    case 'dialog':
      return {
        code: `import { Dialog, DialogClose, Button, Input } from '@hi0/ui';\n\n<Dialog trigger={<Button variant="primary">Rename Space</Button>} title="Rename Space">...</Dialog>`,
        stage: (
          <Dialog
            trigger={<Button variant="primary">Open Rename Dialog</Button>}
            title="Rename Space"
            description="Updates the label without restarting running containers."
            footer={
              <>
                <DialogClose className="hui-btn hui-btn--secondary hui-btn--md">Cancel</DialogClose>
                <DialogClose className="hui-btn hui-btn--primary hui-btn--md">Save</DialogClose>
              </>
            }
          >
            <Input label="Workspace Label" defaultValue="hi0-computer" />
          </Dialog>
        ),
      };

    case 'popover':
      return {
        code: `import { Popover, Button, Switch } from '@hi0/ui';\n\n<Popover trigger={<Button>Stream Options</Button>} title="Display Stream">...</Popover>`,
        stage: (
          <Popover
            trigger={<Button variant="secondary" leadingIcon={<Settings2 size={14} />}>Stream Options</Button>}
            title="Display Stream"
            description="Adaptive bitrate and frame pacing."
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 540 }}>120 FPS Adaptive</span>
              <Switch checked={swOn} onCheckedChange={setSwOn} aria-label="120 FPS adaptive" />
            </div>
          </Popover>
        ),
      };

    case 'menu':
      return {
        code: `import { Menu, Button } from '@hi0/ui';\n\n<Menu trigger={<Button>Actions</Button>} items={[...]} />`,
        stage: (
          <Menu
            trigger={<Button variant="secondary" trailingIcon={<MoreHorizontal size={14} />}>Container Actions</Button>}
            items={[
              { value: 'open', label: 'Open Workspace', icon: <FolderOpen size={14} />, shortcut: '⌘O', onSelect: () => toast({ title: 'Opened workspace' }) },
              { value: 'copy', label: 'Copy MCP Endpoint', icon: <Copy size={14} />, shortcut: '⌘C', onSelect: () => toast({ title: 'Copied endpoint' }) },
              { value: 'restart', label: 'Restart Runtime', icon: <RefreshCw size={14} />, shortcut: '⌘R', onSelect: () => toast({ title: 'Restarting…' }) },
              { type: 'separator', id: 's1' },
              { value: 'reset', label: 'Reset Container', icon: <Trash2 size={14} />, destructive: true, onSelect: () => toast({ title: 'Reset cancelled', type: 'error' }) },
            ]}
          />
        ),
      };

    case 'tooltip':
      return {
        code: `import { Tooltip, Button } from '@hi0/ui';\n\n<Tooltip content="Sync workspace" shortcut="⌘S"><Button>Hover Me</Button></Tooltip>`,
        stage: (
          <div className="docs-row-flex">
            <Tooltip content="Sync workspace" shortcut="⌘S" side="top">
              <Button variant="secondary">Top Tooltip</Button>
            </Tooltip>
            <Tooltip content="Open Command Palette" shortcut="⌘K" side="bottom">
              <Button variant="primary">Bottom Tooltip</Button>
            </Tooltip>
          </div>
        ),
      };

    case 'toast':
      return {
        code: `import { ToastViewport, toast } from '@hi0/ui';\n\ntoast({ title: 'Workspace synced', type: 'success' });`,
        stage: (
          <div className="docs-row-flex">
            <Button variant="primary" onClick={() => toast({ title: 'Workspace synced', description: 'All local changes mirrored.', type: 'success' })}>
              Success Toast
            </Button>
            <Button variant="secondary" onClick={() => toast({ title: 'Frame captured', description: '120 FPS Wayland snapshot ready.', action: { label: 'View', onAction: () => undefined } })}>
              Action Toast
            </Button>
            <Button variant="danger" onClick={() => toast({ title: 'Gateway offline', description: 'Retrying localhost:17700…', type: 'error' })}>
              Error Toast
            </Button>
          </div>
        ),
      };

    case 'progress':
      return {
        code: `import { Progress } from '@hi0/ui';\n\n<Progress label="Container image" value={${progVal}} tone="${progTone}" />`,
        controls: (
          <>
            <div style={{ width: 180 }}>
              <Slider label="Value" value={progVal} onValueChange={setProgVal} min={0} max={100} unit="%" />
            </div>
            <SegmentedControl
              size="sm"
              aria-label="Progress tone"
              value={progTone}
              onValueChange={(v) => setProgTone(v)}
              options={[
                { value: 'accent', label: 'Accent' },
                { value: 'success', label: 'Success' },
                { value: 'warning', label: 'Warn' },
                { value: 'danger', label: 'Danger' },
              ]}
            />
          </>
        ),
        stage: (
          <div style={{ width: 'min(380px, 84vw)', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <Progress label="Pulling hi0-runtime" value={progVal} tone={progTone} />
            <Progress label="Indexing AT-SPI tree…" value={null} showValue={false} />
          </div>
        ),
      };

    case 'badge':
      return {
        code: `import { Badge } from '@hi0/ui';\n\n<Badge tone="accent" dot>120 FPS</Badge>`,
        stage: (
          <div className="docs-row-flex" style={{ gap: 10 }}>
            <Badge tone="neutral">Neutral</Badge>
            <Badge tone="accent" dot>120 FPS</Badge>
            <Badge tone="success" dot>Connected</Badge>
            <Badge tone="warning">Approval</Badge>
            <Badge tone="danger">Offline</Badge>
          </div>
        ),
      };

    case 'alert':
      return {
        code: `import { Alert } from '@hi0/ui';\n\n<Alert tone="info" title="MCP Listening">Standard stdio & SSE active.</Alert>`,
        stage: (
          <div style={{ width: 'min(480px, 86vw)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <Alert tone="info" icon={<Info size={15} />} title="MCP Listening" action={<Button size="sm">Copy</Button>}>
              Standard stdio &amp; SSE transport active.
            </Alert>
            <Alert tone="success" icon={<CheckCircle2 size={15} />} title="WCAG AA Verified">
              All 14 design targets pass contrast gates.
            </Alert>
            <Alert tone="warning" icon={<AlertTriangle size={15} />} title="Human Takeover">
              Direct user authentication required.
            </Alert>
            <Alert tone="danger" icon={<XCircle size={15} />} title="Stream Interrupted">
              Reconnecting to wland-hub…
            </Alert>
          </div>
        ),
      };

    case 'kbd':
      return {
        code: `import { Kbd } from '@hi0/ui';\n\n<Kbd keys={['⌘', 'K']} />`,
        stage: (
          <div className="docs-row-flex" style={{ gap: 18 }}>
            <Kbd keys={['⌘', 'K']} />
            <Kbd keys={['⌘', 'B']} />
            <Kbd keys={['⇧', '⌘', 'P']} />
            <Kbd>Esc</Kbd>
          </div>
        ),
      };
  }
}
