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
            "zh-Hant" => Self {
                open_space: "開啟 Hi0 Computer",
                hide_window: "隱藏視窗",
                runtime_running: "Runtime 執行中",
                runtime_starting: "正在啟動 Runtime…",
                open_in_browser: "在瀏覽器中開啟",
                open_logs: "開啟日誌目錄",
                reload: "重新載入",
                quit_hi0: "結束 Hi0",
                retry: "重試啟動",
            },
            "ja" => Self {
                open_space: "Hi0 Computer を開く",
                hide_window: "ウィンドウを隠す",
                runtime_running: "Runtime 実行中",
                runtime_starting: "Runtime を起動中…",
                open_in_browser: "ブラウザで開く",
                open_logs: "ログフォルダを開く",
                reload: "再読み込み",
                quit_hi0: "Hi0 を終了",
                retry: "再試行",
            },
            "ko" => Self {
                open_space: "Hi0 Computer 열기",
                hide_window: "창 숨기기",
                runtime_running: "Runtime 실행 중",
                runtime_starting: "Runtime 시작 중…",
                open_in_browser: "브라우저에서 열기",
                open_logs: "로그 폴더 열기",
                reload: "새로 고침",
                quit_hi0: "Hi0 종료",
                retry: "다시 시도",
            },
            "fr" => Self {
                open_space: "Ouvrir Hi0 Computer",
                hide_window: "Masquer la fenêtre",
                runtime_running: "Runtime actif",
                runtime_starting: "Démarrage du Runtime…",
                open_in_browser: "Ouvrir dans le navigateur",
                open_logs: "Ouvrir les journaux",
                reload: "Recharger",
                quit_hi0: "Quitter Hi0",
                retry: "Réessayer",
            },
            "de" => Self {
                open_space: "Hi0 Computer öffnen",
                hide_window: "Fenster ausblenden",
                runtime_running: "Runtime aktiv",
                runtime_starting: "Runtime wird gestartet…",
                open_in_browser: "Im Browser öffnen",
                open_logs: "Protokollordner öffnen",
                reload: "Neu laden",
                quit_hi0: "Hi0 beenden",
                retry: "Erneut versuchen",
            },
            "es" => Self {
                open_space: "Abrir Hi0 Computer",
                hide_window: "Ocultar ventana",
                runtime_running: "Runtime en ejecución",
                runtime_starting: "Iniciando Runtime…",
                open_in_browser: "Abrir en el navegador",
                open_logs: "Abrir carpeta de registros",
                reload: "Recargar",
                quit_hi0: "Salir de Hi0",
                retry: "Reintentar",
            },
            "it" => Self {
                open_space: "Apri Hi0 Computer",
                hide_window: "Nascondi finestra",
                runtime_running: "Runtime in esecuzione",
                runtime_starting: "Avvio di Runtime…",
                open_in_browser: "Apri nel browser",
                open_logs: "Apri cartella log",
                reload: "Ricarica",
                quit_hi0: "Esci da Hi0",
                retry: "Riprova",
            },
            "pt-BR" => Self {
                open_space: "Abrir Hi0 Computer",
                hide_window: "Ocultar janela",
                runtime_running: "Runtime em execução",
                runtime_starting: "Iniciando Runtime…",
                open_in_browser: "Abrir no navegador",
                open_logs: "Abrir pasta de logs",
                reload: "Recarregar",
                quit_hi0: "Encerrar Hi0",
                retry: "Tentar novamente",
            },
            "ru" => Self {
                open_space: "Открыть Hi0 Computer",
                hide_window: "Скрыть окно",
                runtime_running: "Runtime запущен",
                runtime_starting: "Запуск Runtime…",
                open_in_browser: "Открыть в браузере",
                open_logs: "Открыть папку логов",
                reload: "Перезагрузить",
                quit_hi0: "Завершить Hi0",
                retry: "Повторить",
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
        if trimmed.starts_with("zh-hant")
            || trimmed == "zh-tw"
            || trimmed == "zh-hk"
            || trimmed == "zh-mo"
            || trimmed.starts_with("zh-tw-")
            || trimmed.starts_with("zh-hk-")
            || trimmed.starts_with("zh-mo-")
        {
            return "zh-Hant";
        }
        if trimmed.starts_with("zh") {
            return "zh-Hans";
        }
        match trimmed.split('-').next().unwrap_or("") {
            "en" => "en",
            "ja" => "ja",
            "ko" => "ko",
            "fr" => "fr",
            "de" => "de",
            "es" => "es",
            "it" => "it",
            "ru" => "ru",
            "pt" => "pt-BR",
            _ => "en",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::ShellStrings;

    #[test]
    fn normalizes_locales() {
        assert_eq!(ShellStrings::normalize_locale(Some("zh_CN")), "zh-Hans");
        assert_eq!(ShellStrings::normalize_locale(Some("zh-TW")), "zh-Hant");
        assert_eq!(ShellStrings::normalize_locale(Some("pt-PT")), "pt-BR");
        assert_eq!(ShellStrings::normalize_locale(Some("en-US")), "en");
        assert_eq!(ShellStrings::normalize_locale(None), "en");
    }
}
