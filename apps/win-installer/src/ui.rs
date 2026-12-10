use crate::i18n::InstallerStrings;

pub fn build_installer_html(
    strings: &InstallerStrings,
    version: &str,
    default_dir: &str,
    initial_mode: &str,
) -> String {
    let strings_json = serde_json::to_string(strings).unwrap_or_else(|_| "{}".to_string());
    let dir_json = serde_json::to_string(default_dir).unwrap_or_else(|_| "\"\"".to_string());
    let ver_json = serde_json::to_string(version).unwrap_or_else(|_| "\"0.1.0\"".to_string());
    let mode_json = serde_json::to_string(initial_mode).unwrap_or_else(|_| "\"ready\"".to_string());
    let locale = strings.locale;

    format!(
        r#"<!doctype html>
<html lang="{locale}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after {{ box-sizing: border-box; }}
  html, body {{
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    user-select: none;
    font-family: "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", "Microsoft JhengHei UI", "Yu Gothic UI", "Malgun Gothic", system-ui, sans-serif;
    -webkit-font-smoothing: auto;
    background: #FFFFFF;
    color: #0F1A26;
  }}
  :root {{
    --bg: #FFFFFF;
    --ink: #0F1A26;
    --sub: #4E5E70;
    --muted: #59697B;
    --sunken: #F2F5F9;
    --border: rgba(26, 48, 69, 0.085);
    --btn-primary: #1868C4;
    --btn-primary-hover: #1459AC;
    --btn-sec: #F2F5F9;
    --btn-sec-hover: #E7ECF3;
    --btn-sec-ink: #1A2B3C;
    --btn-danger: #C93838;
    --btn-danger-hover: #B02D2D;
    --track: #E7ECF3;
    --ctrl-hover: rgba(26, 48, 69, 0.06);
    --badge-ok-bg: rgba(22, 128, 63, 0.11);
    --badge-ok-fg: #16803F;
    --badge-err-bg: rgba(201, 56, 56, 0.11);
    --badge-err-fg: #C93838;
    --mark-bg: #FFFFFF;
    --mark-stroke: rgba(27, 30, 37, 0.12);
    --mark-fg: #1B1E25;
  }}
  @media (prefers-color-scheme: dark) {{
    html, body {{ background: #0B0E13; color: #FFFFFF; }}
    :root {{
      --bg: linear-gradient(180deg, #0D1219 0%, #090C11 100%);
      --ink: #FFFFFF;
      --sub: #92A2B4;
      --muted: #77879A;
      --sunken: #121720;
      --border: rgba(196, 226, 248, 0.10);
      --btn-primary: #3888F0;
      --btn-primary-hover: #2D7AE0;
      --btn-sec: #121720;
      --btn-sec-hover: #1A2230;
      --btn-sec-ink: #EAF0F7;
      --btn-danger: #E05252;
      --btn-danger-hover: #C93838;
      --track: #161E2A;
      --ctrl-hover: rgba(196, 226, 248, 0.08);
      --badge-ok-bg: rgba(43, 194, 104, 0.15);
      --badge-ok-fg: #2BC268;
      --badge-err-bg: rgba(240, 106, 106, 0.15);
      --badge-err-fg: #F06A6A;
      --mark-bg: #121720;
      --mark-stroke: rgba(196, 226, 248, 0.16);
      --mark-fg: #F4F7FA;
    }}
  }}
  .shell {{
    width: 100%;
    height: 100%;
    background: var(--bg);
    display: flex;
    flex-direction: column;
  }}
  .titlebar {{
    height: 36px;
    padding: 0 10px 0 14px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
  }}
  .corner-label {{
    font-size: 12px;
    font-weight: 500;
    color: var(--muted);
    letter-spacing: -0.01em;
  }}
  .win-ctrls {{
    display: flex;
    align-items: center;
    gap: 2px;
  }}
  .ctrl-btn {{
    width: 28px;
    height: 24px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background 140ms ease, color 140ms ease;
  }}
  .ctrl-btn:hover {{ background: var(--ctrl-hover); color: var(--ink); }}
  .ctrl-btn.close:hover {{ background: #C93838; color: #FFFFFF; }}
  .ctrl-btn:disabled {{ opacity: 0.35; cursor: default; pointer-events: none; }}

  .body {{
    flex: 1;
    padding: 16px 32px 26px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
  }}
  .logo-wrap {{
    position: relative;
    margin-bottom: 14px;
  }}
  .badge {{
    position: absolute;
    right: -4px;
    bottom: -4px;
    width: 24px;
    height: 24px;
    border-radius: 9999px;
    display: none;
    align-items: center;
    justify-content: center;
    background: var(--badge-ok-bg);
    color: var(--badge-ok-fg);
  }}
  .badge.show {{ display: flex; }}
  .badge.err {{ background: var(--badge-err-bg); color: var(--badge-err-fg); }}

  h1 {{
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--ink);
  }}
  .sub {{
    margin: 6px 0 22px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--muted);
    max-width: 340px;
    word-break: break-word;
  }}

  .irid-wrap {{
    border-radius: 10px;
    padding: 1.5px;
    background: transparent;
    transition: background 180ms ease, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
  }}
  .irid-wrap:hover, .irid-wrap:focus-within {{
    background: linear-gradient(120deg, #42b9ff 0%, #7f9cff 28%, #d78bf9 56%, #f89ec4 80%, #66d2ff 100%);
  }}
  .irid-wrap:active {{ transform: scale(0.985); }}

  .btn {{
    height: 36px;
    border-radius: 8.5px;
    border: 0;
    font: inherit;
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
    padding: 0 20px;
    transition: background 140ms ease, opacity 140ms ease;
  }}
  .btn-primary {{ background: var(--btn-primary); color: #FFFFFF; width: 100%; }}
  .btn-primary:hover {{ background: var(--btn-primary-hover); }}
  .btn-secondary {{
    background: var(--btn-sec);
    color: var(--btn-sec-ink);
    border: 1px solid var(--border);
  }}
  .btn-secondary:hover {{ background: var(--btn-sec-hover); }}
  .btn-danger {{ background: var(--btn-danger); color: #FFFFFF; }}
  .btn-danger:hover {{ background: var(--btn-danger-hover); }}

  .w-main {{ width: 224px; }}
  .row-actions {{
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
  }}

  .path-toggle {{
    margin-top: 16px;
    border: 0;
    background: transparent;
    color: var(--muted);
    font: inherit;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    cursor: pointer;
    padding: 2px 6px;
    border-radius: 6px;
  }}
  .path-toggle:hover {{ color: var(--sub); }}
  .chevron {{ transition: transform 200ms ease; }}
  .chevron.open {{ transform: rotate(180deg); }}

  .drawer {{
    width: 100%;
    margin-top: 10px;
    display: none;
  }}
  .drawer.open {{ display: block; }}
  .sunken-box {{
    background: var(--sunken);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 10px;
    text-align: left;
  }}
  .path-row {{
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 8px;
  }}
  .path-input {{
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--ink);
    font-family: "Cascadia Mono", "Consolas", monospace;
    font-size: 12px;
    outline: none;
    padding: 4px 6px;
  }}
  .btn-sm {{
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
    border-radius: 7px;
  }}
  .check-label {{
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--sub);
    cursor: pointer;
    padding: 0 4px;
  }}
  .check-label input {{ accent-color: #1868C4; margin: 0; }}

  .prog-wrap {{
    width: 100%;
    max-width: 320px;
  }}
  .track {{
    width: 100%;
    height: 6px;
    border-radius: 9999px;
    background: var(--track);
    overflow: hidden;
  }}
  @keyframes iridSlide {{
    0% {{ background-position: 0% 50%; }}
    100% {{ background-position: 200% 50%; }}
  }}
  .fill {{
    height: 100%;
    width: 6%;
    border-radius: 9999px;
    background: linear-gradient(90deg, #42b9ff 0%, #7f9cff 28%, #d78bf9 56%, #f89ec4 80%, #42b9ff 100%);
    background-size: 200% 100%;
    animation: iridSlide 2.2s linear infinite;
    transition: width 280ms cubic-bezier(0.22, 1, 0.36, 1);
  }}
  .prog-meta {{
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    gap: 8px;
  }}
  .prog-stage {{ color: var(--sub); text-align: left; }}
  .prog-pct {{ color: var(--muted); font-family: "Cascadia Mono", "Consolas", monospace; flex-shrink: 0; }}

  .view {{ display: none; width: 100%; flex-direction: column; align-items: center; }}
  .view.active {{ display: flex; }}
</style>
</head>
<body>
<div class="shell">
  <div class="titlebar" id="titlebar">
    <span class="corner-label" id="corner-label"></span>
    <div class="win-ctrls">
      <button type="button" class="ctrl-btn" id="btn-min" aria-label="Minimize">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M1.5 5h7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
      </button>
      <button type="button" class="ctrl-btn close" id="btn-close" aria-label="Close">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 2l6 6M8 2L2 8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
      </button>
    </div>
  </div>

  <div class="body">
    <div class="logo-wrap">
      <svg xmlns="http://www.w3.org/2000/svg" width="58" height="58" viewBox="0 0 64 64" fill="none">
        <rect width="64" height="64" rx="15" style="fill: var(--mark-bg)" />
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="14.25" style="stroke: var(--mark-stroke)" stroke-width="1.5" />
        <g transform="translate(-0.7 13.46) scale(0.2)" style="fill: var(--mark-fg)">
          <path d="M 52 50 A 12 12 0 0 1 76 50 L 76 73 Q 76 82 85 82 L 111 82 Q 120 82 120 73 L 120 50 A 12 12 0 0 1 144 50 L 144 136 A 12 12 0 0 1 120 136 L 120 113 Q 120 104 111 104 L 85 104 Q 76 104 76 113 L 76 136 A 12 12 0 0 1 52 136 Z" />
          <rect x="160" y="72" width="24" height="76" rx="12" />
          <circle cx="172" cy="48.5" r="13.5" />
          <path fill-rule="evenodd" d="M 200 71.8 A 36.2 36.2 0 0 1 236.2 35.6 L 238.8 35.6 A 36.2 36.2 0 0 1 275 71.8 L 275 114.2 A 36.2 36.2 0 0 1 238.8 150.4 L 236.2 150.4 A 36.2 36.2 0 0 1 200 114.2 Z M 223.2 73.1 A 14.3 14.3 0 0 1 251.8 73.1 L 251.8 112.9 A 14.3 14.3 0 0 1 223.2 112.9 Z" />
        </g>
      </svg>
      <span class="badge" id="status-badge">
        <svg id="badge-icon-ok" width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M3 7.5l2.6 2.6L11 4.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <svg id="badge-icon-err" style="display:none" width="13" height="13" viewBox="0 0 14 14" fill="none"><path d="M4 4l6 6M10 4l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </span>
    </div>

    <h1 id="title">Hi0 Computer</h1>
    <p class="sub" id="subtitle"></p>

    <!-- Ready -->
    <div class="view" id="view-ready">
      <div class="irid-wrap w-main">
        <button type="button" class="btn btn-primary" id="btn-install"></button>
      </div>
      <button type="button" class="path-toggle" id="btn-toggle-opts">
        <span id="path-summary"></span>
        <svg class="chevron" id="chevron" width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="drawer" id="drawer">
        <div class="sunken-box">
          <div class="path-row">
            <input class="path-input" id="install-path" type="text" />
            <button type="button" class="btn btn-secondary btn-sm" id="btn-browse"></button>
          </div>
          <label class="check-label">
            <input type="checkbox" id="chk-shortcut" checked />
            <span id="lbl-shortcut"></span>
          </label>
        </div>
      </div>
    </div>

    <!-- Installing / Uninstalling Progress -->
    <div class="view" id="view-progress">
      <div class="prog-wrap">
        <div class="track"><div class="fill" id="prog-fill"></div></div>
        <div class="prog-meta">
          <span class="prog-stage" id="prog-stage"></span>
          <span class="prog-pct" id="prog-pct">0%</span>
        </div>
      </div>
    </div>

    <!-- Reboot Required -->
    <div class="view" id="view-reboot">
      <div class="row-actions">
        <div class="irid-wrap" style="width: 148px">
          <button type="button" class="btn btn-primary" id="btn-reboot-now"></button>
        </div>
        <button type="button" class="btn btn-secondary" style="min-width: 108px" id="btn-reboot-later"></button>
      </div>
    </div>

    <!-- Done (Direct Launch) -->
    <div class="view" id="view-done">
      <div class="irid-wrap w-main">
        <button type="button" class="btn btn-primary" id="btn-launch"></button>
      </div>
    </div>

    <!-- Uninstall Confirm -->
    <div class="view" id="view-uninstall">
      <label class="check-label" style="margin-bottom: 18px">
        <input type="checkbox" id="chk-purge" />
        <span id="lbl-purge"></span>
      </label>
      <div class="row-actions">
        <button type="button" class="btn btn-danger" style="min-width: 124px" id="btn-uninst-go"></button>
        <button type="button" class="btn btn-secondary" style="min-width: 108px" id="btn-uninst-cancel"></button>
      </div>
    </div>

    <!-- Uninstall Done / Error -->
    <div class="view" id="view-finish-close">
      <div class="row-actions">
        <button type="button" class="btn btn-primary" style="min-width: 140px; display:none" id="btn-retry"></button>
        <button type="button" class="btn btn-secondary" style="min-width: 140px" id="btn-finish-close"></button>
      </div>
    </div>
  </div>
</div>

<script>
  const S = {strings_json};
  const VERSION = {ver_json};
  const DEFAULT_DIR = {dir_json};
  const INITIAL_MODE = {mode_json};

  function post(msg) {{
    if (window.ipc && window.ipc.postMessage) {{
      window.ipc.postMessage(JSON.stringify(msg));
    }}
  }}

  const titleEl = document.getElementById('title');
  const subEl = document.getElementById('subtitle');
  const cornerEl = document.getElementById('corner-label');
  const badgeEl = document.getElementById('status-badge');
  const badgeOk = document.getElementById('badge-icon-ok');
  const badgeErr = document.getElementById('badge-icon-err');
  const btnClose = document.getElementById('btn-close');
  const pathInput = document.getElementById('install-path');
  const pathSummary = document.getElementById('path-summary');
  const drawer = document.getElementById('drawer');
  const chevron = document.getElementById('chevron');
  const progFill = document.getElementById('prog-fill');
  const progStage = document.getElementById('prog-stage');
  const progPct = document.getElementById('prog-pct');
  const btnRetry = document.getElementById('btn-retry');

  document.getElementById('btn-install').textContent = S.install;
  document.getElementById('btn-browse').textContent = S.browse;
  document.getElementById('lbl-shortcut').textContent = S.shortcut;
  document.getElementById('btn-reboot-now').textContent = S.rebootNow;
  document.getElementById('btn-reboot-later').textContent = S.rebootLater;
  document.getElementById('btn-launch').textContent = S.launch;
  document.getElementById('lbl-purge').textContent = S.purge;
  document.getElementById('btn-uninst-go').textContent = S.uninstall;
  document.getElementById('btn-uninst-cancel').textContent = S.cancel;
  document.getElementById('btn-finish-close').textContent = S.close;
  btnRetry.textContent = S.retry;

  pathInput.value = DEFAULT_DIR;
  pathSummary.textContent = DEFAULT_DIR;

  let busy = false;
  function showView(id) {{
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === id));
  }}

  function setMode(mode, extra) {{
    badgeEl.classList.remove('show', 'err');
    badgeOk.style.display = 'block';
    badgeErr.style.display = 'none';
    btnRetry.style.display = 'none';
    busy = (mode === 'installing' || mode === 'uninstalling');
    btnClose.disabled = busy;

    if (mode === 'ready') {{
      cornerEl.textContent = S.cornerInstall;
      titleEl.textContent = 'Hi0 Computer';
      subEl.textContent = VERSION + ' · Windows x64';
      showView('view-ready');
    }} else if (mode === 'installing') {{
      cornerEl.textContent = S.cornerInstall;
      titleEl.textContent = S.installingTitle;
      subEl.textContent = S.installingSub;
      showView('view-progress');
    }} else if (mode === 'reboot') {{
      cornerEl.textContent = S.cornerInstall;
      titleEl.textContent = S.doneTitle;
      subEl.textContent = S.rebootSub;
      badgeEl.classList.add('show');
      showView('view-reboot');
    }} else if (mode === 'done') {{
      cornerEl.textContent = S.cornerInstall;
      titleEl.textContent = S.doneTitle;
      subEl.textContent = S.doneSub;
      badgeEl.classList.add('show');
      showView('view-done');
    }} else if (mode === 'uninstall') {{
      cornerEl.textContent = S.cornerUninstall;
      titleEl.textContent = S.uninstallTitle;
      subEl.textContent = S.uninstallSub;
      showView('view-uninstall');
    }} else if (mode === 'uninstalling') {{
      cornerEl.textContent = S.cornerUninstall;
      titleEl.textContent = S.uninstallingTitle;
      subEl.textContent = S.uninstallingSub;
      progFill.style.width = '55%';
      progStage.textContent = S.uninstallingSub;
      progPct.textContent = '';
      showView('view-progress');
    }} else if (mode === 'uninstall_done') {{
      cornerEl.textContent = S.cornerUninstall;
      titleEl.textContent = S.uninstallDoneTitle;
      subEl.textContent = S.uninstallDoneSub;
      badgeEl.classList.add('show');
      showView('view-finish-close');
    }} else if (mode === 'error') {{
      cornerEl.textContent = S.cornerInstall;
      titleEl.textContent = S.errorTitle;
      subEl.textContent = (extra && extra.message) ? extra.message : '';
      badgeEl.classList.add('show', 'err');
      badgeOk.style.display = 'none';
      badgeErr.style.display = 'block';
      btnRetry.style.display = 'inline-block';
      showView('view-finish-close');
    }}
  }}

  window.__hi0Installer = {{
    setProgress(percent, stage) {{
      progFill.style.width = Math.max(4, Math.min(100, percent)) + '%';
      progStage.textContent = stage || '';
      progPct.textContent = percent + '%';
    }},
    setMode(mode, message) {{
      setMode(mode, {{ message }});
    }},
    setInstallPath(dir) {{
      if (dir) {{
        pathInput.value = dir;
        pathSummary.textContent = dir;
      }}
    }}
  }};

  document.getElementById('titlebar').addEventListener('mousedown', (e) => {{
    if (e.button === 0 && !e.target.closest('button')) {{
      post({{ type: 'drag' }});
    }}
  }});
  document.getElementById('btn-min').addEventListener('click', () => post({{ type: 'minimize' }}));
  btnClose.addEventListener('click', () => {{ if (!busy) post({{ type: 'close' }}); }});

  document.getElementById('btn-toggle-opts').addEventListener('click', () => {{
    const open = !drawer.classList.contains('open');
    drawer.classList.toggle('open', open);
    chevron.classList.toggle('open', open);
    post({{ type: 'resize', height: open ? 430 : 340 }});
  }});
  pathInput.addEventListener('input', () => {{
    pathSummary.textContent = pathInput.value.trim() || DEFAULT_DIR;
  }});
  document.getElementById('btn-browse').addEventListener('click', () => post({{ type: 'pickFolder' }}));

  document.getElementById('btn-install').addEventListener('click', () => {{
    setMode('installing');
    post({{
      type: 'install',
      path: pathInput.value.trim() || DEFAULT_DIR,
      desktopShortcut: document.getElementById('chk-shortcut').checked
    }});
  }});
  document.getElementById('btn-reboot-now').addEventListener('click', () => post({{ type: 'rebootNow' }}));
  document.getElementById('btn-reboot-later').addEventListener('click', () => post({{ type: 'close' }}));
  document.getElementById('btn-launch').addEventListener('click', () => post({{ type: 'launch' }}));
  document.getElementById('btn-uninst-go').addEventListener('click', () => {{
    setMode('uninstalling');
    post({{ type: 'uninstall', purgeCache: document.getElementById('chk-purge').checked }});
  }});
  document.getElementById('btn-uninst-cancel').addEventListener('click', () => post({{ type: 'close' }}));
  document.getElementById('btn-finish-close').addEventListener('click', () => post({{ type: 'close' }}));
  btnRetry.addEventListener('click', () => {{
    post({{ type: 'resize', height: 340 }});
    setMode('ready');
  }});

  setMode(INITIAL_MODE);
</script>
</body>
</html>"#
    )
}
