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
  A local Linux desktop sandbox for MCP agents, streamed per-window over Wayland at 120 FPS.
</p>

<p align="center">
  <a href="https://demo.hi0.app"><strong>Live Demo</strong></a> ·
  <a href="https://hi0.app">Website</a> ·
  <a href="https://github.com/Rowtion/hi0/releases">Releases</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <img src="assets/hero-desktop.jpg" alt="Hi0 running an interactive 3D CAD workspace driven by an external MCP agent" width="100%" />
</p>

Hi0 gives external AI agents (Claude Code, Codex, Grok Build, Antigravity, OpenClaw, and other MCP clients) their own isolated Linux desktop inside a local micro-VM. Instead of hijacking your host cursor or running blind in headless scripts, agents work inside real Linux GUI apps while you watch live and click once to take over or lock input.

> **Try it in your browser:** [**demo.hi0.app**](https://demo.hi0.app) — watch 4 real single-prompt agent replays (zero scripted shortcuts), or connect your own MCP agent to an instant cloud Linux sandbox.

## Real single-prompt runs

Every showcase below was executed from scratch by a clean external MCP agent (`Antigravity`) given **one unmodified prompt** inside Hi0 — watch the full replays (idle thinking pauses trimmed) at [**hi0.app/#real-runs**](https://hi0.app/#real-runs) or [**demo.hi0.app**](https://demo.hi0.app):

| Interactive Starry Gallery (`32` MCP steps · `21m 38s`) | Van Gogh's *The Starry Night* (`72` MCP steps · `19m 28s`) |
| :---: | :---: |
| [![SIDEREAL Interactive Starry Gallery](assets/demo-starry-gallery.jpg)](https://hi0.app/#real-runs) | [![The Starry Night in GIMP 3.0](assets/demo-starry-night.jpg)](https://hi0.app/#real-runs) |
| *"Use Hi0 to build a jaw-dropping interactive webpage with an animated starry-sky background and a refined scrolling gallery that opens instantly locally with a premium feel, and show it to me when it's done."*<br/>**Built:** C++ OpenMP raytracer (7 celestial plates) + self-hosted Chromium WebApp | *"Use Hi0 to paint a 1:1 reproduction of Van Gogh's "The Starry Night" on the desktop."*<br/>**Built:** 3-pass impasto oil engine + live GIMP 3.0 brushwork & canvas fit |

| Landscape Photo Retouch & Proof Sheet (`107` MCP steps · `19m 22s`) | Quarterly Financial Model & Report (`50` MCP steps · `12m 55s`) |
| :---: | :---: |
| [![Glencoe Landscape Retouch & Proof Sheet](assets/demo-photo-retouch.jpg)](https://hi0.app/#real-runs) | [![FY2025 Financial Model & Executive Report](assets/demo-financial-report.jpg)](https://hi0.app/#real-runs) |
| *"Use Hi0 to find a high-quality, moody underexposed landscape photo, retouch it in a professional photo editor, and create a before-and-after comparison sheet for me to review."*<br/>**Built:** Live 5-step GIMP 3.0 GEGL `fx` stack (`.xcf`) + 2800×2140 proof sheet | *"Use Hi0 to build an analytical quarterly financial and channel-growth spreadsheet with real formulas for totals, growth rates, and rankings plus clean charts, then compile it into a document report for me to review."*<br/>**Built:** 4-sheet LibreOffice Calc model (`562` live formulas, `0` errors) + 4-page Writer report |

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

Hi0 exposes 12 tools over Streamable HTTP (`http://127.0.0.1:17700/mcp`) and stdio (`@hi0/mcp-server`):

| Group | Tools |
| :--- | :--- |
| Apps & windows | `app_list`, `app_launch`, `app_window` |
| Observe & act | `ui_observe`, `ui_act`, `ui_pointer`, `ui_type`, `ui_screenshot`, `ui_wait` |
| Shell & files | `shell_exec`, `workspace_files` |
| Handoff | `human_takeover` |

## Install (macOS)

Requires **Apple Silicon · macOS 15+** and [Apple `container`](https://github.com/apple/container):

1. Download the Apple-notarized [`Hi0-0.1.6.dmg`](https://dl.hi0.app/Hi0-0.1.6.dmg) (also on [GitHub Releases](https://github.com/Rowtion/hi0/releases/tag/v0.1.6)) and drag `Hi0.app` to `/Applications`.
2. Launch Hi0. If Apple `container` is not installed yet, Hi0 guides you through installing the official Apple-signed `.pkg` (or `brew install --cask container`), pulls the ARM64 Linux runtime image, initializes your workspace folder, and boots the desktop.

## Connect an agent

Open **Settings → AI Users & Connections** in Hi0 to detect installed clients and write their MCP config automatically, or point any Streamable HTTP MCP client at:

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

Hi0 is an early release (`v0.1.6`). Expect rapid changes and do not keep sensitive production data in it yet.

- **No hardware GPU on macOS yet.** Apple `container` does not currently expose VirtIO-GPU, so Chromium WebGL and heavy 3D canvases run on software rasterization on macOS.
- **Pure Wayland, no XWayland.** X11-only Linux GUI apps will not launch; stick to Wayland-native apps (Chromium, VS Code, Obsidian, LibreOffice, Foot, Nautilus, marimo, JupyterLab) or WebApps.
- **Windows support in progress.** The WSL2 (with `/dev/dxg` DirectX 12 GPU) and WebView2 shell implementation is in `main` and currently undergoing hardware verification before release installers are published.

## Build from source

Requires Node.js `>= 22`, `pnpm@10`, and Xcode Command Line Tools (macOS) or Rust + NSIS (Windows).

```bash
pnpm install
pnpm build
pnpm hub:start                        # http://127.0.0.1:17700
```

Build the self-contained macOS app bundle or DMG:

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-0.1.6.dmg
```

Verify typecheck, unit tests, and design tokens:

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## License

[Apache-2.0](LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
