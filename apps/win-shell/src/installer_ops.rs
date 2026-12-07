#[cfg(windows)]
use std::fs::{self, OpenOptions};
#[cfg(windows)]
use std::io::Write;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::process::{Command, Stdio};
#[cfg(windows)]
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use crate::runtime::log_dir;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Official Microsoft-signed WSL 2.7.14 x64 MSI (complete modern WSL2 + kernel + WSLg + WslService).
/// Works silently (`msiexec /qn /norestart`) on Windows 10 21H2+ and Windows 11 22H2–25H2
/// even BEFORE reboot, eliminating the Win11 24H2/25H2 `wsl.exe` interactive black terminal prompt.
pub const WSL2_MODERN_MSI_MIRROR_URL: &str =
    "https://dl.hi0.app/runtime/v1/wsl-2.7.14.0-x64.msi";
pub const WSL2_MODERN_MSI_GITHUB_URL: &str =
    "https://github.com/microsoft/WSL/releases/download/2.7.14/wsl.2.7.14.0.x64.msi";
pub const WSL2_MODERN_MSI_SHA256: &str =
    "db084e536279a59e90a26ec598d8aa8a4dff8309f41d078fd06242953ac1ebcd";

/// Legacy Windows 10 (< build 19041 / pre-MSI WSL) kernel-only update fallback.
pub const WSL2_KERNEL_UPDATE_MSI_URL: &str =
    "https://wslstorestorage.blob.core.windows.net/wslblob/wsl_update_x64.msi";

#[cfg(windows)]
fn append_sandbox_log(line: &str) {
    let dir = log_dir();
    let _ = fs::create_dir_all(&dir);
    let path = dir.join("hi0-sandbox-setup.log");
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "[{ts}] {line}");
    }
}

/// Decode `wsl.exe` / `dism.exe` output safely across UTF-16LE (with or without BOM) and UTF-8.
pub fn decode_windows_cli_bytes(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    if bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] == 0xfe {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        return String::from_utf16_lossy(&units)
            .replace('\0', "")
            .replace("\r\n", "\n");
    }
    if bytes.len() >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf {
        return String::from_utf8_lossy(&bytes[3..])
            .replace('\0', "")
            .replace("\r\n", "\n");
    }
    if bytes.len() % 2 == 0 {
        let sample = bytes.len().min(512);
        let mut odd_nul = 0usize;
        let mut even_nul = 0usize;
        for chunk in bytes[..sample].chunks_exact(2) {
            if chunk[0] == 0 {
                even_nul += 1;
            }
            if chunk[1] == 0 {
                odd_nul += 1;
            }
        }
        if odd_nul > 0 && even_nul == 0 {
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            return String::from_utf16_lossy(&units)
                .replace('\0', "")
                .replace("\r\n", "\n");
        }
        if std::str::from_utf8(bytes).is_err() {
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            return String::from_utf16_lossy(&units)
                .replace('\0', "")
                .replace("\r\n", "\n");
        }
    }
    String::from_utf8_lossy(bytes)
        .trim_start_matches('\u{feff}')
        .replace('\0', "")
        .replace("\r\n", "\n")
}

pub fn text_indicates_reboot(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("restart")
        || lower.contains("reboot")
        || text.contains("重新启动")
        || text.contains("重启")
        || lower.contains("3010")
}

pub fn text_indicates_wsl_issue(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("0x80370102")
        || lower.contains("hcs_e_hyperv_not_installed")
        || lower.contains("0x800701bc")
        || lower.contains("0x8007019e")
        || lower.contains("0x8000ffff")
        || lower.contains("catastrophic failure")
        || lower.contains("not enabled")
        || lower.contains("not installed")
        || lower.contains("requires an update to its kernel")
        || lower.contains("must be updated to the latest version")
        || lower.contains("press any key to install")
        || lower.contains("wsl --update")
        || lower.contains("wsl.exe --update")
        || lower.contains("is not recognized")
        || text.contains("未安装适用于")
        || text.contains("尚未安装")
        || text.contains("需要更新其内核组件")
        || text.contains("必须更新到最新版本")
        || text.contains("请启用虚拟机平台")
        || text_indicates_reboot(text)
}

/// Extract a 64-character lowercase SHA-256 hex digest from `certutil.exe -hashfile <path> SHA256`.
pub fn parse_certutil_sha256(output: &str) -> Option<String> {
    for line in output.lines() {
        let compact: String = line.chars().filter(|c| !c.is_whitespace()).collect();
        if compact.len() == 64 && compact.chars().all(|c| c.is_ascii_hexdigit()) {
            return Some(compact.to_ascii_lowercase());
        }
    }
    None
}

#[cfg(windows)]
fn run_hidden(exe: &str, args: &[&str]) -> (i32, String) {
    let mut cmd = Command::new(exe);
    cmd.args(args)
        .env("WSL_UTF8", "1")
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.output() {
        Ok(out) => {
            let code = out.status.code().unwrap_or(1);
            let stdout = decode_windows_cli_bytes(&out.stdout);
            let stderr = decode_windows_cli_bytes(&out.stderr);
            let combined = format!("{stdout}\n{stderr}").trim().to_string();
            (code, combined)
        }
        Err(err) => (1, format!("spawn {exe} failed: {err}")),
    }
}

/// Check whether modern MSI/MSIX WSL2 (`WslService` / `%ProgramFiles%\WSL\wslservice.exe`)
/// is already installed WITHOUT invoking `wsl.exe` (avoiding the Windows 11 24H2/25H2
/// inbox `wsl.exe` interactive "Press any key to install" console popup).
#[cfg(windows)]
fn has_modern_wsl_runtime() -> bool {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let wsl_service_bin = Path::new(&pf).join("WSL").join("wslservice.exe");
    if wsl_service_bin.is_file() {
        return true;
    }
    let (reg_code, _) = run_hidden(
        "reg.exe",
        &["query", r"HKLM\SYSTEM\CurrentControlSet\Services\WslService"],
    );
    reg_code == 0
}

/// Prefer `%ProgramFiles%\WSL\wsl.exe` when modern MSI WSL is installed so we never fall
/// back to the legacy `C:\Windows\System32\wsl.exe` inbox stub before PATH refreshes.
#[cfg(windows)]
fn resolve_wsl_exe() -> String {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| r"C:\Program Files".to_string());
    let modern_wsl = Path::new(&pf).join("WSL").join("wsl.exe");
    let modern_svc = Path::new(&pf).join("WSL").join("wslservice.exe");
    if modern_wsl.is_file() && modern_svc.is_file() {
        return modern_wsl.to_string_lossy().to_string();
    }
    "wsl.exe".to_string()
}

#[cfg(windows)]
fn verify_file_sha256(path: &Path, expected_hex: &str) -> bool {
    let path_str = path.to_string_lossy().to_string();
    let (code, out) = run_hidden("certutil.exe", &["-hashfile", &path_str, "SHA256"]);
    if code != 0 {
        append_sandbox_log(&format!("certutil hash failed (code={code}): {out}"));
        return false;
    }
    match parse_certutil_sha256(&out) {
        Some(actual) if actual.eq_ignore_ascii_case(expected_hex) => true,
        Some(actual) => {
            append_sandbox_log(&format!(
                "MSI SHA-256 mismatch: expected={expected_hex} actual={actual}"
            ));
            false
        }
        None => {
            append_sandbox_log(&format!("Could not parse certutil SHA-256 output: {out}"));
            false
        }
    }
}

#[cfg(windows)]
fn download_file_hidden(url: &str, dest: &Path) -> bool {
    let _ = fs::remove_file(dest);
    let dest_str = dest.to_string_lossy().to_string();
    let (curl_code, curl_out) = run_hidden(
        "curl.exe",
        &[
            "-fsSL",
            "--retry",
            "2",
            "--connect-timeout",
            "20",
            "--max-time",
            "300",
            "-o",
            &dest_str,
            url,
        ],
    );
    if curl_code == 0 && dest.is_file() {
        return true;
    }
    append_sandbox_log(&format!(
        "curl.exe download failed for {url} (code={curl_code}): {curl_out}"
    ));

    let _ = fs::remove_file(dest);
    let dl_cmd = format!(
        "$ProgressPreference='SilentlyContinue'; \
         try {{ [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 }} catch {{}}; \
         Invoke-WebRequest -Uri '{}' -OutFile '{}' -UseBasicParsing -TimeoutSec 300",
        url.replace('\'', "''"),
        dest_str.replace('\'', "''")
    );
    let (ps_code, ps_out) = run_hidden(
        "powershell.exe",
        &["-NoProfile", "-NonInteractive", "-Command", &dl_cmd],
    );
    if ps_code == 0 && dest.is_file() {
        return true;
    }
    append_sandbox_log(&format!(
        "PowerShell download failed for {url} (code={ps_code}): {ps_out}"
    ));
    false
}

#[cfg(windows)]
fn install_modern_wsl_msi() -> (bool, bool) {
    let msi_path: PathBuf = std::env::temp_dir().join(format!(
        "hi0-wsl-modern-{}.msi",
        std::process::id()
    ));
    let urls = [WSL2_MODERN_MSI_MIRROR_URL, WSL2_MODERN_MSI_GITHUB_URL];
    let mut downloaded = false;
    for url in urls {
        append_sandbox_log(&format!("Downloading official Microsoft WSL 2 MSI from {url}..."));
        if download_file_hidden(url, &msi_path)
            && verify_file_sha256(&msi_path, WSL2_MODERN_MSI_SHA256)
        {
            downloaded = true;
            break;
        }
        let _ = fs::remove_file(&msi_path);
    }

    if !downloaded {
        return (false, false);
    }

    let msi_str = msi_path.to_string_lossy().to_string();
    let log_path = log_dir().join("hi0-wsl-msi.log");
    let log_str = log_path.to_string_lossy().to_string();
    let (m_code, m_out) = run_hidden(
        "msiexec.exe",
        &["/i", &msi_str, "/qn", "/norestart", "/l*v", &log_str],
    );
    append_sandbox_log(&format!("modern WSL msiexec (code={m_code}): {m_out}"));
    let _ = fs::remove_file(&msi_path);

    if m_code == 0 || m_code == 3010 || m_code == 1638 {
        (true, m_code == 3010)
    } else {
        (false, false)
    }
}

/// Stop any running Hi0.exe (other than self) and Hi0-bundled node.exe processes silently
/// with zero console flash, then wait until file handles are released.
pub fn run_stop_running() -> i32 {
    #[cfg(windows)]
    {
        let self_pid = std::process::id();
        let ps_cmd = format!(
            "$self = {self_pid}; \
             Get-Process -Name 'Hi0' -ErrorAction SilentlyContinue | Where-Object {{ $_.Id -ne $self }} | Stop-Process -Force -ErrorAction SilentlyContinue; \
             Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" -ErrorAction SilentlyContinue | Where-Object {{ $_.ExecutablePath -like '*\\Hi0\\*' -or $_.CommandLine -like '*wland-hub*' }} | ForEach-Object {{ Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }}; \
             for ($i = 0; $i -lt 20; $i++) {{ \
               $alive = @(Get-Process -Name 'Hi0' -ErrorAction SilentlyContinue | Where-Object {{ $_.Id -ne $self }}); \
               if ($alive.Count -eq 0) {{ break }}; \
               Start-Sleep -Milliseconds 150 \
             }}; \
             Start-Sleep -Milliseconds 500"
        );
        let _ = run_hidden(
            "powershell.exe",
            &["-NoProfile", "-NonInteractive", "-Command", &ps_cmd],
        );
    }
    0
}

/// Silently enable Windows sandbox (WSL2 + VirtualMachinePlatform + official Microsoft WSL 2 MSI)
/// during elevated Hi0 installation with ZERO interactive console windows.
/// Returns:
/// - `0`    : WSL2 is ready (no reboot needed)
/// - `3010` : WSL2 features + modern WSL 2 MSI installed; Windows reboot required
/// - `1`    : Setup could not complete (details logged to `%LOCALAPPDATA%\Hi0\logs\hi0-sandbox-setup.log`)
pub fn run_setup_sandbox() -> i32 {
    #[cfg(not(windows))]
    {
        0
    }

    #[cfg(windows)]
    {
        append_sandbox_log("==> Checking existing WSL2 status (zero-popup pre-check)");
        let modern_present = has_modern_wsl_runtime();
        append_sandbox_log(&format!("has_modern_wsl_runtime={modern_present}"));

        if modern_present {
            let wsl_exe = resolve_wsl_exe();
            let (st_code, st_out) = run_hidden(&wsl_exe, &["--status"]);
            append_sandbox_log(&format!("{wsl_exe} --status (code={st_code}): {st_out}"));
            if st_code == 0 && !text_indicates_wsl_issue(&st_out) {
                append_sandbox_log("Modern WSL2 already ready; skipping setup.");
                return 0;
            }
            if st_code != 0 && !text_indicates_wsl_issue(&st_out) {
                let (ver_code, ver_out) = run_hidden(&wsl_exe, &["--version"]);
                append_sandbox_log(&format!("{wsl_exe} --version (code={ver_code}): {ver_out}"));
                if ver_code == 0 && !text_indicates_wsl_issue(&ver_out) {
                    append_sandbox_log("Modern WSL2 ready via --version; skipping setup.");
                    return 0;
                }
            }
        } else {
            append_sandbox_log(
                "WslService not detected; skipping wsl.exe --status to prevent Win11 24H2/25H2 interactive prompt.",
            );
        }

        let mut needs_reboot = false;

        // 1. Always enable built-in Windows WSL + VirtualMachinePlatform offline via DISM (0 network)
        let (d1_code, d1_out) = run_hidden(
            "dism.exe",
            &[
                "/online",
                "/enable-feature",
                "/featurename:Microsoft-Windows-Subsystem-Linux",
                "/all",
                "/norestart",
            ],
        );
        append_sandbox_log(&format!("DISM WSL (code={d1_code}): {d1_out}"));

        let (d2_code, d2_out) = run_hidden(
            "dism.exe",
            &[
                "/online",
                "/enable-feature",
                "/featurename:VirtualMachinePlatform",
                "/all",
                "/norestart",
            ],
        );
        append_sandbox_log(&format!("DISM VirtualMachinePlatform (code={d2_code}): {d2_out}"));

        let dism_ok = (d1_code == 0 || d1_code == 3010) && (d2_code == 0 || d2_code == 3010);
        if d1_code == 3010
            || d2_code == 3010
            || text_indicates_reboot(&d1_out)
            || text_indicates_reboot(&d2_out)
        {
            needs_reboot = true;
        }

        // 2. Install official Microsoft-signed modern WSL 2 MSI (`wsl.2.7.14.0.x64.msi`):
        //    - Works silently (`msiexec /qn /norestart`) even BEFORE reboot on Win10 21H2+ and Win11 22H2–25H2
        //    - Eliminates the Win11 24H2/25H2 inbox `wsl.exe` interactive "Press any key" black console
        //    - Primary mirror on `dl.hi0.app` CDN (fast globally + Mainland China), fallback to GitHub Releases
        let mut kernel_ok = modern_present;

        if !kernel_ok {
            let (msi_ok, msi_reboot) = install_modern_wsl_msi();
            if msi_ok {
                kernel_ok = true;
                if msi_reboot {
                    needs_reboot = true;
                }
            }
        }

        // 3. Fallback if modern WSL MSI failed (e.g. legacy Windows 10 < build 19041):
        //    Try `wsl.exe --update --web-download` only if WslService is already present, else legacy kernel MSI.
        if !kernel_ok && has_modern_wsl_runtime() {
            let wsl_exe = resolve_wsl_exe();
            let (u_code, u_out) = run_hidden(&wsl_exe, &["--update", "--web-download"]);
            append_sandbox_log(&format!("{wsl_exe} --update --web-download (code={u_code}): {u_out}"));
            if u_code == 0 || u_code == 3010 || text_indicates_reboot(&u_out) {
                kernel_ok = true;
                if u_code == 3010 || text_indicates_reboot(&u_out) {
                    needs_reboot = true;
                }
            }
        }

        if !kernel_ok {
            let msi_path: PathBuf = std::env::temp_dir().join(format!(
                "hi0-wsl-legacy-update-{}.msi",
                std::process::id()
            ));
            append_sandbox_log("Fallback: downloading legacy Microsoft Azure CDN WSL2 kernel update MSI...");
            if download_file_hidden(WSL2_KERNEL_UPDATE_MSI_URL, &msi_path) {
                let msi_str = msi_path.to_string_lossy().to_string();
                let (m_code, m_out) = run_hidden(
                    "msiexec.exe",
                    &["/i", &msi_str, "/qn", "/norestart"],
                );
                append_sandbox_log(&format!("legacy msiexec (code={m_code}): {m_out}"));
                if m_code == 0 || m_code == 3010 || m_code == 1638 {
                    kernel_ok = true;
                    if m_code == 3010 {
                        needs_reboot = true;
                    }
                }
            }
            let _ = fs::remove_file(&msi_path);
        }

        if kernel_ok && !needs_reboot && has_modern_wsl_runtime() {
            let wsl_exe = resolve_wsl_exe();
            let (sv_code, sv_out) = run_hidden(&wsl_exe, &["--set-default-version", "2"]);
            append_sandbox_log(&format!("{wsl_exe} --set-default-version 2 (code={sv_code}): {sv_out}"));
            if text_indicates_reboot(&sv_out) {
                needs_reboot = true;
            }
        }

        if dism_ok && kernel_ok {
            if needs_reboot {
                append_sandbox_log("Sandbox setup complete; reboot required (exit 3010).");
                3010
            } else {
                append_sandbox_log("Sandbox setup complete; ready without reboot (exit 0).");
                0
            }
        } else {
            append_sandbox_log(&format!(
                "Sandbox setup incomplete (dism_ok={dism_ok}, kernel_ok={kernel_ok}, needs_reboot={needs_reboot}); exit 1."
            ));
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_utf16le_bom_and_bomless_cjk() {
        let mut with_bom = vec![0xffu8, 0xfe];
        for u in "默认版本: 2\r\n".encode_utf16() {
            with_bom.extend_from_slice(&u.to_le_bytes());
        }
        assert_eq!(decode_windows_cli_bytes(&with_bom), "默认版本: 2\n");

        let mut bomless_cjk = Vec::new();
        for u in "未安装适用于 Linux 的 Windows 子系统".encode_utf16() {
            bomless_cjk.extend_from_slice(&u.to_le_bytes());
        }
        assert_eq!(
            decode_windows_cli_bytes(&bomless_cjk),
            "未安装适用于 Linux 的 Windows 子系统"
        );
    }

    #[test]
    fn classifies_reboot_and_wsl_issues() {
        assert!(text_indicates_reboot("操作成功完成。需要重新启动计算机。"));
        assert!(text_indicates_reboot("exit code 3010"));
        assert!(text_indicates_wsl_issue("未安装适用于 Linux 的 Windows 子系统"));
        assert!(text_indicates_wsl_issue("WSL 2 需要更新其内核组件"));
        assert!(text_indicates_wsl_issue(
            "Windows Subsystem for Linux must be updated to the latest version to proceed. You can update by running 'wsl.exe --update'."
        ));
        assert!(text_indicates_wsl_issue(
            "Press any key to install Windows Subsystem for Linux."
        ));
        assert!(!text_indicates_wsl_issue("Default Version: 2\nWSL version: 2.7.14.0"));
    }

    #[test]
    fn parses_certutil_sha256_output() {
        let sample = "SHA256 hash of C:\\Temp\\wsl.msi:\nDB084E536279A59E90A26EC598D8AA8A4DFF8309F41D078FD06242953AC1EBCD\nCertUtil: -hashfile command completed successfully.\n";
        assert_eq!(
            parse_certutil_sha256(sample).as_deref(),
            Some(WSL2_MODERN_MSI_SHA256)
        );
        let spaced = "SHA256 hash:\ndb 08 4e 53 62 79 a5 9e 90 a2 6e c5 98 d8 aa 8a 4d ff 83 09 f4 1d 07 8f d0 62 42 95 3a c1 eb cd\n";
        assert_eq!(
            parse_certutil_sha256(spaced).as_deref(),
            Some(WSL2_MODERN_MSI_SHA256)
        );
        assert_eq!(parse_certutil_sha256("CertUtil: failed"), None);
    }
}
