# Hi0 Design System & Brand Specification (HIG v2.0.0)

> Machine-readable & Agent-ready specification for Claude Code, Codex, Cursor, and Antigravity.
> - **North Star**: 亮色云感（Cloud）× 暗色深海（Abyss）× Switch 2 悬停流光
> - **Version**: 2.0.0 (2026-12)
> - **SSOT Source**: `packages/design-system/tokens.json`
> - **Endpoints**: Human Portal `/?design-system=1` | Agent View `/?design-system=1&mode=agent` | Markdown `/brand.md` | JSON `/brand.json`

---

## 1. Brand Attributes Triad (Copy × Design × Agency)

| Trait | Copy 文案 | Design 界面 | Agent Behavior 行为 |
| --- | --- | --- | --- |
| **克制 (Quiet)** | 零标语、零重复副标题；仅保留必要输入标签、状态、错误与无障碍信息。 | 靠比例、对齐与留白建立秩序；默认绝对静谧，仅在悬停或执行瞬间点亮焦点。 | 不刷屏输出底层日志；仅在阶段切换或需人类决断时给出结构化提示。 |
| **云海双生 (Cloud & Abyss)** | 双主题采用同一语义层级，不依赖颜色单独承载关键状态。 | Light 以 3.5% 冷雾边与双层冷影代边；Dark 以 14% 冷月白顶光沿托出黑曜石静面。 | 通过 /sdk/hi0-app.css 与 tokens.json 自动继承双主题，禁止硬编码死黑或脏玻璃。 |
| **器物实感 (Sculpted Tactility)** | 窗口左上角永远固定「图标 + 应用名」，居中胶囊纯图标零文字。 | 图标无外框底板、无空心细线；统一左上柔光与光学居中，页内平滑展开拒绝丑弹窗。 | 严格遵循 3 套 OS 应用骨架，复用官方 <AppIcon /> 与标准控件原语。 |
| **无感协作 (Frictionless Agency)** | 阶段有据、进度不编造；安全锁定时明确对象、范围与后果。 | 灵动岛四态（就绪 / 执行中 / 人工接管 / 安全锁定）原位流转，当前操作窗口柔亮流光。 | 点击画面 0ms 交权，闲置 3–5 秒静默交回；交回时强制刷新 epoch，支付与敏感操作锁定人工确认。 |

---

## 2. Cloud & Abyss Optical Physics

### Light · Cloud Surface (高空云感)
- **Canvas**: `#F2F5F9` | **Card Surface**: `#FFFFFF`
- **Edge**: 1px solid rgb(26 48 69 / 3.5%) + inset top rim 90% white
- **Hover Physics**: 轻浮抬升 + Switch 2 悬停流光边（平时绝对安静）

```css
/* Hi0 Cloud Surface (Light) */
background: #FFFFFF;
border: 1px solid rgb(26 48 69 / 3.5%);
border-radius: 20px;
box-shadow:
  inset 0 1px 0 rgb(255 255 255 / 90%),
  0 3px 8px rgb(26 48 69 / 2.5%),
  0 26px 72px rgb(26 48 69 / 6.8%);
```

### Dark · Abyss Surface (万米深海)
- **Canvas**: `#05070A` | **Card Surface**: `#0B0E13 (#0C1016 → #080A0E)`
- **Edge**: top rim rgb(196 226 248 / 14%), sides fade 4.5% → 2%
- **Hover Physics**: 水下阻尼轻浮 + 顶光微亮 + Switch 2 悬停流光边

```css
/* Hi0 Abyss Surface (Dark — Zero-Bleed Single Rim) */
background:
  radial-gradient(72% 85% at 50% -18%, rgb(196 226 248 / 4%), transparent 68%),
  linear-gradient(180deg, #0C1016 0%, #080A0E 100%);
border: 0;
border-radius: 20px;
box-shadow:
  inset 0 1px 0 rgb(196 226 248 / 13%),
  inset 0 0 0 1px rgb(196 226 248 / 5.5%),
  0 0 0 0.5px rgb(0 0 0 / 72%),
  0 14px 36px rgb(0 0 0 / 78%),
  0 34px 82px rgb(0 0 0 / 88%);
```

### Switch 2 Hover-Only Iridescent Focus
- **Gradient**: `linear-gradient(120deg, #42b9ff 0%, #7f9cff 28%, #d78bf9 56%, #f89ec4 80%, #66d2ff 100%)`
- **Stops**: `#42b9ff -> #7f9cff -> #d78bf9 -> #f89ec4 -> #66d2ff`
- **Rule**: Quiet at rest. Reveal only on `:hover` / `:focus-visible` or when an Agent is actively operating the target window/Dynamic Island.

---

## 3. Color Tokens (Surface Ladder, Ink Scale & Signals)

### Surface Ladder
| CSS Token | Layer | Light (Cloud) | Dark (Abyss) | Role |
| --- | --- | --- | --- | --- |
| `--hi0-canvas` | Canvas | `#F2F5F9` | `#05070A` | 云雾底 / 深渊主画布 |
| `--hi0-chrome` | Chrome | `#EBF0F6` | `#070A0E` | 标题栏 / GTK4 顶栏 |
| `--hi0-sidebar` | Sidebar | `#EDF1F7` | `#06080C` | 220px 导航侧栏 |
| `--hi0-sunken` | Sunken | `#E7ECF3` | `#0E131B` | 输入框 / 分段凹槽 |
| `--hi0-card` | Card | `#FFFFFF` | `#0B0E13` | 云面 / 墨渊卡片 |
| `--hi0-control` | Control | `#FFFFFF` | `#121720` | 按钮 / 选中胶囊 |

### Ink Scale (WCAG AA Verified)
| CSS Token | Level | Light | Dark | Contrast | Role |
| --- | --- | --- | --- | --- | --- |
| `--hi0-ink-strong` | Strong | `#0F1A26` | `#FFFFFF` | 17:1 | 标题与选中态 |
| `--hi0-ink` | Primary | `#1A2B3C` | `#EAF0F7` | 14:1 | 正文与核心控件 |
| `--hi0-ink-secondary` | Secondary | `#4E5E70` | `#92A2B4` | 6.3:1 | 次级说明与标签 |
| `--hi0-ink-tertiary` | Tertiary | `#637385` | `#77879A` | 4.5:1 | 元信息与占位符 |

### Semantic Signals
| CSS Token | Signal | Light | Dark | Role |
| --- | --- | --- | --- | --- |
| `--hi0-accent` | System Blue | `#1868C4` | `#3888F0` | 主动作 / 激活态 |
| `--hi0-success` | Success | `#16803F` | `#2BC268` | 在线 / 就绪 |
| `--hi0-warning` | Warning | `#B5660A` | `#F2A63B` | 安全锁定 / 警示 |
| `--hi0-danger` | Danger | `#C93838` | `#F06A6A` | 危险 / 报错 |

---

## 4. Typography, Radius, Layout & Motion

- **Host UI Font**: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Segoe UI", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif`
- **Host Mono Font**: `ui-monospace, "SF Mono", "JetBrains Mono", "Noto Sans Mono CJK SC", Menlo, Consolas, monospace`
- **Linux Container Open-Source Fonts**: Inter + Noto Sans CJK SC + JetBrains Mono (zero closed-source host fonts copied into containers)
- **Type Scale**: eyebrow `11px` · caption `12px` · control `13px` · small `14px` · body `15px` · title `18px` · section `22px` · display `clamp(1.75rem, 1.1rem + 2vw, 2.75rem)`
- **Layout Constants**: titlebar `34px` · toolbar `44px` · sidebar `220px` · iconGrid `64px`
- **Motion**: fast `120ms` · normal `240ms` · slow `360ms` · easeStandard `cubic-bezier(0.22, 1, 0.36, 1)` · honor `prefers-reduced-motion`

### Radius Scale
| CSS Token | Value | Label | Usage |
| --- | --- | --- | --- |
| `--hi0-radius-xs` | `6px` | 徽章 | 状态标签、小徽章 |
| `--hi0-radius-sm` | `8px` | 按钮 / 输入 | 按钮、输入框、分段滑块 |
| `--hi0-radius-md` | `12px` | 局部面板 | 下拉抽屉、局部工具面板 |
| `--hi0-radius-lg` | `16px` | 中级容器 | 设置分组、子窗口卡片 |
| `--hi0-radius-xl` | `20px` | 云海卡片 | 主工作面卡片、悬浮 Dock |
| `--hi0-radius-pill` | `999px` | 胶囊 / 灵动岛 | 灵动岛、窗口胶囊、开关轨道 |

---

## 5. Brand Wordmark & Borderless Sculpted Icons

### Hi0 Wordmark
- **ViewBox**: `44 26 239 134` | **Min Height**: `18px`
- **Optical Calibration**: +2.2% 光学超调（0 顶底微越 H 基线，视觉等高）
- **Clearspace**: 四周安全留白 ≥ 0.5× 字高
- **Standard Lockups**: 云感浅色 (`#1A2B3C` on `#F2F5F9`) · 深海暗色 (`#EAF0F7` on `#05070A`) · 系统蓝反白 (`#FFFFFF` on `#1868C4`)
- **React Reuse**: `import { Hi0Wordmark } from '../components/Hi0BootLogo'`

### Borderless Sculpted Icon System (11 Official Icons)
- **Icons**: Launcher, Settings, Store, Guide, Files, Terminal, Videos, Notes, Preview, Calculator, 你画我猜
- 零通用底座（Zero Base Plate）：严禁外层白框、灰框或统一超椭圆底板，直接呈现器物轮廓本身。
- 饱满实心立体质感：使用哑光体量渐变 + 统一左上柔和顶光与极细棱线，严禁单薄空心细线稿。
- 标准画布：透明 64×64 viewBox，4–6px 光学外留白，确保 18px / 32px / 48px / 64px 全尺寸清晰可辨。
- 严格光学居中：非对称器物按视觉质心对齐（如 Videos 播放三角质心定位于 (31.85, 32.0)）。
- 全链路单一复用：Dock、启动台、窗口 18px 标题栏、App Store 与灵动岛全部复用同一个 <AppIcon />。

---

## 6. OS Architecture, App Skeletons & Dynamic Island

### Ecosystem Architecture (`Hi0 Computer`)
- **Desktop Surface** (`surface`): 2D 桌面与会话 · 灵动岛四态 · Hi Tap — 2D 桌面空间 · Agent 灵动岛 · Hi Tap 触感入口
- **App Runtime** (`runtime`): wland + CDP + AT-SPI · 120 FPS 容器隔离 — wland-hub 会话仲裁 · 四级语义 / 视觉路由 · 隔离 Linux 容器
- **MCP Protocol** (`protocol`): 标准 MCP 接入 Claude Code / Codex / Cursor / Antigravity — 12 个正交工具 · 0ms 人类接管 · Epoch 围栏失效
- **Native & Container Apps** (`surface`): GTK4 / Foot PTY / WebApp SDK · SSOT 实时同步换肤 — GTK4 / GTK3 原生应用 · Wayland Foot PTY · WebApp SDK (/sdk/hi0-app.css)

### 3 Standard App Skeletons
| Skeleton | First-Party Apps | Layout Structure |
| --- | --- | --- |
| **侧栏导航型** (Navigation Split View) | Settings / Files / Notes / Store / Guide | 左侧 220px --hi0-sidebar + 右侧主内容区 + 44px 工具顶栏 |
| **画布工作台型** (Canvas / Studio Workspace) | 你画我猜 / Preview / Videos | 大画布为主角 + 底部悬浮哑光工具胶囊 + 右侧按需展开记录抽屉 |
| **精密终端型** (Native PTY Utility) | Terminal | Hi0 统一窗口壳内直接承载 Wayland Foot PTY，实时响应 SIGUSR1/2 双主题换肤 |

### 4-State Dynamic Island
| State | Name | Trigger | Handback Policy |
| --- | --- | --- | --- |
| `ready` | 就绪（Ready） | 默认待命，已授权 Agent 可随时协作 | 无需人类手动点「交回」 |
| `working` | 执行中（Working） | 外部或内置 Agent 正在实时操作窗口 | 操作完成立即收敛回 Ready；支持一键「接管」 |
| `human` | 人工接管（Human） | 人类点击任意真实软件画面，0ms 立即生效 | 切离 Hi0 窗口或闲置 3–5 秒自动静默交回并递增 epoch |
| `locked` | 安全锁定（Locked） | 触发 login / 2FA / captcha / 支付 或人类手动锁定 | 绝不自动交回，必须人类显式确认解除 |

---

## 7. Iron Rules (MUST / MUST NOT)

### MUST
- MUST: 删除一切不必要的次级标签、标语与冗余说明文案，让布局与交互层级自解释。
- MUST: 所有色彩、表面阶梯、字体、圆角与终端 ANSI 均以 packages/design-system/tokens.json 为唯一真相源。
- MUST: 浅色云感（#F2F5F9 / #FFFFFF）与暗色深海（#05070A / #0B0E13 + 14% 顶光沿）作为双一等公民实时同步。
- MUST: 所有交互块平时绝对安静；仅在 :hover / :focus-visible 或 Agent 实时操作当前窗口时点亮 Switch 2 流光边。
- MUST: 窗口左上角固定「图标 + 应用名」，居中悬浮胶囊纯图标零文字，右上角仅保留 — □ × 三键。
- MUST: 优先页内平滑展开（如灵动岛原位抽屉），避免阻断式居中遮罩弹窗；正文满足 WCAG AA（≥ 4.5:1）。

### MUST NOT
- MUST NOT: 严禁大面积暗黑脏毛玻璃、塑料厚白边、泛蓝科技风背景或纯黑死平面。
- MUST NOT: 严禁默认常驻彩虹流光边框，或无真实业务含义的呼吸/漂浮/粒子动画。
- MUST NOT: 严禁给系统图标套通用白框/圆角矩形底座，或使用单薄空心线框替代实心器物图标。
- MUST NOT: 严禁在无数值证据时伪造进度百分比，或在安全锁定态下自动交回 Agent 控制权。
- MUST NOT: 严禁将宿主机商业闭源字体打包拷入 Linux 容器镜像（容器统一使用 Inter + Noto Sans CJK SC + JetBrains Mono）。
- MUST NOT: 严禁在组件或应用中硬编码脱离 tokens.json 的散落色值，或堆砌重复标语与冗余说明文案。

---

## 8. SSOT Compiler & WebApp Integration

| Target Surface | Compiled Output | Purpose |
| --- | --- | --- |
| Host Shell & Arc | `apps/space-console/src/styles/generated-tokens.css` | 宿主机外壳与 .arc-ui 语义变量 |
| Linux GTK4 / GTK3 | `container/configs/gtk-4.0-{light,dark}.css` | 容器原生应用实时同步换肤 |
| Wayland Foot PTY | `container/configs/foot-{light,dark}.ini` | 双主题 ANSI 配色与 SIGUSR1/2 热切换 |
| WebApp SDK | `container/configs/hi0-app.css (/sdk/hi0-app.css)` | 一行 <link> 继承 Hi0 表面、控件与双主题 |

### Commands & WebApp Quick Start
```bash
# Compile tokens.json to all 4 OS runtime surfaces & verify WCAG AA + zero drift
pnpm design:build && pnpm design:check
```

```html
<!-- Built-in & Agent WebApps inherit Cloud/Abyss dual themes in one line -->
<link rel="stylesheet" href="/sdk/hi0-app.css" />
```
