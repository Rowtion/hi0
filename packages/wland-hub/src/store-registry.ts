import type { GuestAppInfo } from './vm-driver.js';
import type { CapabilityPackId } from './capability-packs.js';

export type StoreCategory = 'create' | 'work' | 'game' | 'dev' | 'utility' | 'bundles';

export type StoreItemKind =
  | 'apt'
  | 'deb-url'
  | 'tarball'
  | 'local-service'
  | 'webapp'
  | 'builtin'
  | 'bundle';

export type AgentChannel = 'cdp' | 'atspi' | 'wayland' | 'canvas' | 'shell';

export interface StoreVerificationChecks {
  install: boolean;
  launch: boolean;
  wayland: boolean;
  hidpiCjk: boolean;
  windowMatch: boolean;
  workspaceIo: boolean;
  semantic: boolean;
}

export interface StoreVerificationInfo {
  status: 'verified' | 'community';
  testedAt: string;
  runtime: string;
  coldStartMs?: number;
  checks: StoreVerificationChecks;
  notes?: string;
}

export interface StoreCategoryMeta {
  id: StoreCategory;
  label: string;
  tone: 'blue' | 'indigo' | 'purple' | 'orange' | 'teal' | 'green' | 'gray';
}

export const STORE_CATEGORIES: readonly StoreCategoryMeta[] = [
  { id: 'work', label: '办公与协作', tone: 'blue' },
  { id: 'dev', label: '工程与数据', tone: 'indigo' },
  { id: 'create', label: '设计与创作', tone: 'purple' },
  { id: 'bundles', label: '场景套件', tone: 'green' },
];

export interface StoreAppSpecV2 {
  id: string;
  category: StoreCategory;
  kind: StoreItemKind;
  title: string;
  subtitle: string;
  runtimeLabel: string;
  featured?: boolean;
  featuredRank?: number;
  accentGradient?: string;
  screenshots?: string[];
  appId?: string;
  wmAppIds?: string[];
  pkg?: string;
  pipPackage?: string;
  artifactUrl?: string;
  artifactUrls?: Partial<Record<'arm64' | 'amd64', string>>;
  artifactSha256?: string;
  artifactSha256ByArch?: Partial<Record<'arm64' | 'amd64', string>>;
  url?: string;
  bundleAppIds?: string[];
  workspaceTemplate?: string;
  extraPackages?: string[];
  exec?: string;
  launchArgs?: string[];
  waylandEnv?: Record<string, string>;
  installedSizeMB?: number;
  pythonPackages?: string[];
  aptPackages?: string[];
  webApps?: Array<{ id: string; title: string; url: string }>;
  channels: readonly AgentChannel[];
  cdpPort?: number | 'auto';
  requiresCapabilities?: readonly CapabilityPackId[];
  verification: StoreVerificationInfo;
  agentGuide: string;
}

export type StoreItemDefinition = StoreAppSpecV2;

export interface StoreCatalogItem {
  id: string;
  category: StoreCategory;
  kind: StoreItemKind;
  title: string;
  subtitle: string;
  runtimeLabel: string;
  badge: string;
  featured: boolean;
  featuredRank?: number;
  accentGradient?: string;
  screenshots?: string[];
  channels: AgentChannel[];
  verification: StoreVerificationInfo;
  hasAgentGuide: boolean;
  appId?: string;
  wmAppIds?: string[];
  url?: string;
  pkg?: string;
  installedSizeMB?: number;
  bundleAppIds?: string[];
  requiresCapabilities?: CapabilityPackId[];
  pythonPackages?: string[];
  webApps?: Array<{ id: string; title: string; url: string }>;
  installed: boolean;
  launchable: boolean;
  removable: boolean;
}

const ALL_SEVEN_PASSED: StoreVerificationChecks = {
  install: true,
  launch: true,
  wayland: true,
  hidpiCjk: true,
  windowMatch: true,
  workspaceIo: true,
  semantic: true,
};

const VERIFIED_WEBAPP: StoreVerificationInfo = {
  status: 'verified',
  testedAt: '2026-12-01',
  runtime: 'hi0-runtime:v1 (arm64 / Chromium CDP)',
  checks: { ...ALL_SEVEN_PASSED },
};

const VERIFIED_LINUX_GUI: StoreVerificationInfo = {
  status: 'verified',
  testedAt: '2026-12-01',
  runtime: 'hi0-runtime:v1 (debian-trixie arm64 / wland)',
  checks: { ...ALL_SEVEN_PASSED },
};

const VERIFIED_LOCAL_SERVICE: StoreVerificationInfo = {
  status: 'verified',
  testedAt: '2026-12-01',
  runtime: 'hi0-runtime:v1 (arm64 / 127.0.0.1 local service + CDP)',
  checks: { ...ALL_SEVEN_PASSED },
};

const VERIFIED_BUNDLE: StoreVerificationInfo = {
  status: 'verified',
  testedAt: '2026-12-01',
  runtime: 'hi0-runtime:v1 (arm64)',
  checks: { ...ALL_SEVEN_PASSED },
};

/**
 * Curated & live-tested Hi0 2026 Tier-1 Store catalog (StoreAppSpecV2).
 *
 * Principles:
 * 1. Active 2025–2026 first-line industry apps & scenario bundles ONLY — zero retro Linux filler.
 * 2. Zero engineering jargon in user-facing `title` and `subtitle` (DESIGN.md).
 * 3. Every verified entry passed SOP v2.0 live Agent E2E + visual screenshot inspection on
 *    Debian Trixie ARM64 (`wlandr --xwayland off`).
 */
export const STORE_CATALOG: readonly StoreAppSpecV2[] = [
  // ── Work & Collaboration (办公与协作) ─────────────────────────
  {
    id: 'webapp-feishu',
    category: 'work',
    kind: 'webapp',
    title: '飞书',
    subtitle: '云文档、多维表格、审批与团队即时协作平台',
    runtimeLabel: '云端应用',
    featured: true,
    featuredRank: 1,
    accentGradient: 'linear-gradient(135deg, #0077fa 0%, #00b8a9 56%, #34d399 100%)',
    appId: 'webapp-feishu',
    wmAppIds: [
      'chrome-www.feishu.cn__messenger_-Default',
      'chrome-www.feishu.cn__-Default',
      'chrome-feishu.cn__-Default',
      'chrome-accounts.feishu.cn__-Default',
    ],
    url: 'https://www.feishu.cn/messenger/',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1120,
      notes: 'SOP v2.0 实测通过：自动匹配 T1 CDP 40 节点 + 悬停动作 + 清晰中文字体；登录/扫码需配合 human_takeover。',
    },
    agentGuide: [
      '# Feishu in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-feishu" })`',
      '- **Auth**: Request `human_takeover({ kind: "login" })` for QR / SSO sign-in; browser profile persists the session.',
      '- **Primary Channel**: Tier 1 CDP (`ui_observe` + `ui_act`) for cloud docs, Bitable, and messaging.',
    ].join('\n'),
  },
  {
    id: 'webapp-google-workspace',
    category: 'work',
    kind: 'webapp',
    title: 'Google Workspace',
    subtitle: 'Docs、Sheets、Slides、Drive 与 Gmail 全球云办公套件',
    runtimeLabel: '云端应用',
    featured: true,
    featuredRank: 2,
    accentGradient: 'linear-gradient(135deg, #1d4ed8 0%, #0ea5e9 52%, #10b981 100%)',
    appId: 'webapp-google-workspace',
    wmAppIds: [
      'chrome-drive.google.com__-Default',
      'chrome-workspace.google.com__-Default',
      'chrome-docs.google.com__-Default',
    ],
    url: 'https://drive.google.com/',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1080,
      notes: 'SOP v2.0 实测通过：T1 CDP 40 节点 + 动作校验 + 中文页面渲染清晰。',
    },
    agentGuide: [
      '# Google Workspace in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-google-workspace" })`',
      '- **Auth**: Use `human_takeover({ kind: "login" })` for Google OAuth / 2FA.',
      '- **Primary Channel**: Tier 1 CDP for Drive, Sheets, Gmail, Calendar; prefer API or export/import for long Docs bodies.',
    ].join('\n'),
  },
  {
    id: 'webapp-m365',
    category: 'work',
    kind: 'webapp',
    title: 'Microsoft 365',
    subtitle: 'Word、Excel、PowerPoint、Outlook 与 Teams 在线办公',
    runtimeLabel: '云端应用',
    appId: 'webapp-m365',
    wmAppIds: [
      'chrome-m365.cloud.microsoft__apps-Default',
      'chrome-m365.cloud.microsoft__-Default',
      'chrome-www.office.com__-Default',
    ],
    url: 'https://m365.cloud.microsoft/apps',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1180,
      notes: 'SOP v2.0 实测通过：自动重定向至 m365.cloud.microsoft，T1 CDP 40 节点 + 动作通过。',
    },
    agentGuide: [
      '# Microsoft 365 in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-m365" })`',
      '- **Auth**: Request `human_takeover({ kind: "login" })` for Microsoft SSO / MFA.',
      '- **Primary Channel**: Tier 1 CDP for Office Online, Outlook, and Teams web workflows.',
    ].join('\n'),
  },
  {
    id: 'webapp-qq-docs',
    category: 'work',
    kind: 'webapp',
    title: '腾讯文档',
    subtitle: '在线文档、智能表格、收集表与跨团队协同编辑',
    runtimeLabel: '云端应用',
    appId: 'webapp-qq-docs',
    wmAppIds: ['chrome-docs.qq.com__desktop_-Default', 'chrome-docs.qq.com__-Default'],
    url: 'https://docs.qq.com/desktop/',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 990,
      notes: 'SOP v2.0 实测通过：T1 CDP 20 节点 + 动作通过 + 中文页面渲染锐利。',
    },
    agentGuide: [
      '# Tencent Docs in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-qq-docs" })`',
      '- **Auth**: Use `human_takeover({ kind: "login" })` for WeChat / QQ QR sign-in.',
      '- **Primary Channel**: Tier 1 CDP for document review, form collection, and `/workspace/downloads` export.',
    ].join('\n'),
  },
  {
    id: 'webapp-notion',
    category: 'work',
    kind: 'webapp',
    title: 'Notion',
    subtitle: '结构化团队知识库、项目文档与多维数据库',
    runtimeLabel: '云端应用',
    featured: true,
    featuredRank: 3,
    accentGradient: 'linear-gradient(135deg, #18181b 0%, #3f3f46 58%, #71717a 100%)',
    appId: 'webapp-notion',
    wmAppIds: [
      'chrome-www.notion.so__login-Default',
      'chrome-app.notion.com__login-Default',
      'chrome-www.notion.so__-Default',
      'chrome-www.notion.com__-Default',
      'chrome-notion.so__-Default',
      'chrome-notion.com__-Default',
    ],
    url: 'https://www.notion.so/login',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 980,
      notes: '实测通过：T1 CDP 50 节点自动匹配与导航交互通过。',
    },
    agentGuide: [
      '# Notion in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-notion" })`',
      '- **Primary Channel**: Tier 1 CDP (`ui_observe` + `ui_act`) for structured pages and databases.',
      '- **Auth**: Request `human_takeover({ kind: "login" })` when sign-in is needed.',
    ].join('\n'),
  },
  {
    id: 'webapp-slack',
    category: 'work',
    kind: 'webapp',
    title: 'Slack',
    subtitle: '全球团队频道沟通、消息检索与工作流协作中枢',
    runtimeLabel: '云端应用',
    appId: 'webapp-slack',
    wmAppIds: [
      'chrome-app.slack.com__client-Default',
      'chrome-app.slack.com__-Default',
      'chrome-slack.com__signin-Default',
    ],
    url: 'https://app.slack.com/client',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1050,
      notes: 'SOP v2.0 实测通过：T1 CDP 12 节点 + 动作通过；登录/SSO 配合 human_takeover。',
    },
    agentGuide: [
      '# Slack in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-slack" })`',
      '- **Auth**: Use `human_takeover({ kind: "login" })` for workspace SSO / 2FA.',
      '- **Primary Channel**: Tier 1 CDP for channel triage and draft review (confirm with human before sending external messages).',
    ].join('\n'),
  },
  {
    id: 'webapp-linear',
    category: 'work',
    kind: 'webapp',
    title: 'Linear',
    subtitle: '高速敏捷研发需求追踪与迭代项目管理平台',
    runtimeLabel: '云端应用',
    appId: 'webapp-linear',
    wmAppIds: ['chrome-linear.app__login-Default', 'chrome-linear.app__-Default'],
    url: 'https://linear.app/login',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 920,
      notes: '实测通过：T1 CDP 50 节点与菜单交互通过。',
    },
    agentGuide: [
      '# Linear in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-linear" })`',
      '- **Primary Channel**: Tier 1 CDP (`ui_observe` + `ui_act`) and keyboard shortcuts (`c` create issue, `Cmd/Ctrl+K` command menu).',
    ].join('\n'),
  },
  {
    id: 'webapp-airtable',
    category: 'work',
    kind: 'webapp',
    title: 'Airtable',
    subtitle: '关系型多维运营数据表、内容日历与审批看板',
    runtimeLabel: '云端应用',
    appId: 'webapp-airtable',
    wmAppIds: ['chrome-airtable.com__login-Default', 'chrome-airtable.com__-Default'],
    url: 'https://airtable.com/login',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1140,
      notes: 'SOP v2.0 实测通过：T1 CDP 40 节点 + 动作通过。',
    },
    agentGuide: [
      '# Airtable in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-airtable" })`',
      '- **Primary Channel**: Tier 1 CDP for Interface views & approvals; pair with REST API in `shell_exec` for bulk sync.',
    ].join('\n'),
  },
  {
    id: 'app-obsidian',
    category: 'work',
    kind: 'tarball',
    title: 'Obsidian',
    subtitle: '本地优先的双链 Markdown 笔记与知识图谱',
    runtimeLabel: '桌面应用',
    featured: true,
    featuredRank: 4,
    accentGradient: 'linear-gradient(135deg, #3b0764 0%, #6d28d9 52%, #a855f7 100%)',
    appId: 'obsidian',
    wmAppIds: ['md.obsidian.Obsidian', 'obsidian'],
    artifactUrl: 'https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/obsidian-1.15.1-arm64.tar.gz',
    artifactUrls: {
      arm64: 'https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/obsidian-1.15.1-arm64.tar.gz',
      amd64: 'https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/obsidian-1.15.1.tar.gz',
    },
    artifactSha256: 'acc219e57e2630c4936e7655126572b62167ea02c2e66f8c25c948ad072b4e70',
    artifactSha256ByArch: {
      arm64: 'acc219e57e2630c4936e7655126572b62167ea02c2e66f8c25c948ad072b4e70',
      amd64: '09074f0635ecf366307d808d0fec06c01a87a0bcc66da6d34126ceece0eb8519',
    },
    exec: '/opt/hi0-apps/opt/obsidian/obsidian',
    launchArgs: [
      '--ozone-platform=wayland',
      '--enable-features=UseOzonePlatform',
      '--no-sandbox',
      '--disable-gpu-sandbox',
    ],
    waylandEnv: { ELECTRON_OZONE_PLATFORM_HINT: 'wayland' },
    installedSizeMB: 300,
    channels: ['cdp', 'wayland', 'shell'],
    cdpPort: 9231,
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 770,
      notes: '官方 ARM64 tarball 静态解压至 /opt/obsidian，实测 770ms 冷启动，T1 CDP(9231) 与中文输入通过。',
    },
    agentGuide: [
      '# Obsidian in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "obsidian" })`',
      '- **Primary Channel**: Tier 1 CDP (`cdpPort: 9231`) for GUI + Tier 0 `workspace_files` for direct Markdown reads/writes in `/workspace`.',
    ].join('\n'),
  },
  {
    id: 'app-siyuan',
    category: 'work',
    kind: 'deb-url',
    title: '思源笔记',
    subtitle: '隐私优先的本地块级双链知识库与大纲笔记',
    runtimeLabel: '桌面应用',
    appId: 'siyuan',
    wmAppIds: ['org.b3log.siyuan', 'siyuan'],
    pkg: 'siyuan',
    artifactUrl: 'https://github.com/siyuan-note/siyuan/releases/download/v3.8.12/siyuan-3.8.12-linux-arm64.deb',
    artifactUrls: {
      arm64: 'https://github.com/siyuan-note/siyuan/releases/download/v3.8.12/siyuan-3.8.12-linux-arm64.deb',
      amd64: 'https://github.com/siyuan-note/siyuan/releases/download/v3.8.12/siyuan-3.8.12-linux.deb',
    },
    artifactSha256: 'da0cf342352ba830f2254d71010a0267ed6fe0bd442e5a04faae42ffdb30773a',
    artifactSha256ByArch: {
      arm64: 'da0cf342352ba830f2254d71010a0267ed6fe0bd442e5a04faae42ffdb30773a',
      amd64: '280f7e46e6bed0bd8f87905e659836a85e8b2f4562c6599c67152d631d571223',
    },
    exec: '/opt/SiYuan/siyuan',
    launchArgs: [
      '--workspace=/workspace/siyuan',
      '--ozone-platform=wayland',
      '--enable-features=UseOzonePlatform',
      '--no-sandbox',
      '--disable-gpu-sandbox',
    ],
    waylandEnv: { ELECTRON_OZONE_PLATFORM_HINT: 'wayland' },
    installedSizeMB: 260,
    channels: ['cdp', 'wayland', 'shell'],
    cdpPort: 9233,
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 368,
      notes: '官方 ARM64 v3.8.12 deb 实测 368ms 冷启动，T1 CDP(9233) 7 节点 + 动作通过 + 现代亮色 UI 清晰。',
    },
    agentGuide: [
      '# SiYuan Note in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "siyuan" })`',
      '- **Primary Channel**: Tier 1 CDP (`cdpPort: 9233`) for GUI + Tier 0 local kernel HTTP/SQL API (`http://127.0.0.1:6806/api/...`) once a workspace is opened.',
      '- **Important**: Never directly edit `.sy` JSON files on disk while SiYuan is running; always use its local API or UI.',
    ].join('\n'),
  },
  {
    id: 'app-zotero',
    category: 'work',
    kind: 'tarball',
    title: 'Zotero',
    subtitle: '专业学术文献管理、引文格式化与资料批注工具',
    runtimeLabel: '桌面应用',
    appId: 'zotero',
    wmAppIds: ['zotero', 'org.zotero.Zotero'],
    artifactUrl: 'https://www.zotero.org/download/client/dl?channel=release&platform=linux-arm64&version=8.0.1',
    artifactUrls: {
      arm64: 'https://www.zotero.org/download/client/dl?channel=release&platform=linux-arm64&version=8.0.1',
      amd64: 'https://www.zotero.org/download/client/dl?channel=release&platform=linux-x86_64&version=8.0.1',
    },
    artifactSha256: 'a90e26b0724f0351f49b5a0449312277b932dd6c42138d74c7036d25a946dc43',
    artifactSha256ByArch: {
      arm64: 'a90e26b0724f0351f49b5a0449312277b932dd6c42138d74c7036d25a946dc43',
      amd64: '9749708c5b66386069b3ca96ae8199de9283248503535fbcf30851a8776aac80',
    },
    exec: '/opt/hi0-apps/opt/zotero/zotero',
    waylandEnv: { MOZ_ENABLE_WAYLAND: '1', MOZ_GTK_TITLEBAR_DECORATION: 'none' },
    installedSizeMB: 230,
    channels: ['atspi', 'wayland', 'shell'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 961,
      notes: '官方 ARM64 tarball 静态解压至 /opt/zotero，实测 961ms 冷启动，T2(60 节点) + T2.5 菜单点击与单顶栏视觉全通过。',
    },
    agentGuide: [
      '# Zotero in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "zotero" })`',
      '- **Primary Channel**: Tier 2 / Tier 2.5 AT-SPI2 for library tree, search, PDF reader, and BibTeX exports to `/workspace`.',
    ].join('\n'),
  },
  {
    id: 'webapp-overleaf',
    category: 'work',
    kind: 'webapp',
    title: 'Overleaf',
    subtitle: '学术论文多人协同 LaTeX 排版与实时编译平台',
    runtimeLabel: '云端应用',
    appId: 'webapp-overleaf',
    wmAppIds: [
      'chrome-www.overleaf.com__project-Default',
      'chrome-www.overleaf.com__login-Default',
      'chrome-www.overleaf.com__-Default',
    ],
    url: 'https://www.overleaf.com/project',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1090,
      notes: 'SOP v2.0 实测通过：T1 CDP 40 节点 + 动作通过；可搭配本地学术排版能力包预编译验错。',
    },
    agentGuide: [
      '# Overleaf in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-overleaf" })`',
      '- **Primary Channel**: Tier 1 CDP for collaborative review; optionally enable `latex-publishing` capability pack to pre-compile `.tex` locally in `/workspace` via `xelatex`.',
    ].join('\n'),
  },
  {
    id: 'app-libreoffice-writer',
    category: 'work',
    kind: 'apt',
    title: 'LibreOffice Writer',
    subtitle: '离线中文文档排版、格式兼容与批量转 PDF',
    runtimeLabel: '桌面应用',
    appId: 'libreoffice-writer',
    wmAppIds: ['libreoffice-writer', 'soffice.bin'],
    pkg: 'libreoffice-writer',
    extraPackages: ['libreoffice-gtk3', 'libreoffice-l10n-zh-cn'],
    exec: '/usr/bin/libreoffice',
    launchArgs: ['--writer', '--nologo', '--norestore'],
    waylandEnv: { GDK_BACKEND: 'wayland', SAL_USE_VCLPLUGIN: 'gtk3' },
    installedSizeMB: 350,
    channels: ['atspi', 'wayland', 'shell'],
    requiresCapabilities: ['office-fonts'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 762,
      notes: '实测 762ms 冷启动，T0 无头 PDF 导出 + T2(60 节点) + T2.5 + T3 中文排版通过；自动联动 office-fonts 能力包保障版式兼容。',
    },
    agentGuide: [
      '# LibreOffice Writer in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "libreoffice-writer", args: ["/workspace/report.docx"] })`',
      '- **Primary Channel**: Tier 0 `shell_exec` (`libreoffice --headless --convert-to pdf`) for batch export; Tier 2 / Tier 2.5 AT-SPI2 + `ui_type` for interactive editing.',
    ].join('\n'),
  },
  {
    id: 'app-libreoffice-calc',
    category: 'work',
    kind: 'apt',
    title: 'LibreOffice Calc',
    subtitle: '离线电子表格建模、公式分析与图表导出',
    runtimeLabel: '桌面应用',
    appId: 'libreoffice-calc',
    wmAppIds: ['libreoffice-calc', 'soffice.bin'],
    pkg: 'libreoffice-calc',
    extraPackages: ['libreoffice-gtk3', 'libreoffice-l10n-zh-cn'],
    exec: '/usr/bin/libreoffice',
    launchArgs: ['--calc', '--nologo', '--norestore'],
    waylandEnv: { GDK_BACKEND: 'wayland', SAL_USE_VCLPLUGIN: 'gtk3' },
    installedSizeMB: 34,
    channels: ['atspi', 'wayland', 'shell'],
    requiresCapabilities: ['office-fonts'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 600,
      notes: '实测 600ms 冷启动，T0 CSV 转 PDF + T2 + T2.5 + T3 中文单元格输入通过。',
    },
    agentGuide: [
      '# LibreOffice Calc in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "libreoffice-calc", args: ["/workspace/sheet.xlsx"] })`',
      '- **Dual Mode**: GUI via Tier 2 / Tier 2.5 AT-SPI2 + `ui_type`, or headless CSV/XLSX conversion via `shell_exec`.',
    ].join('\n'),
  },
  {
    id: 'app-okular',
    category: 'work',
    kind: 'apt',
    title: 'Okular',
    subtitle: '专业 PDF 文档阅读、高亮批注与目录检索',
    runtimeLabel: '桌面应用',
    appId: 'okular',
    wmAppIds: ['org.kde.okular', 'okular'],
    pkg: 'okular',
    extraPackages: ['qt6-svg-plugins'],
    exec: 'okular',
    waylandEnv: { QT_QPA_PLATFORM: 'wayland', QT_QPA_PLATFORMTHEME: 'qt6ct', QT_LINUX_ACCESSIBILITY_ALWAYS_ON: '1' },
    installedSizeMB: 177,
    channels: ['atspi', 'wayland'],
    requiresCapabilities: ['office-fonts'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 454,
      notes: '实测 454ms 启动，T0 中文 PDF 渲染 + T2(60 节点) + T2.5 精准命中菜单；已联动 office-fonts 能力包补齐 breeze 图标主题。',
    },
    agentGuide: [
      '# Okular in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "okular", args: ["/workspace/paper.pdf"] })`',
      '- **Primary Channel**: Tier 2 / Tier 2.5 AT-SPI2 for menu bar, annotations (`F6`), and full-text search (`Ctrl+F`).',
    ].join('\n'),
  },

  // ── Engineering & Data (工程与数据) ───────────────────────────
  {
    id: 'app-vscode',
    category: 'dev',
    kind: 'deb-url',
    title: 'VS Code',
    subtitle: '现代代码编辑器与智能研发工作台',
    runtimeLabel: '桌面应用',
    featured: true,
    featuredRank: 5,
    accentGradient: 'linear-gradient(135deg, #0c4a6e 0%, #0284c7 52%, #38bdf8 100%)',
    appId: 'vscode',
    wmAppIds: ['com.microsoft.VSCode', 'code', 'code-url-handler'],
    pkg: 'code',
    artifactUrl: 'https://code.visualstudio.com/sha/download?build=stable&os=linux-deb-arm64',
    artifactUrls: {
      arm64: 'https://code.visualstudio.com/sha/download?build=stable&os=linux-deb-arm64',
      amd64:
        'https://vscode.download.prss.microsoft.com/dbazure/download/stable/fd90a6deb021003d28f232fd2199a70348aa3d28/code_1.149.0-1796167719_amd64.deb',
    },
    artifactSha256: 'e5615144459c865cf5689ac1cd11ed5507532c64aace93ab8eb2c185a2565f18',
    artifactSha256ByArch: {
      arm64: 'e5615144459c865cf5689ac1cd11ed5507532c64aace93ab8eb2c185a2565f18',
      amd64: '8a0c1d93050d34d35efee5814ac69b55f14ff175f5f05ebfde448850b0f3ad72',
    },
    exec: '/usr/share/code/code',
    launchArgs: [
      '--ozone-platform=wayland',
      '--enable-features=UseOzonePlatform',
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '/workspace',
    ],
    waylandEnv: { ELECTRON_OZONE_PLATFORM_HINT: 'wayland' },
    installedSizeMB: 416,
    channels: ['cdp', 'wayland', 'shell'],
    cdpPort: 9230,
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 2566,
      notes: '官方 ARM64 deb，实测 T0 /workspace 读写 + T1 CDP(9230) 51 节点 + 中文输入 + 单顶栏视觉全通过。',
    },
    agentGuide: [
      '# VS Code in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "vscode", args: ["/workspace"] })`',
      '- **Primary Channel**: Tier 0 (`shell_exec` / `workspace_files`) for code edits & tests + Tier 1 CDP (`cdpPort: 9230`) for live Diff review and editor actions.',
    ].join('\n'),
  },
  {
    id: 'app-marimo',
    category: 'dev',
    kind: 'local-service',
    title: 'marimo',
    subtitle: '纯 Python 响应式交互式数据分析笔记本',
    runtimeLabel: '本地服务',
    featured: true,
    featuredRank: 6,
    accentGradient: 'linear-gradient(135deg, #065f46 0%, #059669 55%, #34d399 100%)',
    appId: 'marimo',
    wmAppIds: ['chrome-127.0.0.1__-Default', 'marimo'],
    pipPackage: 'marimo',
    exec: '/opt/hi0-apps/user/bin/marimo',
    installedSizeMB: 45,
    channels: ['cdp', 'shell', 'wayland'],
    verification: {
      ...VERIFIED_LOCAL_SERVICE,
      coldStartMs: 1450,
      notes: 'SOP v2.0 实测通过：marimo 0.26.0 本地 127.0.0.1:2718 + Chromium 独立窗，T1 CDP 19 节点 + 动作 + 现代 UI 零缺陷。',
    },
    agentGuide: [
      '# marimo in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "marimo" })` (auto-starts local `127.0.0.1:2718` server on `/workspace`)',
      '- **Primary Channel**: Tier 0 (`workspace_files` writing pure `.py` marimo notebooks) + Tier 1 CDP (`ui_observe` / `ui_act`) for interactive UI widgets and live reactive plots.',
    ].join('\n'),
  },
  {
    id: 'app-jupyterlab',
    category: 'dev',
    kind: 'local-service',
    title: 'JupyterLab',
    subtitle: '交互式科学计算、模型实验与多内核数据工作台',
    runtimeLabel: '本地服务',
    appId: 'jupyterlab',
    wmAppIds: ['chrome-127.0.0.1__lab-Default', 'jupyterlab'],
    pipPackage: 'jupyterlab',
    exec: '/opt/hi0-apps/user/bin/jupyter-lab',
    installedSizeMB: 72,
    channels: ['cdp', 'shell', 'wayland'],
    requiresCapabilities: ['python-science'],
    verification: {
      ...VERIFIED_LOCAL_SERVICE,
      coldStartMs: 1820,
      notes: 'SOP v2.0 实测通过：JupyterLab 4.6.6 本地 127.0.0.1:8888/lab + Chromium 独立窗，T1 CDP 34 节点 + 动作 + /workspace 目录就绪。',
    },
    agentGuide: [
      '# JupyterLab in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "jupyterlab" })` (auto-starts local `127.0.0.1:8888/lab` on `/workspace`)',
      '- **Primary Channel**: Tier 1 CDP (`ui_observe` + `ui_act`) for notebooks + Tier 0 `shell_exec` for headless `jupyter execute` / Python scripts.',
    ].join('\n'),
  },
  {
    id: 'webapp-github',
    category: 'dev',
    kind: 'webapp',
    title: 'GitHub',
    subtitle: '代码托管、Pull Request 审阅与自动化流水线',
    runtimeLabel: '云端应用',
    appId: 'webapp-github',
    wmAppIds: ['chrome-github.com__login-Default', 'chrome-github.com__-Default'],
    url: 'https://github.com/login',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 910,
      notes: '实测通过：T1 CDP 50 节点与页面导航通过。',
    },
    agentGuide: [
      '# GitHub in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-github" })`',
      '- **Primary Channel**: Tier 1 CDP for PR / Issues / Actions review; pair with `git` in `shell_exec`.',
    ].join('\n'),
  },
  {
    id: 'webapp-hoppscotch',
    category: 'dev',
    kind: 'webapp',
    title: 'Hoppscotch',
    subtitle: '现代可视化接口调试、GraphQL 与 WebSocket 工作台',
    runtimeLabel: '云端应用',
    appId: 'webapp-hoppscotch',
    wmAppIds: ['chrome-hoppscotch.io__-Default'],
    url: 'https://hoppscotch.io',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 890,
      notes: '实测通过：自动匹配 T1 CDP 58 节点并切换 GraphQL 面板通过。',
    },
    agentGuide: [
      '# Hoppscotch in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-hoppscotch" })`',
      '- **Primary Channel**: Tier 1 CDP for REST / GraphQL / WebSocket requests.',
    ].join('\n'),
  },
  {
    id: 'app-dbeaver',
    category: 'dev',
    kind: 'deb-url',
    title: 'DBeaver CE',
    subtitle: '支持 PostgreSQL、MySQL 与 SQLite 的多源数据库工作台',
    runtimeLabel: '桌面应用',
    appId: 'dbeaver',
    wmAppIds: ['DBeaver', 'dbeaver'],
    pkg: 'dbeaver-ce',
    artifactUrl: 'https://dbeaver.io/files/dbeaver-ce_latest_arm64.deb',
    artifactUrls: {
      arm64: 'https://dbeaver.io/files/dbeaver-ce_latest_arm64.deb',
      amd64: 'https://github.com/dbeaver/dbeaver/releases/download/26.3.0/dbeaver-ce-26.3.0-linux-x86_64.deb',
    },
    artifactSha256: '4d0e72971c77138b8783dd8750b4764c3e8078677e863e37c2d060351f6e3932',
    artifactSha256ByArch: {
      arm64: '4d0e72971c77138b8783dd8750b4764c3e8078677e863e37c2d060351f6e3932',
      amd64: 'cfc1a3b7d62ecf98c1d5e270c7d0d7c68bded7576eeb3ad11a8aad23bf242189',
    },
    exec: '/usr/bin/dbeaver-ce',
    waylandEnv: { GDK_BACKEND: 'wayland', SWT_GTK3: '1' },
    installedSizeMB: 310,
    channels: ['atspi', 'wayland', 'shell'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 4166,
      notes: '官方 ARM64 deb，内置 JRE；首次启动需确认 Product Configuration 向导后进入主工作区。',
    },
    agentGuide: [
      '# DBeaver CE in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "dbeaver" })`',
      '- **Startup Wizard**: First launch shows `Product Configuration`; dismiss or finish via AT-SPI2 to open the main database navigator.',
      '- **Bulk Queries**: Prefer `shell_exec` (`sqlite3` / `psql` / Python) for scripted SQL; use DBeaver for ER diagrams and visual inspection.',
    ].join('\n'),
  },

  // ── Design & Creative (设计与创作) ────────────────────────────
  {
    id: 'webapp-figma',
    category: 'create',
    kind: 'webapp',
    title: 'Figma',
    subtitle: '界面设计、设计系统与前端开发标注协同平台',
    runtimeLabel: '云端应用',
    featured: true,
    featuredRank: 7,
    accentGradient: 'linear-gradient(135deg, #be185d 0%, #9333ea 52%, #2563eb 100%)',
    appId: 'webapp-figma',
    wmAppIds: [
      'chrome-www.figma.com__files_recents-and-sharing-Default',
      'chrome-www.figma.com__login-Default',
      'chrome-www.figma.com__-Default',
      'chrome-figma.com__-Default',
    ],
    url: 'https://www.figma.com/files/recents-and-sharing',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1020,
      notes: '实测通过：T1 CDP 50 节点与交互通过；复杂画布配合 human_takeover 审阅。',
    },
    agentGuide: [
      '# Figma in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-figma" })`',
      '- **Primary Channel**: Tier 1 CDP for Dev Mode inspection and design tokens; use `human_takeover({ kind: "login" })` for account sign-in.',
    ].join('\n'),
  },
  {
    id: 'webapp-canva',
    category: 'create',
    kind: 'webapp',
    title: 'Canva',
    subtitle: '营销海报、社媒配图与可视化演示快速设计平台',
    runtimeLabel: '云端应用',
    featured: true,
    featuredRank: 8,
    accentGradient: 'linear-gradient(135deg, #06b6d4 0%, #3b82f6 52%, #8b5cf6 100%)',
    appId: 'webapp-canva',
    wmAppIds: [
      'chrome-www.canva.com__login-Default',
      'chrome-www.canva.com__-Default',
      'chrome-canva.com__-Default',
    ],
    url: 'https://www.canva.com/login',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1110,
      notes: 'SOP v2.0 实测通过：T1 CDP 40 节点 + 动作通过 + 渐变/字体渲染清晰。',
    },
    agentGuide: [
      '# Canva in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-canva" })`',
      '- **Primary Channel**: Tier 1 CDP for template selection, text replacement, and multi-size export to `/workspace/downloads`.',
    ].join('\n'),
  },
  {
    id: 'webapp-excalidraw',
    category: 'create',
    kind: 'webapp',
    title: 'Excalidraw',
    subtitle: '手绘风格系统架构图、流程图与技术白板',
    runtimeLabel: '云端应用',
    appId: 'webapp-excalidraw',
    wmAppIds: ['chrome-excalidraw.com__-Default'],
    url: 'https://excalidraw.com',
    channels: ['cdp', 'canvas', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 820,
      notes: '实测通过：T1 选中矩形工具 + T3 拖拽绘制图形闭环通过。',
    },
    agentGuide: [
      '# Excalidraw in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-excalidraw" })`',
      '- **Primary Channel**: Tier 0 generate `.excalidraw` JSON in `/workspace` or Tier 1 CDP tool select + Tier 3 `ui_pointer` drawing.',
    ].join('\n'),
  },
  {
    id: 'webapp-miro',
    category: 'create',
    kind: 'webapp',
    title: 'Miro',
    subtitle: '跨团队在线白板、产品路线图与头脑风暴画布',
    runtimeLabel: '云端应用',
    appId: 'webapp-miro',
    wmAppIds: ['chrome-miro.com__app_dashboard_-Default', 'chrome-miro.com__-Default'],
    url: 'https://miro.com/app/dashboard/',
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_WEBAPP,
      coldStartMs: 1160,
      notes: 'SOP v2.0 实测通过：T1 CDP 40 节点 + 动作 + 清晰渲染通过。',
    },
    agentGuide: [
      '# Miro in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "webapp-miro" })`',
      '- **Primary Channel**: Tier 1 CDP for board navigation and sticky-note workflows; use `human_takeover` for login.',
    ].join('\n'),
  },
  {
    id: 'app-blender',
    category: 'create',
    kind: 'tarball',
    title: 'Blender',
    subtitle: '专业 3D 建模、材质雕刻、动画制作与离线渲染工作室',
    runtimeLabel: '桌面应用',
    appId: 'blender',
    wmAppIds: ['blender', 'org.blender.Blender'],
    artifactUrl:
      'https://github.com/lfdevs/blender-linux-arm64/releases/download/v5.1.0/blender-5.1.0-git20260325.ae6d847d66fa-aarch64.tar.gz',
    artifactUrls: {
      arm64:
        'https://github.com/lfdevs/blender-linux-arm64/releases/download/v5.1.0/blender-5.1.0-git20260325.ae6d847d66fa-aarch64.tar.gz',
      amd64: 'https://download.blender.org/release/Blender5.1/blender-5.1.0-linux-x64.tar.xz',
    },
    artifactSha256: 'a4927219950566af13572e72f31b5bcb8baf87190ee86a26e2572ce7fd059793',
    artifactSha256ByArch: {
      arm64: 'a4927219950566af13572e72f31b5bcb8baf87190ee86a26e2572ce7fd059793',
      amd64: '7f2475990613c8d4c7ac5697803fcf40d09541c1fd8c23936f4b07a169a920c7',
    },
    exec: '/opt/hi0-apps/opt/blender/blender',
    launchArgs: ['--no-window-frame'],
    waylandEnv: {
      LIBGL_ALWAYS_SOFTWARE: '1',
      GALLIUM_DRIVER: 'llvmpipe',
    },
    requiresCapabilities: ['graphics-3d'],
    installedSizeMB: 1154,
    channels: ['wayland', 'canvas', 'shell'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 2800,
      notes:
        'ARM64 静态发行版 Blender 5.1.0（glibc 2.28）静态解压至 /opt/hi0-apps/opt/blender，实测纯 Wayland 2x HiDPI + --no-window-frame 单标题栏零双关闭键，EEVEE 与 Cycles CPU（关闭 OIDN）无头渲染均通过。',
    },
    agentGuide: [
      '# Blender 5.1 in Hi0 Space',
      '',
      '- **Launch GUI**: `app_launch({ app: "blender", args: ["/workspace/scene.blend"] })` (pure Wayland via `graphics-3d` Mesa llvmpipe, single titlebar via `--no-window-frame`).',
      '- **Preferred Agent Workflow (Tier 0 Python CLI)**: Generate/modify scenes and render directly via `shell_exec`:',
      '  `blender --background --python /workspace/build_scene.py`',
      '- **Important Cycles CPU Tip**: In headless/ARM64 CPU Cycles scripts, set `scene.cycles.use_denoising = False` (avoids OIDN ARM64 SVE instruction fault) or use `BLENDER_EEVEE` / `BLENDER_WORKBENCH`.',
      '- **Visual Inspection**: Save renders into `/workspace/out/` and inspect via `ui_screenshot` or open the `.blend` live in GUI.',
    ].join('\n'),
  },
  {
    id: 'app-losslesscut',
    category: 'create',
    kind: 'tarball',
    title: 'LosslessCut',
    subtitle: '零重编码毫秒级无损音视频粗剪与片段导出工具',
    runtimeLabel: '桌面应用',
    appId: 'losslesscut',
    wmAppIds: ['losslesscut', 'no.mifi.losslesscut'],
    artifactUrl: 'https://github.com/mifi/lossless-cut/releases/download/v3.70.2/LosslessCut-linux-arm64.tar.bz2',
    artifactUrls: {
      arm64: 'https://github.com/mifi/lossless-cut/releases/download/v3.70.2/LosslessCut-linux-arm64.tar.bz2',
      amd64: 'https://github.com/mifi/lossless-cut/releases/download/v3.70.2/LosslessCut-linux-x64.tar.bz2',
    },
    artifactSha256: '309d551110e04c81c7eaecd93af55165cfb6118b0d5caa705f9f09ff9d00e970',
    artifactSha256ByArch: {
      arm64: '309d551110e04c81c7eaecd93af55165cfb6118b0d5caa705f9f09ff9d00e970',
      amd64: '6a5d36f92197a9c2af5cb9ff02d6bb5256ebec935950733f31a8ad02b47a2286',
    },
    exec: '/opt/hi0-apps/opt/losslesscut/losslesscut',
    launchArgs: [
      '--ozone-platform=wayland',
      '--enable-features=UseOzonePlatform',
      '--no-sandbox',
      '--disable-gpu-sandbox',
    ],
    waylandEnv: { ELECTRON_OZONE_PLATFORM_HINT: 'wayland' },
    installedSizeMB: 360,
    channels: ['cdp', 'wayland', 'shell'],
    cdpPort: 9234,
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 1008,
      notes: '官方 ARM64 v3.70.2 静态解压至 /opt/losslesscut，实测 1008ms 冷启动，T1 CDP(9234) 15 节点 + 动作 + 现代深色 UI 零缺陷。',
    },
    agentGuide: [
      '# LosslessCut in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "losslesscut", args: ["/workspace/input/video.mp4"] })`',
      '- **Primary Channel**: Tier 0 (`ffmpeg` / `.llc` segment list) + Tier 1 CDP (`cdpPort: 9234`) for fast stream-copy cuts into `/workspace/out/`.',
    ].join('\n'),
  },
  {
    id: 'app-inkscape',
    category: 'create',
    kind: 'apt',
    title: 'Inkscape',
    subtitle: '专业矢量插画、学术图表精修与图标绘制软件',
    runtimeLabel: '桌面应用',
    appId: 'inkscape',
    wmAppIds: ['org.inkscape.Inkscape', 'inkscape'],
    pkg: 'inkscape',
    exec: 'inkscape',
    waylandEnv: { GDK_BACKEND: 'wayland' },
    installedSizeMB: 214,
    channels: ['atspi', 'canvas', 'wayland', 'shell'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 1126,
      notes: '实测 1126ms 启动，T0 CLI 导出 PNG + T2(60 节点，支持 query 下推) + 中文 SVG 清晰零留白通过。',
    },
    agentGuide: [
      '# Inkscape in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "inkscape", args: ["/workspace/figure.svg"] })`',
      '- **Best Workflow**: Generate clean SVG via `workspace_files` (T0), convert via `inkscape --export-type=png` (T0), and inspect/refine live in GUI.',
    ].join('\n'),
  },
  {
    id: 'app-gimp',
    category: 'create',
    kind: 'apt',
    title: 'GIMP',
    subtitle: '专业图层修图、蒙版合成与多格式图像处理',
    runtimeLabel: '桌面应用',
    appId: 'gimp',
    wmAppIds: ['org.gimp.GIMP', 'gimp-3.0', 'gimp'],
    pkg: 'gimp',
    exec: 'gimp',
    waylandEnv: { GDK_BACKEND: 'wayland' },
    installedSizeMB: 174,
    channels: ['atspi', 'canvas', 'wayland', 'shell'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 3630,
      notes: 'GIMP 3.0 原生纯 Wayland，实测 T0 + T2 + T2.5 菜单 + T3 画布笔触全通过，单顶栏视觉清晰。',
    },
    agentGuide: [
      '# GIMP 3.0 in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "gimp", args: ["/workspace/image.png"] })`',
      '- **Primary Channel**: Tier 2 / Tier 2.5 AT-SPI2 for menus & dialogs + Tier 3 `ui_pointer` for canvas strokes; prefer Python Pillow in `shell_exec` for batch resizing.',
    ].join('\n'),
  },
  {
    id: 'app-libreoffice-impress',
    category: 'create',
    kind: 'apt',
    title: 'LibreOffice Impress',
    subtitle: '离线演示文稿制作、版式设计与幻灯片导出',
    runtimeLabel: '桌面应用',
    appId: 'libreoffice-impress',
    wmAppIds: ['libreoffice-impress', 'soffice', 'soffice.bin'],
    pkg: 'libreoffice-impress',
    extraPackages: ['libreoffice-gtk3', 'libreoffice-l10n-zh-cn'],
    exec: '/usr/bin/libreoffice',
    launchArgs: ['--impress', '--nologo', '--norestore'],
    waylandEnv: { GDK_BACKEND: 'wayland', SAL_USE_VCLPLUGIN: 'gtk3' },
    installedSizeMB: 24,
    channels: ['atspi', 'wayland', 'shell'],
    requiresCapabilities: ['office-fonts'],
    verification: {
      ...VERIFIED_LINUX_GUI,
      coldStartMs: 782,
      notes: '实测 782ms 冷启动，T2 + T2.5 菜单点击通过；联动 office-fonts 保障中英文幻灯片字体兼容。',
    },
    agentGuide: [
      '# LibreOffice Impress in Hi0 Space',
      '',
      '- **Launch**: `app_launch({ app: "libreoffice-impress", args: ["/workspace/deck.pptx"] })`',
      '- **Batch Export**: Use `libreoffice --headless --convert-to pdf` in `shell_exec` for zero-token PDF export.',
    ].join('\n'),
  },

  // ── Scenario Bundles (场景套件) ───────────────────────────────
  {
    id: 'bundle-office-collab',
    category: 'bundles',
    kind: 'bundle',
    title: '现代办公协作套件',
    subtitle: '飞书 · Google Workspace · Notion · 腾讯文档一键就绪',
    runtimeLabel: '场景套件',
    accentGradient: 'linear-gradient(135deg, #0077fa 0%, #0ea5e9 55%, #10b981 100%)',
    bundleAppIds: ['webapp-feishu', 'webapp-google-workspace', 'webapp-notion', 'webapp-qq-docs'],
    requiresCapabilities: ['office-fonts'],
    channels: ['cdp', 'wayland'],
    verification: {
      ...VERIFIED_BUNDLE,
      notes: '一线云端办公协作全家桶，全量走 T1 CDP + 办公兼容字体包。',
    },
    agentGuide: [
      '# Modern Office Collaboration Suite',
      '',
      '- Includes `webapp-feishu`, `webapp-google-workspace`, `webapp-notion`, and `webapp-qq-docs`.',
      '- Use `human_takeover({ kind: "login" })` once per service; sessions persist in the isolated browser profile.',
    ].join('\n'),
  },
  {
    id: 'bundle-fullstack-dev',
    category: 'bundles',
    kind: 'bundle',
    title: '全栈工程与数据套件',
    subtitle: 'VS Code · marimo · GitHub · Hoppscotch · DBeaver 一键就绪',
    runtimeLabel: '场景套件',
    accentGradient: 'linear-gradient(135deg, #0f172a 0%, #1d4ed8 56%, #0284c7 100%)',
    bundleAppIds: ['app-vscode', 'app-marimo', 'webapp-github', 'webapp-hoppscotch', 'app-dbeaver'],
    channels: ['cdp', 'atspi', 'shell', 'wayland'],
    verification: {
      ...VERIFIED_BUNDLE,
      notes: '覆盖编码、响应式数据笔记本、PR 审阅、API 调试与多源数据库管理。',
    },
    agentGuide: [
      '# Fullstack & Data Engineering Suite',
      '',
      '- Includes `vscode`, `marimo`, `webapp-github`, `webapp-hoppscotch`, and `dbeaver`.',
      '- Combine Tier 0 `shell_exec` builds/tests with Tier 1 CDP editor & notebook review.',
    ].join('\n'),
  },
  {
    id: 'bundle-research',
    category: 'bundles',
    kind: 'bundle',
    title: '科研文献与论文套件',
    subtitle: 'Zotero · Overleaf · JupyterLab · Okular 一键就绪',
    runtimeLabel: '场景套件',
    accentGradient: 'linear-gradient(135deg, #1d4ed8 0%, #4f46e5 52%, #7c3aed 100%)',
    bundleAppIds: ['app-zotero', 'webapp-overleaf', 'app-jupyterlab', 'app-okular'],
    requiresCapabilities: ['office-fonts', 'python-science'],
    channels: ['cdp', 'atspi', 'shell', 'wayland'],
    verification: {
      ...VERIFIED_BUNDLE,
      notes: '组合 Zotero 文献库、Overleaf 论文协作、JupyterLab 实验分析与 Okular 批注。',
    },
    agentGuide: [
      '# Research & Paper Writing Suite',
      '',
      '- Includes `zotero`, `webapp-overleaf`, `jupyterlab`, and `okular`.',
      '- Optional: enable `latex-publishing` capability pack for local Chinese XeLaTeX compilation.',
    ].join('\n'),
  },
  {
    id: 'bundle-creative-studio',
    category: 'bundles',
    kind: 'bundle',
    title: '视觉设计与内容创作套件',
    subtitle: 'Figma · Canva · Excalidraw · LosslessCut · GIMP 一键就绪',
    runtimeLabel: '场景套件',
    accentGradient: 'linear-gradient(135deg, #be185d 0%, #9333ea 52%, #2563eb 100%)',
    bundleAppIds: ['webapp-figma', 'webapp-canva', 'webapp-excalidraw', 'app-losslesscut', 'app-gimp'],
    channels: ['cdp', 'atspi', 'canvas', 'shell'],
    verification: {
      ...VERIFIED_BUNDLE,
      notes: '覆盖 UI 设计、营销出图、技术白板、无损视频粗剪与位图精修。',
    },
    agentGuide: [
      '# Visual Design & Content Studio',
      '',
      '- Includes `webapp-figma`, `webapp-canva`, `webapp-excalidraw`, `losslesscut`, and `gimp`.',
      '- Save exported graphics and trimmed clips into `/workspace/out/`.',
    ].join('\n'),
  },
];

export function findStoreItem(id: string): StoreAppSpecV2 | undefined {
  const clean = id.trim().toLowerCase();
  return STORE_CATALOG.find(
    (item) => item.id.toLowerCase() === clean || item.appId?.toLowerCase() === clean,
  );
}

export function buildStoreCatalogView(params: {
  apps: GuestAppInfo[];
  installedPythonPackages?: string[];
}): StoreCatalogItem[] {
  const installedAppMap = new Map<string, GuestAppInfo>();
  for (const app of params.apps) {
    if (app.installed) {
      installedAppMap.set(app.id.toLowerCase(), app);
    }
  }
  const installedPySet = new Set(
    (params.installedPythonPackages ?? []).map((p) => p.toLowerCase().replace(/_/g, '-')),
  );

  return STORE_CATALOG.map((item) => {
    let installed = false;
    if (item.kind === 'builtin') {
      installed = true;
    } else if (
      item.kind === 'webapp' ||
      item.kind === 'apt' ||
      item.kind === 'deb-url' ||
      item.kind === 'tarball' ||
      item.kind === 'local-service'
    ) {
      installed = Boolean(item.appId && installedAppMap.has(item.appId.toLowerCase()));
    } else if (item.kind === 'bundle') {
      const pyOk =
        !item.pythonPackages?.length ||
        item.pythonPackages.every((p) => installedPySet.has(p.toLowerCase().replace(/_/g, '-')));
      const appsOk =
        !item.webApps?.length ||
        item.webApps.every((w) => installedAppMap.has(w.id.toLowerCase()));
      const bundleSubOk =
        !item.bundleAppIds?.length ||
        item.bundleAppIds.every((subId) => {
          const sub = findStoreItem(subId);
          const key = (sub?.appId ?? subId).toLowerCase();
          return installedAppMap.has(key);
        });
      installed = pyOk && appsOk && bundleSubOk;
    }

    const launchable = Boolean(
      item.appId &&
        (item.kind === 'webapp' ||
          item.kind === 'apt' ||
          item.kind === 'deb-url' ||
          item.kind === 'tarball' ||
          item.kind === 'local-service' ||
          item.kind === 'builtin'),
    );
    const removable = Boolean(
      installed &&
        item.appId &&
        (item.kind === 'webapp' ||
          item.kind === 'apt' ||
          item.kind === 'deb-url' ||
          item.kind === 'tarball' ||
          item.kind === 'local-service'),
    );

    return {
      id: item.id,
      category: item.category,
      kind: item.kind,
      title: item.title,
      subtitle: item.subtitle,
      runtimeLabel: item.runtimeLabel,
      badge: item.runtimeLabel,
      featured: Boolean(item.featured),
      ...(typeof item.featuredRank === 'number' ? { featuredRank: item.featuredRank } : {}),
      ...(item.accentGradient ? { accentGradient: item.accentGradient } : {}),
      ...(item.screenshots?.length ? { screenshots: item.screenshots } : {}),
      channels: [...item.channels],
      verification: item.verification,
      hasAgentGuide: Boolean(item.agentGuide.trim()),
      ...(item.appId ? { appId: item.appId } : {}),
      ...(item.wmAppIds?.length ? { wmAppIds: [...item.wmAppIds] } : {}),
      ...(item.url ? { url: item.url } : {}),
      ...(item.pkg ? { pkg: item.pkg } : {}),
      ...(typeof item.installedSizeMB === 'number' ? { installedSizeMB: item.installedSizeMB } : {}),
      ...(item.bundleAppIds?.length ? { bundleAppIds: [...item.bundleAppIds] } : {}),
      ...(item.requiresCapabilities?.length ? { requiresCapabilities: [...item.requiresCapabilities] } : {}),
      ...(item.pythonPackages ? { pythonPackages: item.pythonPackages } : {}),
      ...(item.webApps ? { webApps: item.webApps } : {}),
      installed,
      launchable,
      removable,
    };
  });
}

export function collectRequiredCapabilities(item: StoreAppSpecV2): CapabilityPackId[] {
  const out: CapabilityPackId[] = [];
  const seen = new Set<CapabilityPackId>();
  const add = (id: CapabilityPackId) => {
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  };
  for (const cid of item.requiresCapabilities ?? []) {
    add(cid);
  }
  if (item.kind === 'bundle' && item.bundleAppIds?.length) {
    for (const subId of item.bundleAppIds) {
      const sub = findStoreItem(subId);
      if (sub) {
        for (const cid of sub.requiresCapabilities ?? []) {
          add(cid);
        }
      }
    }
  }
  return out;
}

export function computeCapabilitiesInUse(apps: readonly GuestAppInfo[]): Record<string, string[]> {
  const installedIds = new Set(
    apps.filter((a) => a.installed).map((a) => a.id.toLowerCase()),
  );
  const inUse: Record<string, string[]> = {};
  for (const item of STORE_CATALOG) {
    if (item.kind === 'bundle' || !item.appId || !item.requiresCapabilities?.length) continue;
    if (!installedIds.has(item.appId.toLowerCase())) continue;
    for (const capId of item.requiresCapabilities) {
      if (!inUse[capId]) inUse[capId] = [];
      inUse[capId].push(item.title);
    }
  }
  return inUse;
}

export function resolveStoreItemArtifact(
  item: Pick<StoreAppSpecV2, 'artifactUrl' | 'artifactUrls' | 'artifactSha256' | 'artifactSha256ByArch'>,
  guestArch: 'arm64' | 'amd64' = 'arm64',
): { artifactUrl?: string; artifactSha256?: string } {
  const artifactUrl = item.artifactUrls?.[guestArch] ?? item.artifactUrl;
  const artifactSha256 =
    item.artifactSha256ByArch?.[guestArch] ?? (guestArch === 'arm64' ? item.artifactSha256 : undefined);
  return {
    ...(artifactUrl ? { artifactUrl } : {}),
    ...(artifactSha256 ? { artifactSha256 } : {}),
  };
}
