<p align="center">
  <a href="https://hi0.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/hi0-logo-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="assets/hi0-logo-light.svg" />
      <img alt="Hi0 Computer" src="assets/hi0-logo-light.svg" height="48" />
    </picture>
  </a>
</p>

<h1 align="center">Hi0 Computer</h1>

<p align="center">
  A local Linux desktop sandbox for MCP agents, streamed per-window over Wayland at 120 FPS.
</p>

<p align="center">
  <a href="https://demo.hi0.app"><strong>Live Demo</strong></a> ·
  <a href="https://hi0.app">Website</a> ·
  <a href="https://github.com/Rowtion/hi0-computer/releases">Releases</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="assets/hero-desktop.jpg" alt="Hi0 Computer running an interactive 3D CAD workspace driven by an external MCP agent" width="100%" />
</p>

**Hi0 Computer** gives external AI agents (Claude Code, Codex, Grok Build, Antigravity, OpenClaw, and other MCP clients) their own isolated Linux desktop inside a local micro-VM. Instead of hijacking your host cursor or running blind in headless scripts, agents work inside real Linux GUI apps while you watch live and click once to take over or lock input.

> **Try it in your browser:** [**demo.hi0.app**](https://demo.hi0.app) — connect your own MCP agent to an instant cloud sandbox, or watch real zero-script desktop runs at [**hi0.app/#real-runs**](https://hi0.app/#real-runs).

## Real Agent Runs (Zero Script Shortcuts)

All 4 runs below were executed end-to-end inside real Linux desktop apps by a clean external MCP agent (`Antigravity`) from a single natural prompt — **real GUI interaction, zero Python/curl shortcuts**, only idle thinking pauses trimmed. Watch full videos & copy prompts at [**hi0.app/#real-runs**](https://hi0.app/#real-runs).

| VS Code + Browser Debug Loop (`VS Code` + `Chromium`) | Live Browser Research (`Chromium`) |
| :---: | :---: |
| <a href="https://hi0.app/#real-runs"><img src="assets/demo-vscode-ide-loop.jpg" alt="Side-by-side VS Code editor and terminal fixing bugs live in Chromium" width="100%" /></a> | <a href="https://hi0.app/#real-runs"><img src="assets/demo-web-research.jpg" alt="Chromium browsing GitHub Trending and rendering an interactive Top 3 comparison dashboard" width="100%" /></a> |
| **92 MCP steps · Side-by-side IDE + Browser** (`8m 19s` → `35s`) | **57 MCP steps · 0 shell calls** (`8m 38s` → `34s`) |
| Reproduced broken region filters, P95 bug, and CSS overlap in Chromium + failing tests in VS Code terminal, edited code directly in VS Code, verified live reload, and ran tests green. | Filtered GitHub Trending (`TypeScript · This week`) live in Chromium, inspected the Top 3 repos & READMEs, and opened an interactive comparison dashboard in a new tab. |

| Live Spreadsheet Modeling (`LibreOffice Calc`) | Live Vector Architecture Design (`Inkscape 1.4`) |
| :---: | :---: |
| <a href="https://hi0.app/#real-runs"><img src="assets/demo-calc-modeling.jpg" alt="LibreOffice Calc SaaS revenue model with formulas, formatting, and live grouped column chart" width="100%" /></a> | <a href="https://hi0.app/#real-runs"><img src="assets/demo-inkscape-diagram.jpg" alt="Inkscape vector architecture diagram drawn directly with visible mouse pointer tools" width="100%" /></a> |
| **101 MCP steps · 45 visible pointer ops · 0 shell** (`26m 06s` → `39s`) | **423 MCP steps · 241 visible pointer ops · 0 shell** (`22m 59s` → `39s`) |
| Typed Q1–Q4 SaaS revenue live in Calc, drag-filled `SUM` / growth / share formulas, styled via toolbar, drag-selected to insert a chart, and edited Q4 live to watch the chart jump. | Drew 4 color-coded rounded cards, aligned with Align & Distribute, routed Bezier arrows + dashed feedback loop, and exported a 2480×920 192 DPI PNG directly in Inkscape GUI. |

<details>
<summary><strong>Copy all 4 exact single-sentence prompts</strong></summary>

1. **VS Code + Browser Debug Loop**:
   > `Open /workspace/pulse-metrics in Hi0's VS Code on the left half of the desktop and run its local server (server.py on port 4173) so you can open http://127.0.0.1:4173 in Chromium on the right half side by side. First click the region filter buttons in Chromium to reproduce the broken filtering, wrong P95 latency, and overlapping KPI cards, and run the unit tests in VS Code's integrated terminal to confirm the failures. Then edit metrics.py and static/styles.css directly inside VS Code's editor to fix all bugs, save, reload Chromium to verify the clean layout and region filters live, and re-run the unit tests in VS Code's integrated terminal so all tests pass green.`
2. **Live Browser Research**:
   > `Use Hi0's Chromium browser directly (no curl or API calls) to browse GitHub Trending, filter by TypeScript for this week, click into the top 3 repositories to inspect their stars, licenses, recent activity, and READMEs in the browser, then open a polished interactive comparison page of those 3 projects in a new Chromium tab for me to review.`
3. **Live Calc Modeling**:
   > `Use Hi0's LibreOffice Calc directly (no Python or script generation) to build a polished Q1–Q4 SaaS channel revenue model: type the 4 channels and quarterly figures into the sheet, enter real SUM, growth-rate, and share formulas and drag/fill them across rows, format headers and currency/percentage cells via the toolbar, drag-select the data range to insert a clean chart positioned neatly beside or below the table, and finish by editing one Q4 figure so I can watch the formulas and chart update live.`
4. **Live Inkscape Vector Design**:
   > `Use Hi0's Inkscape GUI directly (no Python, shell, or manual SVG file editing) to design a clean, publication-grade "Local AI Agent Runtime" architecture diagram on the canvas: draw a bold header title, create 4 crisp color-coded rounded cards (MCP Client, Hub & Input Lock, Wayland Compositor, Isolated GUI Apps) with clear labels, connect them with neat arrows using Inkscape's drawing tools, drag-select and align the layout cleanly with balanced spacing, and export the finished diagram as a PNG.`

</details>

## Architecture

```text
External MCP Clients (Claude Code, Codex, Grok Build, Antigravity, ...)
        │  Streamable HTTP (127.0.0.1:17700/mcp) or stdio
        ▼
  Hi0 Hub (packages/wland-hub)
    ├── InputArbiter         epoch-gated human/agent control + instant lock
    ├── DisplayMux           per-window Wayland stream fan-out to Web UI
    └── 4-tier MCP router    T0 Shell/Files -> T1 CDP -> T2 AT-SPI2 -> T3 Vision/Pointer
        │
        ▼  Apple Container (macOS) / WSL2 & Docker (Windows)
  Linux Micro-VM (container/)
    ├── wland                pure-Wayland compositor (STREAM v2, up to 120 FPS)
    ├── guiuser (uid 1000)   Chromium, VS Code, Obsidian, LibreOffice, Foot, WebApps
    ├── shelluser (uid 1001) isolated shell_exec worker with separate UID
    └── egress firewall      blocks private RFC1918 / link-local / ULA ranges
```

A few design choices worth calling out:

- **No VNC / noVNC.** Windows stream directly from a headless Wayland compositor (`wland`) as independent surfaces, so moving or switching apps does not fight a single flat framebuffer.
- **Semantic before pixels.** `ui_observe` reads Chromium/Electron DOM trees over a private CDP pipe (~10 ms) and native GTK/Qt widgets over AT-SPI2 before falling back to lossless screenshots.
- **Human always wins.** Locking the desktop from the top bar blocks every agent channel immediately. Handing control back increments the session `epoch`, invalidating stale element refs from before the interruption.
- **Scoped files and credentials.** `/workspace` syncs with a dedicated host folder (plus any folders you explicitly link under `/projects/<name>`). Saved credentials live in the OS keychain and are filled through the hub without exposing plaintext to the agent.

## MCP tools

Hi0 Computer exposes 12 tools over Streamable HTTP (`http://127.0.0.1:17700/mcp`) and stdio (`@hi0/mcp-server`):

| Group | Tools |
| :--- | :--- |
| Apps & windows | `app_list`, `app_launch`, `app_window` |
| Observe & act | `ui_observe`, `ui_act`, `ui_pointer`, `ui_type`, `ui_screenshot`, `ui_wait` |
| Shell & files | `shell_exec`, `workspace_files` |
| Handoff | `human_takeover` |

## Install (macOS & Windows)

### macOS (Apple Silicon · macOS 15+)

Requires [Apple `container`](https://github.com/apple/container):

1. Download the Apple-notarized [`Hi0-0.1.8.dmg`](https://dl.hi0.app/Hi0-0.1.8.dmg) (also on [GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/tag/v0.1.8)) and drag `Hi0.app` to `/Applications`.
2. Launch Hi0 Computer. If Apple `container` is not installed yet, Hi0 Computer guides you through installing the official Apple-signed `.pkg` (or `brew install --cask container`), pulls the ARM64 Linux runtime image, initializes your workspace folder, and boots the desktop.

### Windows (Windows 11 x64)

Requires WSL 2 (zero-popup guided install included):

1. Download [`Hi0-0.1.8-win-x64-setup.exe`](https://dl.hi0.app/releases/v0.1.8/Hi0-0.1.8-win-x64-setup.exe) or the portable ZIP [`Hi0-0.1.8-win-x64-portable.zip`](https://dl.hi0.app/releases/v0.1.8/Hi0-0.1.8-win-x64-portable.zip) (also on [GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/tag/v0.1.8)).
2. Launch Hi0 Computer. First-run onboarding silently verifies/installs WSL 2, imports the Linux amd64 runtime (with `/dev/dxg` DirectX 12 GPU acceleration), and boots the desktop.

## Connect an agent

Open **Settings → AI Users & Connections** in Hi0 Computer to detect installed clients and write their MCP config automatically, run the local CLI (`pnpm hi0 init` to configure detected MCP clients + install the official Agent Skill, or `pnpm hi0 doctor` to diagnose setup), install the skill directly via `npx skills add Rowtion/hi0-computer`, or point any Streamable HTTP MCP client at:

```json
{
  "mcpServers": {
    "hi0": {
      "url": "http://127.0.0.1:17700/mcp"
    }
  }
}
```

## Current status and limitations

Hi0 Computer is an early release (`v0.1.8`). Expect rapid changes and do not keep sensitive production data in it yet.

- **No hardware GPU on macOS yet.** Apple `container` does not currently expose VirtIO-GPU, so Chromium WebGL and heavy 3D canvases run on software rasterization on macOS. (Windows 11 x64 uses WSL 2 with `/dev/dxg` DirectX 12 GPU acceleration.)
- **Pure Wayland, no XWayland.** X11-only Linux GUI apps will not launch; stick to Wayland-native apps (Chromium, VS Code, Obsidian, LibreOffice, Foot, Nautilus, marimo, JupyterLab) or WebApps.
- **Linux hosts (from source).** Pre-built desktop installers ship for macOS (Apple Silicon) and Windows 11 (x64). On Linux, the hub includes Docker/Podman VM drivers (`HI0_VM_RUNTIME=docker` or `podman`) when running from source (`pnpm hub:start` + Web UI at `http://127.0.0.1:17700`).

## Build from source

Requires Node.js `>= 22`, `pnpm@10`, plus Apple `container` + Xcode Command Line Tools (macOS), Docker/Podman (Linux), or WSL2 + Rust (Windows).

```bash
pnpm install
pnpm build
pnpm hub:start                        # http://127.0.0.1:17700
# On Linux with Docker/Podman:
# HI0_VM_RUNTIME=docker pnpm hub:start
```

Build the self-contained macOS app bundle or DMG:

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-0.1.8.dmg
```

Verify typecheck, unit tests, and design tokens:

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## License

[Apache-2.0](LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
