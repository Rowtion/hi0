#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod i18n;
mod payload;
mod system_ops;
mod ui;

use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::Deserialize;
use tao::dpi::{LogicalSize, PhysicalPosition};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::WindowBuilder;
use wry::{WebContext, WebViewBuilder};

#[cfg(windows)]
use tao::platform::windows::WindowExtWindows;

use crate::i18n::InstallerStrings;
use crate::payload::{copy_stub_uninstaller, extract_payload, read_payload_meta};
use crate::system_ops::{
    cleanup_legacy_per_user_install, default_install_dir, detect_system_locale,
    launch_hi0_de_elevated, perform_uninstall_in_place, reboot_windows_now, run_sandbox_setup,
    show_yes_no_dialog, spawn_uninstall_worker, stop_running_hi0, webview_temp_dir,
    write_install_metadata_and_shortcuts,
};
use crate::ui::build_installer_html;

const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum IpcMsg {
    Drag,
    Minimize,
    Close,
    Resize {
        height: f64,
    },
    PickFolder,
    Install {
        path: String,
        #[serde(rename = "desktopShortcut")]
        desktop_shortcut: bool,
    },
    Launch,
    RebootNow,
    Uninstall {
        #[serde(rename = "purgeCache")]
        purge_cache: bool,
    },
}

#[derive(Debug)]
enum UserEvent {
    Ipc(IpcMsg),
    Progress { percent: u8, stage: String },
    Mode { mode: String, message: Option<String> },
    PickedFolder(String),
}

fn is_silent_arg(args: &[String]) -> bool {
    args.iter()
        .any(|a| a.eq_ignore_ascii_case("/S") || a.eq_ignore_ascii_case("--silent"))
}

fn parse_custom_dir_arg(args: &[String]) -> Option<PathBuf> {
    for arg in args {
        if let Some(rest) = arg.strip_prefix("/D=").or_else(|| arg.strip_prefix("/d=")) {
            let trimmed = rest.trim().trim_matches('"');
            if !trimmed.is_empty() {
                return Some(PathBuf::from(trimmed));
            }
        }
    }
    None
}

fn is_uninstall_invocation(args: &[String]) -> bool {
    if args.iter().any(|a| a.eq_ignore_ascii_case("--uninstall")) {
        return true;
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(name) = exe.file_name().and_then(|n| n.to_str()) {
            let lower = name.to_ascii_lowercase();
            if lower.starts_with("uninstall") {
                return true;
            }
        }
    }
    false
}

fn run_install_pipeline<F>(
    install_dir: &Path,
    desktop_shortcut: bool,
    skip_sandbox: bool,
    strings: &InstallerStrings,
    mut report: F,
) -> Result<bool, String>
where
    F: FnMut(u8, &str),
{
    let exe_path = env::current_exe().map_err(|e| e.to_string())?;
    let meta = read_payload_meta(&exe_path).map_err(|e| e.to_string())?;

    report(6, strings.stage_stopping);
    stop_running_hi0();
    cleanup_legacy_per_user_install();

    // Clear previous runtime dir before extracting fresh files
    let runtime_dir = install_dir.join("runtime");
    if runtime_dir.exists() {
        let _ = fs::remove_dir_all(&runtime_dir);
    }

    extract_payload(&exe_path, meta, install_dir, 12, 62, |pct| {
        report(pct, strings.stage_files);
    })
    .map_err(|e| format!("Failed to extract files: {e}"))?;

    report(66, strings.stage_shortcuts);
    let uninst_path = install_dir.join("Uninstall.exe");
    copy_stub_uninstaller(&exe_path, &uninst_path, meta.offset)
        .map_err(|e| format!("Failed to write uninstaller: {e}"))?;
    write_install_metadata_and_shortcuts(install_dir, APP_VERSION, desktop_shortcut)?;

    let mut needs_reboot = false;
    if !skip_sandbox {
        report(74, strings.stage_sandbox);
        let code = run_sandbox_setup(install_dir);
        if code == 3010 {
            needs_reboot = true;
        }
    }
    report(100, strings.stage_shortcuts);
    Ok(needs_reboot)
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let locale = detect_system_locale();
    let strings = InstallerStrings::for_locale(&locale);

    // 1. Background self-deleting uninstall worker mode (spawned from %TEMP%)
    if let Some(pos) = args.iter().position(|a| a == "--uninstall-worker") {
        let target_dir = args
            .get(pos + 1)
            .map(PathBuf::from)
            .unwrap_or_else(default_install_dir);
        let purge = args.iter().any(|a| a == "--purge");
        thread::sleep(Duration::from_millis(450));
        let _ = perform_uninstall_in_place(&target_dir, purge, true);
        return;
    }

    let silent = is_silent_arg(&args);
    let uninstall_mode = is_uninstall_invocation(&args);
    let initial_dir = parse_custom_dir_arg(&args).unwrap_or_else(default_install_dir);

    // 2. Headless silent modes (/S) for CI E2E & enterprise scripted deployment
    if silent {
        if uninstall_mode {
            let purge = args.iter().any(|a| a == "--purge");
            let target_dir = env::current_exe()
                .ok()
                .and_then(|p| p.parent().map(|d| d.to_path_buf()))
                .filter(|d| d.join("Hi0.exe").is_file() || d.join("runtime").is_dir())
                .unwrap_or(initial_dir);
            if let Err(err) = spawn_uninstall_worker(&target_dir, purge, true) {
                eprintln!("{err}");
                std::process::exit(1);
            }
            return;
        }
        let relaunch = args.iter().any(|a| a.eq_ignore_ascii_case("--relaunch"));
        match run_install_pipeline(&initial_dir, true, true, &strings, |_, _| {}) {
            Ok(_) => {
                if relaunch {
                    launch_hi0_de_elevated(&initial_dir);
                }
                return;
            }
            Err(err) => {
                eprintln!("{err}");
                std::process::exit(1);
            }
        }
    }

    // 3. Frameless Cloud/Abyss GUI Installer / Uninstaller (Edge WebView2)
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy: EventLoopProxy<UserEvent> = event_loop.create_proxy();

    let window_title = if uninstall_mode {
        strings.corner_uninstall
    } else {
        strings.corner_install
    };

    let window = WindowBuilder::new()
        .with_title(window_title)
        .with_inner_size(LogicalSize::new(440.0, 340.0))
        .with_decorations(false)
        .with_resizable(false)
        .build(&event_loop)
        .expect("failed to create installer window");

    if let Some(monitor) = window.primary_monitor() {
        let m_size = monitor.size();
        let w_size = window.outer_size();
        let x = ((m_size.width as i32) - (w_size.width as i32)).max(0) / 2;
        let y = ((m_size.height as i32) - (w_size.height as i32)).max(0) / 2;
        window.set_outer_position(PhysicalPosition::new(x, y));
    }

    #[cfg(windows)]
    {
        system_ops::apply_frameless_chrome(window.hwnd());
    }

    let initial_dir_str = initial_dir.to_string_lossy().to_string();
    let html = build_installer_html(
        &strings,
        APP_VERSION,
        &initial_dir_str,
        if uninstall_mode { "uninstall" } else { "ready" },
    );

    let ipc_proxy = proxy.clone();
    let mut web_context = WebContext::new(Some(webview_temp_dir()));
    let webview = match WebViewBuilder::with_web_context(&mut web_context)
        .with_html(html)
        .with_ipc_handler(move |req| {
            if let Ok(msg) = serde_json::from_str::<IpcMsg>(req.body()) {
                let _ = ipc_proxy.send_event(UserEvent::Ipc(msg));
            }
        })
        .build(&window)
    {
        Ok(wv) => wv,
        Err(_) => {
            // Graceful fallback if WebView2 Runtime is missing on an older Windows 10 PC
            let prompt = if strings.locale.starts_with("zh") {
                format!(
                    "是否立即将 Hi0 Computer 安装到以下目录？\n{}",
                    initial_dir_str
                )
            } else {
                format!("Install Hi0 Computer to the following folder now?\n{}", initial_dir_str)
            };
            if !uninstall_mode && show_yes_no_dialog(strings.corner_install, &prompt) {
                let _ = run_install_pipeline(&initial_dir, true, false, &strings, |_, _| {});
            }
            return;
        }
    };

    let active_install_dir = Arc::new(Mutex::new(initial_dir));
    let pending_uninstall_cleanup: Arc<Mutex<Option<(PathBuf, bool)>>> = Arc::new(Mutex::new(None));

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if let Some((dir, purge)) = pending_uninstall_cleanup.lock().unwrap().take() {
                    let _ = spawn_uninstall_worker(&dir, purge, true);
                }
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::Progress { percent, stage }) => {
                let stage_json = serde_json::to_string(&stage).unwrap_or_else(|_| "\"\"".to_string());
                let _ = webview.evaluate_script(&format!(
                    "window.__hi0Installer && window.__hi0Installer.setProgress({percent}, {stage_json});"
                ));
            }
            Event::UserEvent(UserEvent::Mode { mode, message }) => {
                let mode_json = serde_json::to_string(&mode).unwrap_or_else(|_| "\"ready\"".to_string());
                let msg_json = message
                    .as_deref()
                    .and_then(|m| serde_json::to_string(m).ok())
                    .unwrap_or_else(|| "null".to_string());
                let _ = webview.evaluate_script(&format!(
                    "window.__hi0Installer && window.__hi0Installer.setMode({mode_json}, {msg_json});"
                ));
            }
            Event::UserEvent(UserEvent::PickedFolder(dir)) => {
                let dir_json = serde_json::to_string(&dir).unwrap_or_else(|_| "\"\"".to_string());
                let _ = webview.evaluate_script(&format!(
                    "window.__hi0Installer && window.__hi0Installer.setInstallPath({dir_json});"
                ));
            }
            Event::UserEvent(UserEvent::Ipc(msg)) => match msg {
                IpcMsg::Drag => {
                    let _ = window.drag_window();
                }
                IpcMsg::Minimize => {
                    window.set_minimized(true);
                }
                IpcMsg::Close => {
                    if let Some((dir, purge)) = pending_uninstall_cleanup.lock().unwrap().take() {
                        let _ = spawn_uninstall_worker(&dir, purge, true);
                    }
                    *control_flow = ControlFlow::Exit;
                }
                IpcMsg::Resize { height } => {
                    let clamped = height.clamp(320.0, 480.0);
                    window.set_inner_size(LogicalSize::new(440.0, clamped));
                }
                IpcMsg::PickFolder => {
                    let p = proxy.clone();
                    thread::spawn(move || {
                        if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                            let target = if folder
                                .file_name()
                                .and_then(|n| n.to_str())
                                .map(|n| n.eq_ignore_ascii_case("Hi0"))
                                .unwrap_or(false)
                            {
                                folder
                            } else {
                                folder.join("Hi0")
                            };
                            let _ = p.send_event(UserEvent::PickedFolder(
                                target.to_string_lossy().to_string(),
                            ));
                        }
                    });
                }
                IpcMsg::Install {
                    path,
                    desktop_shortcut,
                } => {
                    let target = PathBuf::from(path);
                    *active_install_dir.lock().unwrap() = target.clone();
                    window.set_inner_size(LogicalSize::new(440.0, 340.0));
                    let p = proxy.clone();
                    let s = strings;
                    thread::spawn(move || {
                        match run_install_pipeline(&target, desktop_shortcut, false, &s, |percent, stage| {
                            let _ = p.send_event(UserEvent::Progress {
                                percent,
                                stage: stage.to_string(),
                            });
                        }) {
                            Ok(needs_reboot) => {
                                let _ = p.send_event(UserEvent::Mode {
                                    mode: if needs_reboot {
                                        "reboot".to_string()
                                    } else {
                                        "done".to_string()
                                    },
                                    message: None,
                                });
                            }
                            Err(err) => {
                                let _ = p.send_event(UserEvent::Mode {
                                    mode: "error".to_string(),
                                    message: Some(err),
                                });
                            }
                        }
                    });
                }
                IpcMsg::Launch => {
                    let dir = active_install_dir.lock().unwrap().clone();
                    launch_hi0_de_elevated(&dir);
                    *control_flow = ControlFlow::Exit;
                }
                IpcMsg::RebootNow => {
                    reboot_windows_now();
                    *control_flow = ControlFlow::Exit;
                }
                IpcMsg::Uninstall { purge_cache } => {
                    let target_dir = env::current_exe()
                        .ok()
                        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
                        .filter(|d| d.join("Hi0.exe").is_file() || d.join("runtime").is_dir())
                        .unwrap_or_else(|| active_install_dir.lock().unwrap().clone());
                    *pending_uninstall_cleanup.lock().unwrap() = Some((target_dir.clone(), purge_cache));
                    let p = proxy.clone();
                    thread::spawn(move || {
                        let _ = perform_uninstall_in_place(&target_dir, purge_cache, false);
                        let _ = p.send_event(UserEvent::Mode {
                            mode: "uninstall_done".to_string(),
                            message: None,
                        });
                    });
                }
            },
            _ => {}
        }
    });
}
