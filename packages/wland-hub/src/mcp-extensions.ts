import type { ControlState } from '@hi0/protocol';
import {
  buildStoreCatalogView,
  findStoreItem,
  STORE_CATALOG,
  STORE_CATEGORIES,
} from './store-registry.js';
import { getDefaultGuestArch, type GuestArch } from './platform.js';
import type { GuestAppInfo, RuntimeResources } from './vm-driver.js';
import type { LinkedHostFolder } from './space-config.js';

export const HI0_PURE_WAYLAND_POLICY_NOTE =
  'Display policy: Hi0 runs 100% pure Wayland on Linux with XWayland intentionally disabled. Before installing or launching GUI apps, prefer verified Hi0 Store apps (hi0://store/catalog), Chromium browser tabs (app_launch with https:// URL), local web services (marimo/JupyterLab), Wayland-native apps (GTK3/GTK4, Qt5/Qt6 Wayland, Electron Ozone Wayland, Gecko Wayland), or headless CLI tools. Do NOT install X11-only GUI apps (e.g. Debian ARM64 Blender GUI, ONLYOFFICE Desktop, WeChat/DingTalk Linux native, Krita, VLC 3, JetBrains Swing, WPS, Bruno, RStudio, Xmind) — they will fail with WAYLAND_INCOMPATIBLE.';

export const HI0_AGENT_PROACTIVE_GUIDE =
  'What Hi0 unlocks: you now have a full, isolated, observable Linux desktop runtime (shell + real GUI apps like Chromium, VS Code, GIMP, LibreOffice, plus any web app or script you launch), where the user can watch every action live and click Take Over anytime. First-connection tip: because a live observable desktop workspace is a new workflow for many users, once you finish their initial request (or right after connecting), briefly connect Hi0\'s capabilities to whatever project or task the user is working on and suggest 2-3 concrete, tailored first workflows they can try here (e.g., running & visually verifying their web app in Chromium, coding & previewing in VS Code, running risky builds/scripts safely inside isolated Linux, or automating multi-step browser/office/image tasks together with live human takeover). Keep suggestions concise and grounded in the user\'s actual context.';

export interface McpResourceDescriptor {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpResourceTemplateDescriptor {
  uriTemplate: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface McpResourceReadResult {
  contents: Array<{
    uri: string;
    mimeType: string;
    text: string;
  }>;
}

export interface McpPromptArgument {
  name: string;
  description: string;
  required?: boolean;
}

export interface McpPromptDescriptor {
  name: string;
  description: string;
  arguments?: McpPromptArgument[];
}

export interface McpPromptGetResult {
  description: string;
  messages: Array<{
    role: 'user';
    content: {
      type: 'text';
      text: string;
    };
  }>;
}

export interface McpSpaceContext {
  controlState: ControlState;
  controlLocked?: boolean;
  epoch: number;
  vmRunning: boolean;
  waylandReady: boolean;
  guestArch?: GuestArch;
  resources?: RuntimeResources | null;
  apps: GuestAppInfo[];
  installedPythonPackages?: string[];
  userId?: string;
  userHome?: string;
  spaceDir?: string;
  linkedFolders?: readonly LinkedHostFolder[];
  vaultCredentials?: ReadonlyArray<{
    id: string;
    label: string;
    domain: string;
    username: string;
    kind: string;
    updatedAt: string;
  }>;
}

export const MCP_RESOURCE_TEMPLATES: readonly McpResourceTemplateDescriptor[] = [
  {
    uriTemplate: 'hi0://apps/{appId}/guide',
    name: 'Verified App Agent Guide',
    description:
      'Channel routing hints, launch usage, and visual/semantic notes for any verified Hi0 Store application.',
    mimeType: 'text/markdown',
  },
];

export const MCP_PROMPTS: readonly McpPromptDescriptor[] = [
  {
    name: 'hi0-desktop-workflow',
    description:
      'Core 4-tier Computer Use routing (Shell -> CDP -> AT-SPI -> Vision) and human handoff rules for Hi0 Space OS.',
  },
  {
    name: 'hi0-data-analysis',
    description:
      'Reproducible scientific data analysis, background shell execution, and publication-grade figure reporting in /workspace.',
    arguments: [
      {
        name: 'goal',
        description: 'Target dataset or analysis objective (optional).',
        required: false,
      },
    ],
  },
  {
    name: 'hi0-web-research',
    description:
      'Multi-page browser semantic observation via CDP and cited Markdown synthesis saved to /workspace/out.',
    arguments: [
      {
        name: 'topic',
        description: 'Research topic or starting URL (optional).',
        required: false,
      },
    ],
  },
  {
    name: 'hi0-draw-guess',
    description:
      'Play Draw & Guess (你画我猜) or draw on any HTML5 canvas in Hi0 Space using standard ui_observe + ui_pointer primitives.',
  },
];

export function listMcpResources(apps: readonly GuestAppInfo[] = []): McpResourceDescriptor[] {
  const installedIds = new Set(apps.filter((a) => a.installed).map((a) => a.id.toLowerCase()));
  const resources: McpResourceDescriptor[] = [
    {
      uri: 'hi0://space/overview',
      name: 'Hi0 Space Live Overview',
      description:
        'Live control state, epoch, container resources, workspace paths, and installed desktop/web applications.',
      mimeType: 'application/json',
    },
    {
      uri: 'hi0://store/catalog',
      name: 'Hi0 Store Verified Catalog',
      description:
        'Curated & verified applications and runtime bundles available in Hi0 Store, grouped by category.',
      mimeType: 'application/json',
    },
    {
      uri: 'hi0://vault/credentials',
      name: 'Hi0 Vault Authorized Credentials (Zero-Secret)',
      description:
        'Metadata-only list of Hi0 Passwords entries authorized for your agent scope (never includes raw secrets). Use ui_act({ action: "fill_credential", credentialId }) to fill matching login pages.',
      mimeType: 'application/json',
    },
  ];

const BUILTIN_APP_GUIDES: ReadonlyArray<{
  appId: string;
  title: string;
  subtitle: string;
  channels: string[];
  agentGuide: string;
}> = [
  {
    appId: 'draw-guess',
    title: '你画我猜',
    subtitle: '内置互动绘画与竞猜演示工作台',
    channels: ['cdp', 'canvas', 'wayland'],
    agentGuide: [
      '# Draw & Guess in Hi0 Space',
      '',
      '- **Agent-Only Start**: Launch/unlock the board in Chromium via `app_launch({ app: "draw-guess" })`. Manual human launch shows only the Copy Prompt gate until an Agent starts the session.',
      '- **Roles & Guessing in Chat**: Confirm who draws and who guesses, pick secret words, and submit guesses directly in your Agent chat — the canvas UI intentionally has no in-page mode switch, word box, guess feed, or win banners.',
      '- **Board Controls**: Draw with Tier 3 `ui_pointer({ action: "stroke", ... })`, inspect drawings via `ui_screenshot`, and update the topbar scoreboard or clear the canvas via Tier 1 CDP `ui_act`.',
    ].join('\n'),
  },
  {
    appId: 'file-roller',
    title: '归档管理器',
    subtitle: '系统内置压缩包浏览与多格式解压工具',
    channels: ['atspi', 'wayland', 'shell'],
    agentGuide: [
      '# Archive Manager in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "file-roller", args: ["/workspace/archive.zip"] })`',
      '- **Batch Extraction**: Prefer `unzip` / `tar` in `shell_exec` for headless extraction.',
    ].join('\n'),
  },
];

  for (const builtin of BUILTIN_APP_GUIDES) {
    resources.push({
      uri: `hi0://apps/${builtin.appId}/guide`,
      name: `${builtin.title} Agent Guide`,
      description: `${builtin.subtitle} (${builtin.channels.join('/')} · installed)`,
      mimeType: 'text/markdown',
    });
  }

  for (const item of STORE_CATALOG) {
    if (!item.agentGuide.trim()) continue;
    const key = item.appId ?? item.id;
    const installed = Boolean(item.appId && installedIds.has(item.appId.toLowerCase()));
    resources.push({
      uri: `hi0://apps/${key}/guide`,
      name: `${item.title} Agent Guide`,
      description: `${item.subtitle} (${item.channels.join('/')}${installed ? ' · installed' : ''})`,
      mimeType: 'text/markdown',
    });
  }

  return resources;
}

export function readMcpResource(
  uri: string,
  ctx: McpSpaceContext,
): McpResourceReadResult | null {
  const cleanUri = uri.trim();

  if (cleanUri === 'hi0://space/overview') {
    const installedApps = ctx.apps
      .filter((a) => a.installed && a.kind !== 'cli')
      .map((a) => ({
        id: a.id,
        title: a.title ?? a.id,
        kind: a.kind ?? 'desktop',
        running: a.running,
        ...(a.url ? { url: a.url } : {}),
      }));
    const locked = Boolean(ctx.controlLocked);
    const canDriveGui = ctx.controlState === 'AGENT_CONTROL';
    const canRunBackground =
      ctx.controlState === 'AGENT_CONTROL' ||
      (ctx.controlState === 'HUMAN_TAKEOVER' && !locked);
    const controlNote =
      ctx.controlState === 'HUMAN_TAKEOVER' && !locked
        ? 'Human is casually interacting with the desktop; shell_exec and workspace_files remain active while GUI input waits.'
        : ctx.controlState !== 'AGENT_CONTROL'
          ? 'Human holds exclusive control; wait for handback before mutating state.'
          : undefined;
    const payload = {
      controlState: ctx.controlState,
      epoch: ctx.epoch,
      control: {
        state: ctx.controlState,
        locked,
        canRunShell: canRunBackground,
        canWriteFiles: canRunBackground,
        canDriveGui,
        ...(controlNote ? { note: controlNote } : {}),
      },
      vmRunning: ctx.vmRunning,
      waylandReady: ctx.waylandReady,
      resources: ctx.resources ?? null,
      agentGuidance: HI0_AGENT_PROACTIVE_GUIDE,
      environment: {
        shell: '/bin/bash',
        arch: `linux/${ctx.guestArch ?? getDefaultGuestArch()}`,
        display: {
          protocol: 'wayland',
          xwayland: false,
          policy: HI0_PURE_WAYLAND_POLICY_NOTE,
        },
        packageInstaller:
          'hi0-app install <pkg1> [pkg2 ...] (batch APT install without sudo password; also installs .deb, .AppImage, .tar.* archives; pure Wayland only — avoid X11-only GUI apps)',
        persistentUserAppsDir: '/opt/hi0-apps/user',
        pythonUserBase: '/opt/hi0-apps/user/python',
        rLibsUser: '/opt/hi0-apps/user/R/library',
      },
      workspace: {
        root: '/workspace',
        ...(ctx.spaceDir ? { hostPath: ctx.spaceDir } : {}),
        outputs: '/workspace/out',
        downloads: '/workspace/downloads',
        sharedGlobal: '/workspace/global',
        linkedFolders: (ctx.linkedFolders ?? []).map((f) => ({
          id: f.id,
          name: f.name,
          hostPath: f.hostPath,
          containerPath: `/projects/${f.mountName}`,
          ...(f.readOnly ? { readOnly: true } : {}),
        })),
        linkHint:
          'When working on an existing host project folder outside the main Space (e.g. ~/Projects/wgcna), call workspace_files with action="link_host_folder" and path="<hostDir>" to request one-click human approval instead of creating a duplicate folder.',
        ...(ctx.userHome ? { userHome: ctx.userHome } : {}),
        ...(ctx.userId ? { userId: ctx.userId } : {}),
      },
      installedApps,
    };
    return {
      contents: [
        {
          uri: cleanUri,
          mimeType: 'application/json',
          text: JSON.stringify(payload, null, 2),
        },
      ],
    };
  }

  if (cleanUri === 'hi0://store/catalog') {
    const items = buildStoreCatalogView({
      apps: ctx.apps,
      installedPythonPackages: ctx.installedPythonPackages,
    });
    return {
      contents: [
        {
          uri: cleanUri,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              displayPolicy: HI0_PURE_WAYLAND_POLICY_NOTE,
              categories: STORE_CATEGORIES,
              items,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  if (cleanUri === 'hi0://vault/credentials') {
    const credentials = (ctx.vaultCredentials ?? []).map((c) => ({
      id: c.id,
      label: c.label,
      domain: c.domain,
      username: c.username,
      kind: c.kind,
      updatedAt: c.updatedAt,
    }));
    return {
      contents: [
        {
          uri: cleanUri,
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              zeroSecret: true,
              usage:
                'Raw passwords/tokens are never exposed to models. To log into a matching browser page, call ui_act({ action: "fill_credential", credentialId: "<id>", submit: false }). HTTPS git operations in shell_exec automatically reuse matching credentials via git-credential-hi0.',
              credentials,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  const guideMatch = cleanUri.match(/^hi0:\/\/apps\/([^/]+)\/guide$/);
  if (guideMatch) {
    const appKey = decodeURIComponent(guideMatch[1]);
    const item = findStoreItem(appKey);
    if (item && item.agentGuide.trim()) {
      const verificationBlock = [
        '',
        '---',
        `Verified: ${item.verification.status} (${item.verification.testedAt} · ${item.verification.runtime})`,
        `Channels: ${item.channels.join(', ')}`,
      ].join('\n');
      return {
        contents: [
          {
            uri: cleanUri,
            mimeType: 'text/markdown',
            text: `${item.agentGuide}${verificationBlock}\n`,
          },
        ],
      };
    }
    const builtinKey = appKey.trim().toLowerCase();
    const builtinGuide =
      builtinKey === 'draw-guess' || builtinKey === 'webapp-draw-guess' || builtinKey === 'game-draw-guess'
        ? {
            channels: ['cdp', 'canvas', 'wayland'],
            agentGuide: [
              '# Draw & Guess in Hi0 Space',
              '',
              '- **Agent-Only Start**: Launch/unlock the board in Chromium via `app_launch({ app: "draw-guess" })`. Manual human launch shows only the Copy Prompt gate until an Agent starts the session.',
              '- **Roles & Guessing in Chat**: Confirm who draws and who guesses, pick secret words, and submit guesses directly in your Agent chat — the canvas UI intentionally has no in-page mode switch, word box, guess feed, or win banners.',
              '- **Board Controls**: Draw with Tier 3 `ui_pointer({ action: "stroke", ... })`, inspect drawings via `ui_screenshot`, and update the topbar scoreboard or clear the canvas via Tier 1 CDP `ui_act`.',
            ].join('\n'),
          }
        : builtinKey === 'file-roller' || builtinKey === 'app-file-roller'
          ? {
              channels: ['atspi', 'wayland', 'shell'],
              agentGuide: [
                '# Archive Manager in Hi0 Space',
                '',
                '- **Launch**: `app_launch({ app: "file-roller", args: ["/workspace/archive.zip"] })`',
                '- **Batch Extraction**: Prefer `unzip` / `tar` in `shell_exec` for headless extraction.',
              ].join('\n'),
            }
          : null;
    if (!builtinGuide) return null;
    return {
      contents: [
        {
          uri: cleanUri,
          mimeType: 'text/markdown',
          text: `${builtinGuide.agentGuide}\n\n---\nVerified: verified (builtin · hi0-runtime:v1)\nChannels: ${builtinGuide.channels.join(', ')}\n`,
        },
      ],
    };
  }

  return null;
}

export function getMcpPrompt(
  name: string,
  args: Record<string, unknown> = {},
): McpPromptGetResult | null {
  const goal = typeof args.goal === 'string' && args.goal.trim() ? args.goal.trim() : '';
  const topic = typeof args.topic === 'string' && args.topic.trim() ? args.topic.trim() : '';

  switch (name) {
    case 'hi0-desktop-workflow':
      return {
        description: 'Hi0 Space OS 4-tier Computer Use routing and non-blocking workflow patterns.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                '# Hi0 Space OS Desktop Workflow',
                '',
                '1. **Prefer Shell & Files (`shell_exec`, `workspace_files`)** for code, data, and downloads — these keep running cleanly even during casual human desktop touches.',
                '2. **Tiered GUI Routing**: Use `ui_observe` + `ui_act` (T1 CDP / T2 AT-SPI2) first; reserve `ui_pointer` and `ui_screenshot` for visual canvases or visual QA.',
                '3. **App Guides on Demand**: Before driving an unfamiliar verified app, read `hi0://apps/<appId>/guide` via MCP resources.',
                '4. **Background Jobs**: Pass `background: true` to `shell_exec` for builds, dev servers, or training runs longer than 30s.',
                '5. **Human Handoff**: Call `human_takeover` cleanly whenever login, 2FA, CAPTCHA, or payment appears.',
                '6. **Pure Wayland & App Installation (No XWayland)**: Hi0 runs 100% pure Wayland on Linux ARM64 with XWayland intentionally disabled. Prefer verified Hi0 Store apps (`hi0://store/catalog`), Chromium browser tabs (`app_launch("https://...")`), local web services (`marimo`/`JupyterLab`), Wayland-native toolkits (GTK3/4, Qt5/6 Wayland, Electron Ozone Wayland, Gecko), or headless CLI. Do NOT install X11-only desktop clients (e.g. Debian ARM64 Blender GUI, ONLYOFFICE Desktop, WeChat/DingTalk Linux native, Krita, VLC 3, JetBrains Swing, WPS, Bruno, RStudio, Xmind); if an app fails with `WAYLAND_INCOMPATIBLE`, explain why and switch to its web version in Chromium, a Store alternative, or headless CLI.',
                '7. **Zero-Secret Hi0 Vault**: Read `hi0://vault/credentials` to see authorized saved logins (metadata only) and call `ui_act({ action: "fill_credential", credentialId })` to fill matching browser login pages without ever handling raw passwords. If no saved credential exists or 2FA/QR login is required, call `human_takeover`.',
              ].join('\n'),
            },
          },
        ],
      };

    case 'hi0-data-analysis':
      return {
        description: 'Reproducible scientific data analysis and report workflow in Hi0 /workspace.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                '# Data Analysis & Reporting in Hi0 Space OS',
                ...(goal ? ['', `Target objective: ${goal}`] : []),
                '',
                '1. Inspect available inputs and Python libraries with `workspace_files` and `shell_exec`.',
                '2. Execute scripts inside `/workspace`; for jobs > 30s use `shell_exec({ command, background: true })` and poll status/logs.',
                '3. Save reproducible scripts, 300 DPI PNG/SVG figures, and a concise HTML/Markdown report under `/workspace/out/`.',
                '4. Visually inspect the rendered report via `app_launch({ app: "/workspace/out/report.html" })` + `ui_screenshot`.',
              ].join('\n'),
            },
          },
        ],
      };

    case 'hi0-web-research':
      return {
        description: 'Multi-page browser observation and cited Markdown report synthesis.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                '# Web Research & Report Workflow in Hi0 Space OS',
                ...(topic ? ['', `Research topic: ${topic}`] : []),
                '',
                '1. Check session state via `hi0://space/overview` or `app_list()`.',
                '2. Open target URLs with `app_launch({ app: "https://..." })` and inspect elements via `ui_observe({ query, includeOffscreen: false })`.',
                '3. Trigger `human_takeover` if login, 2FA, or CAPTCHA blocks progress.',
                '4. Write a clean cited summary to `/workspace/out/research-report.md` via `workspace_files`.',
              ].join('\n'),
            },
          },
        ],
      };

    case 'hi0-draw-guess':
      return {
        description: 'Universal canvas & Draw & Guess interaction pattern in Hi0 Space OS.',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: [
                '# Draw & Guess / Universal Canvas Workflow',
                '',
                '1. Launch and unlock the board in Chromium via `app_launch({ app: "draw-guess" })` (the board only unlocks when launched by an Agent).',
                '2. Coordinate in chat who draws and who guesses, choose secret words, and handle all guessing in chat — the board UI is strictly for drawing, viewing, and scoring.',
                '3. Query `画板画布` bounds, then draw multi-stroke sketches in one call with `ui_pointer({ action: "stroke", strokes: [[{x, y}, ...], ...] })`.',
                '4. Inspect human drawings via `ui_screenshot({ scope: "window", app: "chromium" })`, guess in chat, and update the topbar scoreboard via `ui_act`.',
              ].join('\n'),
            },
          },
        ],
      };

    default:
      return null;
  }
}
