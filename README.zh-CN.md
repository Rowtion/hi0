<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center"><a href="https://hi0.app"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/hi0-logo-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="assets/hi0-logo-light.svg" /><img alt="Hi0" src="assets/hi0-logo-light.svg" height="54" /></picture></a></p>

<h3 align="center">为你的 AI Agent 提供隔离、可观测的真实桌面运行底座</h3>

<p align="center"><a href="https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.1/Hi0-0.1.0-alpha.1-arm64.dmg"><img src="assets/buttons/download-mac-zh.svg" alt="下载 macOS 版" height="42" /></a></p>

<p align="center">免费 · <a href="LICENSE">Apache-2.0</a> 开源 · 全本地运行，支持离线 · <a href="https://hi0.app">官网 (hi0.app)</a> · <a href="https://github.com/Rowtion/hi0/releases">版本列表</a></p>

<p align="center"><a href="https://hi0.app"><img src="assets/hero-desktop.jpg" alt="Hi0 Space — AI Agent 实时 3D CAD 工作台" width="100%" /></a></p>

> [!NOTE]
> **早期实验版（`v0.1.0-alpha.1`）** — Hi0 目前处于实验性质与高速迭代阶段，功能、配置和接口可能会快速演进。请勿存放关键生产数据或高敏凭据，软件按 Apache-2.0 协议 "AS IS"（按现状）提供，欢迎提交 Issue 反馈。

Hi0 是一个免费、开源的桌面运行底座，为 **Claude Code、Grok Build、Codex、Antigravity、OpenClaw** 等 19+ 外部 AI Agent 在你的 Mac 上提供一个独立隔离、120 FPS 实时可见的纯 Wayland 图形桌面。Agent 在微虚拟机中操作真实软件，你随时可以实时围观并一键接管，不再困于黑盒无头浏览器，也不再直接污染宿主机。

**本地优先、支持离线、物理级隔离。** 整个运行环境基于 Apple Silicon 原生 `container`（`Virtualization.framework`）运行：GUI 会话（`guiuser`）与命令执行（`shelluser`）双 UID 分离，容器出站防火墙默认阻断局域网私网段，密码凭据加密存放在 macOS Keychain 中——Agent 全程 0 字节接触明文密码与未授权宿主机文件。

## 快速开始

**环境要求**：Apple Silicon Mac、macOS 15+ 以及 [Apple `container` CLI](https://github.com/apple/container)。

直接下载 [`Hi0-0.1.0-alpha.1-arm64.dmg`](https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.1/Hi0-0.1.0-alpha.1-arm64.dmg)（或访问 [hi0.app](https://hi0.app)），将 **Hi0.app** 拖入 `/Applications` 并打开。首次引导会自动检测容器环境、下载 ARM64 运行时镜像、创建双向同步工作区（`~/Hi0`）并启动桌面。

> **macOS 15+ 首次打开提示（尚未接入 Apple 公证）：** 当前早期 Alpha 版本尚未进行 Apple Developer ID 签名与公证，首次打开会触发 macOS 门禁拦截（或提示「已损坏」）。请前往 **系统设置 → 隐私与安全性 → 仍要打开**，或在终端执行一次：
> ```bash
> xattr -cr /Applications/Hi0.app
> ```

## 连接外部 Agent

在 Hi0 中打开 **设置 → AI 用户与连接**，即可自动探测并一键接入 Claude Code、Grok Build、Codex、Antigravity、Windsurf、VS Code、Gemini CLI、OpenClaw 等客户端。

也可以在任意支持 Streamable HTTP 的 MCP 客户端中手动填入：

```json
{
  "mcpServers": {
    "hi0": {
      "url": "http://127.0.0.1:17700/mcp?user=cursor"
    }
  }
}
```

## 核心设计

<p align="center"><img src="assets/activity-audit.jpg" alt="Hi0 实时活动审计与产物预览" width="100%" /></p>

- **120 FPS 纯 Wayland 微虚拟机**（`container/`）— 原生运行 Chromium、VS Code、Blender、Obsidian、LibreOffice、Foot 与自定义 WebApp，经 `wland` STREAM v2 按独立窗口实时流式呈现。
- **四级语义路由引擎**（`packages/wland-hub`、`packages/mcp-server`）— 开放 12 个正交 MCP 原语，优先走 Shell/文件（`T0`）、CDP（`T1`）与 AT-SPI2 无障碍树坐标（`T2`），仅在必要时回退无损视觉与指针笔触（`T3`）。
- **人类最终控制权** — 顶部灵动岛保持三种诚实状态（`空闲中 · 锁定`、`已锁定 · 解锁`、`<Agent> · 停止`）。锁定后立即阻断所有 Agent 通道；交回时递增 `epoch` 使旧引用失效。
- **零泄密保险库与同步空间** — `/workspace` 与本机 `~/Hi0` 双向同步（支持人工审批挂载宿主机目录至 `/projects/<name>`）；登录与 2FA 通过 Keychain 自动填充和 `human_takeover` 无缝交接。

## 从源码构建

需要 Node.js `>= 22`、`pnpm@10` 与 Xcode Command Line Tools。

```bash
pnpm install
pnpm build
pnpm hub:start        # http://127.0.0.1:17700
```

构建原生 macOS App 与自包含 DMG 安装包：

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-0.1.0-alpha.1-arm64.dmg
```

运行类型检查与测试：

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## 开源协议

基于 [Apache License 2.0](LICENSE) 开源发布。第三方组件归属与许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
