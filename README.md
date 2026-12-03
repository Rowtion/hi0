<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center"><a href="https://hi0.app"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/hi0-logo-dark.svg" /><source media="(prefers-color-scheme: light)" srcset="assets/hi0-logo-light.svg" /><img alt="Hi0" src="assets/hi0-logo-light.svg" height="54" /></picture></a></p>

<h3 align="center">An isolated, observable desktop runtime for your AI agents</h3>

<p align="center"><a href="https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.1/Hi0-0.1.0-alpha.1-arm64.dmg"><img src="assets/buttons/download-mac-en.svg" alt="Download for macOS" height="42" /></a></p>

<p align="center">Free · Open Source (<a href="LICENSE">Apache-2.0</a>) · Local &amp; Offline-ready · <a href="https://hi0.app">Website (hi0.app)</a> · <a href="https://github.com/Rowtion/hi0/releases">Releases</a></p>

<p align="center"><a href="https://hi0.app"><img src="assets/hero-desktop.jpg" alt="Hi0 Space — Live Agent 3D CAD Stage" width="100%" /></a></p>

> [!NOTE]
> **Early Alpha (`v0.1.0-alpha.1`)** — Hi0 is experimental software under rapid iteration. Features, configuration, and APIs may change quickly. Please do not store critical production data or high-sensitivity credentials yet; provided "AS IS" under Apache-2.0.

Hi0 is a free, open-source desktop runtime that gives external AI agents — **Claude Code, Grok Build, Codex, Antigravity, OpenClaw**, and 19+ MCP clients — a real, isolated 120 FPS Wayland workspace on your Mac. Instead of running blind in headless browsers or clicking directly on your host machine, agents operate real Linux GUI apps inside a micro-VM while you watch live and take over with one click.

**Local-first, offline-ready, and physically isolated.** Everything runs on Apple Silicon via Apple's `container` (`Virtualization.framework`). GUI sessions (`guiuser`) and shell execution (`shelluser`) run under separate UIDs, private LAN ranges are blocked at the egress firewall, and saved credentials stay encrypted in macOS Keychain — agents never see plaintext passwords or arbitrary host files.

## Quick start

**Requirements:** Apple Silicon Mac, macOS 15+, and [Apple `container` CLI](https://github.com/apple/container).

Download [`Hi0-0.1.0-alpha.1-arm64.dmg`](https://github.com/Rowtion/hi0/releases/download/v0.1.0-alpha.1/Hi0-0.1.0-alpha.1-arm64.dmg) (or visit [hi0.app](https://hi0.app)), drag **Hi0.app** into `/Applications`, and launch it. First-run onboarding checks Apple `container`, downloads the ARM64 runtime image, creates your synced workspace (`~/Hi0`), and boots the desktop automatically.

> **First launch on macOS 15+ (not yet Apple-notarized):** Because this early alpha build is not yet signed with an Apple Developer ID, macOS Gatekeeper will block the first launch. Go to **System Settings → Privacy & Security → Open Anyway**, or run:
> ```bash
> xattr -cr /Applications/Hi0.app
> ```

## Connect an agent

Open **Settings → AI Users & Connections** inside Hi0 to auto-detect and configure Claude Code, Grok Build, Codex, Antigravity, Windsurf, VS Code, Gemini CLI, OpenClaw, and more in one click.

Or point any Streamable HTTP MCP client directly at your local hub:

```json
{
  "mcpServers": {
    "hi0": {
      "url": "http://127.0.0.1:17700/mcp?user=cursor"
    }
  }
}
```

## How it fits together

<p align="center"><img src="assets/activity-audit.jpg" alt="Hi0 Live Activity Timeline and Outputs Inspector" width="100%" /></p>

- **120 FPS pure-Wayland micro-VM** (`container/`) — runs real desktop apps (Chromium, VS Code, Blender, Obsidian, LibreOffice, Foot, and custom WebApps) streamed per-window over `wland` STREAM v2.
- **4-tier semantic routing** (`packages/wland-hub`, `packages/mcp-server`) — exposes 12 orthogonal MCP tools that prefer Shell/Files (`T0`), Chromium/Electron CDP (`T1`), and AT-SPI2 accessibility coordinates (`T2`) before falling back to lossless screenshots and pointer strokes (`T3`).
- **Human-in-the-loop control** — the top Dynamic Island keeps three honest states (`Idle · Lock`, `Locked · Unlock`, `<Agent> · Stop`). Locking blocks all agent channels immediately; handing back increments `epoch` and invalidates stale UI refs.
- **Zero-secret Vault & synced Space** — `/workspace` syncs bidirectionally with `~/Hi0` (plus explicitly approved host folders at `/projects/<name>`), while Keychain-backed credential fill and `human_takeover` handle logins and 2FA cleanly.

## Build from source

Requires Node.js `>= 22`, `pnpm@10`, and Xcode Command Line Tools.

```bash
pnpm install
pnpm build
pnpm hub:start        # http://127.0.0.1:17700
```

Build the native macOS app or self-contained DMG:

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-0.1.0-alpha.1-arm64.dmg
```

Run checks and tests:

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## License

Licensed under the [Apache License 2.0](LICENSE). Third-party open-source notices are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
