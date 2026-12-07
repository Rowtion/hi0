import { useState } from 'react';
import { Check, ExternalLink, FolderOpen, Info, ShieldAlert } from 'lucide-react';
import tokens from '../../../../../packages/design-system/tokens.json';
import { Hi0Wordmark } from '../../components/Hi0BootLogo';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Input,
  PasswordField,
  SegmentedControl,
  Select,
  Switch,
  Textarea,
  Tooltip,
} from '../../ui';
import {
  Button as Hi0Button,
  ListGroup,
  ListRow,
  ListSection,
  SearchField,
  SegmentedControl as Hi0SegmentedControl,
  Surface,
  Switch as Hi0Switch,
} from '@hi0/ui';
import { SlideFrame } from './SlideFrame';

const RUNTIME_OPTIONS = [
  { value: 'local', label: 'Local Container' },
  { value: 'wsl', label: 'WSL2 DirectX 12' },
  { value: 'docker', label: 'Docker Desktop' },
  { value: 'cloud', label: 'Cloud Preview', disabled: true },
];

export function Slide12PrimitivesDivider() {
  return (
    <SlideFrame page="12" section="SECTION 03" tagline="INTERFACE PRIMITIVES" variant="divider">
      <div className="bb-divider">
        <span className="bb-divider-index">03</span>
        <h2 className="bb-divider-title">
          <span className="bb-ink">Interface</span>{' '}
          <span className="bb-muted">Primitives</span>
        </h2>
        <p className="bb-divider-list">
          13 ACTIONS &amp; FEEDBACK &nbsp;/&nbsp; 14 FORM CONTROLS &nbsp;/&nbsp; 15 TOGGLES &amp; OVERLAYS &nbsp;/&nbsp; 16 @HI0/UI PLAYGROUND &nbsp;/&nbsp; 17 WEBAPP SDK
        </p>
      </div>
    </SlideFrame>
  );
}

export function Slide13ActionsAndFeedback() {
  const [loading, setLoading] = useState(false);

  return (
    <SlideFrame page="13" section="PRIMITIVES · 01 / 03" tagline="LIVE INTERACTIVE · IMPORT FROM src/ui">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Actions</span> <span className="bb-muted">&amp; Feedback</span>
        </h2>
      </div>

      <div className="bb-spec-rows bb-spec-rows--three">
        <div className="bb-spec-row">
          <div className="bb-spec-label">
            <span className="bb-spec-key">A / BUTTON</span>
            <p className="bb-spec-desc">4 variants × 3 desktop heights (28 / 32 / 36px). Click Load to test live spinner.</p>
          </div>
          <div className="bb-live-stage bb-live-stage--col">
            <div className="bb-live-row">
              <Button variant="primary" size="md">Primary</Button>
              <Button variant="secondary" size="md">Secondary</Button>
              <Button variant="ghost" size="md">Ghost</Button>
              <Button variant="danger" size="md">Danger</Button>
              <Button variant="primary" size="md" disabled>Disabled</Button>
              <Button
                variant="secondary"
                size="md"
                loading={loading}
                onClick={() => {
                  setLoading(true);
                  window.setTimeout(() => setLoading(false), 1000);
                }}
              >
                {loading ? 'Syncing' : 'Test Load'}
              </Button>
            </div>
            <div className="bb-live-row">
              <span className="bb-inline-tag">HEIGHTS</span>
              <Button variant="secondary" size="sm">sm · 28px</Button>
              <Button variant="secondary" size="md">md · 32px</Button>
              <Button variant="secondary" size="lg">lg · 36px</Button>
            </div>
          </div>
        </div>

        <div className="bb-spec-row">
          <div className="bb-spec-label">
            <span className="bb-spec-key">B / BADGE</span>
            <p className="bb-spec-desc">5 semantic status pills (20 / 22px). Passive indicators only.</p>
          </div>
          <div className="bb-live-stage">
            <div className="bb-live-row">
              <Badge tone="neutral">Neutral</Badge>
              <Badge tone="info" icon={<Info size={11} aria-hidden="true" />}>Info</Badge>
              <Badge tone="success" icon={<Check size={11} aria-hidden="true" />}>Online</Badge>
              <Badge tone="warning">Safety Lock</Badge>
              <Badge tone="danger" icon={<ShieldAlert size={11} aria-hidden="true" />}>Error</Badge>
            </div>
          </div>
        </div>

        <div className="bb-spec-row">
          <div className="bb-spec-label">
            <span className="bb-spec-key">C / ALERT</span>
            <p className="bb-spec-desc">Inline banners (12px radius) for system sync, permissions, and runtime faults.</p>
          </div>
          <div className="bb-live-stage bb-live-stage--alerts">
            <Alert tone="info" title="Theme Sync Active">Host, GTK4, Foot, and WebApp SDK stay aligned.</Alert>
            <Alert tone="warning" title="Safety Lock">Sensitive surface detected; agent input paused.</Alert>
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide14FormControls() {
  const [spaceName, setSpaceName] = useState('hi0-workspace');
  const [driver, setDriver] = useState('local');
  const [secret, setSecret] = useState('hi0-sk-demo-2026');
  const [notes, setNotes] = useState('Wayland 120 FPS · Isolated Container Runtime');

  return (
    <SlideFrame page="14" section="PRIMITIVES · 02 / 03" tagline="LIVE INTERACTIVE · 32PX FORM BASELINE">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Form</span> <span className="bb-muted">Controls</span>
        </h2>
      </div>

      <div className="bb-form-grid">
        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">A / INPUT</span>
            <span className="bb-mono-muted">32PX · 8PX RADIUS</span>
          </div>
          <div className="bb-form-stack">
            <Input
              label="Space Name"
              value={spaceName}
              onChange={(e) => setSpaceName(e.target.value)}
            />
            <Input
              label="Validation Error"
              defaultValue="invalid/path"
              error="Workspace name cannot contain slashes"
            />
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">B / SELECT</span>
            <span className="bb-mono-muted">32PX TRIGGER · 28PX ITEM</span>
          </div>
          <div className="bb-form-stack">
            <Select
              label="Runtime Driver"
              value={driver}
              onValueChange={setDriver}
              options={RUNTIME_OPTIONS}
              description="Keyboard arrows + disabled items supported"
            />
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">C / PASSWORD FIELD</span>
            <span className="bb-mono-muted">32PX · INLINE REVEAL</span>
          </div>
          <div className="bb-form-stack">
            <PasswordField
              label="API Key"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              description="Stored in local system keychain only"
            />
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">D / TEXTAREA</span>
            <span className="bb-mono-muted">88PX MIN · SHARED FOCUS RING</span>
          </div>
          <div className="bb-form-stack">
            <Textarea
              label="Runtime Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

export function Slide15OverlaysAndStates() {
  const [syncOn, setSyncOn] = useState(true);
  const [handbackOn, setHandbackOn] = useState(false);
  const [viewMode, setViewMode] = useState('apps');
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <SlideFrame page="15" section="PRIMITIVES · 03 / 03" tagline="LIVE INTERACTIVE · TOGGLES, OVERLAYS & EMPTY">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">Toggles,</span> <span className="bb-muted">Overlays &amp; States</span>
        </h2>
      </div>

      <div className="bb-form-grid">
        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">A / SWITCH</span>
            <span className="bb-mono-muted">36×20PX TRACK · 16PX THUMB</span>
          </div>
          <div className="bb-toggle-stack">
            <Switch checked={syncOn} onCheckedChange={setSyncOn} label="Sync container theme" />
            <Switch checked={handbackOn} onCheckedChange={setHandbackOn} label="Auto handback on auth" />
            <Switch checked disabled label="Locked policy (disabled)" />
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">B / SEGMENTED CONTROL</span>
            <span className="bb-mono-muted">32PX · 2–4 PEER VIEWS</span>
          </div>
          <div className="bb-center-cell">
            <SegmentedControl
              label="Workspace filter"
              value={viewMode}
              onValueChange={setViewMode}
              options={[
                { value: 'all', label: 'All' },
                { value: 'apps', label: 'Apps' },
                { value: 'agents', label: 'Agents' },
              ]}
            />
            <span className="bb-mono-muted">ACTIVE VALUE: {viewMode.toUpperCase()}</span>
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">C / TOOLTIP &amp; DIALOG</span>
            <span className="bb-mono-muted">8PX TIP · 16PX MODAL</span>
          </div>
          <div className="bb-center-cell">
            <div className="bb-live-row">
              <Tooltip content="Compact desktop tooltip (8px radius)" side="top">
                <Button variant="secondary" size="md">Hover Tooltip</Button>
              </Tooltip>

              <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="primary" size="md">Open Dialog</Button>
                </DialogTrigger>
                <DialogContent
                  title="Grant Folder Access"
                  description="Mount the selected directory read-only into the isolated container."
                >
                  <div className="bb-dialog-body">
                    <Alert tone="info" title="Scoped Permission">
                      No host keychain or parent directory access is exposed.
                    </Alert>
                    <div className="bb-dialog-actions">
                      <DialogClose asChild>
                        <Button variant="secondary">Cancel</Button>
                      </DialogClose>
                      <Button variant="primary" onClick={() => setDialogOpen(false)}>
                        Confirm
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>

        <div className="bb-form-cell">
          <div className="bb-panel-head">
            <span className="bb-spec-key">D / EMPTY STATE</span>
            <span className="bb-mono-muted">44PX ICON WELL · CLEAR ACTION</span>
          </div>
          <div className="bb-empty-wrap">
            <EmptyState
              icon={<FolderOpen size={18} strokeWidth={1.75} aria-hidden="true" />}
              title="No running apps"
              description="Launch a terminal, browser, or desktop app to inspect."
              action={<Button size="sm" variant="primary">Open Terminal</Button>}
            />
          </div>
        </div>
      </div>
    </SlideFrame>
  );
}

const HI0_UI_CODE_SNIPPET = `import {
  Button,
  ListGroup,
  ListRow,
  SearchField,
  SegmentedControl,
  Surface,
  Switch,
} from '@hi0/ui';
import '@hi0/ui/styles.css';

<Surface elevation="card" padding="md">
  <SearchField aria-label="Filter agents" placeholder="Filter agents…" shortcutHint="⌘K" />
  <SegmentedControl
    aria-label="Scope"
    defaultValue="connected"
    options={[
      { value: 'connected', label: 'Connected' },
      { value: 'detected', label: 'Detected' },
      { value: 'all', label: 'All' },
    ]}
  />
  <ListGroup>
    <ListRow
      title="Agent Bridge"
      subtitle="Expose UI SDK snapshot / act state"
      trailing={<Switch defaultChecked aria-label="Agent Bridge" />}
    />
  </ListGroup>
  <Button variant="primary" onClick={() => deployAsync()}>Sync</Button>
</Surface>`;

export function Slide16Hi0UiPlayground() {
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [scope, setScope] = useState<'connected' | 'detected' | 'all'>('connected');
  const [query, setQuery] = useState('');
  const [bridgeOn, setBridgeOn] = useState(true);
  const [iridescentOn, setIridescentOn] = useState(true);
  const [syncCount, setSyncCount] = useState(0);

  const handleAsyncSync = () =>
    new Promise<void>((resolve) => {
      window.setTimeout(() => {
        setSyncCount((c) => c + 1);
        resolve();
      }, 850);
    });

  return (
    <SlideFrame page="16" section="PRIMITIVES · @HI0/UI" tagline="UI SDK 0.1.0-BETA.24 · HEADLESS BEHAVIORS + CLOUD & ABYSS">
      <div className="bb-header-block" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <h2 className="bb-slide-title">
          <span className="bb-ink">@hi0/ui</span> <span className="bb-muted">Live Playground</span>
        </h2>
        <Hi0SegmentedControl
          aria-label="Playground view"
          size="sm"
          pill
          value={tab}
          onValueChange={setTab}
          options={[
            { value: 'preview', label: 'Preview' },
            { value: 'code', label: 'Code' },
          ]}
        />
      </div>

      {tab === 'code' ? (
        <div className="bb-panel bb-code-panel" style={{ flex: 1 }}>
          <div className="bb-panel-head">
            <span className="bb-spec-key">PACKAGES/UI · @HI0/UI</span>
            <span className="bb-mono-muted">ZERO TAILWIND · AGENT-BRIDGE READY</span>
          </div>
          <pre className="bb-code-specimen" style={{ margin: 0, overflow: 'auto' }}>
            <code>{HI0_UI_CODE_SNIPPET}</code>
          </pre>
        </div>
      ) : (
        <div className="bb-form-grid">
          <Surface elevation="card" padding="md" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="bb-panel-head">
              <span className="bb-spec-key">A / SEARCHFIELD &amp; SEGMENTED</span>
              <span className="bb-mono-muted">UI SDK INPUT + SLIDING INDICATOR</span>
            </div>
            <SearchField
              aria-label="Search @hi0/ui components"
              placeholder="Type to test clear & focus recovery…"
              value={query}
              onValueChange={(v) => setQuery(v)}
              shortcutHint="⌘K"
            />
            <Hi0SegmentedControl
              aria-label="Agent scope filter"
              fullWidth
              value={scope}
              onValueChange={setScope}
              options={[
                { value: 'connected', label: 'Connected' },
                { value: 'detected', label: 'Detected' },
                { value: 'all', label: 'All' },
              ]}
            />
            <span className="bb-mono-muted">
              SCOPE: {scope.toUpperCase()} {query ? `· QUERY: "${query}"` : '· TRY ARROW KEYS'}
            </span>
          </Surface>

          <Surface elevation="card" padding="md" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="bb-panel-head">
              <span className="bb-spec-key">B / ASYNC BUTTON (SWITCH 2 RIM)</span>
              <span className="bb-mono-muted">PROMISE-AWARE PENDING STATE</span>
            </div>
            <div className="bb-live-row" style={{ flexWrap: 'wrap' }}>
              <Hi0Button variant="primary" onClick={handleAsyncSync}>
                {syncCount > 0 ? `Synced (${syncCount})` : 'Async Sync'}
              </Hi0Button>
              <Hi0Button variant="secondary">Secondary</Hi0Button>
              <Hi0Button variant="ghost">Ghost</Hi0Button>
              <Hi0Button variant="danger" onClick={() => setSyncCount(0)}>
                Reset
              </Hi0Button>
            </div>
            <div className="bb-live-row">
              <Hi0Button variant="secondary" size="sm" pill>sm · 28px</Hi0Button>
              <Hi0Button variant="secondary" size="md" pill>md · 34px</Hi0Button>
              <Hi0Button variant="secondary" size="lg" pill>lg · 40px</Hi0Button>
            </div>
          </Surface>

          <div style={{ gridColumn: '1 / -1' }}>
            <ListSection label="C / LISTGROUP, LISTROW & SWITCH (CLOUD & ABYSS SKELETON)">
              <ListGroup>
                <ListRow
                  title="UI SDK Agent Bridge"
                  subtitle="Expose structured snapshot / query / act state to connected agents"
                  trailing={
                    <Hi0Switch
                      checked={bridgeOn}
                      onCheckedChange={setBridgeOn}
                      aria-label="UI SDK Agent Bridge"
                    />
                  }
                />
                <ListRow
                  title="Hover-Only Iridescent Focus"
                  subtitle="Controls stay quiet at rest and illuminate only on pointer hover or keyboard focus"
                  trailing={
                    <Hi0Switch
                      checked={iridescentOn}
                      onCheckedChange={setIridescentOn}
                      aria-label="Hover-Only Iridescent Focus"
                    />
                  }
                />
              </ListGroup>
            </ListSection>
          </div>
        </div>
      )}
    </SlideFrame>
  );
}

export function Slide16SdkAndClosing() {
  const endpoints = [
    { href: '/sdk/hi0-app.css', label: '/sdk/hi0-app.css', desc: 'Zero-dependency WebApp SDK CSS' },
    { href: '/tokens.json', label: '/tokens.json', desc: 'Canonical SSOT token JSON' },
    { href: '/brand.json', label: '/brand.json', desc: 'Structured brand & OS manifest' },
    { href: '/brand.md', label: '/brand.md', desc: 'Agent-readable Markdown guide' },
  ];

  return (
    <SlideFrame page="17" section="WEBAPP SDK & COLOPHON" tagline="SINGLE SOURCE OF TRUTH">
      <div className="bb-header-block">
        <h2 className="bb-slide-title">
          <span className="bb-ink">WebApp SDK</span> <span className="bb-muted">&amp; Endpoints</span>
        </h2>
      </div>

      <div className="bb-closing-grid">
        <div className="bb-panel bb-code-panel">
          <div className="bb-panel-head">
            <span className="bb-spec-key">A / CONTAINER WEBAPP SDK</span>
            <span className="bb-mono-muted">AUTO CLOUD / ABYSS SYNC</span>
          </div>
          <pre className="bb-code-specimen">
            <code>
              <span className="tok-cm">{'<!-- Load Hi0 WebApp SDK in any container app -->'}</span>
              {'\n'}
              <span className="tok-kw">&lt;link</span> <span className="tok-attr">rel</span>=<span className="tok-str">&quot;stylesheet&quot;</span> <span className="tok-attr">href</span>=<span className="tok-str">&quot;/sdk/hi0-app.css&quot;</span> <span className="tok-kw">/&gt;</span>
              {'\n\n'}
              <span className="tok-kw">&lt;main</span> <span className="tok-attr">class</span>=<span className="tok-str">&quot;hi0-card&quot;</span><span className="tok-kw">&gt;</span>
              {'\n  '}
              <span className="tok-kw">&lt;input</span> <span className="tok-attr">class</span>=<span className="tok-str">&quot;hi0-input&quot;</span> <span className="tok-attr">placeholder</span>=<span className="tok-str">&quot;Space name&quot;</span> <span className="tok-kw">/&gt;</span>
              {'\n  '}
              <span className="tok-kw">&lt;button</span> <span className="tok-attr">class</span>=<span className="tok-str">&quot;hi0-btn hi0-btn--primary&quot;</span><span className="tok-kw">&gt;</span>Run<span className="tok-kw">&lt;/button&gt;</span>
              {'\n'}
              <span className="tok-kw">&lt;/main&gt;</span>
            </code>
          </pre>
          <div className="bb-target-strip">
            <span className="bb-mono-muted">COMPILED TARGETS (14 ARTIFACTS · ZERO DRIFT)</span>
            <div className="bb-target-pills">
              <span>Console CSS</span>
              <span>WebApp SDK</span>
              <span>GTK 4</span>
              <span>GTK 3</span>
              <span>Qt 6</span>
              <span>Foot PTY</span>
            </div>
          </div>
        </div>

        <div className="bb-panel bb-endpoints-panel">
          <div className="bb-panel-head">
            <span className="bb-spec-key">B / MACHINE ENDPOINTS</span>
            <span className="bb-mono-muted">LIVE DEPLOYMENT</span>
          </div>
          <div className="bb-endpoint-list">
            {endpoints.map((ep) => (
              <a
                key={ep.href}
                href={ep.href}
                target="_blank"
                rel="noreferrer"
                className="bb-endpoint-row"
              >
                <div>
                  <strong>{ep.label}</strong>
                  <span>{ep.desc}</span>
                </div>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      </div>

      <div className="bb-closing-bar">
        <div className="bb-closing-brand">
          <Hi0Wordmark className="bb-closing-logo" />
          <span className="bb-closing-thanks">
            <span className="bb-ink">Thank you.</span>{' '}
            <span className="bb-muted">v{tokens.meta.version}</span>
          </span>
        </div>
        <span className="bb-mono-muted">pnpm design:build · pnpm design:check · design.hi0.app</span>
      </div>
    </SlideFrame>
  );
}
