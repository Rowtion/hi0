import * as React from 'react';
import {
  BookOpen,
  Bot,
  Cpu,
  FileCode2,
  FolderOpen,
  Info,
  Moon,
  Search,
  Sun,
  Terminal,
  X,
} from 'lucide-react';
import { Hi0Mark } from './components/Hi0Mark';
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
  ToastViewport,
  Tooltip,
  WindowFrame,
  toast,
  type CommandItem,
} from '@hi0/ui';
import { StudioCanvas } from './components/StudioCanvas';
import {
  STUDIO_COMPONENTS,
  useStudioDemo,
  type ComponentGroup,
  type ComponentId,
} from './pages/StudioDemos';
import { SystemPrototypesView } from './pages/SystemPrototypes';

type RouteId = 'overview' | 'prototypes' | ComponentId;
type GalleryFilter = 'all' | ComponentGroup;

const GROUPS: readonly ComponentGroup[] = [
  'Unique & OS',
  'Inputs & Forms',
  'Navigation & Overlays',
  'Feedback & Display',
];

const THEME_KEY = 'hi0.ui-docs.theme';

function readInitialTheme(): 'light' | 'dark' {
  try {
    const saved = window.localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

function readHashRoute(): RouteId {
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  if (!raw || raw === 'overview') return 'overview';
  if (raw === 'prototypes') return 'prototypes';
  const match = STUDIO_COMPONENTS.find((c) => c.id === raw);
  return match ? match.id : 'overview';
}

function OverviewCardPreview({
  id,
  onNavigate,
}: {
  id: ComponentId;
  onNavigate: (next: ComponentId) => void;
}) {
  const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
  switch (id) {
    case 'action-button':
      return (
        <ActionButton
          size="sm"
          variant="primary"
          idleLabel="Save Changes"
          pendingLabel="Saving…"
          successLabel="Saved"
          onAction={() => sleep(600)}
        />
      );
    case 'dynamic-island':
      return (
        <div className="st-island-mini-screen">
          <DynamicIsland
            state="working"
            agentName="Antigravity"
            activeApp="Files"
            onTakeover={() => undefined}
            activities={[
              { id: '1', time: '17:01', actor: 'Agent', action: 'Synced /workspace', status: 'done' },
              { id: '2', time: '17:02', actor: 'Agent', action: 'Checking layout', status: 'active' },
            ]}
          />
        </div>
      );
    case 'dock':
      return (
        <Dock
          items={[
            { id: 'f', label: 'Files', icon: <FolderOpen size={17} />, active: true },
            { id: 't', label: 'Terminal', icon: <Terminal size={17} />, running: true },
            { id: 'a', label: 'Agent', icon: <Bot size={17} />, separatorBefore: true },
          ]}
        />
      );
    case 'app-shell':
      return (
        <div style={{ width: '100%', maxWidth: 250 }}>
          <AppShell
            sidebarWidth={74}
            sidebar={<div style={{ fontSize: 11, color: 'var(--hi0-ink-secondary)' }}>General</div>}
            header={<span style={{ fontSize: 12, fontWeight: 560 }}>Space</span>}
            style={{ minHeight: 112 }}
          >
            <div style={{ fontSize: 11, color: 'var(--hi0-ink-tertiary)' }}>Content</div>
          </AppShell>
        </div>
      );
    case 'data-table':
      return (
        <div style={{ width: '100%', maxWidth: 250 }}>
          <DataTable
            rows={[{ id: '1', name: 'Studio', port: ':4181' }]}
            rowKey={(r) => r.id}
            columns={[
              { key: 'name', header: 'App', render: (r) => r.name },
              { key: 'port', header: 'Port', align: 'right', mono: true, render: (r) => r.port },
            ]}
          />
        </div>
      );
    case 'skeleton':
      return (
        <div style={{ width: '100%', maxWidth: 210, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Skeleton variant="circle" width={32} height={32} />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
            <Skeleton variant="line" width="60%" />
            <Skeleton variant="line" width="90%" />
          </div>
        </div>
      );
    case 'ai-composer':
      return (
        <div style={{ width: '100%', maxWidth: 260 }}>
          <AiComposer placeholder="Ask Hi0 agent…" modelLabel="MCP" />
        </div>
      );
    case 'adaptive-toolbar':
      return (
        <div style={{ width: '100%', maxWidth: 250 }}>
          <AdaptiveToolbar
            itemWidthPx={78}
            actions={[
              { id: '1', label: 'Files', active: true, onSelect: () => undefined },
              { id: '2', label: 'Term', onSelect: () => undefined },
              { id: '3', label: 'Sync', onSelect: () => undefined },
              { id: '4', label: 'Reset', destructive: true, onSelect: () => undefined },
            ]}
          />
        </div>
      );
    case 'command-palette':
      return (
        <div className="docs-row-flex" style={{ gap: 8 }}>
          <span style={{ fontSize: 12, color: 'var(--hi0-ink-secondary)' }}>Spotlight</span>
          <Kbd keys={['⌘', 'K']} />
        </div>
      );
    case 'window-frame':
      return (
        <div style={{ width: '100%', maxWidth: 240 }}>
          <WindowFrame title="Files" icon={<FolderOpen size={11} />}>
            <div style={{ fontSize: 11, color: 'var(--hi0-ink-tertiary)' }}>/workspace</div>
          </WindowFrame>
        </div>
      );
    case 'status-pill':
      return (
        <div className="docs-row-flex" style={{ gap: 6 }}>
          <StatusPill state="ready" />
          <StatusPill state="working" />
        </div>
      );
    case 'brand-orb':
      return (
        <div className="docs-row-flex" style={{ gap: 10 }}>
          <BrandOrb label="Antigravity" icon={<Cpu size={16} />} size="sm" status="online" interactive />
          <BrandOrb label="Agent" icon={<Bot size={18} />} size="md" status="working" interactive />
          <BrandOrb label="Terminal" icon={<Terminal size={16} />} size="sm" interactive />
        </div>
      );
    case 'surface':
      return (
        <Surface elevation="float" padding="sm" style={{ width: '100%', maxWidth: 210 }}>
          <div style={{ fontSize: 12, fontWeight: 620 }}>Float Surface</div>
          <div style={{ fontSize: 11, color: 'var(--hi0-ink-tertiary)' }}>glassBlur: 0px · Top Rim</div>
        </Surface>
      );
    case 'list-group':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <ListGroup>
            <ListRow title="General" subtitle="System & Storage" trailing="›" onClick={() => onNavigate('list-group')} />
          </ListGroup>
        </div>
      );
    case 'empty-state':
      return (
        <div style={{ width: '100%', maxWidth: 220 }}>
          <EmptyState icon={<FolderOpen size={16} />} title="Empty Space" />
        </div>
      );
    case 'button':
      return (
        <div className="docs-row-flex">
          <Button variant="primary" size="sm">Primary</Button>
          <Button variant="secondary" size="sm">Secondary</Button>
        </div>
      );
    case 'input':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <Input aria-label="Preview input" defaultValue="hi0-computer" clearable size="sm" />
        </div>
      );
    case 'password-field':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <PasswordField aria-label="Preview password" defaultValue="hi0_live_key" />
        </div>
      );
    case 'textarea':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <Textarea aria-label="Preview textarea" rows={2} defaultValue="Verify WCAG AA contrast." />
        </div>
      );
    case 'search-field':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <SearchField aria-label="Preview search" placeholder="Search…" shortcutHint="⌘K" size="sm" />
        </div>
      );
    case 'checkbox':
      return <Checkbox defaultChecked label="Isolate filesystem" />;
    case 'radio-group':
      return (
        <RadioGroup
          aria-label="Preview radio"
          defaultValue="local"
          orientation="horizontal"
          options={[
            { value: 'local', label: 'Local' },
            { value: 'cloud', label: 'Cloud' },
          ]}
        />
      );
    case 'switch':
      return <Switch defaultChecked aria-label="Preview switch" />;
    case 'slider':
      return (
        <div style={{ width: '100%', maxWidth: 210 }}>
          <Slider label="RAM" defaultValue={8} min={2} max={16} step={2} unit="GB" />
        </div>
      );
    case 'select':
      return (
        <div style={{ width: '100%', maxWidth: 200 }}>
          <Select
            aria-label="Preview select"
            defaultValue="agy"
            options={[
              { value: 'agy', label: 'Antigravity' },
              { value: 'claude', label: 'Claude Code' },
            ]}
          />
        </div>
      );
    case 'tabs':
      return (
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Tabs
            variant="pill"
            defaultValue="a"
            items={[
              { value: 'a', label: 'Apps', content: null },
              { value: 'b', label: 'Logs', content: null },
            ]}
          />
        </div>
      );
    case 'segmented-control':
      return (
        <SegmentedControl
          size="sm"
          aria-label="Preview segmented"
          defaultValue="cloud"
          options={[
            { value: 'cloud', label: 'Cloud' },
            { value: 'abyss', label: 'Abyss' },
          ]}
        />
      );
    case 'accordion':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <Accordion items={[{ value: '1', title: 'Sandbox Policy', content: 'Isolated rootfs.' }]} />
        </div>
      );
    case 'dialog':
      return (
        <Dialog
          size="sm"
          trigger={<Button variant="secondary" size="sm">Open Dialog</Button>}
          title="Confirm Sync"
          description="Mirror workspace files?"
          footer={<DialogClose className="hui-btn hui-btn--primary hui-btn--sm">Done</DialogClose>}
        />
      );
    case 'popover':
      return (
        <Popover trigger={<Button variant="secondary" size="sm">Popover</Button>} title="Stream" description="120 FPS">
          <Badge tone="success" dot>Active</Badge>
        </Popover>
      );
    case 'menu':
      return (
        <Menu
          trigger={<Button variant="secondary" size="sm">Menu</Button>}
          items={[
            { value: 'open', label: 'Open Space', shortcut: '⌘O' },
            { value: 'reset', label: 'Reset', destructive: true },
          ]}
        />
      );
    case 'tooltip':
      return (
        <Tooltip content="Quick sync" shortcut="⌘S">
          <Button variant="secondary" size="sm">Hover Me</Button>
        </Tooltip>
      );
    case 'toast':
      return (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => toast({ title: 'Synced', description: 'Hi0 Computer updated.', type: 'success' })}
        >
          Trigger Toast
        </Button>
      );
    case 'progress':
      return (
        <div style={{ width: '100%', maxWidth: 200 }}>
          <Progress label="Syncing" value={72} />
        </div>
      );
    case 'badge':
      return (
        <div className="docs-row-flex" style={{ gap: 6 }}>
          <Badge tone="accent" dot>120 FPS</Badge>
          <Badge tone="success" dot>Ready</Badge>
        </div>
      );
    case 'alert':
      return (
        <div style={{ width: '100%', maxWidth: 230 }}>
          <Alert tone="info" icon={<Info size={14} />} title="MCP Listening" />
        </div>
      );
    case 'kbd':
      return (
        <div className="docs-row-flex" style={{ gap: 14 }}>
          <Kbd keys={['⌘', 'K']} />
          <Kbd keys={['⇧', '⌘', 'P']} />
        </div>
      );
  }
}

function ComponentStudioView({
  meta,
  theme,
  onToggleTheme,
  onOpenSidebar,
  onBackOverview,
  onNavigate,
}: {
  meta: (typeof STUDIO_COMPONENTS)[number];
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenSidebar: () => void;
  onBackOverview: () => void;
  onNavigate: (next: ComponentId) => void;
}) {
  const demo = useStudioDemo(meta.id, onNavigate);

  return (
    <StudioCanvas
      id={meta.id}
      title={meta.label}
      subtitle={meta.desc}
      badge={meta.badge}
      code={demo.code}
      hint={demo.hint}
      propsDocs={demo.propsDocs}
      controls={demo.controls}
      theme={theme}
      onToggleTheme={onToggleTheme}
      onOpenSidebar={onOpenSidebar}
      onBackOverview={onBackOverview}
    >
      {demo.stage}
    </StudioCanvas>
  );
}

function GitHubIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export function App() {
  const [route, setRoute] = React.useState<RouteId>(readHashRoute);
  const [theme, setTheme] = React.useState<'light' | 'dark'>(readInitialTheme);
  const [filter, setFilter] = React.useState<GalleryFilter>('all');
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore
    }
  }, [theme]);

  React.useEffect(() => {
    const onHash = () => setRoute(readHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const toggleTheme = React.useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // Global Studio Shortcuts: ⌘K (Command Palette), ⌘B (Sidebar Drawer), T (Theme)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable;
      if (!editing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 't' || e.key === 'T')) {
        toggleTheme();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleTheme]);

  const navigate = React.useCallback((next: RouteId) => {
    setRoute(next);
    setSidebarOpen(false);
    window.history.replaceState(null, '', `#/${next}`);
    window.scrollTo({ top: 0 });
  }, []);

  const commandItems = React.useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      {
        id: 'go-overview',
        label: 'Components',
        group: 'Navigation',
        description: 'All 37 Hi0 UI components',
        onSelect: () => navigate('overview'),
      },
      {
        id: 'go-prototypes',
        label: 'System Prototypes',
        group: 'Navigation',
        description: 'Desktop, Visual Trace, System Agent, Activity, Settings',
        onSelect: () => navigate('prototypes'),
      },
      {
        id: 'toggle-theme',
        label: theme === 'light' ? 'Switch to Abyss (Dark)' : 'Switch to Cloud (Light)',
        group: 'Actions',
        shortcut: 'T',
        onSelect: toggleTheme,
      },
      {
        id: 'open-llms',
        label: 'Open /llms.txt (Agent Reference)',
        group: 'Agent Bridge',
        description: 'Machine-readable catalog for coding agents',
        onSelect: () => window.open('/llms.txt', '_blank', 'noopener,noreferrer'),
      },
    ];
    return [
      ...base,
      ...STUDIO_COMPONENTS.map((c) => ({
        id: `comp-${c.id}`,
        label: c.label,
        group: c.group,
        description: c.desc,
        keywords: [c.id, c.badge ?? ''],
        onSelect: () => navigate(c.id),
      })),
    ];
  }, [navigate, theme, toggleTheme]);

  const visibleCards = React.useMemo(
    () => (filter === 'all' ? STUDIO_COMPONENTS : STUDIO_COMPONENTS.filter((c) => c.group === filter)),
    [filter],
  );

  const activeMeta =
    route === 'overview' || route === 'prototypes'
      ? null
      : STUDIO_COMPONENTS.find((c) => c.id === route) ?? null;

  return (
    <div className="hui-root">
      <ToastViewport side="bottom" align="end" />

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={commandItems}
        placeholder="Jump to any of 33 components or actions…"
      />

      {/* Collapsible Ruler-Tick Sidebar Drawer (⌘B) */}
      {sidebarOpen ? (
        <>
          <div className="st-drawer-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
          <aside className="st-drawer" aria-label="Component switcher">
            <div className="st-drawer__inner">
              <div className="st-drawer__head">
                <button type="button" className="st-brand-anchor st-holo" onClick={() => navigate('overview')}>
                  <Hi0Mark height={22} />
                </button>
                <button
                  type="button"
                  className="st-icon-btn"
                  aria-label="Close sidebar"
                  onClick={() => setSidebarOpen(false)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              {GROUPS.map((group) => (
                <div key={group} className="st-drawer__group">
                  <div className="st-drawer__group-title">{group}</div>
                  {STUDIO_COMPONENTS.filter((c) => c.group === group).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="st-drawer__item"
                      data-active={route === item.id}
                      onClick={() => navigate(item.id)}
                    >
                      <span style={{ flex: 1 }}>{item.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </aside>
        </>
      ) : null}

      {activeMeta ? (
        <ComponentStudioView
          meta={activeMeta}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenSidebar={() => setSidebarOpen(true)}
          onBackOverview={() => navigate('overview')}
          onNavigate={(next) => navigate(next)}
        />
      ) : (
        <>
          <header className={['st-float-header', scrolled ? 'is-scrolled' : ''].filter(Boolean).join(' ')}>
            <button
              type="button"
              className="st-brand-anchor st-holo"
              aria-label="Hi0"
              onClick={() => navigate('overview')}
            >
              <Hi0Mark height={28} />
            </button>

            <div className="st-top-actions">
              <button
                type="button"
                className="st-nav-pill st-holo"
                aria-label="Search components (⌘K)"
                title="Search (⌘K)"
                onClick={() => setCmdOpen(true)}
              >
                <Search size={16} aria-hidden="true" />
              </button>

              <a
                className="st-nav-pill st-holo"
                href="http://127.0.0.1:4179/?design-system=1"
                target="_blank"
                rel="noreferrer"
                aria-label="Design System Brandbook"
                title="Brandbook"
              >
                <BookOpen size={16} aria-hidden="true" />
              </a>

              <a
                className="st-nav-pill st-holo"
                href="/llms.txt"
                target="_blank"
                rel="noreferrer"
                aria-label="Agent llms.txt"
                title="llms.txt"
              >
                <FileCode2 size={16} aria-hidden="true" />
              </a>

              <a
                className="st-nav-pill st-holo"
                href="https://github.com/Rowtion/hi0-computer"
                target="_blank"
                rel="noreferrer"
                aria-label="GitHub"
                title="GitHub"
              >
                <GitHubIcon />
              </a>

              <button
                type="button"
                className="st-nav-pill st-holo"
                aria-label="Toggle Cloud / Abyss theme (T)"
                title="Cloud / Abyss (T)"
                onClick={toggleTheme}
              >
                {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
              </button>
            </div>
          </header>

          <main className="st-overview">
            <div className="st-filter-row">
              <SegmentedControl
                size="sm"
                aria-label="Section"
                value={route === 'prototypes' ? 'prototypes' : 'overview'}
                onValueChange={(v) => navigate(v as RouteId)}
                options={[
                  { value: 'overview', label: 'Components' },
                  { value: 'prototypes', label: 'Prototypes' },
                ]}
              />

              {route !== 'prototypes' ? (
                <div className="st-filter-scroll">
                  <SegmentedControl
                    size="sm"
                    aria-label="Filter component group"
                    value={filter}
                    onValueChange={(v) => setFilter(v)}
                    options={[
                      { value: 'all', label: 'All' },
                      { value: 'Unique & OS', label: 'Unique' },
                      { value: 'Inputs & Forms', label: 'Inputs' },
                      { value: 'Navigation & Overlays', label: 'Overlays' },
                      { value: 'Feedback & Display', label: 'Feedback' },
                    ]}
                  />
                </div>
              ) : null}
            </div>

            {route === 'prototypes' ? (
              <SystemPrototypesView />
            ) : (
              <div className="st-grid">
                {visibleCards.map((item) => (
                  <article key={item.id} className="st-card">
                    <div className="st-card__stage">
                      <OverviewCardPreview id={item.id} onNavigate={(next) => navigate(next)} />
                    </div>
                    <button type="button" className="st-card__foot" onClick={() => navigate(item.id)}>
                      <span className="st-card__name">{item.label}</span>
                    </button>
                  </article>
                ))}
              </div>
            )}
          </main>
        </>
      )}
    </div>
  );
}
