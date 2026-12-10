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
  An isolated Linux desktop sandbox for AI agents — streamed per-window over pure Wayland at up to 120 FPS and driven through Code Mode MCP.
</p>

<p align="center">
  <a href="https://hi0.app">Website</a> ·
  <a href="https://github.com/Rowtion/hi0-computer/releases/latest">Releases</a> ·
  <a href="skills/hi0-computer/SKILL.md">Agent Skill</a> ·
  <a href="LICENSE">Apache-2.0</a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

---

**Hi0 Computer** gives external AI agents (Claude Code, Codex, Cursor, Antigravity, Windsurf, OpenCode, OpenClaw, Gemini CLI, DeepSeek Harness, and other MCP clients) their own isolated Linux desktop inside a local micro-VM.

Instead of hijacking your host mouse, running blind in headless scripts, or burning dozens of LLM turns clicking pixel by pixel, agents execute Python/JavaScript scripts directly against a live Linux desktop while you watch every window in real time and click once to lock or take over.

## Why Hi0 Computer

- **Per-window pure Wayland, no VNC.** Windows stream directly from a headless Wayland compositor (`wland`, STREAM v2, up to 120 FPS) as independent surfaces rather than a single flat VNC framebuffer.
- **Code Mode MCP (4 tools, 10–40× fewer turns).** Instead of exposing dozens of chatty GUI primitives, agents run Python or JavaScript inside the container with a pre-imported `hi0` SDK — generating files with native libraries (`openpyxl`, `matplotlib`, `Pillow`, `python-docx`, `soffice`), launching apps on stage, and running `observe → filter → act` loops locally without dumping raw DOM/AT-SPI trees into chat.
- **Semantic before pixels.** `hi0.ui.observe` reads Chromium/Electron DOM trees over private CDP and native GTK/Qt controls over AT-SPI2 before falling back to coordinates or screenshots.
- **Human always wins.** An epoch-gated `InputArbiter` enforces instant human lock across both GUI and shell channels. Handing control back increments `epoch`, invalidating stale element refs from before the interruption.
- **Defense-in-depth isolation.** Separate `guiuser` (uid 1000) and `shelluser` (uid 1001) inside the micro-VM, an egress firewall blocking RFC1918/link-local/ULA private ranges, explicit human approval before mounting any new host folder under `/host/<name>`, strict same-port Origin/CSRF checks, and zero plaintext password capture.

## Architecture

```text
External MCP Clients (Claude Code, Codex, Cursor, Antigravity, OpenClaw, ...)
        │  Streamable HTTP (http://127.0.0.1:17700/mcp) or stdio (@hi0/mcp-server)
        ▼
  Hi0 Hub (packages/wland-hub)
    ├── InputArbiter         epoch-gated human/agent control + instant lock
    ├── DisplayMux           per-window Wayland stream fan-out to desktop console
    ├── Code Mode bridge     in-container Python/JS runner with pre-imported `hi0` SDK
    └── HostFS relay         human-approved `/host/<project>` workspace mounts
        │
        ▼  Apple container (macOS) · WSL 2 (Windows) · Docker / Podman (Linux)
  Isolated Linux Micro-VM (container/)
    ├── wland                pure-Wayland compositor (STREAM v2, up to 120 FPS)
    ├── guiuser (uid 1000)   Chromium, VS Code, LibreOffice, Inkscape, GIMP, Foot, Nautilus
    ├── shelluser (uid 1001) isolated script & shell execution user
    └── egress firewall      blocks private RFC1918 / link-local / ULA ranges
```

## Code Mode MCP Surface

Hi0 Computer exposes a compact 4-tool Code Mode surface over Streamable HTTP (`http://127.0.0.1:17700/mcp`) and stdio (`@hi0/mcp-server`):

| Tool | Purpose |
| :--- | :--- |
| `hi0_search` | Inspect live windows, installed apps, active `/host` mounts, dev ports, control state, and on-demand code recipes. |
| `hi0_execute` | Run Python or JavaScript inside the container with pre-imported `hi0` SDK (`hi0.app.*`, `hi0.ui.*`, `hi0.files.*`, `hi0.phase()`, `hi0.deliver()`, `hi0.result()`), with optional turn-end visual check (`includeScreenshot: true`). |
| `hi0_screenshot` | Capture desktop, window, or logical region screenshots on demand. |
| `human_takeover` | Pause and hand control to the human for login, 2FA, CAPTCHA, payment, or review. |

Example `hi0_execute` script (one turn from data → live desktop verification → deliverable):

```python
import os, openpyxl

hi0.phase("Build Q3 revenue model")
out_dir = os.getcwd() if os.getcwd().startswith("/host/") else "/workspace/out"
os.makedirs(out_dir, exist_ok=True)
out = os.path.join(out_dir, "q3_revenue.xlsx")

wb = openpyxl.Workbook()
ws = wb.active
ws.append(["Channel", "Q1", "Q2", "Q3", "Total"])
ws.append(["Self-Serve", 120000, 148000, 185000, "=SUM(B2:D2)"])
wb.save(out)

hi0.phase("Open in LibreOffice Calc")
hi0.app.launch("libreoffice-calc", args=[out], layout="maximize")
hi0.deliver(out, "Q3 Revenue Model")
hi0.result({"file": out})
```

## Install

### macOS (Apple Silicon · macOS 15+)

Requires [Apple `container`](https://github.com/apple/container):

1. Download the Apple-notarized macOS `.dmg` from **[GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/latest)** and drag `Hi0.app` to `/Applications`.
2. Launch Hi0 Computer. First-run setup guides you through installing Apple `container` (or `brew install --cask container`), pulls the ARM64 Linux runtime image, and boots the desktop.

### Windows (Windows 11 x64)

Requires WSL 2 (guided setup included):

1. Download the Windows installer (`.exe`) or portable ZIP from **[GitHub Releases](https://github.com/Rowtion/hi0-computer/releases/latest)**.
2. Launch Hi0 Computer. First-run setup verifies/installs WSL 2, imports the Linux amd64 runtime (with `/dev/dxg` DirectX 12 GPU acceleration), and boots the desktop.

### Linux (from source)

Linux hosts can run directly from source using Docker or Podman (`HI0_VM_RUNTIME=docker` or `podman`; see [Build from source](#build-from-source)).

## Connect an Agent

Choose whichever flow fits your setup:

1. **In-app auto-config:** Open **Settings → AI Users & Connections** in Hi0 Computer to detect installed clients and write their MCP config automatically.
2. **CLI + official Agent Skill:**
   ```bash
   pnpm hi0 init        # Configure detected MCP clients + install the hi0-computer skill
   pnpm hi0 doctor      # Diagnose Node.js, VM runtime, Hub health, clients, and skill
   ```
   Or install the standalone Code Mode skill directly:
   ```bash
   npx skills add Rowtion/hi0-computer
   ```
3. **Manual Streamable HTTP MCP config:**
   ```json
   {
     "mcpServers": {
       "hi0": {
         "url": "http://127.0.0.1:17700/mcp"
       }
     }
   }
   ```

## Current Status & Limitations

Hi0 Computer is in rapid early release — interfaces and desktop UX evolve quickly; do not store irreplaceable production data inside the sandbox.

- **No hardware GPU on macOS yet.** Apple `container` does not currently expose VirtIO-GPU, so Chromium WebGL and heavy 3D canvases use software rasterization on macOS. (Windows 11 x64 uses WSL 2 `/dev/dxg` DirectX 12 GPU acceleration.)
- **Pure Wayland, no XWayland.** X11-only Linux GUI apps will not run; use Wayland-native apps (Chromium, VS Code, LibreOffice, Inkscape, GIMP, Obsidian, Foot, Nautilus) or web apps.
- **Linux hosts run from source.** Pre-built desktop installers currently ship for macOS (Apple Silicon) and Windows 11 (x64).

## Build from Source

Requires Node.js `>= 22`, `pnpm@10`, plus Apple `container` + Xcode Command Line Tools (macOS), Docker/Podman (Linux), or WSL 2 + Rust (Windows).

```bash
pnpm install
pnpm build
pnpm hub:start                        # http://127.0.0.1:17700
# On Linux with Docker / Podman:
# HI0_VM_RUNTIME=docker pnpm hub:start
```

Build the self-contained macOS app bundle or DMG:

```bash
HI0_BUNDLE_RUNTIME=1 pnpm mac:build   # dist/Hi0.app
pnpm mac:dmg                          # dist/Hi0-*.dmg
```

Verify typecheck, unit tests, and design tokens:

```bash
pnpm typecheck && pnpm test && pnpm design:check
```

## Uninstall

Dragging `Hi0.app` to the macOS Trash removes the app bundle only — it cannot automatically delete the Linux runtime image (`hi0-runtime:v1`) or host MCP entries. For a zero-residue uninstall:

- **In-app (recommended):** Open **Settings → General → Uninstall Hi0 Computer** to inspect exact local footprints and remove containers & images, MCP configs & Agent Skill, and app data/logs/caches (with optional workspace cleanup or stopping the Apple `container` service). Once cleared, the app returns to the clean initial setup screen — drag `Hi0.app` to Trash if you want to remove the app bundle too (zero Finder permissions required).
- **From CLI:**
  ```bash
  pnpm hi0 uninstall                    # preview everything detected (dry run)
  pnpm hi0 uninstall --yes --all        # remove runtime, MCP/skills, caches, stop engine & trash Hi0.app
  ```
- **Manual macOS cleanup** (if you already deleted `Hi0.app`):
  ```bash
  container stop hi0-computer; container delete hi0-computer
  container image delete hi0-runtime:v1
  rm -rf ~/Library/Application\ Support/Hi0 ~/Library/Caches/Hi0 ~/Library/Logs/Hi0 \
         ~/Library/Caches/app.hi0.space ~/Library/WebKit/app.hi0.space \
         ~/Library/Preferences/app.hi0.space.plist ~/.agents/skills/hi0-computer
  ```
  If you no longer need Apple `container` itself, stop and uninstall it with `container system stop` followed by `sudo /usr/local/bin/uninstall-container.sh -d` (official `.pkg`) or `brew uninstall --cask container`.

## License

[Apache-2.0](LICENSE). Third-party attributions are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
