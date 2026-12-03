import rawTokens from '../../../../packages/design-system/tokens.json';

export interface BrandAttributeTriad {
  id: string;
  name: string;
  en: string;
  summary: string;
  copy: string;
  design: string;
  agentBehavior: string;
}

export interface EcosystemNode {
  id: string;
  title: string;
  subtitle: string;
  layer: 'core' | 'runtime' | 'protocol' | 'surface';
  children?: string[];
}

export interface OpticalRule {
  mode: 'light' | 'dark';
  name: string;
  metaphor: string;
  canvas: string;
  surface: string;
  edge: string;
  shadow: string;
  hoverPhysics: string;
  cssSnippet: string;
}

export interface SurfaceTokenItem {
  token: string;
  name: string;
  light: string;
  dark: string;
  role: string;
}

export interface BrandChapter {
  num: string;
  id: string;
  title: string;
  en: string;
  summary: string;
}

export interface InkScaleItem {
  token: string;
  name: string;
  light: string;
  dark: string;
  ratio: string;
  role: string;
}

export interface SignalTokenItem {
  token: string;
  name: string;
  light: string;
  dark: string;
  role: string;
}

export interface TypographySpecimen {
  role: string;
  token: string;
  size: string;
  weight: number;
  leading: string;
  sample: string;
  mono?: boolean;
}

export interface RadiusTokenItem {
  token: string;
  px: string;
  label: string;
  usage: string;
}

export interface SsotTargetItem {
  id: string;
  name: string;
  output: string;
  role: string;
}

export interface DynamicIslandStateSpec {
  id: 'ready' | 'working' | 'human' | 'locked';
  label: string;
  trigger: string;
  handback: string;
  visual: string;
}

export interface AppSkeletonSpec {
  id: string;
  name: string;
  en: string;
  apps: string[];
  structure: string;
}

export interface WordmarkLockup {
  id: 'light' | 'dark' | 'accent';
  name: string;
  ink: string;
  background: string;
  usage: string;
}

export const HI0_WORDMARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="44 26 239 134" fill="none" role="img" aria-label="Hi0">
  <g fill="currentColor">
    <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
    <rect x="160" y="72" width="24" height="76" rx="12" />
    <circle cx="172" cy="48.5" r="13.5" />
    <path fill-rule="evenodd" d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z" />
  </g>
</svg>`;

const light = rawTokens.themes.light;
const dark = rawTokens.themes.dark;

const CLOUD_CSS_SNIPPET = `/* Hi0 Cloud Surface (Light) */
background: ${light.surface.card};
border: 1px solid rgb(26 48 69 / 3.5%);
border-radius: ${rawTokens.radius.xl};
box-shadow:
  inset 0 1px 0 rgb(255 255 255 / 90%),
  0 3px 8px rgb(26 48 69 / 2.5%),
  0 26px 72px rgb(26 48 69 / 6.8%);`;

const ABYSS_CSS_SNIPPET = `/* Hi0 Abyss Surface (Dark — Zero-Bleed Single Rim) */
background:
  radial-gradient(72% 85% at 50% -18%, rgb(196 226 248 / 4%), transparent 68%),
  linear-gradient(180deg, #0C1016 0%, #080A0E 100%);
border: 0;
border-radius: ${rawTokens.radius.xl};
box-shadow:
  inset 0 1px 0 rgb(196 226 248 / 13%),
  inset 0 0 0 1px rgb(196 226 248 / 5.5%),
  0 0 0 0.5px rgb(0 0 0 / 72%),
  0 14px 36px rgb(0 0 0 / 78%),
  0 34px 82px rgb(0 0 0 / 88%);`;

const CHAPTERS: BrandChapter[] = [
  {
    num: '01',
    id: 'strategy',
    title: '品牌策略与云海材质',
    en: 'Strategy & Identity',
    summary: '品牌特质三元矩阵、Hi0 几何字标构造与云海双生定调。',
  },
  {
    num: '02',
    id: 'architecture',
    title: '标志、生态与光影',
    en: 'Ecosystem & Optics',
    summary: 'OS 四层生态架构树、云感大气漫射与深海 14% 顶光沿法则。',
  },
  {
    num: '03',
    id: 'foundations',
    title: '色彩、字体与图标系统',
    en: 'Color, Type & Icons',
    summary: '双主题表面阶梯、WCAG AA 文字、原生字体栈、流光焦点与 11 枚无底座实心图标。',
  },
  {
    num: '04',
    id: 'system',
    title: '组件、OS 骨架与 Agent 接入',
    en: 'Components, Shells & SSOT',
    summary: '标准控件、灵动岛四态、Foot PTY、4 端 SSOT 编译管线与双读协议入口。',
  },
];

const ATTRIBUTES: BrandAttributeTriad[] = [
  {
    id: 'quiet',
    name: '克制',
    en: 'Quiet',
    summary: '删掉一切冗余装饰与解释文案，让内容与现场成为主角。',
    copy: '零标语、零重复副标题；仅保留必要输入标签、状态、错误与无障碍信息。',
    design: '靠比例、对齐与留白建立秩序；默认绝对静谧，仅在悬停或执行瞬间点亮焦点。',
    agentBehavior: '不刷屏输出底层日志；仅在阶段切换或需人类决断时给出结构化提示。',
  },
  {
    id: 'cloud-abyss',
    name: '云海双生',
    en: 'Cloud & Abyss',
    summary: '亮色如高空云纸，暗色如万米墨渊，宿主机与容器实时同源换肤。',
    copy: '双主题采用同一语义层级，不依赖颜色单独承载关键状态。',
    design: 'Light 以 3.5% 冷雾边与双层冷影代边；Dark 以 14% 冷月白顶光沿托出黑曜石静面。',
    agentBehavior: '通过 /sdk/hi0-app.css 与 tokens.json 自动继承双主题，禁止硬编码死黑或脏玻璃。',
  },
  {
    id: 'sculpted-tactility',
    name: '器物实感',
    en: 'Sculpted Tactility',
    summary: '无底座立体实心器物与主机级精准微动，一眼看懂、触手可及。',
    copy: '窗口左上角永远固定「图标 + 应用名」，居中胶囊纯图标零文字。',
    design: '图标无外框底板、无空心细线；统一左上柔光与光学居中，页内平滑展开拒绝丑弹窗。',
    agentBehavior: '严格遵循 3 套 OS 应用骨架，复用官方 <AppIcon /> 与标准控件原语。',
  },
  {
    id: 'frictionless-agency',
    name: '无感协作',
    en: 'Frictionless Agency',
    summary: '人类与外部 AI Agent 共处同一 120 FPS 真实空间，控制权零摩擦流转。',
    copy: '阶段有据、进度不编造；安全锁定时明确对象、范围与后果。',
    design: '灵动岛四态（就绪 / 执行中 / 人工接管 / 安全锁定）原位流转，当前操作窗口柔亮流光。',
    agentBehavior: '点击画面 0ms 交权，闲置 3–5 秒静默交回；交回时强制刷新 epoch，支付与敏感操作锁定人工确认。',
  },
];

const ECOSYSTEM: EcosystemNode[] = [
  {
    id: 'hi0-os',
    title: 'Hi0 OS',
    subtitle: '人类与外部 AI Agent 共处的独立隔离桌面操作系统',
    layer: 'core',
    children: ['hi-space', 'app-runtime', 'mcp-protocol', 'native-apps'],
  },
  {
    id: 'hi-space',
    title: 'Hi Space',
    subtitle: '2D 桌面与会话 · 灵动岛四态 · Hi Tap',
    layer: 'surface',
    children: ['2D 桌面空间', 'Agent 灵动岛', 'Hi Tap 触感入口'],
  },
  {
    id: 'app-runtime',
    title: 'App Runtime',
    subtitle: 'wland + CDP + AT-SPI · 120 FPS 容器隔离',
    layer: 'runtime',
    children: ['wland-hub 会话仲裁', '四级语义 / 视觉路由', '隔离 Linux 容器'],
  },
  {
    id: 'mcp-protocol',
    title: 'MCP Protocol',
    subtitle: '标准 MCP 接入 Claude Code / Codex / Cursor / Antigravity',
    layer: 'protocol',
    children: ['12 个正交工具', '0ms 人类接管', 'Epoch 围栏失效'],
  },
  {
    id: 'native-apps',
    title: 'Native & Container Apps',
    subtitle: 'GTK4 / Foot PTY / WebApp SDK · SSOT 实时同步换肤',
    layer: 'surface',
    children: ['GTK4 / GTK3 原生应用', 'Wayland Foot PTY', 'WebApp SDK (/sdk/hi0-app.css)'],
  },
];

const OPTICAL_RULES: { light: OpticalRule; dark: OpticalRule } = {
  light: {
    mode: 'light',
    name: 'Light · 高空云感（Cloud）',
    metaphor: '纯白云面悬浮于冷雾画布，以双层冷空气漫射影代边，零厚框、零脏毛玻璃。',
    canvas: light.surface.canvas,
    surface: light.surface.card,
    edge: '1px solid rgb(26 48 69 / 3.5%) + inset top rim 90% white',
    shadow: light.shadow.raised,
    hoverPhysics: '轻浮抬升 + Switch 2 悬停流光边（平时绝对安静）',
    cssSnippet: CLOUD_CSS_SNIPPET,
  },
  dark: {
    mode: 'dark',
    name: 'Dark · 万米深海（Abyss）',
    metaphor: '黑曜石静面沉于深渊底色，仅最顶缘落 14% 冷月白海面顶光沿，侧底隐入墨渊。',
    canvas: dark.surface.canvas,
    surface: `${dark.surface.card} (#0C1016 → #080A0E)`,
    edge: 'top rim rgb(196 226 248 / 14%), sides fade 4.5% → 2%',
    shadow: dark.shadow.raised,
    hoverPhysics: '水下阻尼轻浮 + 顶光微亮 + Switch 2 悬停流光边',
    cssSnippet: ABYSS_CSS_SNIPPET,
  },
};

const SURFACE_LADDER: SurfaceTokenItem[] = [
  {
    token: '--hi0-canvas',
    name: 'Canvas',
    light: light.surface.canvas,
    dark: dark.surface.canvas,
    role: '云雾底 / 深渊主画布',
  },
  {
    token: '--hi0-chrome',
    name: 'Chrome',
    light: light.surface.chrome,
    dark: dark.surface.chrome,
    role: '标题栏 / GTK4 顶栏',
  },
  {
    token: '--hi0-sidebar',
    name: 'Sidebar',
    light: light.surface.sidebar,
    dark: dark.surface.sidebar,
    role: '220px 导航侧栏',
  },
  {
    token: '--hi0-sunken',
    name: 'Sunken',
    light: light.surface.sunken,
    dark: dark.surface.sunken,
    role: '输入框 / 分段凹槽',
  },
  {
    token: '--hi0-card',
    name: 'Card',
    light: light.surface.card,
    dark: dark.surface.card,
    role: '云面 / 墨渊卡片',
  },
  {
    token: '--hi0-control',
    name: 'Control',
    light: light.surface.control,
    dark: dark.surface.control,
    role: '按钮 / 选中胶囊',
  },
];

const INK_SCALE: InkScaleItem[] = [
  {
    token: '--hi0-ink-strong',
    name: 'Strong',
    light: light.ink.strong,
    dark: dark.ink.strong,
    ratio: '17:1',
    role: '标题与选中态',
  },
  {
    token: '--hi0-ink',
    name: 'Primary',
    light: light.ink.primary,
    dark: dark.ink.primary,
    ratio: '14:1',
    role: '正文与核心控件',
  },
  {
    token: '--hi0-ink-secondary',
    name: 'Secondary',
    light: light.ink.secondary,
    dark: dark.ink.secondary,
    ratio: '6.3:1',
    role: '次级说明与标签',
  },
  {
    token: '--hi0-ink-tertiary',
    name: 'Tertiary',
    light: light.ink.tertiary,
    dark: dark.ink.tertiary,
    ratio: '4.5:1',
    role: '元信息与占位符',
  },
];

const SIGNALS: SignalTokenItem[] = [
  {
    token: '--hi0-accent',
    name: 'System Blue',
    light: light.accent.base,
    dark: dark.accent.base,
    role: '主动作 / 激活态',
  },
  {
    token: '--hi0-success',
    name: 'Success',
    light: light.signal.success,
    dark: dark.signal.success,
    role: '在线 / 就绪',
  },
  {
    token: '--hi0-warning',
    name: 'Warning',
    light: light.signal.warning,
    dark: dark.signal.warning,
    role: '安全锁定 / 警示',
  },
  {
    token: '--hi0-danger',
    name: 'Danger',
    light: light.signal.danger,
    dark: dark.signal.danger,
    role: '危险 / 报错',
  },
];

const TYPOGRAPHY = {
  fontUi: rawTokens.typography.fontUi,
  fontDisplay: rawTokens.typography.fontDisplay,
  fontMono: rawTokens.typography.fontMono,
  containerFonts: ['Inter', 'Noto Sans CJK SC', 'JetBrains Mono'],
  scale: rawTokens.typography.scale,
  leading: rawTokens.typography.leading,
  specimens: [
    {
      role: 'Display',
      token: '--hi0-text-display',
      size: '34px / 700',
      weight: 700,
      leading: rawTokens.typography.leading.tight,
      sample: 'Hi0 Agent OS',
    },
    {
      role: 'Section',
      token: '--hi0-text-section',
      size: '22px / 650',
      weight: 650,
      leading: rawTokens.typography.leading.tight,
      sample: '云海双生表面与色彩阶梯',
    },
    {
      role: 'Title',
      token: '--hi0-text-title',
      size: '18px / 600',
      weight: 600,
      leading: rawTokens.typography.leading.ui,
      sample: '日常主线 · 设置分组',
    },
    {
      role: 'Body',
      token: '--hi0-text-body',
      size: '15px / 400',
      weight: 400,
      leading: rawTokens.typography.leading.body,
      sample: '面向人类与外部 AI Agent 共处的独立隔离桌面。',
    },
    {
      role: 'Control',
      token: '--hi0-text-control',
      size: '13px / 500',
      weight: 500,
      leading: rawTokens.typography.leading.ui,
      sample: '打开终端 · 实时同步',
    },
    {
      role: 'Mono',
      token: '--font-mono',
      size: '12.5px / 500',
      weight: 500,
      leading: rawTokens.typography.leading.ui,
      sample: 'pnpm design:build && pnpm design:check',
      mono: true,
    },
  ] as TypographySpecimen[],
};

const RADIUS_SCALE: RadiusTokenItem[] = [
  { token: '--hi0-radius-xs', px: rawTokens.radius.xs, label: '徽章', usage: '状态标签、小徽章' },
  { token: '--hi0-radius-sm', px: rawTokens.radius.sm, label: '按钮 / 输入', usage: '按钮、输入框、分段滑块' },
  { token: '--hi0-radius-md', px: rawTokens.radius.md, label: '局部面板', usage: '下拉抽屉、局部工具面板' },
  { token: '--hi0-radius-lg', px: rawTokens.radius.lg, label: '中级容器', usage: '设置分组、子窗口卡片' },
  { token: '--hi0-radius-xl', px: rawTokens.radius.xl, label: '云海卡片', usage: '主工作面卡片、悬浮 Dock' },
  { token: '--hi0-radius-pill', px: '999px', label: '胶囊 / 灵动岛', usage: '灵动岛、窗口胶囊、开关轨道' },
];

const WORDMARK = {
  viewBox: '44 26 239 134',
  clearspace: '四周安全留白 ≥ 0.5× 字高',
  minHeightPx: 18,
  overshoot: '+2.2% 光学超调（0 顶底微越 H 基线，视觉等高）',
  svg: HI0_WORDMARK_SVG,
  lockups: [
    {
      id: 'light',
      name: '云感浅色',
      ink: light.ink.primary,
      background: light.surface.canvas,
      usage: 'Light Cloud 画布与纯白云面',
    },
    {
      id: 'dark',
      name: '深海暗色',
      ink: dark.ink.primary,
      background: dark.surface.canvas,
      usage: 'Dark Abyss 画布与墨渊卡片',
    },
    {
      id: 'accent',
      name: '系统蓝反白',
      ink: light.accent.on,
      background: light.accent.base,
      usage: '系统主动作蓝品牌条与反白场景',
    },
  ] as WordmarkLockup[],
};

const ICON_RULES: string[] = [
  '零通用底座（Zero Base Plate）：严禁外层白框、灰框或统一超椭圆底板，直接呈现器物轮廓本身。',
  '饱满实心立体质感：使用哑光体量渐变 + 统一左上柔和顶光与极细棱线，严禁单薄空心细线稿。',
  '标准画布：透明 64×64 viewBox，4–6px 光学外留白，确保 18px / 32px / 48px / 64px 全尺寸清晰可辨。',
  '严格光学居中：非对称器物按视觉质心对齐（如 Videos 播放三角质心定位于 (31.85, 32.0)）。',
  '全链路单一复用：Dock、启动台、窗口 18px 标题栏、App Store 与灵动岛全部复用同一个 <AppIcon />。',
];

const MUST_RULES: string[] = [
  '删除一切不必要的次级标签、标语与冗余说明文案，让布局与交互层级自解释。',
  '所有色彩、表面阶梯、字体、圆角与终端 ANSI 均以 packages/design-system/tokens.json 为唯一真相源。',
  '浅色云感（#F2F5F9 / #FFFFFF）与暗色深海（#05070A / #0B0E13 + 14% 顶光沿）作为双一等公民实时同步。',
  '所有交互块平时绝对安静；仅在 :hover / :focus-visible 或 Agent 实时操作当前窗口时点亮 Switch 2 流光边。',
  '窗口左上角固定「图标 + 应用名」，居中悬浮胶囊纯图标零文字，右上角仅保留 — □ × 三键。',
  '优先页内平滑展开（如灵动岛原位抽屉），避免阻断式居中遮罩弹窗；正文满足 WCAG AA（≥ 4.5:1）。',
];

const MUST_NOT_RULES: string[] = [
  '严禁大面积暗黑脏毛玻璃、塑料厚白边、泛蓝科技风背景或纯黑死平面。',
  '严禁默认常驻彩虹流光边框，或无真实业务含义的呼吸/漂浮/粒子动画。',
  '严禁给系统图标套通用白框/圆角矩形底座，或使用单薄空心线框替代实心器物图标。',
  '严禁在无数值证据时伪造进度百分比，或在安全锁定态下自动交回 Agent 控制权。',
  '严禁将宿主机商业闭源字体打包拷入 Linux 容器镜像（容器统一使用 Inter + Noto Sans CJK SC + JetBrains Mono）。',
  '严禁在组件或应用中硬编码脱离 tokens.json 的散落色值，或堆砌重复标语与冗余说明文案。',
];

const DYNAMIC_ISLAND_STATES: DynamicIslandStateSpec[] = [
  {
    id: 'ready',
    label: '就绪（Ready）',
    trigger: '默认待命，已授权 Agent 可随时协作',
    handback: '无需人类手动点「交回」',
    visual: '极简安静胶囊 + 绿色状态点，无流光边框',
  },
  {
    id: 'working',
    label: '执行中（Working）',
    trigger: '外部或内置 Agent 正在实时操作窗口',
    handback: '操作完成立即收敛回 Ready；支持一键「接管」',
    visual: '平滑拉宽 + Switch 2 极细流光边，展示「Agent · 窗口 · 动作」',
  },
  {
    id: 'human',
    label: '人工接管（Human）',
    trigger: '人类点击任意真实软件画面，0ms 立即生效',
    handback: '切离 Hi0 窗口或闲置 3–5 秒自动静默交回并递增 epoch',
    visual: '清晰人工控制提示，不抢键鼠焦点',
  },
  {
    id: 'locked',
    label: '安全锁定（Locked）',
    trigger: '触发 login / 2FA / captcha / 支付 或人类手动锁定',
    handback: '绝不自动交回，必须人类显式确认解除',
    visual: '锁形图标 + 警示色胶囊，明确对象与范围',
  },
];

const SKELETONS: AppSkeletonSpec[] = [
  {
    id: 'navigation-split',
    name: '侧栏导航型',
    en: 'Navigation Split View',
    apps: ['Settings', 'Files', 'Notes', 'Store', 'Guide'],
    structure: '左侧 220px --hi0-sidebar + 右侧主内容区 + 44px 工具顶栏',
  },
  {
    id: 'canvas-studio',
    name: '画布工作台型',
    en: 'Canvas / Studio Workspace',
    apps: ['你画我猜', 'Preview', 'Videos'],
    structure: '大画布为主角 + 底部悬浮哑光工具胶囊 + 右侧按需展开记录抽屉',
  },
  {
    id: 'native-pty',
    name: '精密终端型',
    en: 'Native PTY Utility',
    apps: ['Terminal'],
    structure: 'Hi0 统一窗口壳内直接承载 Wayland Foot PTY，实时响应 SIGUSR1/2 双主题换肤',
  },
];

const SSOT_TARGETS: SsotTargetItem[] = [
  {
    id: 'host-shell',
    name: 'Host Shell & Arc',
    output: 'apps/space-console/src/styles/generated-tokens.css',
    role: '宿主机外壳与 .arc-ui 语义变量',
  },
  {
    id: 'linux-gtk',
    name: 'Linux GTK4 / GTK3',
    output: 'container/configs/gtk-4.0-{light,dark}.css',
    role: '容器原生应用实时同步换肤',
  },
  {
    id: 'wayland-foot',
    name: 'Wayland Foot PTY',
    output: 'container/configs/foot-{light,dark}.ini',
    role: '双主题 ANSI 配色与 SIGUSR1/2 热切换',
  },
  {
    id: 'webapp-sdk',
    name: 'WebApp SDK',
    output: 'container/configs/hi0-app.css (/sdk/hi0-app.css)',
    role: '一行 <link> 继承 Hi0 表面、控件与双主题',
  },
];

export const HI0_BRAND_SPEC = {
  version: rawTokens.meta.version as '2.0.0',
  updatedAt: '2026-12',
  name: rawTokens.meta.name,
  shortName: rawTokens.meta.shortName,
  northStar: rawTokens.meta.northStar,
  signature: {
    iridescentStops: rawTokens.signature.iridescentStops,
    iridescentGradient: rawTokens.signature.iridescentGradient,
    glassBlur: rawTokens.signature.glassBlur,
  },
  endpoints: {
    portal: '/?design-system=1',
    agentPortal: '/?design-system=1&mode=agent',
    markdown: '/brand.md',
    json: '/brand.json',
    webappSdkCss: '/sdk/hi0-app.css',
    tokensSource: 'packages/design-system/tokens.json',
  },
  chapters: CHAPTERS,
  attributes: ATTRIBUTES,
  ecosystem: ECOSYSTEM,
  opticalRules: OPTICAL_RULES,
  wordmark: WORDMARK,
  surfaceLadder: SURFACE_LADDER,
  inkScale: INK_SCALE,
  signals: SIGNALS,
  typography: TYPOGRAPHY,
  radiusScale: RADIUS_SCALE,
  layout: rawTokens.layout,
  space: rawTokens.space,
  motion: rawTokens.motion,
  iconRules: ICON_RULES,
  systemIcons: [
    'Launcher',
    'Settings',
    'Store',
    'Guide',
    'Files',
    'Terminal',
    'Videos',
    'Notes',
    'Preview',
    'Calculator',
    '你画我猜',
  ],
  dynamicIslandStates: DYNAMIC_ISLAND_STATES,
  skeletons: SKELETONS,
  mustRules: MUST_RULES,
  mustNotRules: MUST_NOT_RULES,
  ssotTargets: SSOT_TARGETS,
} as const;

export function renderAgentMarkdownSpec(): string {
  const attributeRows = HI0_BRAND_SPEC.attributes
    .map((a) => `| **${a.name} (${a.en})** | ${a.copy} | ${a.design} | ${a.agentBehavior} |`)
    .join('\n');

  const surfaceRows = HI0_BRAND_SPEC.surfaceLadder
    .map((s) => `| \`${s.token}\` | ${s.name} | \`${s.light}\` | \`${s.dark}\` | ${s.role} |`)
    .join('\n');

  const inkRows = HI0_BRAND_SPEC.inkScale
    .map((i) => `| \`${i.token}\` | ${i.name} | \`${i.light}\` | \`${i.dark}\` | ${i.ratio} | ${i.role} |`)
    .join('\n');

  const signalRows = HI0_BRAND_SPEC.signals
    .map((s) => `| \`${s.token}\` | ${s.name} | \`${s.light}\` | \`${s.dark}\` | ${s.role} |`)
    .join('\n');

  const radiusRows = HI0_BRAND_SPEC.radiusScale
    .map((r) => `| \`${r.token}\` | \`${r.px}\` | ${r.label} | ${r.usage} |`)
    .join('\n');

  const islandRows = HI0_BRAND_SPEC.dynamicIslandStates
    .map((d) => `| \`${d.id}\` | ${d.label} | ${d.trigger} | ${d.handback} |`)
    .join('\n');

  const skeletonRows = HI0_BRAND_SPEC.skeletons
    .map((sk) => `| **${sk.name}** (${sk.en}) | ${sk.apps.join(' / ')} | ${sk.structure} |`)
    .join('\n');

  const ssotRows = HI0_BRAND_SPEC.ssotTargets
    .map((t) => `| ${t.name} | \`${t.output}\` | ${t.role} |`)
    .join('\n');

  const ecosystemLines = HI0_BRAND_SPEC.ecosystem
    .filter((n) => n.id !== 'hi0-os')
    .map((n) => `- **${n.title}** (\`${n.layer}\`): ${n.subtitle} — ${(n.children ?? []).join(' · ')}`)
    .join('\n');

  const iconRuleLines = HI0_BRAND_SPEC.iconRules.map((r) => `- ${r}`).join('\n');
  const mustLines = HI0_BRAND_SPEC.mustRules.map((r) => `- MUST: ${r}`).join('\n');
  const mustNotLines = HI0_BRAND_SPEC.mustNotRules.map((r) => `- MUST NOT: ${r}`).join('\n');

  return `# Hi0 Design System & Brand Specification (HIG v${HI0_BRAND_SPEC.version})

> Machine-readable & Agent-ready specification for Claude Code, Codex, Cursor, and Antigravity.
> - **North Star**: ${HI0_BRAND_SPEC.northStar}
> - **Version**: ${HI0_BRAND_SPEC.version} (${HI0_BRAND_SPEC.updatedAt})
> - **SSOT Source**: \`${HI0_BRAND_SPEC.endpoints.tokensSource}\`
> - **Endpoints**: Human Portal \`${HI0_BRAND_SPEC.endpoints.portal}\` | Agent View \`${HI0_BRAND_SPEC.endpoints.agentPortal}\` | Markdown \`${HI0_BRAND_SPEC.endpoints.markdown}\` | JSON \`${HI0_BRAND_SPEC.endpoints.json}\`

---

## 1. Brand Attributes Triad (Copy × Design × Agency)

| Trait | Copy 文案 | Design 界面 | Agent Behavior 行为 |
| --- | --- | --- | --- |
${attributeRows}

---

## 2. Cloud & Abyss Optical Physics

### Light · Cloud Surface (高空云感)
- **Canvas**: \`${HI0_BRAND_SPEC.opticalRules.light.canvas}\` | **Card Surface**: \`${HI0_BRAND_SPEC.opticalRules.light.surface}\`
- **Edge**: ${HI0_BRAND_SPEC.opticalRules.light.edge}
- **Hover Physics**: ${HI0_BRAND_SPEC.opticalRules.light.hoverPhysics}

\`\`\`css
${HI0_BRAND_SPEC.opticalRules.light.cssSnippet}
\`\`\`

### Dark · Abyss Surface (万米深海)
- **Canvas**: \`${HI0_BRAND_SPEC.opticalRules.dark.canvas}\` | **Card Surface**: \`${HI0_BRAND_SPEC.opticalRules.dark.surface}\`
- **Edge**: ${HI0_BRAND_SPEC.opticalRules.dark.edge}
- **Hover Physics**: ${HI0_BRAND_SPEC.opticalRules.dark.hoverPhysics}

\`\`\`css
${HI0_BRAND_SPEC.opticalRules.dark.cssSnippet}
\`\`\`

### Switch 2 Hover-Only Iridescent Focus
- **Gradient**: \`${HI0_BRAND_SPEC.signature.iridescentGradient}\`
- **Stops**: \`${HI0_BRAND_SPEC.signature.iridescentStops.join(' -> ')}\`
- **Rule**: Quiet at rest. Reveal only on \`:hover\` / \`:focus-visible\` or when an Agent is actively operating the target window/Dynamic Island.

---

## 3. Color Tokens (Surface Ladder, Ink Scale & Signals)

### Surface Ladder
| CSS Token | Layer | Light (Cloud) | Dark (Abyss) | Role |
| --- | --- | --- | --- | --- |
${surfaceRows}

### Ink Scale (WCAG AA Verified)
| CSS Token | Level | Light | Dark | Contrast | Role |
| --- | --- | --- | --- | --- | --- |
${inkRows}

### Semantic Signals
| CSS Token | Signal | Light | Dark | Role |
| --- | --- | --- | --- | --- |
${signalRows}

---

## 4. Typography, Radius, Layout & Motion

- **Host UI Font**: \`${HI0_BRAND_SPEC.typography.fontUi}\`
- **Host Mono Font**: \`${HI0_BRAND_SPEC.typography.fontMono}\`
- **Linux Container Open-Source Fonts**: ${HI0_BRAND_SPEC.typography.containerFonts.join(' + ')} (zero closed-source host fonts copied into containers)
- **Type Scale**: eyebrow \`${HI0_BRAND_SPEC.typography.scale.eyebrow}\` · caption \`${HI0_BRAND_SPEC.typography.scale.caption}\` · control \`${HI0_BRAND_SPEC.typography.scale.control}\` · small \`${HI0_BRAND_SPEC.typography.scale.small}\` · body \`${HI0_BRAND_SPEC.typography.scale.body}\` · title \`${HI0_BRAND_SPEC.typography.scale.title}\` · section \`${HI0_BRAND_SPEC.typography.scale.section}\` · display \`${HI0_BRAND_SPEC.typography.scale.display}\`
- **Layout Constants**: titlebar \`${HI0_BRAND_SPEC.layout.titlebarHeight}\` · toolbar \`${HI0_BRAND_SPEC.layout.toolbarHeight}\` · sidebar \`${HI0_BRAND_SPEC.layout.sidebarWidth}\` · iconGrid \`${HI0_BRAND_SPEC.layout.iconGrid}px\`
- **Motion**: fast \`${HI0_BRAND_SPEC.motion.durationFast}\` · normal \`${HI0_BRAND_SPEC.motion.durationNormal}\` · slow \`${HI0_BRAND_SPEC.motion.durationSlow}\` · easeStandard \`${HI0_BRAND_SPEC.motion.easeStandard}\` · honor \`prefers-reduced-motion\`

### Radius Scale
| CSS Token | Value | Label | Usage |
| --- | --- | --- | --- |
${radiusRows}

---

## 5. Brand Wordmark & Borderless Sculpted Icons

### Hi0 Wordmark
- **ViewBox**: \`${HI0_BRAND_SPEC.wordmark.viewBox}\` | **Min Height**: \`${HI0_BRAND_SPEC.wordmark.minHeightPx}px\`
- **Optical Calibration**: ${HI0_BRAND_SPEC.wordmark.overshoot}
- **Clearspace**: ${HI0_BRAND_SPEC.wordmark.clearspace}
- **Standard Lockups**: ${HI0_BRAND_SPEC.wordmark.lockups.map((l) => `${l.name} (\`${l.ink}\` on \`${l.background}\`)`).join(' · ')}
- **React Reuse**: \`import { Hi0Wordmark } from '../components/Hi0BootLogo'\`

### Borderless Sculpted Icon System (11 Official Icons)
- **Icons**: ${HI0_BRAND_SPEC.systemIcons.join(', ')}
${iconRuleLines}

---

## 6. OS Architecture, App Skeletons & Dynamic Island

### Ecosystem Architecture (\`Hi0 OS\`)
${ecosystemLines}

### 3 Standard App Skeletons
| Skeleton | First-Party Apps | Layout Structure |
| --- | --- | --- |
${skeletonRows}

### 4-State Dynamic Island
| State | Name | Trigger | Handback Policy |
| --- | --- | --- | --- |
${islandRows}

---

## 7. Iron Rules (MUST / MUST NOT)

### MUST
${mustLines}

### MUST NOT
${mustNotLines}

---

## 8. SSOT Compiler & WebApp Integration

| Target Surface | Compiled Output | Purpose |
| --- | --- | --- |
${ssotRows}

### Commands & WebApp Quick Start
\`\`\`bash
# Compile tokens.json to all 4 OS runtime surfaces & verify WCAG AA + zero drift
pnpm design:build && pnpm design:check
\`\`\`

\`\`\`html
<!-- Built-in & Agent WebApps inherit Cloud/Abyss dual themes in one line -->
<link rel="stylesheet" href="/sdk/hi0-app.css" />
\`\`\`
`;
}

export function renderAgentJsonSpec(): string {
  const payload = {
    schemaVersion: '1.0',
    meta: {
      name: HI0_BRAND_SPEC.name,
      shortName: HI0_BRAND_SPEC.shortName,
      version: HI0_BRAND_SPEC.version,
      updatedAt: HI0_BRAND_SPEC.updatedAt,
      northStar: HI0_BRAND_SPEC.northStar,
      endpoints: HI0_BRAND_SPEC.endpoints,
    },
    chapters: HI0_BRAND_SPEC.chapters,
    attributes: HI0_BRAND_SPEC.attributes,
    ecosystem: HI0_BRAND_SPEC.ecosystem,
    opticalRules: HI0_BRAND_SPEC.opticalRules,
    wordmark: HI0_BRAND_SPEC.wordmark,
    surfaceLadder: HI0_BRAND_SPEC.surfaceLadder,
    inkScale: HI0_BRAND_SPEC.inkScale,
    signals: HI0_BRAND_SPEC.signals,
    typography: HI0_BRAND_SPEC.typography,
    radiusScale: HI0_BRAND_SPEC.radiusScale,
    iconRules: HI0_BRAND_SPEC.iconRules,
    systemIcons: HI0_BRAND_SPEC.systemIcons,
    dynamicIslandStates: HI0_BRAND_SPEC.dynamicIslandStates,
    skeletons: HI0_BRAND_SPEC.skeletons,
    mustRules: HI0_BRAND_SPEC.mustRules,
    mustNotRules: HI0_BRAND_SPEC.mustNotRules,
    ssotTargets: HI0_BRAND_SPEC.ssotTargets,
    tokens: {
      meta: rawTokens.meta,
      typography: rawTokens.typography,
      space: rawTokens.space,
      radius: rawTokens.radius,
      layout: rawTokens.layout,
      motion: rawTokens.motion,
      signature: rawTokens.signature,
      themes: rawTokens.themes,
    },
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}
