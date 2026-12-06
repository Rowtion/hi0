<p align="center">
  <a href="https://hi0.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/hi0-logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/hi0-logo-light.svg" />
      <img alt="Hi0" src="assets/hi0-logo-light.svg" height="48" />
    </picture>
  </a>
</p>

<p align="center">
  面向 MCP Agent 的本地 Linux 隔离桌面，基于纯 Wayland 按窗口实时流式呈现（120 FPS）。
</p>

<p align="center">
  <a href="https://demo.hi0.app"><strong>在线 Demo</strong></a> ·
  <a href="https://hi0.app">官网</a> ·
  <a href="https://github.com/Rowtion/hi0/releases">版本列表</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="assets/hero-desktop.jpg" alt="Hi0 实时运行外部 MCP Agent 驱动的 3D CAD 工作台" width="100%" />
</p>

Hi0 在本机微虚拟机中为外部 AI Agent（Claude Code、Codex、Grok Build、Antigravity、OpenClaw 等 MCP 客户端）提供一套独立隔离的 Linux 图形桌面。Agent 不再抢占宿主机鼠标，也不必盲跑在无头脚本里：它直接操作隔离环境中的真实桌面软件，你可以在一旁实时围观，随时一键锁定或接管。

> **免安装在线体验：** [**demo.hi0.app**](https://demo.hi0.app) — 直接接入你自己的 MCP Agent 实测云端隔离桌面，或在 [**hi0.app/#real-runs**](https://hi0.app/#real-runs) 观看零脚本真实桌面实操录像。

## 真实 Agent 桌面实操（零脚本偷懒）

以下两个案例均由干净的外部 MCP Agent（`Antigravity`）接到一句自然语言提示词后，全程在 Hi0 真实桌面软件内操作完成——**0 次 `shell_exec`、0 次 `curl` 或 Python 偷懒**，成片仅剪除模型思考停顿。复制下方原话即可用你自己的 AI 亲自复现：

| 浏览器实操调研（`Chromium`） | 电子表格可见指针建模（`LibreOffice Calc`） |
| :---: | :---: |
| <a href="https://hi0.app/#real-runs"><img src="assets/demo-web-research.jpg" alt="Chromium 实时操作 GitHub Trending 筛选并生成交互对比页" width="100%" /></a> | <a href="https://hi0.app/#real-runs"><img src="assets/demo-calc-modeling.jpg" alt="LibreOffice Calc 可见指针建模、拖拽填充公式、插入图表并现场改数联动" width="100%" /></a> |
| **57 步真实 MCP · 0 次 Shell**（真实 `8m 38s` → `34s` 精华） | **101 步真实 MCP · 45 次可见指针 · 0 次 Shell**（真实 `26m 06s` → `39s` 精华） |
| 直接在 Chromium 打开 GitHub Trending，下拉筛选 `TypeScript · This week`，逐个点进 Top 3 仓库翻阅星标/提交/README，并在新标签页输出交互对比仪表盘。 | 直接在 Calc 录入 Q1–Q4 SaaS 渠道营收、拖填充柄拉满真实公式、点工具栏配色格式化、框选数据插柱状图并拖到表旁，最后现场改数验证公式与柱状图实时跳动。 |

<details>
<summary><strong>展开复制完整单句提示词</strong></summary>

1. **浏览器实操调研**：
   > `Use Hi0's Chromium browser directly (no curl or API calls) to browse GitHub Trending, filter by TypeScript for this week, click into the top 3 repositories to inspect their stars, licenses, recent activity, and READMEs in the browser, then open a polished interactive comparison page of those 3 projects in a new Chromium tab for me to review.`
2. **Calc 可见指针建模**：
   > `Use Hi0's LibreOffice Calc directly (no Python or script generation) to build a polished Q1–Q4 SaaS channel revenue model: type the 4 channels and quarterly figures into the sheet, enter real SUM, growth-rate, and share formulas and drag/fill them across rows, format headers and currency/percentage cells via the toolbar, drag-select the data range to insert a clean chart positioned neatly beside or below the table, and finish by editing one Q4 figure so I can watch the formulas and chart update live.`

</details>

## 架构概览

```text
外部 MCP 客户端 (Claude Code, Codex, Grok Build, Antigravity, ...)
        │  Streamable HTTP (127.0.0.1:17700/mcp) 或 stdio
        ▼
  Hi0 Hub (packages/wland-hub)
    ├── InputArbiter         基于 epoch 的人机控制权仲裁与即时锁定
    ├── DisplayMux           按独立窗口将 Wayland 画面分发到工作台
    └── 四级语义路由         T0 Shell/文件 -> T1 CDP -> T2 AT-SPI2 -> T3 视觉/指针
        │
        ▼  Apple Container (macOS) / WSL2 & Docker (Windows)
  Linux 微虚拟机 (container/)
    ├── wland                纯 Wayland 合成器 (STREAM v2，最高 120 FPS)
    ├── guiuser (uid 1000)   Chromium, VS Code, Obsidian, LibreOffice, Foot, WebApp
    ├── shelluser (uid 1001) 与 GUI 物理隔离的命令执行账号
    └── 出站防火墙           默认阻断 RFC1918 / 链路本地 / ULA 私网段
```

几个核心取舍：

- **不用 VNC / noVNC。** 窗口由无头 Wayland 合成器（`wland`）按独立 Surface 直出，不依赖整屏帧缓冲轮询。
- **先语义、后像素。** `ui_observe` 优先经私有 CDP 管道读取 Chromium / Electron DOM 树（约 10 ms），或经 AT-SPI2 读取 GTK / Qt 控件坐标，仅在必要时回退无损截图与指针操作。
- **人类拥有最终控制权。** 点击顶栏锁定会立刻阻断所有 Agent 通道；交回控制权时递增 `epoch`，之前采集的旧元素引用会自动失效。
- **文件与凭据隔离。** `/workspace` 与你选定的本机工作目录双向同步（可按需只读或读写挂载额外宿主机目录到 `/projects/<name>`）；保存的密码存在系统钥匙串中，通过 Hub 填充，不向 Agent 暴露明文。

<p align="center">
  <img src="assets/activity-audit.jpg" alt="Hi0 实时活动审计时间线与产物预览" width="100%" />
</p>

## MCP 工具接口

通过 Streamable HTTP（`http://127.0.0.1:17700/mcp`）或 stdio（`@hi0/mcp-server`）暴露 12 个工具：

| 分组 | 工具 |
| :--- | :--- |
| 应用与窗口 | `app_list`, `app_launch`, `app_window` |
| 观测与交互 | `ui_observe`, `ui_act`, `ui_pointer`, `ui_type`, `ui_screenshot`, `ui_wait` |
| 终端与文件 | `shell_exec`, `workspace_files` |
| 人机交接 | `human_takeover` |

## 安装（macOS）

需要 **Apple Silicon · macOS 15+** 以及 [Apple `container`](https://github.com/apple/container)：

1. 下载已通过 Apple 公证的 [`Hi0-0.1.6.dmg`](https://dl.hi0.app/Hi0-0.1.6.dmg)（亦见 [GitHub Releases](https://github.com/Rowtion/hi0/releases/tag/v0.1.6)），将 `Hi0.app` 拖入 `/Applications`。
2. 打开 Hi0：若尚未安装 Apple `container`，引导页会直接引导安装 Apple 官方签名 `.pkg`（或执行 `brew install --cask container`），随后自动拉取 ARM64 运行时镜像、初始化工作目录并拉起桌面。

## 接入外部 Agent

在 Hi0 中打开 **设置 → AI 用户与连接**，可自动扫描已安装的客户端并一键写入配置；或在任意支持 Streamable HTTP 的 MCP 客户端中直接配置：

```json
{
  "mcpServers": {
    "hi0": {
      "url": "http://127.0.0.1:17700/mcp"
    }
  }
}
```

## 当前状态与已知局限

Hi0 仍处于早期发布阶段（`v0.1.6`），接口和行为可能快速变动，请勿存放重要生产数据。

- **macOS 暂不支持硬件 GPU 直通。** Apple `container` 目前尚未开放 VirtIO-GPU，macOS 下 Chromium 的 WebGL 与重度 3D 渲染走软件光栅化。
- **纯 Wayland，不含 XWayland。** 仅支持 X11 的旧 Linux GUI 应用无法运行，请优先使用 Wayland 原生应用（Chromium、VS Code、Obsidian、LibreOffice、Foot、Nautilus、marimo、JupyterLab）或 WebApp。
- **Windows 版本验证中。** WSL2（支持 `/dev/dxg` DirectX 12 GPU）与 WebView2 壳体代码已合入 `main`，待真机实测收口后发布安装包。

## 从源码构建

需要 Node.js `>= 22`、`pnpm@10` 以及 Xcode Command Line Tools（macOS）或 Rust + NSIS（Windows）。

```bash
pnpm install
pnpm build
pnpm hub:start                        # http://127.0.0.1:17700
```

构建自包含 macOS 应用包或 DMG：

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-0.1.0-alpha.2-arm64.dmg
```

运行类型检查、单元测试与设计系统校验：

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## 开源协议

基于 [Apache-2.0](LICENSE) 发布。第三方开源组件归属与声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
