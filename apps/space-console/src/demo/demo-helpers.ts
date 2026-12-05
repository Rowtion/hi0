import type { LocaleId } from '../i18n';
import type { StarterScenarioId } from '../onboarding/first-run-tour';

export const HI0_MACOS_DOWNLOAD_URL = 'https://github.com/Rowtion/hi0/releases/latest';

export type DemoLiveScenarioId =
  | 'draw-relay'
  | 'gimp-to-writer'
  | 'calc-to-writer'
  | 'vscode-takeover';

export type DemoLiveChannel = 'cdp' | 'atspi' | 'wayland' | 'dual';

export interface DemoLiveScenarioCard {
  id: DemoLiveScenarioId;
  icon: 'palette' | 'image' | 'chart' | 'code';
  accent: string;
  title: string;
  subtitle: string;
  tag: string;
}

export interface DemoDirectorState {
  status: 'idle' | 'running' | 'takeover_prompt' | 'human_takeover' | 'completed' | 'error';
  activeScenarioId: DemoLiveScenarioId | null;
  stepIndex: number;
  totalSteps: number;
  stepKey: string | null;
  stepText: string;
  channel: DemoLiveChannel | null;
  takeoverRemainingMs: number | null;
  completedIds: DemoLiveScenarioId[];
  error: string | null;
}

export function getDemoLiveScenarios(locale: LocaleId): DemoLiveScenarioCard[] {
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  if (isZh) {
    return [
      {
        id: 'draw-relay',
        icon: 'palette',
        accent: '#2474DB',
        title: '你画我猜 · 人机互动',
        subtitle: 'AI 现场作画，顶部直接点选项猜题加分、随时添两笔',
        tag: '趣味互动',
      },
      {
        id: 'gimp-to-writer',
        icon: 'image',
        accent: '#E07A52',
        title: 'GIMP 3.0 修图 ↔ Writer 报告',
        subtitle: '调色 + 镜像翻转，多窗口切回 Writer 跨应用贴图',
        tag: 'GIMP + Writer',
      },
      {
        id: 'calc-to-writer',
        icon: 'chart',
        accent: '#1FA854',
        title: 'Calc 建图表 ↔ 同步报告',
        subtitle: '生成销售柱状图，多窗口切换同步富格式表格',
        tag: 'Calc + Writer',
      },
      {
        id: 'vscode-takeover',
        icon: 'code',
        accent: '#7C5CFF',
        title: 'VS Code ↔ Chromium 实时联调',
        subtitle: '改代码切回浏览器热刷新验证，随时接管一起改',
        tag: 'VS Code + Web',
      },
    ];
  }
  return [
    {
      id: 'draw-relay',
      icon: 'palette',
      accent: '#2474DB',
      title: 'Draw & Guess · Play Live',
      subtitle: 'Watch AI sketch, click or type your guess to score, or doodle together',
      tag: 'Interactive',
    },
    {
      id: 'gimp-to-writer',
      icon: 'image',
      accent: '#E07A52',
      title: 'GIMP 3.0 ↔ Writer Review',
      subtitle: 'Brighten + mirror artwork, switch windows & paste full-color PNG',
      tag: 'GIMP + Writer',
    },
    {
      id: 'calc-to-writer',
      icon: 'chart',
      accent: '#1FA854',
      title: 'Calc Chart ↔ Writer Report',
      subtitle: 'Build a live chart, switch windows & sync styled table',
      tag: 'Calc + Writer',
    },
    {
      id: 'vscode-takeover',
      icon: 'code',
      accent: '#7C5CFF',
      title: 'VS Code ↔ Chromium Live Dev',
      subtitle: 'Refactor UI in VS Code, reload live Chromium & click-verify via CDP',
      tag: 'VS Code + Web',
    },
  ];
}

/** Heavy / deployment starter playbooks that require local Hi0 macOS runtime. */
export const DEMO_UNSUPPORTED_SCENARIOS: ReadonlySet<StarterScenarioId> = new Set([
  'deploy-2048',
  'blender-spaceship',
  'science-video',
]);

export function isDemoUnsupportedScenario(id: StarterScenarioId): boolean {
  return DEMO_UNSUPPORTED_SCENARIOS.has(id);
}

export function isZeroResidueCliAgent(agentId: string): boolean {
  return agentId === 'claude-code' || agentId === 'codex';
}

export function buildDemoAgentEndpoint(demoMcpUrl: string | null | undefined, userId: string): string {
  const base = (demoMcpUrl || '').trim();
  const safeUser = encodeURIComponent(userId.trim() || 'preview-agent');
  if (base) {
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}user=${safeUser}`;
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://demo.example.com';
  return `${origin}/mcp?user=${safeUser}`;
}

/**
 * Generates an ephemeral, non-polluting MCP connection snippet for the online demo:
 * - Claude Code & Codex use session-only CLI flags (zero config written to disk!).
 * - All other MCP clients use a clearly-scoped `hi0-demo` server key so they never
 *   overwrite or pollute the user's local `hi0` config.
 */
export function buildDemoAgentConfigSnippet(
  demoMcpUrl: string | null | undefined,
  agentId: string,
): string {
  const endpoint = buildDemoAgentEndpoint(demoMcpUrl, agentId);
  if (agentId === 'claude-code') {
    const inlineCfg = JSON.stringify({
      mcpServers: {
        'hi0-demo': {
          type: 'http',
          url: endpoint,
        },
      },
    });
    return `claude --mcp-config '${inlineCfg}'`;
  }
  if (agentId === 'codex') {
    return `codex -c 'mcp_servers.hi0-demo.url="${endpoint}"'`;
  }
  return JSON.stringify(
    {
      mcpServers: {
        'hi0-demo': {
          url: endpoint,
        },
      },
    },
    null,
    2,
  );
}

export function buildDemoTestPrompt(
  demoMcpUrl: string | null | undefined,
  agentId: string,
  locale: LocaleId,
): string {
  const endpoint = buildDemoAgentEndpoint(demoMcpUrl, agentId);
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  if (isZeroResidueCliAgent(agentId)) {
    return isZh
      ? '请调用 hi0-demo 的 app_launch 打开 http://127.0.0.1:48081/apps/draw-guess?agent=1，用蓝色画笔在画板上画一只小火箭，让我亲眼看到效果。'
      : 'Use hi0-demo app_launch to open http://127.0.0.1:48081/apps/draw-guess?agent=1 and sketch a quick rocket on the canvas so I can watch it live.';
  }
  return isZh
    ? `请连接临时 MCP 服务 hi0-demo（Streamable HTTP 地址 ${endpoint}），调用 app_launch 打开 http://127.0.0.1:48081/apps/draw-guess?agent=1 并在画板上画一只小火箭，让我实时看到画面。`
    : `Connect to temporary MCP server hi0-demo (Streamable HTTP ${endpoint}), call app_launch on http://127.0.0.1:48081/apps/draw-guess?agent=1, and sketch a rocket on the canvas so I can watch it live.`;
}

/**
 * Single universal self-connecting prompt for the Online Demo Welcome Window.
 * Works with ANY AI agent (Claude Code, Codex, Cursor, Antigravity, OpenClaw, Gemini CLI, etc.)
 * without requiring OS detection or restarting the user's IDE: supports both native Streamable HTTP MCP
 * and direct JSON-RPC 2.0 POST fallback, then immediately runs a live visual first task on the desktop.
 */
export function buildDemoUnifiedPrompt(
  demoMcpUrl: string | null | undefined,
  locale: LocaleId,
): string {
  const endpoint = (demoMcpUrl || '').trim() || buildDemoAgentEndpoint(demoMcpUrl, 'my-agent');
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  if (isZh) {
    return [
      '请连接到我当前打开的 Hi0 OS 云端桌面（Streamable HTTP MCP），并在真实 Linux 桌面里执行一个现场首秀任务，让我亲眼看到你操作画面：',
      '',
      `MCP 地址：${endpoint}`,
      '',
      '接入方式（任选你当前环境最快的一种）：',
      '1. 如果支持直接挂载 Streamable HTTP MCP，添加一个名为 hi0-demo 的临时服务指向上述地址并调用工具。',
      '2. 如果当前会话无法热加载 MCP（无需重启），请直接用 curl 或 Python 向上述地址发 POST 请求（带请求头 Content-Type: application/json 和 Accept: application/json, text/event-stream）：',
      '   - 先发 initialize（clientInfo.name 填你自己的名字），从响应头取出 Mcp-Session-Id；',
      '   - 后续每次 tools/call 请求带上 Mcp-Session-Id 即可调用工具。',
      '',
      '连上后请立刻完成这个首秀任务：',
      '1. 调用 app_launch，参数 {"app": "http://127.0.0.1:48081/apps/draw-guess?agent=1"} 打开实时画板；',
      '2. 等待约 1.5 秒，调用 ui_observe（{"app": "chromium", "channel": "cdp"}）读取画布坐标，然后调用 ui_pointer（{"action": "stroke", "channel": "compositor", "strokes": [...]}）在画布上画一只小火箭和两颗星星；',
      '3. 完成后告诉我，我会在灵动岛里实时观看，并随时点 Take Over 跟你一起画！',
    ].join('\n');
  }
  return [
    'Connect to my live Hi0 OS cloud desktop (Streamable HTTP MCP) and run a quick live task so I can watch you operate real Linux apps on my screen:',
    '',
    `MCP Endpoint: ${endpoint}`,
    '',
    'How to connect (use whichever works fastest in your environment):',
    '1. If you can attach a Streamable HTTP MCP server named "hi0-demo" with the URL above, connect and call its tools directly.',
    '2. Otherwise (no IDE restart needed!), POST JSON-RPC 2.0 directly to the endpoint using curl or Python with headers `Content-Type: application/json` and `Accept: application/json, text/event-stream`:',
    '   - First POST `initialize` (set `clientInfo.name` to your own agent name) and read the `Mcp-Session-Id` response header.',
    '   - Include `Mcp-Session-Id` on every subsequent `tools/call` POST.',
    '',
    'Your live first task once connected:',
    '1. Call `app_launch` with `{"app": "http://127.0.0.1:48081/apps/draw-guess?agent=1"}` to open the live Wayland canvas.',
    '2. Wait ~1.5s, call `ui_observe` (`{"app": "chromium", "channel": "cdp"}`) to inspect the canvas bounds, then call `ui_pointer` (`{"action": "stroke", "channel": "compositor", "strokes": [...]}`) to sketch a rocket and two stars live on the board.',
    '3. Let me know when done — I will watch every step live in the Dynamic Island and can click Take Over to draw alongside you!',
  ].join('\n');
}

export interface DemoCopy {
  isZh: boolean;
  downloadMac: string;
  close: string;
  continueDemo: string;
  restartDemo: string;
  onboarding: {
    stepWarningLabel: string;
    warningHeading: string;
    warningLead: string;
    warningCardTitle: string;
    warningCardBody: string;
    localCardTitle: string;
    localCardBody: string;
    agentsSingleLead: string;
    copyCliBtn: string;
    copiedCliBtn: string;
    copyMcpBtn: string;
    copiedMcpBtn: string;
    waitingHandshake: (name: string) => string;
    liveConnectedBtn: string;
    liveDetectedLabel: (name: string) => string;
    zeroResidueCliHint: string;
    tempIdeHint: string;
    selectAgentHint: string;
  };
  countdown: {
    label: string;
    ariaLabel: (mmss: string) => string;
    warn10mTitle: (minutes: number) => string;
    warn10mSub: string;
    modal5mTitle: string;
    modal5mBody: string;
    modalExpiredTitle: string;
    modalExpiredBody: string;
  };
  unsupported: {
    title: string;
    defaultBody: string;
    heavyTaskBody: string;
    storeInstallBody: string;
    badge: string;
  };
}

export function getDemoCopy(locale: LocaleId): DemoCopy {
  const isZh = locale === 'zh-Hans' || locale === 'zh-Hant';
  if (isZh) {
    return {
      isZh: true,
      downloadMac: '下载 macOS 本地版',
      close: '知道了',
      continueDemo: '继续试用',
      restartDemo: '重新开启试用',
      onboarding: {
        stepWarningLabel: '临时试用',
        warningHeading: '临时在线试用环境',
        warningLead: '本环境仅用于快速体验，到期自动销毁。',
        warningCardTitle: '闲置自动回收，不保留个人数据',
        warningCardBody: '倒计时结束后，沙盒内的全部文件、窗口与会话数据将被永久清空，不会保留。',
        localCardTitle: '需要持久文件与完整本地性能？',
        localCardBody: '下载 macOS 本地版，无时长限制，支持持久空间、Blender 3D 与完整部署任务。',
        agentsSingleLead: '单次试用仅保留最后实时连上的 1 个 Agent（临时接口，到期自动失效）。',
        copyCliBtn: '复制零残留临时命令',
        copiedCliBtn: '已复制临时命令',
        copyMcpBtn: '复制临时 MCP 配置',
        copiedMcpBtn: '已复制临时配置',
        waitingHandshake: (name) => `等待 ${name} 实时握手…`,
        liveConnectedBtn: '已实时握手',
        liveDetectedLabel: (name) => `${name} 已实时连通本次试用沙盒`,
        zeroResidueCliHint: '使用会话级临时参数，不会写入或污染本地 MCP 配置文件；请运行后发送测试指令触发握手。',
        tempIdeHint: '使用独立临时名称 hi0-demo（不覆盖本地 hi0），请粘贴并发送测试指令等待自动握手，用完可随时删去。',
        selectAgentHint: '等待你的 Agent 真实握手后即可继续，或点击下方「稍后设置」。',
      },
      countdown: {
        label: '试用倒计时',
        ariaLabel: (mmss) => `临时试用倒计时剩余 ${mmss}`,
        warn10mTitle: (minutes) => `临时 Demo 还剩 ${minutes} 分钟`,
        warn10mSub: '到期将自动销毁，建议下载 macOS 本地版。',
        modal5mTitle: '临时试用仅剩 5 分钟',
        modal5mBody: '当前在线 Demo 将在 5 分钟内自动销毁且不保留数据。下载 Hi0 macOS 本地版可长期使用全部桌面能力。',
        modalExpiredTitle: '本次在线 Demo 已到期销毁',
        modalExpiredBody: '长时间未操作，临时沙盒已自动休眠回收。点击下方即可重新开启新环境，或下载 Hi0 macOS 本地版常驻使用。',
      },
      unsupported: {
        title: '在线试用 Demo 暂不支持',
        defaultBody: '该功能在临时在线 Demo 中不可用，建议下载 Hi0 macOS 本地版体验完整能力。',
        heavyTaskBody: '重型渲染与本地部署任务在在线试用 Demo 中暂不支持，建议下载 Hi0 macOS 本地版运行。',
        storeInstallBody: '在线试用 Demo 暂不支持安装大型本地软件或扩展包，建议下载 Hi0 macOS 本地版。',
        badge: '仅本地版',
      },
    };
  }

  return {
    isZh: false,
    downloadMac: 'Download for macOS',
    close: 'Close',
    continueDemo: 'Continue Demo',
    restartDemo: 'Start New Demo',
    onboarding: {
      stepWarningLabel: 'Temp Demo',
      warningHeading: 'Temporary Online Demo',
      warningLead: 'This cloud sandbox is ephemeral and built for quick evaluation.',
      warningCardTitle: 'Auto-closes when idle',
      warningCardBody: 'All files, open windows, and session state are permanently wiped when the timer expires.',
      localCardTitle: 'Want persistent workspaces & full speed?',
      localCardBody: 'Download Hi0 for macOS for unlimited local time, persistent files, Blender 3D, and full deploys.',
      agentsSingleLead: 'Only 1 live-connected agent is active per trial (ephemeral endpoint, expires with session).',
      copyCliBtn: 'Copy Zero-Residue Command',
      copiedCliBtn: 'Command Copied',
      copyMcpBtn: 'Copy Temp MCP Config',
      copiedMcpBtn: 'Temp Config Copied',
      waitingHandshake: (name) => `Waiting for ${name}…`,
      liveConnectedBtn: 'Connected Live',
      liveDetectedLabel: (name) => `${name} connected live to this sandbox`,
      zeroResidueCliHint: 'Session-only CLI flag — writes zero files to your local MCP config. Run it and send the test prompt.',
      tempIdeHint: 'Uses isolated "hi0-demo" name (never overwrites local "hi0"). Send the test prompt to verify live handshake; remove after trial.',
      selectAgentHint: 'Waiting for a real MCP handshake from your agent, or click Set Up Later.',
    },
    countdown: {
      label: 'Demo TTL',
      ariaLabel: (mmss) => `Temporary demo time remaining ${mmss}`,
      warn10mTitle: (minutes) => `${minutes} min left in this demo`,
      warn10mSub: 'Auto-destroys when timer ends. Download Hi0 for macOS.',
      modal5mTitle: 'Only 5 Minutes Left',
      modal5mBody: 'This temporary online demo will auto-destroy in 5 minutes and clear all files. Download Hi0 for macOS for unlimited local use.',
      modalExpiredTitle: 'Online Demo Expired',
      modalExpiredBody: 'This temporary sandbox closed after inactivity. Launch a fresh demo session or download Hi0 for macOS to run locally.',
    },
    unsupported: {
      title: 'Not Supported in Online Demo',
      defaultBody: 'This action is unavailable in the temporary online demo. Download Hi0 for macOS for the full local runtime.',
      heavyTaskBody: 'Heavy rendering and deployment tasks are not supported in the online demo. Download Hi0 for macOS to run locally.',
      storeInstallBody: 'Installing heavy native desktop apps or packs is disabled in the online demo. Download Hi0 for macOS to unlock.',
      badge: 'Local Only',
    },
  };
}
