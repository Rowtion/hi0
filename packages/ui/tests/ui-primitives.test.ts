import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
  agentTools,
  createAccordionController,
  createAgent,
  createCheckboxController,
  createDialogController,
  createMenuController,
  createPopoverController,
  createRadioGroupController,
  createSegmentedControlController,
  createSelectController,
  createSliderController,
  createSwitchController,
  createTabsController,
  createToaster,
  createTooltipController,
  registerTools,
} from '../src/index';

test('Button renders Cloud & Abyss classes and loading state', () => {
  const html = renderToStaticMarkup(
    React.createElement(Button, { variant: 'primary', size: 'lg', pill: true, loading: true }, 'Deploy'),
  );
  assert.match(html, /class="hui-btn hui-btn--primary hui-btn--lg hui-btn--pill"/);
  assert.match(html, /hui-btn__spinner/);
  assert.match(html, /Deploy/);
});

test('Input, PasswordField, and Textarea render Field labels, descriptions, and errors', () => {
  const inputHtml = renderToStaticMarkup(
    React.createElement(Input, {
      label: 'Workspace Name',
      placeholder: 'hi0-computer',
      error: 'Name is required',
      required: true,
    }),
  );
  assert.match(inputHtml, /Workspace Name/);
  assert.match(inputHtml, /Name is required/);
  assert.match(inputHtml, /hui-input-box--invalid/);

  const pwHtml = renderToStaticMarkup(
    React.createElement(PasswordField, {
      label: 'Gateway Token',
      defaultValue: 'secret',
    }),
  );
  assert.match(pwHtml, /Gateway Token/);
  assert.match(pwHtml, /hui-pw-toggle/);

  const taHtml = renderToStaticMarkup(
    React.createElement(Textarea, {
      label: 'System Prompt',
      placeholder: 'Describe agent rules…',
    }),
  );
  assert.match(taHtml, /<textarea/);
  assert.match(taHtml, /System Prompt/);
});

test('SearchField renders searchbox role, placeholder, and shortcut hint', () => {
  const html = renderToStaticMarkup(
    React.createElement(SearchField, {
      'aria-label': 'Search apps',
      placeholder: 'Search apps',
      shortcutHint: '⌘K',
      pill: true,
    }),
  );
  assert.match(html, /type="search"/);
  assert.match(html, /placeholder="Search apps"/);
  assert.match(html, /⌘K/);
});

test('Checkbox, RadioGroup, Switch, Slider, and Select render accessible controls', () => {
  const cbHtml = renderToStaticMarkup(
    React.createElement(Checkbox, { defaultChecked: true, label: 'Auto-approve safe reads' }),
  );
  assert.match(cbHtml, /role="checkbox"/);
  assert.match(cbHtml, /Auto-approve safe reads/);

  const radioHtml = renderToStaticMarkup(
    React.createElement(RadioGroup, {
      'aria-label': 'Isolation mode',
      defaultValue: 'sandbox',
      options: [
        { value: 'sandbox', label: 'Sandbox' },
        { value: 'host', label: 'Host' },
      ],
    }),
  );
  assert.match(radioHtml, /role="radiogroup"/);
  assert.match(radioHtml, /Sandbox/);

  const swHtml = renderToStaticMarkup(
    React.createElement(Switch, { defaultChecked: true, 'aria-label': 'Auto-start' }),
  );
  assert.match(swHtml, /role="switch"/);
  assert.match(swHtml, /aria-checked="true"/);

  const sliderHtml = renderToStaticMarkup(
    React.createElement(Slider, { label: 'Memory', defaultValue: 8, min: 4, max: 16, unit: 'GB' }),
  );
  assert.match(sliderHtml, /Memory/);
  assert.match(sliderHtml, /8 GB/);

  const selectHtml = renderToStaticMarkup(
    React.createElement(Select, {
      label: 'Model',
      defaultValue: 'claude',
      options: [
        { value: 'claude', label: 'Claude Code' },
        { value: 'codex', label: 'Codex' },
      ],
    }),
  );
  assert.match(selectHtml, /Model/);
  assert.match(selectHtml, /hui-select__trigger/);
});

test('Tabs, SegmentedControl, and Accordion render structured navigation markup', () => {
  const tabsHtml = renderToStaticMarkup(
    React.createElement(Tabs, {
      defaultValue: 'overview',
      items: [
        { value: 'overview', label: 'Overview', content: 'Overview body' },
        { value: 'logs', label: 'Logs', content: 'Logs body' },
      ],
    }),
  );
  assert.match(tabsHtml, /role="tablist"/);
  assert.match(tabsHtml, /Overview body/);

  const segHtml = renderToStaticMarkup(
    React.createElement(SegmentedControl, {
      'aria-label': 'Theme',
      defaultValue: 'cloud',
      options: [
        { value: 'cloud', label: 'Cloud' },
        { value: 'abyss', label: 'Abyss' },
      ],
    }),
  );
  assert.match(segHtml, /role="radiogroup"/);
  assert.match(segHtml, /hui-seg__indicator/);

  const accHtml = renderToStaticMarkup(
    React.createElement(Accordion, {
      defaultValue: ['a'],
      items: [
        { value: 'a', title: 'Sandbox Policy', content: 'Isolated rootfs' },
        { value: 'b', title: 'Display Stream', content: '120 FPS Wayland' },
      ],
    }),
  );
  assert.match(accHtml, /Sandbox Policy/);
  assert.match(accHtml, /Isolated rootfs/);
});

test('Dialog, Popover, Menu, and Tooltip render triggers cleanly in SSR', () => {
  const dlgHtml = renderToStaticMarkup(
    React.createElement(Dialog, {
      trigger: React.createElement(Button, null, 'Open Dialog'),
      title: 'Reset Container',
      description: 'Clears ephemeral workspace state.',
    }),
  );
  assert.match(dlgHtml, /Open Dialog/);

  const popHtml = renderToStaticMarkup(
    React.createElement(Popover, {
      trigger: React.createElement(Button, null, 'Details'),
      title: 'Runtime',
      children: 'Healthy',
    }),
  );
  assert.match(popHtml, /Details/);

  const menuHtml = renderToStaticMarkup(
    React.createElement(Menu, {
      trigger: React.createElement(Button, null, 'Actions'),
      items: [{ value: 'restart', label: 'Restart', shortcut: '⌘R' }],
    }),
  );
  assert.match(menuHtml, /Actions/);

  const tipHtml = renderToStaticMarkup(
    React.createElement(Tooltip, {
      content: 'Sync now',
      shortcut: '⌘S',
      children: React.createElement(Button, null, 'Sync'),
    }),
  );
  assert.match(tipHtml, /Sync/);
});

test('Progress, Badge, Alert, and Kbd render semantic feedback components', () => {
  const progHtml = renderToStaticMarkup(React.createElement(Progress, { label: 'Container Image', value: 68 }));
  assert.match(progHtml, /role="progressbar"/);
  assert.match(progHtml, /Container Image/);

  const badgeHtml = renderToStaticMarkup(React.createElement(Badge, { tone: 'success', dot: true }, 'Connected'));
  assert.match(badgeHtml, /hui-badge--success/);
  assert.match(badgeHtml, /Connected/);

  const alertHtml = renderToStaticMarkup(
    React.createElement(Alert, { tone: 'warning', title: 'Display idle' }, 'Reconnect wland stream.'),
  );
  assert.match(alertHtml, /role="status"/);
  assert.match(alertHtml, /Display idle/);

  const kbdHtml = renderToStaticMarkup(React.createElement(Kbd, { keys: ['⌘', 'K'] }));
  assert.match(kbdHtml, /<kbd/);
  assert.match(kbdHtml, /⌘/);
});

test('OS Patterns (Surface, ListGroup, StatusPill, BrandOrb, EmptyState, WindowFrame) render correctly', () => {
  const surfaceHtml = renderToStaticMarkup(
    React.createElement(Surface, { elevation: 'float', padding: 'md' }, 'Float card'),
  );
  assert.match(surfaceHtml, /hui-surface--float/);

  const listHtml = renderToStaticMarkup(
    React.createElement(
      ListSection,
      { label: 'Runtime' },
      React.createElement(
        ListGroup,
        null,
        React.createElement(ListRow, { title: 'Static row' }),
        React.createElement(ListRow, { title: 'Interactive row', onClick: () => undefined }),
      ),
    ),
  );
  assert.match(listHtml, /Runtime/);
  assert.match(listHtml, /<button[^>]*class="hui-list-row hui-list-row--interactive"/);

  const pillHtml = renderToStaticMarkup(React.createElement(StatusPill, { state: 'working', label: 'Running' }));
  assert.match(pillHtml, /hui-status-pill--working/);
  assert.match(pillHtml, /Running/);

  const orbHtml = renderToStaticMarkup(
    React.createElement(BrandOrb, { label: 'Claude Code', icon: 'C', status: 'online', interactive: true }),
  );
  assert.match(orbHtml, /hui-orb--interactive/);
  assert.match(orbHtml, /hui-orb__dot--online/);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(EmptyState, { title: 'No apps installed', description: 'Install from Store.' }),
  );
  assert.match(emptyHtml, /No apps installed/);

  const winHtml = renderToStaticMarkup(
    React.createElement(WindowFrame, { title: 'Files', children: 'Workspace tree' }),
  );
  assert.match(winHtml, /hui-window__bar/);
  assert.match(winHtml, /Files/);
});

test('Signature Unique components (ActionButton, DynamicIsland, AiComposer, AdaptiveToolbar, CommandPalette) render cleanly', () => {
  const actHtml = renderToStaticMarkup(
    React.createElement(ActionButton, { idleLabel: 'Save', onAction: () => undefined }),
  );
  assert.match(actHtml, /hui-action-btn/);
  assert.match(actHtml, /Save/);

  const islandHtml = renderToStaticMarkup(
    React.createElement(DynamicIsland, { state: 'working', agentName: 'Antigravity', activeApp: 'Files' }),
  );
  assert.match(islandHtml, /hui-island--working/);
  assert.match(islandHtml, /Antigravity/);
  assert.doesNotMatch(islandHtml, />Controls</);

  const blockedIslandHtml = renderToStaticMarkup(
    React.createElement(DynamicIsland, {
      state: 'blocked',
      agentName: 'Antigravity',
      blockedActionText: 'Requested click on Save',
      onUnlock: () => undefined,
      onDismissBlocked: () => undefined,
    }),
  );
  assert.match(blockedIslandHtml, /hui-island--blocked/);
  assert.match(blockedIslandHtml, /Requested click on Save/);
  assert.match(blockedIslandHtml, /Unlock/);

  const compHtml = renderToStaticMarkup(
    React.createElement(AiComposer, { defaultValue: 'Inspect layout' }),
  );
  assert.match(compHtml, /hui-composer/);
  assert.match(compHtml, /Inspect layout/);

  const barHtml = renderToStaticMarkup(
    React.createElement(AdaptiveToolbar, {
      actions: [
        { id: 'a', label: 'Format', onSelect: () => undefined },
        { id: 'b', label: 'Lint', onSelect: () => undefined },
      ],
    }),
  );
  assert.match(barHtml, /role="toolbar"/);
  assert.match(barHtml, /Format/);

  const cmdHtml = renderToStaticMarkup(
    React.createElement(CommandPalette, {
      open: false,
      onOpenChange: () => undefined,
      items: [{ id: '1', label: 'Button', group: 'Inputs', onSelect: () => undefined }],
    }),
  );
  assert.equal(typeof cmdHtml, 'string');
});

test('AppShell, Skeleton, DataTable, and Dock render system layout primitives cleanly', () => {
  const shellHtml = renderToStaticMarkup(
    React.createElement(AppShell, { sidebar: 'Nav', header: 'Title', children: 'Body' }),
  );
  assert.match(shellHtml, /hui-shell__sidebar/);
  assert.match(shellHtml, /Body/);

  const skelHtml = renderToStaticMarkup(React.createElement(Skeleton, { variant: 'line', width: 120 }));
  assert.match(skelHtml, /hui-skeleton--line/);

  const tblHtml = renderToStaticMarkup(
    React.createElement(DataTable<{ id: string; port: number }>, {
      rows: [{ id: '1', port: 4173 }],
      rowKey: (r) => r.id,
      columns: [{ key: 'port', header: 'Port', mono: true, render: (r) => String(r.port) }],
    }),
  );
  assert.match(tblHtml, /4173/);

  const dockHtml = renderToStaticMarkup(
    React.createElement(Dock, {
      items: [{ id: 'files', label: 'Files', icon: 'F', active: true }],
    }),
  );
  assert.match(dockHtml, /hui-dock__dot--on/);
});

test('All UI SDK controllers and Agent Bridge helpers are exported', () => {
  assert.ok(agentTools && typeof agentTools === 'object');
  for (const fn of [
    createAgent,
    registerTools,
    createCheckboxController,
    createRadioGroupController,
    createSwitchController,
    createSliderController,
    createSelectController,
    createTabsController,
    createSegmentedControlController,
    createAccordionController,
    createDialogController,
    createPopoverController,
    createMenuController,
    createTooltipController,
    createToaster,
  ]) {
    assert.equal(typeof fn, 'function');
  }
});

test('Cloud & Abyss @hi0/ui CSS enforces system-dark @media fallback, zero idle standby breathing, and desktop control scale', async () => {
  const { readFileSync } = await import('node:fs');
  const { dirname, resolve } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = dirname(fileURLToPath(import.meta.url));
  const baseCss = readFileSync(resolve(here, '../src/styles/base.css'), 'utf8');
  const extendedCss = readFileSync(resolve(here, '../src/styles/extended.css'), 'utf8');
  const signatureCss = readFileSync(resolve(here, '../src/styles/signature.css'), 'utf8');

  assert.match(baseCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.match(extendedCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.match(signatureCss, /@media\s*\(prefers-color-scheme:\s*dark\)/);
  assert.doesNotMatch(baseCss, /#1a2b3c/i);
  assert.doesNotMatch(signatureCss, /animation:\s*hui-standby-breathe/);
  assert.doesNotMatch(signatureCss, /min-height:\s*50px/);
});
