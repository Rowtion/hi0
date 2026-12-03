import type { LocaleId } from '../i18n';
import type { StarterScenarioId } from '../onboarding/first-run-tour';

export const HI0_MACOS_DOWNLOAD_URL = 'https://github.com/Rowtion/hi0/releases/latest';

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
      ? '请调用 hi0-demo 的 app_list 工具，验证当前 30 分钟 Hi0 在线试用沙盒已连通。'
      : 'Call the hi0-demo MCP server’s app_list tool to verify this 30-minute Hi0 Online Demo is connected.';
  }
  return isZh
    ? `请调用临时 MCP 服务 hi0-demo 的 app_list 工具，验证当前 30 分钟 Hi0 在线试用沙盒已连通。（如果尚未添加 hi0-demo，请仅临时连接 Streamable HTTP MCP 地址 ${endpoint}，试用结束后移除该临时项。）`
    : `Call the temporary hi0-demo MCP server’s app_list tool to verify this 30-minute Hi0 Online Demo is connected. (If hi0-demo is not added yet, temporarily connect via Streamable HTTP MCP at ${endpoint} and remove it after the 30-min trial.)`;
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
        warningCardTitle: '启动后 30 分钟自动销毁',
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
        modalExpiredBody: '30 分钟临时沙盒已结束。下载 Hi0 macOS 本地版无时间限制，或重新开启一个新试用环境。',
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
      warningCardTitle: 'Auto-destroys in 30 minutes',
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
      modalExpiredBody: 'Your 30-minute temporary sandbox has been destroyed. Download Hi0 for macOS or launch a fresh demo.',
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
