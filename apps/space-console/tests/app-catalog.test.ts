import assert from 'node:assert/strict';
import test from 'node:test';
import type { WindowEntry } from 'wland/client';
import {
  computeDockApps,
  filterLauncherApps,
  findMatchingWindows,
  formatAppTitle,
  isDesktopGuiApp,
  isValidDebianPackageName,
  isValidWebAppUrl,
  resolveUnifiedAppCategory,
  resolveWindowAppBadge,
  type GuestAppInfo,
} from '../src/app-catalog';

function makeWindow(overrides: Partial<WindowEntry>): WindowEntry {
  return {
    key: 'w-1',
    conn: 1,
    surface: 1,
    appId: 'chromium',
    title: 'Chromium',
    pid: 100,
    x: 0,
    y: 0,
    width: 800,
    height: 600,
    focused: false,
    minimized: false,
    maximized: false,
    fullscreen: false,
    visible: true,
    raise() {},
    restore() {},
    minimize() {},
    close() {},
    setMaximized() {},
    setFullscreen() {},
    setVisible() {},
    ...overrides,
  } as unknown as WindowEntry;
}

const SAMPLE_APPS: GuestAppInfo[] = [
  {
    id: 'chromium',
    title: 'Chromium',
    kind: 'builtin',
    installed: true,
    preinstalled: true,
    running: false,
    pid: null,
    pinnedInDock: true,
  },
  {
    id: 'nautilus',
    title: 'Files',
    kind: 'builtin',
    installed: true,
    preinstalled: true,
    running: false,
    pid: null,
    pinnedInDock: true,
  },
  {
    id: 'foot',
    title: 'Terminal',
    kind: 'builtin',
    installed: true,
    preinstalled: true,
    running: false,
    pid: null,
    pinnedInDock: true,
  },
  {
    id: 'gnome-text-editor',
    title: 'Text Editor',
    kind: 'builtin',
    installed: true,
    preinstalled: true,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'celluloid',
    title: 'Videos',
    kind: 'builtin',
    installed: true,
    preinstalled: true,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'gimp',
    title: 'GIMP',
    kind: 'catalog',
    category: 'graphics',
    installed: false,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'git',
    title: 'Git',
    kind: 'cli',
    category: 'dev',
    installed: true,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'ffmpeg',
    title: 'FFmpeg',
    kind: 'cli',
    category: 'media',
    installed: true,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'footclient',
    title: 'Foot Client',
    kind: 'desktop',
    installed: true,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'webapp-github',
    title: 'GitHub',
    kind: 'webapp',
    url: 'https://github.com',
    installed: true,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
  {
    id: 'webapp-notion',
    title: 'Notion',
    kind: 'webapp',
    url: 'https://www.notion.so',
    installed: true,
    preinstalled: false,
    running: true,
    pid: 4242,
    pinnedInDock: false,
  },
  {
    id: 'webapp-linear',
    title: 'Linear',
    kind: 'webapp',
    url: 'https://linear.app',
    installed: true,
    preinstalled: false,
    running: false,
    pid: null,
    pinnedInDock: false,
  },
];

test('isDesktopGuiApp excludes CLI tools and footclient helper entries', () => {
  assert.equal(isDesktopGuiApp({ id: 'ffmpeg', kind: 'cli' }), false);
  assert.equal(isDesktopGuiApp({ id: 'git', kind: 'cli' }), false);
  assert.equal(isDesktopGuiApp({ id: 'footclient', kind: 'desktop' }), false);
  assert.equal(isDesktopGuiApp({ id: 'nautilus', kind: 'builtin' }), true);
  assert.equal(isDesktopGuiApp({ id: 'webapp-github', kind: 'webapp' }), true);
});

test('computeDockApps includes pinned builtins plus running GUI apps only and never leaks CLI tools', () => {
  const gimpWin = makeWindow({ key: 'w-gimp', appId: 'gimp-2.10', title: 'GNU Image Manipulation Program' });
  const githubWin = makeWindow({
    key: 'w-gh',
    appId: 'chrome-github.com__-Default',
    title: 'GitHub · Change is constant',
  });
  const dock = computeDockApps(SAMPLE_APPS, [gimpWin, githubWin]);

  assert.deepEqual(
    dock.map((item) => item.id),
    ['chromium', 'nautilus', 'foot', 'gimp', 'webapp-github', 'webapp-notion'],
  );
  assert.equal(dock.some((item) => item.id === 'git' || item.id === 'ffmpeg'), false);
});

test('filterLauncherApps excludes CLI tools and footclient across all tabs and search', () => {
  const all = filterLauncherApps(SAMPLE_APPS, 'all', '');
  assert.equal(all.some((a) => a.kind === 'cli'), false);
  assert.equal(all.some((a) => a.id === 'footclient'), false);

  const installed = filterLauncherApps(SAMPLE_APPS, 'installed', '');
  assert.equal(installed.some((a) => a.id === 'gimp'), false);
  assert.equal(installed.some((a) => a.id === 'ffmpeg'), false);
  assert.equal(installed.some((a) => a.id === 'git'), false);
  assert.equal(installed.some((a) => a.id === 'webapp-notion'), true);

  const catalog = filterLauncherApps(SAMPLE_APPS, 'catalog', '');
  assert.deepEqual(
    catalog.map((a) => a.id),
    ['gimp'],
  );

  const webapps = filterLauncherApps(SAMPLE_APPS, 'webapp', '');
  assert.deepEqual(
    webapps.map((a) => a.id),
    ['webapp-notion', 'webapp-github', 'webapp-linear'],
  );

  const searchUrl = filterLauncherApps(SAMPLE_APPS, 'all', 'linear.app');
  assert.deepEqual(
    searchUrl.map((a) => a.id),
    ['webapp-linear'],
  );

  assert.deepEqual(filterLauncherApps(SAMPLE_APPS, 'all', 'ffmpeg'), []);
});

test('findMatchingWindows prevents git/GitHub and Celluloid/GitHub cross-matching while matching GNOME appIds', () => {
  const chromiumWin = makeWindow({ key: 'w-chr', appId: 'chromium', title: 'Example Domain - Chromium' });
  const chromiumGithubTab = makeWindow({
    key: 'w-chr-gh',
    appId: 'chrome-127.0.0.1__browser_t_t1-Default',
    title: 'GitHub · Change is constant',
  });
  const githubWin = makeWindow({
    key: 'w-gh',
    appId: 'chrome-github.com__-Default',
    title: 'GitHub · Change is constant. GitHub keeps you ahead.',
  });
  const notionPwaWin = makeWindow({
    key: 'w-n',
    appId: 'chrome-www.notion.so__-Default',
    title: 'Workspace - Notion',
  });
  const linearPwaWin = makeWindow({
    key: 'w-l',
    appId: 'chrome-linear.app__-Default',
    title: 'linear.app',
  });
  const chromiumNotionTab = makeWindow({
    key: 'w-chr-n',
    appId: 'chromium',
    title: 'Workspace - Notion',
  });
  const footWin = makeWindow({ key: 'w-f', appId: 'foot', title: 'guiuser@hi0: ~/github-bot' });
  const nautilusWin = makeWindow({ key: 'w-files', appId: 'org.gnome.Nautilus', title: 'workspace' });
  const editorWin = makeWindow({ key: 'w-ed', appId: 'org.gnome.TextEditor', title: 'notes.md' });
  const celluloidWin = makeWindow({
    key: 'w-vid',
    appId: 'io.github.celluloid_player.Celluloid',
    title: 'demo.mp4',
  });

  const allWins = [
    chromiumWin,
    chromiumGithubTab,
    githubWin,
    notionPwaWin,
    linearPwaWin,
    chromiumNotionTab,
    footWin,
    nautilusWin,
    editorWin,
    celluloidWin,
  ];

  // CLI git never matches anything (especially not GitHub!)
  assert.deepEqual(findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'git')!), []);

  // GitHub Web App matches only the GitHub PWA window, never regular Chromium tabs, Terminal, or Celluloid
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'webapp-github')!).map((w) => w.key),
    ['w-gh'],
  );

  // Chromium matches normal Chromium browser windows & hosted browser tabs, not standalone PWA windows
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'chromium')!).map((w) => w.key),
    ['w-chr', 'w-chr-gh', 'w-chr-n'],
  );

  // GNOME 48 reverse-DNS appIds match even when titles don't mention the app name
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'nautilus')!).map((w) => w.key),
    ['w-files'],
  );
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'gnome-text-editor')!).map((w) => w.key),
    ['w-ed'],
  );
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'celluloid')!).map((w) => w.key),
    ['w-vid'],
  );

  // Notion & Linear match only their dedicated chromeless PWA windows, never plain Chromium tabs
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'webapp-notion')!).map((w) => w.key),
    ['w-n'],
  );
  assert.deepEqual(
    findMatchingWindows(allWins, SAMPLE_APPS.find((a) => a.id === 'webapp-linear')!).map((w) => w.key),
    ['w-l'],
  );
});

test('formatAppTitle and validators handle edge cases cleanly', () => {
  assert.equal(formatAppTitle({ id: 'webapp-excalidraw' }), 'excalidraw');
  assert.equal(formatAppTitle({ id: 'chromium' }), 'Chromium');
  assert.equal(formatAppTitle({ id: 'nautilus' }, 'zh-Hans'), '文件管理器');
  assert.equal(formatAppTitle({ id: 'foot' }, 'zh-Hans'), '终端');
  assert.equal(formatAppTitle({ id: 'eog' }, 'zh-Hans'), '预览');
  assert.equal(formatAppTitle({ id: 'guide' }, 'zh-Hans'), '提示');
  assert.equal(formatAppTitle({ id: 'custom', title: 'My App' }), 'My App');

  assert.equal(isValidWebAppUrl('https://notion.so'), true);
  assert.equal(isValidWebAppUrl('http://localhost:3000'), true);
  assert.equal(isValidWebAppUrl('javascript:alert(1)'), false);
  assert.equal(isValidWebAppUrl('not a url'), false);

  assert.equal(isValidDebianPackageName('htop'), true);
  assert.equal(isValidDebianPackageName('libgtk-3-0'), true);
  assert.equal(isValidDebianPackageName('g++'), true);
  assert.equal(isValidDebianPackageName('bad pkg; rm -rf /'), false);
  assert.equal(isValidDebianPackageName('-invalid'), false);
});

test('resolveWindowAppBadge pins static App icon & label regardless of dynamic window title', () => {
  const filesHome = resolveWindowAppBadge('org.gnome.Nautilus', SAMPLE_APPS, 'Home');
  const filesWorkspace = resolveWindowAppBadge('org.gnome.Nautilus', SAMPLE_APPS, 'workspace');
  assert.deepEqual(filesHome, { id: 'nautilus', label: 'Files', iconUrl: '/api/apps/nautilus/icon' });
  assert.deepEqual(filesWorkspace, filesHome);

  const chromeLong = resolveWindowAppBadge(
    'chromium-browser',
    SAMPLE_APPS,
    'Very Long Webpage Title - GitHub - Chromium',
  );
  assert.deepEqual(chromeLong, {
    id: 'chromium',
    label: 'Chromium',
    iconUrl: '/api/apps/chromium/icon',
  });

  const term = resolveWindowAppBadge('foot', SAMPLE_APPS, 'guiuser@hi0:/workspace/downloads');
  assert.deepEqual(term, { id: 'foot', label: 'Terminal', iconUrl: '/api/apps/foot/icon' });

  const webapp = resolveWindowAppBadge('chrome-github.com__-Default', SAMPLE_APPS, 'Issues · hi0');
  assert.deepEqual(webapp, {
    id: 'webapp-github',
    label: 'GitHub',
    iconUrl: '/api/apps/webapp-github/icon',
    url: 'https://github.com',
  });
});

test('resolveUnifiedAppCategory unifies store, builtin, sideloaded .desktop, and uncategorized apps into 5+1 categories', () => {
  assert.equal(resolveUnifiedAppCategory({ id: 'webapp-figma', category: 'create' }), 'create');
  assert.equal(resolveUnifiedAppCategory({ id: 'gimp', category: 'graphics' }), 'create');
  assert.equal(resolveUnifiedAppCategory({ id: 'celluloid', category: 'media' }), 'create');
  assert.equal(resolveUnifiedAppCategory({ id: 'webapp-notion', category: 'productivity' }), 'work');
  assert.equal(resolveUnifiedAppCategory({ id: 'gnome-text-editor' }), 'work');
  assert.equal(resolveUnifiedAppCategory({ id: 'webapp-draw-guess', category: 'games' }), 'game');
  assert.equal(resolveUnifiedAppCategory({ id: 'foot', category: 'terminal' }), 'dev');
  assert.equal(resolveUnifiedAppCategory({ id: 'vscode', category: 'development' }), 'dev');
  assert.equal(resolveUnifiedAppCategory({ id: 'chromium' }), 'utility');
  assert.equal(resolveUnifiedAppCategory({ id: '__hi0_store__' }), 'utility');
  // Sideloaded or Agent-built app without known category gracefully falls back to "other"
  assert.equal(resolveUnifiedAppCategory({ id: 'my-custom-webapp' }), 'other');
  assert.equal(resolveUnifiedAppCategory({ id: 'agent-demo', category: 'desktop' }), 'other');
});

test('StoreAppSpecV2 wmAppIds precisely match VS Code, Obsidian, and btop windows without false merges', () => {
  const storeApps: GuestAppInfo[] = [
    ...SAMPLE_APPS,
    {
      id: 'vscode',
      title: 'VS Code',
      kind: 'deb-url',
      wmAppIds: ['com.microsoft.VSCode', 'code'],
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
    {
      id: 'obsidian',
      title: 'Obsidian',
      kind: 'tarball',
      wmAppIds: ['md.obsidian.Obsidian', 'obsidian'],
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
    {
      id: 'btop',
      title: 'btop 性能监控',
      kind: 'catalog',
      wmAppIds: ['hi0-btop'],
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
  ];
  const vscodeWin = makeWindow({ key: 'w-vs', appId: 'com.microsoft.VSCode', title: 'workspace - Visual Studio Code' });
  const obsidianWin = makeWindow({ key: 'w-ob', appId: 'md.obsidian.Obsidian', title: 'Obsidian' });
  const btopWin = makeWindow({ key: 'w-btop', appId: 'hi0-btop', title: 'btop' });
  const all = [vscodeWin, obsidianWin, btopWin];

  assert.deepEqual(findMatchingWindows(all, storeApps.find((a) => a.id === 'vscode')!).map((w) => w.key), ['w-vs']);
  assert.deepEqual(findMatchingWindows(all, storeApps.find((a) => a.id === 'obsidian')!).map((w) => w.key), ['w-ob']);
  assert.deepEqual(findMatchingWindows(all, storeApps.find((a) => a.id === 'btop')!).map((w) => w.key), ['w-btop']);
  assert.equal(resolveWindowAppBadge('com.microsoft.VSCode', storeApps).id, 'vscode');
  assert.equal(resolveWindowAppBadge('md.obsidian.Obsidian', storeApps).id, 'obsidian');
  assert.equal(resolveWindowAppBadge('hi0-btop', storeApps).id, 'btop');
});

test('WebApp chrome-www.* and local-service windows resolve to real WebApp badges instead of Chromium', () => {
  const appsWithWebApps: GuestAppInfo[] = [
    ...SAMPLE_APPS,
    {
      id: 'webapp-feishu',
      title: '飞书',
      kind: 'webapp',
      url: 'https://www.feishu.cn',
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
    {
      id: 'webapp-figma',
      title: 'Figma',
      kind: 'webapp',
      url: 'https://www.figma.com',
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
    {
      id: 'marimo',
      title: 'marimo',
      kind: 'catalog',
      wmAppIds: ['chrome-127.0.0.1__-Default', 'marimo'],
      installed: true,
      preinstalled: false,
      running: false,
      pid: null,
    },
    {
      id: 'webapp-draw-guess',
      title: '你画我猜',
      kind: 'webapp',
      url: 'http://127.0.0.1:48081/apps/draw-guess',
      wmAppIds: ['chrome-127.0.0.1__apps_draw-guess-Default'],
      installed: true,
      preinstalled: true,
      running: false,
      pid: null,
    },
  ];

  // Even without wmAppIds, chrome-www.* must resolve to the WebApp, NEVER Chromium
  const feishuBadge = resolveWindowAppBadge('chrome-www.feishu.cn__-Default', appsWithWebApps, 'www.feishu.cn_/');
  assert.equal(feishuBadge.id, 'webapp-feishu');
  assert.equal(feishuBadge.label, '飞书');

  const notionBadge = resolveWindowAppBadge('chrome-www.notion.so__-Default', appsWithWebApps, 'Notion');
  assert.equal(notionBadge.id, 'webapp-notion');
  assert.equal(notionBadge.label, 'Notion');

  const figmaBadge = resolveWindowAppBadge('chrome-www.figma.com__-Default', appsWithWebApps, 'Figma');
  assert.equal(figmaBadge.id, 'webapp-figma');
  assert.equal(figmaBadge.label, 'Figma');

  const marimoBadge = resolveWindowAppBadge('chrome-127.0.0.1__-Default', appsWithWebApps, 'marimo');
  assert.equal(marimoBadge.id, 'marimo');

  // Chromium's own browser tab stays Chromium
  const tabBadge = resolveWindowAppBadge('chrome-127.0.0.1__browser_t_t1-Default', appsWithWebApps, 'Example Domain');
  assert.equal(tabBadge.id, 'chromium');

  // findMatchingWindows also matches chrome-www.* WebApps
  const feishuWin = makeWindow({ key: 'w-fs', appId: 'chrome-www.feishu.cn__-Default', title: '飞书' });
  assert.deepEqual(
    findMatchingWindows([feishuWin], appsWithWebApps.find((a) => a.id === 'webapp-feishu')!).map((w) => w.key),
    ['w-fs'],
  );

  // liveWindowsOnly immediately removes stale running apps once their window closes, while keeping launchingIds
  const dockAfterClose = computeDockApps(SAMPLE_APPS, [], undefined, {
    liveWindowsOnly: true,
    launchingIds: new Set(['gimp']),
  });
  assert.deepEqual(
    dockAfterClose.map((item) => item.id),
    ['chromium', 'nautilus', 'foot', 'gimp'],
  );

  // openNativeAppIds includes open host-native apps (e.g. notes, preview, passwords) in the dynamic dock and drops them on close
  const appsWithNative: GuestAppInfo[] = [
    ...SAMPLE_APPS,
    {
      id: 'gnome-text-editor',
      title: '文本编辑',
      kind: 'builtin',
      installed: true,
      preinstalled: true,
      running: false,
      pid: null,
      pinnedInDock: false,
    },
    {
      id: '__hi0_passwords__',
      title: '密码',
      kind: 'catalog',
      installed: true,
      preinstalled: true,
      running: false,
      pid: null,
      pinnedInDock: false,
    },
  ];
  const dockWithNativeOpen = computeDockApps(appsWithNative, [], undefined, {
    liveWindowsOnly: true,
    openNativeAppIds: new Set(['gnome-text-editor', '__hi0_passwords__']),
  });
  assert.deepEqual(
    dockWithNativeOpen.map((item) => item.id),
    ['chromium', 'nautilus', 'foot', 'gnome-text-editor', '__hi0_passwords__'],
  );
  const dockWithNativeClosed = computeDockApps(appsWithNative, [], new Set(['__hi0_passwords__']), {
    liveWindowsOnly: true,
    openNativeAppIds: new Set(),
  });
  assert.deepEqual(
    dockWithNativeClosed.map((item) => item.id),
    ['chromium', 'nautilus', 'foot', '__hi0_passwords__'],
  );
});
