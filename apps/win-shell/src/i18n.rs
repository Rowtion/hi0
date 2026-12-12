#[derive(Debug, Clone, Copy)]
pub struct ShellStrings {
    pub open_space: &'static str,
    pub hide_window: &'static str,
    pub runtime_running: &'static str,
    pub runtime_starting: &'static str,
    pub open_in_browser: &'static str,
    pub open_logs: &'static str,
    pub reload: &'static str,
    pub quit_hi0: &'static str,
    pub retry: &'static str,
}

impl ShellStrings {
    pub fn for_locale(locale: &str) -> Self {
        match locale {
            "zh-Hans" => Self {
                open_space: "打开 Hi0 Computer",
                hide_window: "隐藏窗口",
                runtime_running: "Runtime 运行中",
                runtime_starting: "正在启动 Runtime…",
                open_in_browser: "在浏览器中打开",
                open_logs: "打开日志目录",
                reload: "重新加载",
                quit_hi0: "退出 Hi0",
                retry: "重试启动",
            },
            _ => Self {
                open_space: "Open Hi0 Computer",
                hide_window: "Hide Window",
                runtime_running: "Runtime Running",
                runtime_starting: "Starting Runtime…",
                open_in_browser: "Open in Browser",
                open_logs: "Open Logs Folder",
                reload: "Reload",
                quit_hi0: "Quit Hi0",
                retry: "Retry",
            },
        }
    }

    pub fn normalize_locale(raw: Option<&str>) -> &'static str {
        let Some(raw) = raw else { return "en" };
        let trimmed = raw.trim().replace('_', "-").to_lowercase();
        if trimmed.starts_with("zh") {
            return "zh-Hans";
        }
        "en"
    }
}

#[cfg(test)]
mod tests {
    use super::ShellStrings;

    #[test]
    fn normalizes_locales_strictly_to_zh_hans_and_en() {
        assert_eq!(ShellStrings::normalize_locale(Some("zh_CN")), "zh-Hans");
        assert_eq!(ShellStrings::normalize_locale(Some("zh-Hans")), "zh-Hans");
        assert_eq!(ShellStrings::normalize_locale(Some("zh-TW")), "zh-Hans");
        assert_eq!(ShellStrings::normalize_locale(Some("zh-Hant")), "zh-Hans");
        assert_eq!(ShellStrings::normalize_locale(Some("ja-JP")), "en");
        assert_eq!(ShellStrings::normalize_locale(Some("pt-PT")), "en");
        assert_eq!(ShellStrings::normalize_locale(Some("en-US")), "en");
        assert_eq!(ShellStrings::normalize_locale(None), "en");
    }
}
