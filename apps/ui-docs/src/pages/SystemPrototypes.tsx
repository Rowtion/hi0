import * as React from 'react';
import {
  Activity,
  Bot,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  FolderOpen,
  Pause,
  Play,
  Radio,
  Settings,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  AiComposer,
  Alert,
  AppShell,
  Badge,
  Button,
  DataTable,
  Dock,
  DynamicIsland,
  ListGroup,
  ListRow,
  ListSection,
  SegmentedControl,
  Select,
  Slider,
  StatusPill,
  Switch,
  WindowFrame,
  toast,
  type DynamicIslandState,
} from '@hi0/ui';

export type PrototypeId = 'desktop' | 'visual-trace' | 'system-agent' | 'activity' | 'settings';

/* ── 1. Desktop Shell Prototype (DynamicIsland + WindowFrame + Bottom Dock) ── */
function DesktopShellPrototype() {
  const [islandState, setIslandState] = React.useState<DynamicIslandState>('working');
  const [activeApp, setActiveApp] = React.useState<'files' | 'terminal' | 'trace' | 'agent'>('files');

  return (
    <div className="proto-stack">
      <div className="proto-bar">
        <div className="proto-bar__title">Desktop Shell</div>
        <SegmentedControl
          size="sm"
          aria-label="Island state"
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
      </div>

      <div className="proto-desktop">
        <div className="proto-desktop__top">
          <DynamicIsland
            state={islandState}
            agentName="Antigravity"
            activeApp={activeApp === 'files' ? 'Files' : activeApp === 'terminal' ? 'Terminal' : activeApp === 'trace' ? 'Visual Trace' : 'Hi0 Agent'}
            actionText={islandState === 'working' ? 'Checking layout spacing' : ''}
            blockedActionText="Requested click on Save"
            onTakeover={() => setIslandState('human')}
            onResumeAgent={() => setIslandState('working')}
            onLock={() => setIslandState('locked')}
            onUnlock={() => setIslandState('ready')}
            onDismissBlocked={() => setIslandState('locked')}
            activities={[
              { id: '1', time: '09:42', actor: 'Agent', action: 'Opened /workspace/packages/ui', status: 'done' },
              { id: '2', time: '09:43', actor: 'Agent', action: 'Verified Cloud & Abyss tokens', status: 'active' },
            ]}
            outputs={[
              {
                id: 'o1',
                kind: 'trace',
                label: 'trace-0943.webm',
                meta: '14 steps · 18.4s',
                onOpen: () => setActiveApp('trace'),
              },
              {
                id: 'o2',
                kind: 'file',
                label: 'packages/ui',
                meta: '37 components',
                onOpen: () => setActiveApp('files'),
              },
            ]}
          />
        </div>

        <div className="proto-desktop__stage">
          <div style={{ width: 'min(540px, 100%)' }}>
            <WindowFrame
              title={
                activeApp === 'files'
                  ? 'Files'
                  : activeApp === 'terminal'
                    ? 'Terminal'
                    : activeApp === 'trace'
                      ? 'Visual Trace'
                      : 'Hi0 Agent'
              }
              icon={
                activeApp === 'files' ? (
                  <FolderOpen size={12} />
                ) : activeApp === 'terminal' ? (
                  <Terminal size={12} />
                ) : activeApp === 'trace' ? (
                  <Radio size={12} />
                ) : (
                  <Bot size={12} />
                )
              }
            >
              {activeApp === 'files' ? (
                <ListGroup>
                  <ListRow title="packages/ui" subtitle="37 components · Cloud & Abyss" trailing="›" onClick={() => undefined} />
                  <ListRow title="traces/2026-12-07" subtitle="4 recorded sessions" trailing="›" onClick={() => setActiveApp('trace')} />
                </ListGroup>
              ) : activeApp === 'terminal' ? (
                <div className="proto-mono-block">
                  <div>$ pnpm --filter @hi0/ui test</div>
                  <div className="proto-mono-ok">✓ 11/11 tests passed in 340ms</div>
                </div>
              ) : activeApp === 'trace' ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 560 }}>VS Code + Browser Debug</div>
                    <div style={{ fontSize: 13, color: 'var(--hi0-ink-secondary)', marginTop: 2 }}>14 steps · 18.4s · Privacy guard active</div>
                  </div>
                  <StatusPill state="ready" label="Recorded" />
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 14, color: 'var(--hi0-ink)', lineHeight: 1.6 }}>
                    Ready inside your isolated Space. Ask me to inspect a window or open any app.
                  </div>
                  <AiComposer placeholder="Write a message…" modelLabel="Hi0 Agent" />
                </div>
              )}
            </WindowFrame>
          </div>
        </div>

        <div className="proto-desktop__dock">
          <Dock
            items={[
              { id: 'files', label: 'Files', icon: <FolderOpen size={19} />, active: activeApp === 'files', running: true, onClick: () => setActiveApp('files') },
              { id: 'terminal', label: 'Terminal', icon: <Terminal size={19} />, active: activeApp === 'terminal', running: true, onClick: () => setActiveApp('terminal') },
              { id: 'trace', label: 'Visual Trace', icon: <Radio size={19} />, active: activeApp === 'trace', running: true, onClick: () => setActiveApp('trace') },
              { id: 'agent', label: 'Hi0 Agent', icon: <Bot size={19} />, active: activeApp === 'agent', running: true, separatorBefore: true, onClick: () => setActiveApp('agent') },
              { id: 'settings', label: 'Settings', icon: <Settings size={19} />, onClick: () => toast({ title: 'Settings' }) },
            ]}
          />
        </div>
      </div>
    </div>
  );
}

/* ── 2. Visual Trace Player Prototype (Matches trace-recorder.ts schema) ── */
interface MockTraceStep {
  seq: number;
  tool: string;
  summary: string;
  elapsedMs: number;
  status: 'ok' | 'blocked';
  privacySkippedFrame?: boolean;
  spot: { x: number; y: number; label: string };
}

const MOCK_TRACE_STEPS: readonly MockTraceStep[] = [
  { seq: 1, tool: 'app_launch', summary: 'Open Chromium at localhost:4173', elapsedMs: 620, status: 'ok', spot: { x: 24, y: 26, label: 'Address bar' } },
  { seq: 2, tool: 'ui_act', summary: 'Click "Region: APAC" filter pill', elapsedMs: 180, status: 'ok', spot: { x: 64, y: 34, label: 'Click · APAC' } },
  { seq: 3, tool: 'ui_observe', summary: 'Read KPI table (P95 latency mismatch)', elapsedMs: 240, status: 'ok', spot: { x: 48, y: 62, label: 'Inspect table' } },
  { seq: 4, tool: 'human_takeover', summary: 'Sign-in screen protected by Privacy Shield', elapsedMs: 1450, status: 'blocked', privacySkippedFrame: true, spot: { x: 50, y: 50, label: 'Hidden' } },
  { seq: 5, tool: 'file_edit', summary: 'Fix percentile calculation in metrics.py', elapsedMs: 310, status: 'ok', spot: { x: 38, y: 48, label: 'Saved patch' } },
];

function VisualTracePrototype() {
  const [stepIdx, setStepIdx] = React.useState(1);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<'1x' | '2x'>('1x');

  React.useEffect(() => {
    if (!playing) return;
    const ms = speed === '2x' ? 900 : 1600;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= MOCK_TRACE_STEPS.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(timer);
  }, [playing, speed]);

  const step = MOCK_TRACE_STEPS[stepIdx] ?? MOCK_TRACE_STEPS[0];

  return (
    <div className="proto-stack">
      <div className="proto-bar">
        <div className="proto-bar__title">Visual Trace</div>
        <div className="proto-metrics">
          <span>5 steps</span>
          <span>2.8s exec</span>
          <span>1 privacy frame</span>
        </div>
      </div>

      <AppShell
        header={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 560, color: 'var(--hi0-ink-strong)' }}>
                Chromium + VS Code Debug
              </span>
              <Badge tone="neutral" size="sm">1440×900</Badge>
            </div>
            <SegmentedControl
              size="sm"
              aria-label="Playback speed"
              value={speed}
              onValueChange={(v) => setSpeed(v)}
              options={[
                { value: '1x', label: '1×' },
                { value: '2x', label: '2×' },
              ]}
            />
          </div>
        }
        aside={
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="proto-aside-title">Steps</div>
            {MOCK_TRACE_STEPS.map((s, idx) => (
              <button
                key={s.seq}
                type="button"
                className="proto-trace-step"
                data-active={idx === stepIdx}
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(idx);
                }}
              >
                <span className="proto-trace-step__head">
                  <span className="proto-trace-step__seq">0{s.seq}</span>
                  <span className="proto-trace-step__tool">{s.tool}</span>
                  <span className="proto-trace-step__ms">{s.elapsedMs}ms</span>
                </span>
                <span className="proto-trace-step__sum">{s.summary}</span>
              </button>
            ))}
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Visual Frame Stage */}
          <div className="proto-trace-stage">
            {step.privacySkippedFrame ? (
              <div className="proto-trace-privacy">
                <EyeOff size={20} aria-hidden="true" />
                <div style={{ fontSize: 14, fontWeight: 560, color: 'var(--hi0-ink-strong)' }}>
                  Frame omitted for privacy
                </div>
                <div style={{ fontSize: 13, color: 'var(--hi0-ink-secondary)' }}>
                  Sensitive sign-in screen was never written to the trace.
                </div>
              </div>
            ) : (
              <>
                <div className="proto-trace-mock-window">
                  <div className="proto-trace-mock-bar" />
                  <div className="proto-trace-mock-lines">
                    <span style={{ width: '42%' }} />
                    <span style={{ width: '76%' }} />
                    <span style={{ width: '64%' }} />
                  </div>
                </div>
                <div
                  className="proto-trace-spot"
                  style={{ left: `${step.spot.x}%`, top: `${step.spot.y}%` }}
                >
                  <span className="proto-trace-spot__ring" />
                  <span className="proto-trace-spot__tag">{step.spot.label}</span>
                </div>
              </>
            )}
          </div>

          {/* Calm Scrubber & Transport */}
          <div className="proto-trace-transport">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Previous step"
                disabled={stepIdx === 0}
                onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft size={14} />
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => setPlaying((p) => !p)}
                leadingIcon={playing ? <Pause size={13} /> : <Play size={13} />}
              >
                {playing ? 'Pause' : 'Play'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                aria-label="Next step"
                disabled={stepIdx === MOCK_TRACE_STEPS.length - 1}
                onClick={() => setStepIdx((i) => Math.min(MOCK_TRACE_STEPS.length - 1, i + 1))}
              >
                <ChevronRight size={14} />
              </Button>
            </div>

            <div style={{ flex: 1, minWidth: 160 }}>
              <Slider
                aria-label="Trace step scrubber"
                value={stepIdx + 1}
                onValueChange={(v) => {
                  setPlaying(false);
                  setStepIdx(v - 1);
                }}
                min={1}
                max={MOCK_TRACE_STEPS.length}
                step={1}
              />
            </div>

            <span className="proto-trace-counter">
              {stepIdx + 1} / {MOCK_TRACE_STEPS.length}
            </span>
          </div>
        </div>
      </AppShell>
    </div>
  );
}

/* ── 3. System Agent & Zero Memory Prototype ── */
function SystemAgentPrototype() {
  const [view, setView] = React.useState<'chat' | 'memory'>('chat');
  const [memories, setMemories] = React.useState([
    { id: 'm1', title: 'Prefer calm Cloud & Abyss palette', meta: 'Design · Always' },
    { id: 'm2', title: 'Run unit tests before finishing edits', meta: 'Workflow · Always' },
    { id: 'm3', title: 'Ask before sending external emails', meta: 'Safety · Always' },
  ]);

  return (
    <div className="proto-stack">
      <div className="proto-bar">
        <div className="proto-bar__title">System Agent</div>
        <SegmentedControl
          size="sm"
          aria-label="Agent view"
          value={view}
          onValueChange={(v) => setView(v)}
          options={[
            { value: 'chat', label: 'Chat' },
            { value: 'memory', label: 'Memory' },
          ]}
        />
      </div>

      <AppShell
        header={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bot size={16} aria-hidden="true" />
              <span style={{ fontSize: 14, fontWeight: 560, color: 'var(--hi0-ink-strong)' }}>Hi0 Agent</span>
            </div>
            <StatusPill state="ready" label="Online" />
          </div>
        }
      >
        {view === 'chat' ? (
          <div className="proto-chat">
            <div className="proto-chat__msgs">
              <div className="proto-bubble proto-bubble--user">
                Export the latest Visual Trace and check if any frames leaked credentials.
              </div>

              <div className="proto-bubble proto-bubble--agent">
                <p style={{ margin: 0 }}>
                  I checked all 14 frames. Step 4 triggered the sign-in privacy shield and was omitted automatically.
                </p>
                <div className="proto-tool-chip">
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>trace_audit · 14 frames scanned · 0 leaks</span>
                </div>
              </div>

              <Alert
                tone="info"
                title="Ready to share trace bundle"
                action={
                  <Button size="sm" variant="primary" onClick={() => toast({ title: 'Trace exported', type: 'success' })}>
                    Export
                  </Button>
                }
              >
                Bundle contains scrubbed screenshots and step timings (1.2 MB).
              </Alert>
            </div>

            <AiComposer
              placeholder="Ask Hi0 Agent…"
              modelLabel="Local + MCP"
              onSend={(msg) => toast({ title: 'Sent', description: msg })}
            />
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
            <ListSection label="Remembered Preferences">
              <ListGroup>
                {memories.map((m) => (
                  <ListRow
                    key={m.id}
                    title={m.title}
                    subtitle={m.meta}
                    trailing={
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${m.title}`}
                        onClick={() => setMemories((prev) => prev.filter((item) => item.id !== m.id))}
                      >
                        <Trash2 size={13} />
                      </Button>
                    }
                  />
                ))}
              </ListGroup>
            </ListSection>
          </div>
        )}
      </AppShell>
    </div>
  );
}

/* ── 4. Activity & Runtime Ports Prototype ── */
function ActivityPrototype() {
  const [scope, setScope] = React.useState<'activity' | 'ports'>('activity');

  const activityRows = [
    { id: 'a1', time: '09:44', app: 'Chromium', action: 'Verified Cloud & Abyss contrast', status: 'ready' as const },
    { id: 'a2', time: '09:43', app: 'VS Code', action: 'Saved packages/ui/src/index.ts', status: 'ready' as const },
    { id: 'a3', time: '09:41', app: 'Sign-In', action: 'Paused for human login', status: 'locked' as const },
  ];

  const portRows = [
    { id: 'p1', service: 'UI Docs Studio', port: '4181', host: '127.0.0.1', status: 'Connected' },
    { id: 'p2', service: 'Space Console', port: '4179', host: '127.0.0.1', status: 'Connected' },
    { id: 'p3', service: 'App Sandbox', port: '4173', host: 'container', status: 'Idle' },
  ];

  return (
    <div className="proto-stack">
      <div className="proto-bar">
        <div className="proto-bar__title">Activity &amp; Runtime</div>
        <SegmentedControl
          size="sm"
          aria-label="Runtime view"
          value={scope}
          onValueChange={(v) => setScope(v)}
          options={[
            { value: 'activity', label: 'Activity' },
            { value: 'ports', label: 'Dev Ports' },
          ]}
        />
      </div>

      {scope === 'activity' ? (
        <DataTable
          rows={activityRows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'time', header: 'Time', width: 84, mono: true, render: (r) => r.time },
            { key: 'app', header: 'App', width: 120, render: (r) => <span style={{ fontWeight: 560 }}>{r.app}</span> },
            { key: 'action', header: 'Action', render: (r) => r.action },
            {
              key: 'status',
              header: 'State',
              align: 'right',
              render: (r) => <StatusPill state={r.status} label={r.status === 'ready' ? 'Done' : 'Protected'} />,
            },
          ]}
        />
      ) : (
        <DataTable
          rows={portRows}
          rowKey={(r) => r.id}
          columns={[
            { key: 'service', header: 'Service', render: (r) => <span style={{ fontWeight: 560 }}>{r.service}</span> },
            { key: 'port', header: 'Port', mono: true, render: (r) => `:${r.port}` },
            { key: 'host', header: 'Origin', mono: true, render: (r) => r.host },
            {
              key: 'status',
              header: 'Status',
              align: 'right',
              render: (r) => <Badge tone={r.status === 'Connected' ? 'success' : 'neutral'} dot>{r.status}</Badge>,
            },
          ]}
        />
      )}
    </div>
  );
}

/* ── 5. Settings Prototype (AppShell + ListGroup + Slider + Select) ── */
function SettingsPrototype() {
  const [section, setSection] = React.useState<'general' | 'compute'>('general');
  const [autoRecord, setAutoRecord] = React.useState(true);
  const [privacyShield, setPrivacyShield] = React.useState(true);
  const [ram, setRam] = React.useState(8);
  const [agent, setAgent] = React.useState<'agy' | 'claude' | 'codex'>('agy');

  return (
    <div className="proto-stack">
      <div className="proto-bar">
        <div className="proto-bar__title">Settings</div>
      </div>

      <AppShell
        sidebarWidth={196}
        sidebar={
          <>
            <button
              type="button"
              className="st-drawer__item"
              data-active={section === 'general'}
              onClick={() => setSection('general')}
            >
              <Settings size={15} />
              <span>General</span>
            </button>
            <button
              type="button"
              className="st-drawer__item"
              data-active={section === 'compute'}
              onClick={() => setSection('compute')}
            >
              <Activity size={15} />
              <span>Compute</span>
            </button>
          </>
        }
        header={<span style={{ fontSize: 15, fontWeight: 560 }}>{section === 'general' ? 'General' : 'Compute'}</span>}
      >
        {section === 'general' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 520 }}>
            <ListSection label="Visual Trace">
              <ListGroup>
                <ListRow
                  title="Record agent runs"
                  subtitle="Save replayable step timelines locally"
                  trailing={<Switch checked={autoRecord} onCheckedChange={setAutoRecord} aria-label="Record agent runs" />}
                />
                <ListRow
                  title="Privacy shield"
                  subtitle="Omit frames during sign-in and payment screens"
                  trailing={<Switch checked={privacyShield} onCheckedChange={setPrivacyShield} aria-label="Privacy shield" />}
                />
              </ListGroup>
            </ListSection>

            <div style={{ maxWidth: 300 }}>
              <Select
                label="Default Agent"
                value={agent}
                onValueChange={(v) => setAgent(v)}
                options={[
                  { value: 'agy', label: 'Antigravity' },
                  { value: 'claude', label: 'Claude Code' },
                  { value: 'codex', label: 'Codex' },
                ]}
              />
            </div>
          </div>
        ) : (
          <div style={{ maxWidth: 420 }}>
            <Slider
              label="Memory Limit"
              value={ram}
              onValueChange={setRam}
              min={4}
              max={32}
              step={4}
              unit="GB"
              ticks={[4, 8, 16, 24, 32]}
            />
          </div>
        )}
      </AppShell>
    </div>
  );
}

export function SystemPrototypesView() {
  const [active, setActive] = React.useState<PrototypeId>('desktop');

  return (
    <div className="proto-root">
      <div className="st-filter-scroll">
        <SegmentedControl
          size="sm"
          aria-label="Select system prototype"
          value={active}
          onValueChange={(v) => setActive(v)}
          options={[
            { value: 'desktop', label: 'Desktop & Dock' },
            { value: 'visual-trace', label: 'Visual Trace' },
            { value: 'system-agent', label: 'System Agent' },
            { value: 'activity', label: 'Activity & Ports' },
            { value: 'settings', label: 'Settings' },
          ]}
        />
      </div>

      {active === 'desktop' && <DesktopShellPrototype />}
      {active === 'visual-trace' && <VisualTracePrototype />}
      {active === 'system-agent' && <SystemAgentPrototype />}
      {active === 'activity' && <ActivityPrototype />}
      {active === 'settings' && <SettingsPrototype />}
    </div>
  );
}
