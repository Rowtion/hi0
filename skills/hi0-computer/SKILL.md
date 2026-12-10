---
name: hi0-computer
description: Drive the isolated Hi0 Computer Linux desktop via Code Mode MCP (hi0_search, hi0_execute, hi0_screenshot, human_takeover). Use when running desktop GUI apps (Chromium, VS Code, LibreOffice, Inkscape, GIMP), building and visually verifying files on stage, browsing or debugging web UIs visually, or handing off login/CAPTCHA/payment to a human.
---

# Hi0 Computer

Operate the isolated Wayland Linux desktop in tight, low-round-trip turns using Code Mode (`hi0_search`, `hi0_execute`, `hi0_screenshot`, `human_takeover`).

For exact `hi0` Python/JS SDK signatures, window layouts, and batch patterns, read [`references/sdk-and-recipes.md`](references/sdk-and-recipes.md).

## Workflow

1. **Orient once (`hi0_search`)**
   - Call `hi0_search` at task start to inspect open windows, installed apps, mounted `/host/<project>` roots, active `devPorts`, and control state.
   - Pass a topic `query` (e.g. `"spreadsheet"`, `"webpage"`, `"pdf"`, `"chart"`, `"browser"`) to fetch matching recipes and `declare: { action: "new_session" | "new_turn", sessionTitle, turnTitle }` in the user's language.
   - Only pass `workspacePath` when the user task explicitly works on files inside a host project directory; omit it for standalone web research, reports, charts, HTML digests, or deliverables in the Hi0 Space.
   - *Done when* you know the target mount/output path, relevant running windows, and applicable recipe.

2. **Code first, stage second (`hi0_execute`)**
   - Generate structured deliverables in one Python or JavaScript script using installed container libraries (`openpyxl`, `pandas`, `matplotlib`, `Pillow`, `python-docx`, HTML/CSS/JS, `soffice --headless`), then display the result on stage with `hi0.app.launch(..., layout="maximize")`.
   - Set `includeScreenshot: true` on the same `hi0_execute` call to visually verify layout, typography, and rendering without spending an extra turn.
   - *Done when* the artifact is written to disk, opened on stage, and visually verified.

3. **Keep GUI loops inside code (`hi0_execute`)**
   - When the task requires live interaction inside Chromium, VS Code, LibreOffice, Inkscape, or GIMP, put `hi0.ui.observe()`, DOM/AT-SPI filtering, retries, and `hi0.ui.click` / `fill` / `act` / `pointer` / `wait` loops inside a single script so raw accessibility trees stay inside the container.
   - Mark major milestones with `hi0.phase("<short title>")` in the user's language so Hi0 Dynamic Island reflects live progress.
   - *Done when* the intended application state is achieved and confirmed by structured script output or the turn-end screenshot.

4. **Publish only final deliverables (`hi0.deliver`)**
   - Write final outputs into `os.getcwd()` (`/host/<project>` when mounted, otherwise `/workspace/out/`).
   - Call `hi0.deliver(path, "<clear human title in user language>")` for final user-facing files only; for artifacts authored inside a GUI app, save or export them to disk first and then call `hi0.deliver`.
   - *Done when* every requested deliverable exists on disk, is registered with `hi0.deliver`, and matches the verified visual result.

5. **Yield cleanly to the human (`human_takeover`)**
   - When hitting authentication, 2FA, CAPTCHA, payment, or a decision requiring human judgment, call `human_takeover(reason, kind, app)` and pause.
   - If any tool returns `HUMAN_IN_CONTROL` or `PAUSED`, stop issuing desktop actions and wait for handback; after handback, re-run `hi0.ui.observe()` because `epoch` increments and earlier `@e` refs expire.
   - *Done when* control returns and fresh refs are observed.

## Guardrails

- **Match user language**: write `title`, `declare` titles, `hi0.phase(...)`, and `hi0.deliver(...)` titles in the same language as the user prompt.
- **Target by `@e` ref or coordinates**: pass `@e` refs returned by `hi0.ui.observe()` or logical `(x, y)` coordinates to `hi0.ui.click(...)`; filter observation trees inside code and return only concise summaries via `hi0.result(...)`.
- **Keep deliverables clean**: reserve `hi0.deliver(...)` for finished user files; leave scratch scripts, debug screenshots, and auxiliary `.css`/`.js` helpers undeclared.
- **Avoid loopback console recursion**: serve preview servers on a free port (such as `4173` or `5173`) or open `file:///workspace/...` directly rather than Hi0's own hub port.
- **Verify visually before claiming success**: inspect the screenshot returned by `includeScreenshot: true` (or a targeted `hi0_screenshot`) whenever visual layout, charts, diagrams, or rendered webpages matter.
