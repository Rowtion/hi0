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

> **免安装在线体验：** [**demo.hi0.app**](https://demo.hi0.app) — 在浏览器里观看 4 个真实应用的任务回放，或接入你自己的 MCP Agent 实测。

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

需要 Apple Silicon Mac（macOS 15+）以及 [Apple `container`](https://github.com/apple/container)：

```bash
brew install --cask container
```

1. 前往 [Releases](https://github.com/Rowtion/hi0/releases) 下载 [`Hi0-0.1.0-alpha.2-arm64.dmg`](https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.2/Hi0-0.1.0-alpha.2-arm64.dmg)，将 `Hi0.app` 拖入 `/Applications`。
2. 早期 Alpha 版本暂未接入 Apple 公证，首次打开前请清除隔离属性（或在**系统设置 → 隐私与安全性**中允许打开）：
   ```bash
   xattr -cr /Applications/Hi0.app
   ```
3. 打开 Hi0，首次启动会自动拉取 ARM64 运行时镜像、初始化工作目录并拉起桌面。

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

Hi0 仍处于早期 Alpha 阶段（`v0.1.0-alpha.2`），接口和行为可能快速变动，请勿存放重要生产数据。

- **macOS 暂不支持硬件 GPU 直通。** Apple `container` 目前尚未开放 VirtIO-GPU，macOS 下 Chromium 的 WebGL 与重度 3D 渲染走软件光栅化。
- **纯 Wayland，不含 XWayland。** 仅支持 X11 的旧 Linux GUI 应用无法运行，请优先使用 Wayland 原生应用（Chromium、VS Code、Obsidian、LibreOffice、Foot、Nautilus、marimo、JupyterLab）或 WebApp。
- **macOS 公证待接入。** 首次启动需执行 `xattr -cr /Applications/Hi0.app` 或在系统设置中手动放行。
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
