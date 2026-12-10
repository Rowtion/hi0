<p align="center">
  <a href="https://hi0.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/hi0-logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/hi0-logo-light.svg" />
      <img alt="Hi0 Computer" src="assets/hi0-logo-light.svg" height="44" />
    </picture>
  </a>
</p>

<h1 align="center">Hi0 Computer</h1>

<p align="center">
  面向 AI Agent 的本地 Linux 隔离桌面沙箱——基于纯 Wayland 按窗口实时流式呈现（最高 120 FPS），通过 Code Mode MCP 驱动。
</p>

<p align="center">
  <a href="https://hi0.app">官网</a> ·
  <a href="https://github.com/Rowtion/hi0-computer/releases/latest">版本下载</a> ·
  <a href="skills/hi0-computer/SKILL.md">Agent Skill</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

---

**Hi0 Computer** 在本机微虚拟机中为外部 AI Agent（Claude Code、Codex、Cursor、Antigravity、Windsurf、OpenCode、OpenClaw、Gemini CLI、DeepSeek Harness 等 MCP 客户端）提供一台独立隔离的 Linux 图形电脑。

Agent 不再抢占宿主机鼠标、不必在无头脚本里盲跑，也不需要消耗几十轮大模型调用逐像素乱点——它在隔离容器里直接执行 Python / JavaScript 脚本操作真实桌面软件，你可以在一旁实时围观每个窗口，随时一键锁定或接管。

## 核心设计

- **纯 Wayland 按窗口直出，告别 VNC。** 窗口由无头 Wayland 合成器（`wland`，STREAM v2，最高 120 FPS）按独立 Surface 实时流式呈现，不依赖单幅整屏 VNC 帧缓冲。
- **Code Mode MCP（4 工具，轮次减少 10–40 倍）。** 外部 Agent 在隔离容器内直接运行预导入 `hi0` SDK 的 Python / JavaScript 脚本：用 `openpyxl`、`matplotlib`、`Pillow`、`python-docx`、`soffice` 等原生库一轮生成成品并拉起桌面展示，或把 `observe → 筛选 → act` GUI 循环留在容器代码里执行，不向对话回吐冗长原始 DOM / AT-SPI 树。
- **先语义、后像素。** `hi0.ui.observe` 优先通过私有 CDP 读取 Chromium / Electron DOM，以及通过 AT-SPI2 读取原生 GTK / Qt 控件，仅在必要时回退坐标与截图。
- **人类始终拥有最高控制权。** 基于 `epoch` 的 `InputArbiter` 在一键锁定后立即阻断所有 GUI 与 Shell 通道；交回控制权时递增 `epoch`，自动使打断前采集的旧元素引用失效。
- **纵深隔离与零密码托管。** 容器内分离 `guiuser`（uid 1000）与 `shelluser`（uid 1001），内置出站防火墙阻断 RFC1918 / 链路本地 / ULA 私网段；挂载新的宿主机项目目录（`/host/<name>`）前必须经人类显式批准；全链路严格校验同端口 Origin / CSRF 与符号链接逃逸，不采集、不保存任何明文密码。

## 架构概览

```text
外部 MCP 客户端 (Claude Code, Codex, Cursor, Antigravity, OpenClaw, ...)
        │  Streamable HTTP (http://127.0.0.1:17700/mcp) 或 stdio (@hi0/mcp-server)
        ▼
  Hi0 Hub (packages/wland-hub)
    ├── InputArbiter         基于 epoch 的人机控制权仲裁与即时锁定
    ├── DisplayMux           按独立窗口将 Wayland 画面分发到桌面控制台
    ├── Code Mode 桥接       容器内预导入 `hi0` SDK 的 Python / JS 执行引擎
    └── HostFS 中继          经人类审批的 `/host/<project>` 宿主机目录挂载
        │
        ▼  Apple container (macOS) · WSL 2 (Windows) · Docker / Podman (Linux)
  隔离 Linux 微虚拟机 (container/)
    ├── wland                纯 Wayland 合成器 (STREAM v2，最高 120 FPS)
    ├── guiuser (uid 1000)   Chromium, VS Code, LibreOffice, Inkscape, GIMP, Foot, Nautilus
    ├── shelluser (uid 1001) 与 GUI 物理隔离的脚本与命令执行账号
    └── 出站防火墙           默认阻断 RFC1918 / 链路本地 / ULA 私网段
```

## Code Mode MCP 工具面

通过 Streamable HTTP（`http://127.0.0.1:17700/mcp`）或 stdio（`@hi0/mcp-server`）暴露精简的 4 工具 Code Mode 接口：

| 工具 | 作用 |
| :--- | :--- |
| `hi0_search` | 一次性查看在线窗口、已装软件、`/host` 挂载目录、开发端口、控制权状态及按需代码配方。 |
| `hi0_execute` | 在容器内运行预导入 `hi0` SDK 的 Python / JS 脚本（`hi0.app.*`、`hi0.ui.*`、`hi0.files.*`、`hi0.phase()`、`hi0.deliver()`、`hi0.result()`），可设 `includeScreenshot: true` 在同一轮完成视觉验收。 |
| `hi0_screenshot` | 按需截取桌面、单窗口或指定逻辑区域截图。 |
| `human_takeover` | 遇到登录、2FA、验证码、支付或人工确认时暂停并交出控制权。 |

单轮 `hi0_execute` 示例（数据生成 → 真实桌面展示验收 → 发布交付物）：

```python
import os, openpyxl

hi0.phase("生成 Q3 收入模型")
out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "q3_revenue.xlsx")

wb = openpyxl.Workbook()
ws = wb.active
ws.append(["Channel", "Q1", "Q2", "Q3", "Total"])
ws.append(["Self-Serve", 120000, 148000, 185000, "=SUM(B2:D2)"])
wb.save(out)

hi0.phase("在 LibreOffice Calc 中展示验收")
hi0.app.launch("libreoffice-calc", args=[out], layout="maximize")
hi0.deliver(out, "Q3 收入模型")
hi0.result({"file": out})
```

## 安装

### macOS（Apple Silicon · macOS 15+）

需要 [Apple `container`](https://github.com/apple/container)：

1. 从 **[GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/latest)** 下载已通过 Apple 公证的 `.dmg`，将 `Hi0.app` 拖入 `/Applications`。
2. 打开 Hi0 Computer：首次引导会协助安装 Apple `container`（或自行执行 `brew install --cask container`），自动拉取 ARM64 运行时镜像并启动桌面。

### Windows（Windows 11 x64）

需要 WSL 2（内置引导安装）：

1. 从 **[GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/latest)** 下载安装版 `.exe` 或便携版 `.zip`。
2. 启动 Hi0 Computer：首次引导会检测并配置 WSL 2，导入 Linux amd64 运行时（支持 `/dev/dxg` DirectX 12 GPU 加速）并启动桌面。

### Linux（源码运行）

Linux 宿主可直接从源码配合 Docker 或 Podman 启动（`HI0_VM_RUNTIME=docker` 或 `podman`，见下方[从源码构建](#从源码构建)）。

## 接入外部 Agent

任选以下方式接入：

1. **应用内一键配置：** 在 Hi0 Computer 中打开 **设置 → AI 用户与连接**，自动探测已安装客户端并一键写入配置。
2. **命令行接入 + 安装官方 Agent Skill：**
   ```bash
   pnpm hi0 init        # 自动配置已检测到的 MCP 客户端并安装 hi0-computer Skill
   pnpm hi0 doctor      # 一键诊断 Node.js、VM 运行时、Hub 状态、客户端与 Skill
   ```
   也可以单独安装 Code Mode Skill：
   ```bash
   npx skills add Rowtion/hi0-computer
   ```
3. **手动配置 Streamable HTTP MCP：**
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

Hi0 Computer 处于早期高速迭代阶段，接口与桌面体验可能频繁调整，请勿存放不可替代的重要生产数据。

- **macOS 暂不支持硬件 GPU 直通。** Apple `container` 尚未开放 VirtIO-GPU，macOS 下 Chromium WebGL 与重度 3D 渲染走软件光栅化（Windows 11 x64 走 WSL 2 `/dev/dxg` DirectX 12 GPU 加速）。
- **纯 Wayland，不含 XWayland。** 仅支持 X11 的旧 Linux GUI 应用无法运行，请优先使用 Wayland 原生应用（Chromium、VS Code、LibreOffice、Inkscape、GIMP、Obsidian、Foot、Nautilus）或 Web 应用。
- **Linux 宿主目前需从源码运行。** 预构建安装包当前提供 macOS（Apple Silicon）与 Windows 11（x64）。

## 从源码构建

需要 Node.js `>= 22`、`pnpm@10`，以及 Apple `container` + Xcode Command Line Tools（macOS）、Docker / Podman（Linux）或 WSL 2 + Rust（Windows）。

```bash
pnpm install
pnpm build
pnpm hub:start                        # http://127.0.0.1:17700
# Linux 下使用 Docker / Podman 启动：
# HI0_VM_RUNTIME=docker pnpm hub:start
```

构建自包含 macOS 应用包或 DMG：

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-*.dmg
```

运行类型检查、单元测试与设计系统校验：

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## 彻底卸载

在 macOS 上直接将 `Hi0.app` 拖入废纸篓只会移除应用本体，不会自动清理 Linux 运行镜像（`hi0-runtime:v1`）或宿主客户端中的 MCP 配置。如需零残留卸载：

- **应用内一键卸载（推荐）：** 打开 **设置 → 通用 → 卸载 Hi0 Computer**，透明查看本机占用并清理容器与镜像、MCP 配置与 Agent Skill、应用数据/日志/缓存（可选删除工作区或停止 Apple `container` 后台服务）。清理完成后画面会自动回到未安装镜像的初始界面——无需申请任何访达权限，如需移除应用本身直接把 `Hi0.app` 拖进废纸篓即可。
- **命令行卸载：**
  ```bash
  pnpm hi0 uninstall                    # 仅预览所有检测到的残留项（不删除任何文件）
  pnpm hi0 uninstall --yes --all        # 清理容器/镜像、MCP/Skill、缓存，停止引擎并将 Hi0.app 移至废纸篓
  ```
- **手动清理（若你已直接删掉 `Hi0.app`）：**
  ```bash
  container stop hi0-computer; container delete hi0-computer
  container image delete hi0-runtime:v1
  rm -rf ~/Library/Application\ Support/Hi0 ~/Library/Caches/Hi0 ~/Library/Logs/Hi0 \
         ~/Library/Caches/app.hi0.space ~/Library/WebKit/app.hi0.space \
         ~/Library/Preferences/app.hi0.space.plist ~/.agents/skills/hi0-computer
  ```
  如果你也不再需要 Apple `container` CLI 本身，可先运行 `container system stop`，再按安装方式执行 `sudo /usr/local/bin/uninstall-container.sh -d`（官方 `.pkg`）或 `brew uninstall --cask container`。

## 开源协议

基于 [Apache-2.0](LICENSE) 发布。第三方开源组件归属与声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
