import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_MCP_TOOL_NAMES,
  ActionTierSchema,
  ActivityHighlightKindSchema,
  ActivityHighlightSchema,
  ActivitySummaryI18nSchema,
  CODE_MODE_TOOL_NAMES,
  ChannelKindSchema,
  ControlStateSchema,
  DispositionSchema,
  ErrorCodeSchema,
  HubClientCommandSchema,
  HubServerEventSchema,
  MCP_TOOL_NAMES,
  TakeoverKindSchema,
  WindowDescriptorSchema,
  assertRefEpoch,
  formatNodeRef,
  parseNodeRef,
} from '../src/index.ts';

const VALID_WINDOW = {
  windowId: 'win-chromium-1',
  connId: 1,
  surfaceId: 2,
  pid: 4321,
  appId: 'chromium',
  title: 'Hi0 Browser',
  x: 40,
  y: 36,
  width: 1200,
  height: 720,
  gx: 40,
  gy: 36,
  gw: 1200,
  gh: 720,
  z: 10,
  focused: true,
  channels: ['cdp', 'atspi', 'compositor'] as const,
};

test('MCP_TOOL_NAMES, CODE_MODE_TOOL_NAMES, and ALL_MCP_TOOL_NAMES satisfy set and ordering invariants', () => {
  assert.equal(MCP_TOOL_NAMES.length, 12);
  assert.deepEqual([...MCP_TOOL_NAMES], [
    'app_list',
    'app_launch',
    'app_window',
    'ui_observe',
    'ui_act',
    'ui_pointer',
    'ui_type',
    'ui_screenshot',
    'ui_wait',
    'shell_exec',
    'workspace_files',
    'human_takeover',
  ]);

  assert.equal(CODE_MODE_TOOL_NAMES.length, 4);
  assert.deepEqual([...CODE_MODE_TOOL_NAMES], [
    'hi0_search',
    'hi0_execute',
    'hi0_screenshot',
    'human_takeover',
  ]);

  // Zero duplicates within each catalog
  assert.equal(new Set(MCP_TOOL_NAMES).size, MCP_TOOL_NAMES.length);
  assert.equal(new Set(CODE_MODE_TOOL_NAMES).size, CODE_MODE_TOOL_NAMES.length);
  assert.equal(new Set(ALL_MCP_TOOL_NAMES).size, ALL_MCP_TOOL_NAMES.length);

  // human_takeover is the sole shared escape-hatch primitive across V1 and Code Mode
  const overlap = CODE_MODE_TOOL_NAMES.filter((name) =>
    (MCP_TOOL_NAMES as readonly string[]).includes(name),
  );
  assert.deepEqual(overlap, ['human_takeover']);

  // ALL_MCP_TOOL_NAMES is the exact deduplicated union (12 + 4 - 1 = 15)
  const expectedUnion = new Set<string>([...MCP_TOOL_NAMES, ...CODE_MODE_TOOL_NAMES]);
  assert.equal(ALL_MCP_TOOL_NAMES.length, 15);
  assert.deepEqual(new Set<string>(ALL_MCP_TOOL_NAMES), expectedUnion);
});

test('enum and leaf schemas accept all canonical values and reject invalid values', () => {
  for (const state of ['AGENT_CONTROL', 'HUMAN_TAKEOVER', 'AWAITING_HUMAN', 'PAUSED']) {
    assert.equal(ControlStateSchema.parse(state), state);
  }
  for (const bad of ['', 'IDLE', 'agent_control', null, 1]) {
    assert.equal(ControlStateSchema.safeParse(bad).success, false);
  }

  for (const tier of ['T0', 'T1', 'T2', 'T2.5', 'T3']) {
    assert.equal(ActionTierSchema.parse(tier), tier);
  }
  for (const bad of ['', 'T1.5', 'T4', 't0']) {
    assert.equal(ActionTierSchema.safeParse(bad).success, false);
  }

  for (const code of [
    'HUMAN_IN_CONTROL',
    'STALE_EPOCH',
    'STALE_REF',
    'WINDOW_NOT_FOUND',
    'SEMANTIC_UNAVAILABLE',
    'ACTION_BLOCKED',
    'TIMEOUT',
    'INTERNAL_ERROR',
  ]) {
    assert.equal(ErrorCodeSchema.parse(code), code);
  }
  for (const bad of ['', 'NOT_FOUND', 'PERMISSION_DENIED', 'stale_epoch', 404]) {
    assert.equal(ErrorCodeSchema.safeParse(bad).success, false);
  }

  for (const kind of ['login', '2fa', 'captcha', 'review']) {
    assert.equal(TakeoverKindSchema.parse(kind), kind);
  }
  for (const bad of ['', 'payment', 'oauth', 'LOGIN', null]) {
    assert.equal(TakeoverKindSchema.safeParse(bad).success, false);
  }

  for (const ch of ['cdp', 'atspi', 'compositor']) {
    assert.equal(ChannelKindSchema.parse(ch), ch);
  }
  assert.equal(ChannelKindSchema.safeParse('xwayland').success, false);

  for (const hlKind of ['element', 'click', 'drag', 'stroke', 'move']) {
    assert.equal(ActivityHighlightKindSchema.parse(hlKind), hlKind);
  }
  assert.equal(ActivityHighlightKindSchema.safeParse('hover').success, false);

  assert.deepEqual(
    DispositionSchema.parse({ delivery: 'not_delivered', retry: 'safe' }),
    { delivery: 'not_delivered', retry: 'safe' },
  );
  assert.equal(
    DispositionSchema.safeParse({ delivery: 'queued', retry: 'safe' }).success,
    false,
  );
  assert.equal(
    DispositionSchema.safeParse({ delivery: 'confirmed', retry: 'never' }).success,
    false,
  );
});

test('WindowDescriptor, ActivityHighlight, and ActivitySummaryI18n validate edge cases', () => {
  // Nullable pid and negative offscreen x/y/z are valid
  const parsedWin = WindowDescriptorSchema.parse({
    ...VALID_WINDOW,
    pid: null,
    x: -120,
    y: -20,
    z: -1,
  });
  assert.equal(parsedWin.pid, null);
  assert.equal(parsedWin.x, -120);

  for (const [label, invalidWin] of [
    ['empty windowId', { ...VALID_WINDOW, windowId: '' }],
    ['zero pid', { ...VALID_WINDOW, pid: 0 }],
    ['negative pid', { ...VALID_WINDOW, pid: -9 }],
    ['negative connId', { ...VALID_WINDOW, connId: -1 }],
    ['negative width', { ...VALID_WINDOW, width: -1 }],
    ['negative gh', { ...VALID_WINDOW, gh: -0.1 }],
    ['non-integer z', { ...VALID_WINDOW, z: 1.5 }],
    ['invalid channel', { ...VALID_WINDOW, channels: ['x11'] }],
  ] as const) {
    assert.equal(
      WindowDescriptorSchema.safeParse(invalidWin).success,
      false,
      `Expected WindowDescriptorSchema to reject ${label}`,
    );
  }

  const hl = ActivityHighlightSchema.parse({
    x: 10,
    y: 20,
    width: 100,
    height: 32,
    space: 'viewport_logical',
    kind: 'drag',
    from: { x: 15, y: 25 },
    to: { x: 95, y: 45 },
    points: [{ x: 15, y: 25 }, { x: 50, y: 35 }, { x: 95, y: 45 }],
    durationMs: 240,
  });
  assert.equal(hl.kind, 'drag');
  assert.equal(
    ActivityHighlightSchema.safeParse({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      space: 'screen_physical',
    }).success,
    false,
  );
  assert.equal(
    ActivityHighlightSchema.safeParse({
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      space: 'viewport_logical',
      durationMs: -5,
    }).success,
    false,
  );

  assert.deepEqual(
    ActivitySummaryI18nSchema.parse({ key: 'trace.click', params: { app: 'Chromium', count: 2 } }),
    { key: 'trace.click', params: { app: 'Chromium', count: 2 } },
  );
  assert.equal(ActivitySummaryI18nSchema.safeParse({ key: '' }).success, false);
  assert.equal(
    ActivitySummaryI18nSchema.safeParse({ key: 'trace.click', params: { ok: true } }).success,
    false,
  );
});

test('HubServerEventSchema validates all 5 discriminated variants (positive table)', () => {
  const validEvents = [
    {
      label: 'session.state minimal (AGENT_CONTROL, null controller)',
      payload: {
        type: 'session.state',
        seq: 0,
        epoch: 0,
        state: 'AGENT_CONTROL',
        controllerClientId: null,
      },
    },
    {
      label: 'session.state full with locked takeover metadata',
      payload: {
        type: 'session.state',
        seq: 12,
        epoch: 4,
        state: 'AWAITING_HUMAN',
        controllerClientId: 'console-main',
        locked: true,
        takeover: {
          windowId: 'win-chromium-1',
          kind: '2fa',
          reason: 'Enter TOTP verification code',
        },
      },
    },
    {
      label: 'windows.sync canonical 1280x800@1 with windows',
      payload: {
        type: 'windows.sync',
        seq: 13,
        epoch: 4,
        viewport: { width: 1280, height: 800, scale: 1 },
        windows: [VALID_WINDOW],
      },
    },
    {
      label: 'action.intent with i18n summary and highlight',
      payload: {
        type: 'action.intent',
        seq: 14,
        epoch: 4,
        actionId: 'act_001',
        tier: 'T2.5',
        tool: 'hi0_execute',
        windowId: 'win-chromium-1',
        summary: 'Click Sign in',
        summaryI18n: { key: 'activity.click', params: { target: 'Sign in' } },
        highlight: {
          x: 420,
          y: 310,
          width: 96,
          height: 32,
          space: 'viewport_logical',
          kind: 'click',
        },
      },
    },
    {
      label: 'action.result failure with errorCode and workspaceDiff',
      payload: {
        type: 'action.result',
        seq: 15,
        epoch: 4,
        actionId: 'act_001',
        ok: false,
        elapsedMs: 42.5,
        disposition: { delivery: 'not_delivered', retry: 'reobserve_first' },
        errorCode: 'STALE_REF',
        workspaceDiff: ['out/report.md'],
      },
    },
    {
      label: 'takeover.requested canonical payload',
      payload: {
        type: 'takeover.requested',
        seq: 16,
        epoch: 5,
        windowId: 'win-chromium-1',
        kind: 'captcha',
        reason: 'Challenge requires human completion',
      },
    },
  ] as const;

  for (const { label, payload } of validEvents) {
    const parsed = HubServerEventSchema.safeParse(payload);
    assert.equal(parsed.success, true, `Expected valid event for: ${label}`);
    if (parsed.success) {
      assert.equal(parsed.data.type, payload.type);
    }
  }
});

test('HubServerEventSchema rejects malformed events (negative table)', () => {
  const invalidEvents: ReadonlyArray<{ label: string; payload: unknown }> = [
    {
      label: 'unknown event type',
      payload: { type: 'session.terminated', seq: 1, epoch: 1 },
    },
    {
      label: 'negative seq',
      payload: {
        type: 'session.state',
        seq: -1,
        epoch: 0,
        state: 'AGENT_CONTROL',
        controllerClientId: null,
      },
    },
    {
      label: 'fractional seq',
      payload: {
        type: 'session.state',
        seq: 1.25,
        epoch: 0,
        state: 'AGENT_CONTROL',
        controllerClientId: null,
      },
    },
    {
      label: 'negative epoch',
      payload: {
        type: 'session.state',
        seq: 1,
        epoch: -2,
        state: 'AGENT_CONTROL',
        controllerClientId: null,
      },
    },
    {
      label: 'fractional epoch',
      payload: {
        type: 'windows.sync',
        seq: 1,
        epoch: 0.5,
        viewport: { width: 1280, height: 800, scale: 1 },
        windows: [],
      },
    },
    {
      label: 'invalid viewport width != 1280',
      payload: {
        type: 'windows.sync',
        seq: 1,
        epoch: 0,
        viewport: { width: 1920, height: 800, scale: 1 },
        windows: [],
      },
    },
    {
      label: 'invalid viewport height != 800',
      payload: {
        type: 'windows.sync',
        seq: 1,
        epoch: 0,
        viewport: { width: 1280, height: 1080, scale: 1 },
        windows: [],
      },
    },
    {
      label: 'invalid viewport scale != 1',
      payload: {
        type: 'windows.sync',
        seq: 1,
        epoch: 0,
        viewport: { width: 1280, height: 800, scale: 2 },
        windows: [],
      },
    },
    {
      label: 'invalid ErrorCodeSchema in action.result',
      payload: {
        type: 'action.result',
        seq: 2,
        epoch: 1,
        actionId: 'act_2',
        ok: false,
        elapsedMs: 10,
        disposition: { delivery: 'not_delivered', retry: 'safe' },
        errorCode: 'UNKNOWN_FAILURE',
      },
    },
    {
      label: 'negative elapsedMs in action.result',
      payload: {
        type: 'action.result',
        seq: 2,
        epoch: 1,
        actionId: 'act_2',
        ok: true,
        elapsedMs: -1,
        disposition: { delivery: 'confirmed', retry: 'safe' },
      },
    },
    {
      label: 'invalid TakeoverKindSchema in takeover.requested',
      payload: {
        type: 'takeover.requested',
        seq: 3,
        epoch: 1,
        windowId: 'win-1',
        kind: 'billing',
        reason: 'Need card',
      },
    },
    {
      label: 'empty windowId in takeover.requested',
      payload: {
        type: 'takeover.requested',
        seq: 3,
        epoch: 1,
        windowId: '',
        kind: 'login',
        reason: 'Sign in',
      },
    },
    {
      label: 'empty actionId in action.intent',
      payload: {
        type: 'action.intent',
        seq: 4,
        epoch: 1,
        actionId: '',
        tier: 'T1',
        tool: 'ui_act',
        summary: 'Click',
      },
    },
  ];

  for (const { label, payload } of invalidEvents) {
    assert.equal(
      HubServerEventSchema.safeParse(payload).success,
      false,
      `Expected HubServerEventSchema to reject: ${label}`,
    );
  }
});

test('HubClientCommandSchema validates all 6 discriminated variants and rejects malformed commands', () => {
  const validCommands = [
    { type: 'control.takeover', clientId: 'console-1' },
    { type: 'control.takeover', clientId: 'console-1', locked: true },
    { type: 'control.handback', clientId: 'console-1' },
    { type: 'control.handback', clientId: 'console-1', clearClipboard: true },
    { type: 'control.pause', clientId: 'console-1' },
    { type: 'control.resume', clientId: 'console-1' },
    {
      type: 'window.geometry_update',
      clientId: 'console-1',
      windowId: 'win-1',
      x: 120.5,
      y: -16,
      z: 3,
    },
    { type: 'session.reset', clientId: 'console-1' },
  ] as const;

  const seenTypes = new Set<string>();
  for (const cmd of validCommands) {
    const parsed = HubClientCommandSchema.parse(cmd);
    assert.equal(parsed.type, cmd.type);
    seenTypes.add(parsed.type);
  }
  assert.equal(seenTypes.size, 6, 'All 6 HubClientCommandSchema variants must be covered');

  const invalidCommands: ReadonlyArray<{ label: string; payload: unknown }> = [
    { label: 'unknown command type', payload: { type: 'control.force_unlock', clientId: 'c1' } },
    { label: 'empty clientId on takeover', payload: { type: 'control.takeover', clientId: '' } },
    { label: 'non-boolean locked', payload: { type: 'control.takeover', clientId: 'c1', locked: 'yes' } },
    { label: 'empty clientId on handback', payload: { type: 'control.handback', clientId: '' } },
    { label: 'empty clientId on pause', payload: { type: 'control.pause', clientId: '' } },
    { label: 'empty clientId on resume', payload: { type: 'control.resume', clientId: '' } },
    { label: 'empty clientId on session.reset', payload: { type: 'session.reset', clientId: '' } },
    {
      label: 'empty windowId on window.geometry_update',
      payload: { type: 'window.geometry_update', clientId: 'c1', windowId: '', x: 0, y: 0, z: 1 },
    },
    {
      label: 'non-integer z on window.geometry_update',
      payload: { type: 'window.geometry_update', clientId: 'c1', windowId: 'w1', x: 0, y: 0, z: 2.5 },
    },
  ];

  for (const { label, payload } of invalidCommands) {
    assert.equal(
      HubClientCommandSchema.safeParse(payload).success,
      false,
      `Expected HubClientCommandSchema to reject: ${label}`,
    );
  }
});

test('node ref formatting, parsing, and assertRefEpoch handle valid, malformed, and stale refs', () => {
  for (const [epoch, snapId, nodeId, expected] of [
    [0, 's0', 'n1', '@e0:s0:n1'],
    [3, 'snap_01', 'e42', '@e3:snap_01:e42'],
    [128, 'cdp-win.7', 'btn-submit_2', '@e128:cdp-win.7:btn-submit_2'],
  ] as const) {
    const formatted = formatNodeRef(epoch, snapId, nodeId);
    assert.equal(formatted, expected);
    assert.deepEqual(parseNodeRef(formatted), { epoch, snapId, nodeId });
    assert.deepEqual(assertRefEpoch(formatted, epoch), { epoch, snapId, nodeId });
  }

  for (const malformed of [
    '@bad',
    '',
    'e3:snap_01:e42',
    '@snapshot:e42',
    '@e-1:snap_01:e42',
    '@eabc:snap_01:e42',
    '@e9999999999999999999999:snap_01:e42',
    '@e3::e42',
    '@e3:snap_01:',
    '@e3:snap_01:e42:extra',
    '@e3:snap 01:e42',
    '@e3:snap_01:e 42',
    ' @e3:snap_01:e42',
  ]) {
    assert.equal(parseNodeRef(malformed), null, `Expected parseNodeRef("${malformed}") to be null`);
    assert.throws(
      () => assertRefEpoch(malformed, 3),
      /Invalid node ref format/,
      `Expected assertRefEpoch("${malformed}") to throw malformed ref error`,
    );
  }

  const ref = formatNodeRef(3, 'snap_01', 'e42');
  assert.throws(
    () => assertRefEpoch(ref, 4),
    /Stale node ref epoch 3; current epoch is 4/,
  );
  assert.throws(
    () => assertRefEpoch(ref, 0),
    /Stale node ref epoch 3; current epoch is 0/,
  );
});

test('package self-reference resolves live TypeScript source under hi0-source export condition', async () => {
  const pkg = await import('@hi0/protocol');
  assert.equal(pkg.assertRefEpoch, assertRefEpoch);
  assert.deepEqual(pkg.CODE_MODE_TOOL_NAMES, CODE_MODE_TOOL_NAMES);
});
