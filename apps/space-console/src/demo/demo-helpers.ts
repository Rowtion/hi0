import type { LocaleId } from '../i18n';

export const HI0_LANDING_PAGE_URL = 'https://hi0.app';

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
  promo: {
    regionLabel: string;
    badge: string;
    headline: string;
    body: string;
    cta: string;
    ctaCompact: string;
    collapseLabel: string;
    expandLabel: string;
    githubLabel: string;
    xLabel: string;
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
        defaultBody: '该功能在临时在线 Demo 中不可用，建议前往官网下载本地版体验完整能力。',
        heavyTaskBody: '重型渲染与本地部署任务在在线试用 Demo 中暂不支持，建议前往官网下载本地版运行。',
        storeInstallBody: '在线试用 Demo 暂不支持安装大型本地软件或扩展包，建议前往官网下载本地版。',
        badge: '仅本地版',
      },
      promo: {
        regionLabel: '下载 Hi0 本地版与官方链接',
        badge: '云端预览',
        headline: '本地运行，体验最佳',
        body: '临时云端预览（单次最长 1 小时，空闲 5 分钟回收）。前往官网下载本地版，畅享完整速度与持久桌面。',
        cta: '前往官网下载',
        ctaCompact: '下载本地版',
        collapseLabel: '收起卡片',
        expandLabel: '展开下载引导卡片',
        githubLabel: '在 GitHub 查看 Hi0',
        xLabel: '在 X 关注 @rowtion1108',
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
      defaultBody: 'This action is unavailable in the temporary online demo. Visit hi0.app to download the full local runtime.',
      heavyTaskBody: 'Heavy rendering and deployment tasks are not supported in the online demo. Visit hi0.app to run locally.',
      storeInstallBody: 'Installing heavy native desktop apps or packs is disabled in the online demo. Visit hi0.app to unlock.',
      badge: 'Local Only',
    },
    promo: {
      regionLabel: 'Get Hi0 locally and official links',
      badge: 'Cloud Preview',
      headline: 'Best experienced locally',
      body: 'Temporary cloud preview (up to 1 hour, resets after 5 min idle). Download Hi0 locally for full speed and persistence.',
      cta: 'Get Hi0 on hi0.app',
      ctaCompact: 'Get Hi0',
      collapseLabel: 'Collapse card',
      expandLabel: 'Expand download card',
      githubLabel: 'Hi0 on GitHub',
      xLabel: 'Follow @rowtion1108 on X',
    },
  };
}
