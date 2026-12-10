import Cocoa
import Darwin
import WebKit

private struct ShellStrings {
    let openSpace: String
    let hideWindow: String
    let runtimeRunning: String
    let runtimeRunningPort: String
    let runtimeStarting: String
    let openInBrowser: String
    let reload: String
    let quitHi0: String
    let editMenu: String
    let undo: String
    let redo: String
    let cut: String
    let copy: String
    let paste: String
    let selectAll: String

    static func forLocale(_ locale: String) -> ShellStrings {
        switch locale {
        case "zh-Hans":
            return ShellStrings(
                openSpace: "打开 Hi0 Computer",
                hideWindow: "隐藏窗口",
                runtimeRunning: "Runtime 运行中",
                runtimeRunningPort: "Runtime 运行中 · :17700",
                runtimeStarting: "正在启动 Runtime…",
                openInBrowser: "在浏览器中打开",
                reload: "重新加载",
                quitHi0: "退出 Hi0 Computer",
                editMenu: "编辑",
                undo: "撤销",
                redo: "重做",
                cut: "剪切",
                copy: "拷贝",
                paste: "粘贴",
                selectAll: "全选"
            )
        case "zh-Hant":
            return ShellStrings(
                openSpace: "開啟 Hi0 Computer",
                hideWindow: "隱藏視窗",
                runtimeRunning: "Runtime 執行中",
                runtimeRunningPort: "Runtime 執行中 · :17700",
                runtimeStarting: "正在啟動 Runtime…",
                openInBrowser: "在瀏覽器中開啟",
                reload: "重新載入",
                quitHi0: "結束 Hi0 Computer",
                editMenu: "編輯",
                undo: "還原",
                redo: "重做",
                cut: "剪下",
                copy: "拷貝",
                paste: "貼上",
                selectAll: "全選"
            )
        case "ja":
            return ShellStrings(
                openSpace: "Hi0 Computer を開く",
                hideWindow: "ウインドウを隠す",
                runtimeRunning: "Runtime 実行中",
                runtimeRunningPort: "Runtime 実行中 · :17700",
                runtimeStarting: "Runtime を起動中…",
                openInBrowser: "ブラウザで開く",
                reload: "再読み込み",
                quitHi0: "Hi0 Computer を終了",
                editMenu: "編集",
                undo: "取り消す",
                redo: "やり直す",
                cut: "カット",
                copy: "コピー",
                paste: "ペースト",
                selectAll: "すべてを選択"
            )
        case "ko":
            return ShellStrings(
                openSpace: "Hi0 Computer 열기",
                hideWindow: "윈도우 가리기",
                runtimeRunning: "Runtime 실행 중",
                runtimeRunningPort: "Runtime 실행 중 · :17700",
                runtimeStarting: "Runtime 시작 중…",
                openInBrowser: "브라우저에서 열기",
                reload: "새로 고침",
                quitHi0: "Hi0 Computer 종료",
                editMenu: "편집",
                undo: "실행 취소",
                redo: "실행 복귀",
                cut: "오려두기",
                copy: "복사하기",
                paste: "붙여넣기",
                selectAll: "전체 선택"
            )
        case "fr":
            return ShellStrings(
                openSpace: "Ouvrir Hi0 Computer",
                hideWindow: "Masquer la fenêtre",
                runtimeRunning: "Runtime actif",
                runtimeRunningPort: "Runtime actif · :17700",
                runtimeStarting: "Démarrage du Runtime…",
                openInBrowser: "Ouvrir dans le navigateur",
                reload: "Recharger",
                quitHi0: "Quitter Hi0 Computer",
                editMenu: "Édition",
                undo: "Annuler",
                redo: "Rétablir",
                cut: "Couper",
                copy: "Copier",
                paste: "Coller",
                selectAll: "Tout sélectionner"
            )
        case "de":
            return ShellStrings(
                openSpace: "Hi0 Computer öffnen",
                hideWindow: "Fenster ausblenden",
                runtimeRunning: "Runtime aktiv",
                runtimeRunningPort: "Runtime aktiv · :17700",
                runtimeStarting: "Runtime wird gestartet…",
                openInBrowser: "Im Browser öffnen",
                reload: "Neu laden",
                quitHi0: "Hi0 Computer beenden",
                editMenu: "Bearbeiten",
                undo: "Widerrufen",
                redo: "Wiederholen",
                cut: "Ausschneiden",
                copy: "Kopieren",
                paste: "Einsetzen",
                selectAll: "Alles auswählen"
            )
        case "es":
            return ShellStrings(
                openSpace: "Abrir Hi0 Computer",
                hideWindow: "Ocultar ventana",
                runtimeRunning: "Runtime en ejecución",
                runtimeRunningPort: "Runtime en ejecución · :17700",
                runtimeStarting: "Iniciando Runtime…",
                openInBrowser: "Abrir en el navegador",
                reload: "Recargar",
                quitHi0: "Salir de Hi0 Computer",
                editMenu: "Edición",
                undo: "Deshacer",
                redo: "Rehacer",
                cut: "Cortar",
                copy: "Copiar",
                paste: "Pegar",
                selectAll: "Seleccionar todo"
            )
        case "it":
            return ShellStrings(
                openSpace: "Apri Hi0 Computer",
                hideWindow: "Nascondi finestra",
                runtimeRunning: "Runtime in esecuzione",
                runtimeRunningPort: "Runtime in esecuzione · :17700",
                runtimeStarting: "Avvio di Runtime…",
                openInBrowser: "Apri nel browser",
                reload: "Ricarica",
                quitHi0: "Esci da Hi0 Computer",
                editMenu: "Modifica",
                undo: "Annulla",
                redo: "Ripristina",
                cut: "Taglia",
                copy: "Copia",
                paste: "Incolla",
                selectAll: "Seleziona tutto"
            )
        case "pt-BR":
            return ShellStrings(
                openSpace: "Abrir Hi0 Computer",
                hideWindow: "Ocultar janela",
                runtimeRunning: "Runtime em execução",
                runtimeRunningPort: "Runtime em execução · :17700",
                runtimeStarting: "Iniciando Runtime…",
                openInBrowser: "Abrir no navegador",
                reload: "Recarregar",
                quitHi0: "Encerrar Hi0 Computer",
                editMenu: "Editar",
                undo: "Desfazer",
                redo: "Refazer",
                cut: "Recortar",
                copy: "Copiar",
                paste: "Colar",
                selectAll: "Selecionar tudo"
            )
        case "ru":
            return ShellStrings(
                openSpace: "Открыть Hi0 Computer",
                hideWindow: "Скрыть окно",
                runtimeRunning: "Runtime запущен",
                runtimeRunningPort: "Runtime запущен · :17700",
                runtimeStarting: "Запуск Runtime…",
                openInBrowser: "Открыть в браузере",
                reload: "Перезагрузить",
                quitHi0: "Завершить Hi0 Computer",
                editMenu: "Правка",
                undo: "Отменить",
                redo: "Повторить",
                cut: "Вырезать",
                copy: "Скопировать",
                paste: "Вставить",
                selectAll: "Выбрать всё"
            )
        default:
            return ShellStrings(
                openSpace: "Open Hi0 Computer",
                hideWindow: "Hide Window",
                runtimeRunning: "Runtime Running",
                runtimeRunningPort: "Runtime Running · :17700",
                runtimeStarting: "Starting Runtime…",
                openInBrowser: "Open in Browser",
                reload: "Reload",
                quitHi0: "Quit Hi0 Computer",
                editMenu: "Edit",
                undo: "Undo",
                redo: "Redo",
                cut: "Cut",
                copy: "Copy",
                paste: "Paste",
                selectAll: "Select All"
            )
        }
    }

    static func normalizeLocale(_ raw: String?) -> String {
        guard let raw else { return "en" }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "_", with: "-")
        let lower = trimmed.lowercased()
        if lower.hasPrefix("zh-hant") || lower == "zh-tw" || lower == "zh-hk" || lower == "zh-mo"
            || lower.hasPrefix("zh-tw-") || lower.hasPrefix("zh-hk-") || lower.hasPrefix("zh-mo-") {
            return "zh-Hant"
        }
        if lower.hasPrefix("zh") { return "zh-Hans" }
        let base = lower.split(separator: "-").first.map(String.init) ?? ""
        switch base {
        case "en", "ja", "ko", "fr", "de", "es", "it", "ru":
            return base
        case "pt":
            return "pt-BR"
        default:
            return "en"
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var hubProcess: Process?
    private var hubStdinPipe: Pipe?
    private var statusItem: NSStatusItem?
    private var statusToggleWindowItem: NSMenuItem?
    private var statusRuntimeItem: NSMenuItem?
    private var statusBrowserItem: NSMenuItem?
    private var statusReloadItem: NSMenuItem?
    private var statusQuitItem: NSMenuItem?
    private var hubPort: Int = Int(ProcessInfo.processInfo.environment["HI0_HUB_PORT"] ?? "") ?? 17700
    private var hubURL: URL { URL(string: "http://127.0.0.1:\(hubPort)")! }
    private var loadedHub = false
    private var loadingStarted = false
    private var hubRestartAttempts = 0
    private var isTerminating = false
    private var currentLocale: String = ShellStrings.normalizeLocale(Locale.preferredLanguages.first)

    func applicationDidFinishLaunching(_ notification: Notification) {
        logShell("applicationDidFinishLaunching")
        setupMenu()
        setupStatusItem()

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")

        let bridgeScript = """
        (function() {
          function send(kind, msg) {
            try {
              window.webkit.messageHandlers.hi0Log.postMessage(kind + ': ' + String(msg));
            } catch (_) {}
          }
          var origErr = console.error;
          console.error = function() {
            send('console.error', Array.prototype.slice.call(arguments).map(String).join(' '));
            return origErr.apply(console, arguments);
          };
          window.addEventListener('error', function(e) {
            send('window.error', (e && e.message) || e);
          });
          window.addEventListener('unhandledrejection', function(e) {
            send('unhandledrejection', (e && e.reason && (e.reason.stack || e.reason.message)) || e.reason);
          });
        })();
        """
        let nativeBridgeScript = """
        (function() {
          var nextId = 1;
          var pending = Object.create(null);
          window.__hi0ResolvePickFolder = function(id, path) {
            var entry = pending[id];
            if (!entry) return;
            delete pending[id];
            entry.resolve(typeof path === 'string' ? path : null);
          };
          window.__hi0RejectPickFolder = function(id, reason) {
            var entry = pending[id];
            if (!entry) return;
            delete pending[id];
            entry.reject(new Error(reason || 'pickFolder failed'));
          };
          window.hi0Native = {
            isDesktopShell: true,
            startWindowDrag: function() {
              try { window.webkit.messageHandlers.hi0WindowDrag.postMessage('drag'); } catch (_) {}
            },
            toggleWindowZoom: function() {
              try { window.webkit.messageHandlers.hi0WindowDrag.postMessage('zoom'); } catch (_) {}
            },
            pickFolder: function() {
              return new Promise(function(resolve, reject) {
                var id = String(nextId++);
                pending[id] = { resolve: resolve, reject: reject };
                try {
                  window.webkit.messageHandlers.hi0PickFolder.postMessage({ id: id });
                } catch (err) {
                  delete pending[id];
                  reject(err);
                }
              });
            },
            setLocale: function(locale) {
              try {
                if (typeof locale === 'string' && locale) {
                  window.webkit.messageHandlers.hi0SetLocale.postMessage(locale);
                }
              } catch (_) {}
            },
            quitForUpdate: function() {
              try { window.webkit.messageHandlers.hi0QuitForUpdate.postMessage('apply'); } catch (_) {}
            },
            requestAttention: function() {
              try { window.webkit.messageHandlers.hi0RequestAttention.postMessage('attention'); } catch (_) {}
            }
          };
          var markShell = function() {
            if (document.documentElement) {
              document.documentElement.dataset.hi0Shell = 'macos';
            }
          };
          markShell();
          document.addEventListener('DOMContentLoaded', markShell, { once: true });
        })();
        """
        let userContent = WKUserContentController()
        userContent.add(self, name: "hi0Log")
        userContent.add(self, name: "hi0PickFolder")
        userContent.add(self, name: "hi0WindowDrag")
        userContent.add(self, name: "hi0SetLocale")
        userContent.add(self, name: "hi0QuitForUpdate")
        userContent.add(self, name: "hi0Retry")
        userContent.add(self, name: "hi0RequestAttention")
        userContent.addUserScript(
            WKUserScript(source: bridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        userContent.addUserScript(
            WKUserScript(source: nativeBridgeScript, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        config.userContentController = userContent

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = false
        webView.setValue(false, forKey: "drawsBackground")

        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1360, height: 880),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.backgroundColor = NSColor(name: nil) { appearance in
            appearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? .black : .white
        }
        window.title = "Hi0 Computer"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.titlebarSeparatorStyle = .none
        let toolbar = NSToolbar(identifier: "Hi0UnifiedToolbar")
        window.toolbar = toolbar
        window.toolbarStyle = .unified
        window.minSize = NSSize(width: 960, height: 640)
        window.center()
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        showBootPage()
        ensureHubAndLoad()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        false
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            showMainWindow()
        }
        return true
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        sender.orderOut(nil)
        return false
    }

    func applicationWillTerminate(_ notification: Notification) {
        logShell("applicationWillTerminate")
        isTerminating = true
        if let pipe = hubStdinPipe {
            try? pipe.fileHandleForWriting.close()
            hubStdinPipe = nil
        }
        if let proc = hubProcess, proc.isRunning {
            let pid = proc.processIdentifier
            proc.terminate()
            let deadline = Date().addingTimeInterval(2.5)
            while proc.isRunning && Date() < deadline {
                Thread.sleep(forTimeInterval: 0.05)
            }
            if proc.isRunning {
                logShell("force-killing hi0-hub pid=\(pid)")
                kill(pid, SIGKILL)
            }
        }
    }

    private func isTrustedHubOrigin(_ origin: WKSecurityOrigin) -> Bool {
        let host = origin.host.lowercased()
        let proto = origin.protocol.lowercased()
        if proto == "http" && (host == "127.0.0.1" || host == "localhost") && origin.port == hubPort {
            return true
        }
        return false
    }

    private func isTrustedBootOrHubFrame(_ frameInfo: WKFrameInfo) -> Bool {
        guard frameInfo.isMainFrame else { return false }
        if isTrustedHubOrigin(frameInfo.securityOrigin) { return true }
        // Allow built-in boot/retry inline HTML loaded via loadHTMLString(baseURL: nil) before Hub loads
        if !loadedHub && frameInfo.securityOrigin.host.isEmpty {
            return true
        }
        return false
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "hi0Retry" {
            guard isTrustedBootOrHubFrame(message.frameInfo) else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.hubRestartAttempts = 0
                self.loadedHub = false
                self.loadingStarted = false
                self.showBootPage()
                self.ensureHubAndLoad()
            }
            return
        }
        if message.name == "hi0Log" {
            guard isTrustedBootOrHubFrame(message.frameInfo) else { return }
            let rawText = String(describing: message.body).prefix(1024)
            logShell("js \(rawText)")
            return
        }
        if message.name == "hi0QuitForUpdate" {
            guard message.frameInfo.isMainFrame, isTrustedHubOrigin(message.frameInfo.securityOrigin) else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.logShell("quitForUpdate requested — terminating cleanly for atomic app swap")
                self.isTerminating = true
                NSApp.terminate(nil)
            }
            return
        }
        if message.name == "hi0SetLocale" {
            guard message.frameInfo.isMainFrame, isTrustedHubOrigin(message.frameInfo.securityOrigin), let raw = message.body as? String else { return }
            let next = ShellStrings.normalizeLocale(raw)
            DispatchQueue.main.async { [weak self] in
                guard let self, self.currentLocale != next else { return }
                self.currentLocale = next
                self.setupMenu()
                self.refreshStatusMenuTitles()
            }
            return
        }
        if message.name == "hi0RequestAttention" {
            guard message.frameInfo.isMainFrame, isTrustedHubOrigin(message.frameInfo.securityOrigin) else { return }
            DispatchQueue.main.async {
                if !NSApp.isActive {
                    NSApp.requestUserAttention(.informationalRequest)
                }
            }
            return
        }
        if message.name == "hi0WindowDrag" {
            guard isTrustedBootOrHubFrame(message.frameInfo) else { return }
            let action = message.body as? String ?? "drag"
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if action == "zoom" {
                    self.window.performZoom(nil)
                } else if let event = NSApp.currentEvent {
                    self.window.performDrag(with: event)
                }
            }
            return
        }
        if message.name == "hi0PickFolder" {
            guard message.frameInfo.isMainFrame, isTrustedHubOrigin(message.frameInfo.securityOrigin) else { return }
            let requestId: String?
            if let dict = message.body as? [String: Any] {
                if let strId = dict["id"] as? String {
                    requestId = strId
                } else if let numId = dict["id"] as? NSNumber {
                    requestId = numId.stringValue
                } else {
                    requestId = nil
                }
            } else if let strId = message.body as? String {
                requestId = strId
            } else {
                requestId = nil
            }
            guard let requestId, !requestId.isEmpty else {
                logShell("hi0PickFolder missing request id")
                return
            }
            presentFolderPicker(requestId: requestId)
        }
    }

    private func presentFolderPicker(requestId: String) {
        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            if self.window.attachedSheet != nil {
                self.resolvePickFolder(requestId: requestId, path: nil)
                return
            }
            NSApp.activate(ignoringOtherApps: true)
            let panel = NSOpenPanel()
            panel.canChooseDirectories = true
            panel.canChooseFiles = false
            panel.allowsMultipleSelection = false
            panel.canCreateDirectories = true
            panel.beginSheetModal(for: self.window) { [weak self] response in
                let selectedPath = (response == .OK) ? panel.url?.path : nil
                self?.resolvePickFolder(requestId: requestId, path: selectedPath)
            }
        }
    }

    private func resolvePickFolder(requestId: String, path: String?) {
        let idLiteral = jsonStringLiteral(requestId) ?? "\"\""
        let pathLiteral = path.flatMap { jsonStringLiteral($0) } ?? "null"
        let js = "window.__hi0ResolvePickFolder && window.__hi0ResolvePickFolder(\(idLiteral), \(pathLiteral));"
        DispatchQueue.main.async { [weak self] in
            self?.webView.evaluateJavaScript(js, completionHandler: nil)
        }
    }

    private func jsonStringLiteral(_ value: String) -> String? {
        guard let data = try? JSONSerialization.data(withJSONObject: [value]),
              let encoded = String(data: data, encoding: .utf8),
              encoded.count >= 2 else {
            return nil
        }
        return String(encoded.dropFirst().dropLast())
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        // Allow subframes (e.g. sandboxed QuickLook HTML/PDF previews inside Space)
        if let targetFrame = navigationAction.targetFrame, !targetFrame.isMainFrame {
            let scheme = url.scheme?.lowercased() ?? ""
            if scheme == "http" || scheme == "https" {
                let host = url.host?.lowercased() ?? ""
                let isLocalHub = (host == "127.0.0.1" || host == "localhost")
                if navigationAction.navigationType == .linkActivated && !isLocalHub {
                    NSWorkspace.shared.open(url)
                    decisionHandler(.cancel)
                    return
                }
                decisionHandler(.allow)
            } else if scheme == "about" || scheme == "blob" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
            return
        }
        // Main-frame navigation MUST remain strictly pinned to local Hi0 Hub origin or built-in about:blank boot page
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "about" {
            decisionHandler(.allow)
            return
        }
        let host = url.host?.lowercased() ?? ""
        let port = url.port ?? (scheme == "https" ? 443 : 80)
        if scheme == "http" && (host == "127.0.0.1" || host == "localhost") && port == hubPort {
            decisionHandler(.allow)
            return
        }
        // User-clicked external links open in the system browser rather than inside the privileged WKWebView
        if navigationAction.navigationType == .linkActivated && (scheme == "https" || scheme == "http") {
            NSWorkspace.shared.open(url)
        } else {
            logShell("blocked untrusted main-frame navigation: \(url.absoluteString.prefix(160))")
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        logShell("didFinish url=\(webView.url?.absoluteString ?? "nil")")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        logShell("didFail error=\(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        logShell("didFailProvisional error=\(error.localizedDescription)")
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        logShell("webContentProcessDidTerminate — reloading")
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
            guard let self, !self.isTerminating else { return }
            if self.loadedHub {
                self.webView.load(URLRequest(url: self.hubURL))
            } else {
                self.loadingStarted = false
                self.ensureHubAndLoad()
            }
        }
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           scheme == "https" || scheme == "http" {
            NSWorkspace.shared.open(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runOpenPanelWith parameters: WKOpenPanelParameters,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping ([URL]?) -> Void
    ) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { response in
            completionHandler(response == .OK ? panel.urls : nil)
        }
    }

    private func logShell(_ message: String) {
        let logDir = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Logs/Hi0")
        try? FileManager.default.createDirectory(at: logDir, withIntermediateDirectories: true)
        let logFile = logDir.appendingPathComponent("hi0-shell.log")
        let line = "[\(ISO8601DateFormatter().string(from: Date()))] \(message)\n"
        if !FileManager.default.fileExists(atPath: logFile.path) {
            FileManager.default.createFile(atPath: logFile.path, contents: nil)
        }
        if let handle = try? FileHandle(forWritingTo: logFile), let data = line.data(using: .utf8) {
            handle.seekToEndOfFile()
            handle.write(data)
            try? handle.close()
        }
    }

    private func setupStatusItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = item.button {
            button.image = makeHi0MenuBarImage()
            button.imagePosition = .imageOnly
            button.toolTip = "Hi0"
        }

        let menu = NSMenu()
        menu.delegate = self

        let s = ShellStrings.forLocale(currentLocale)
        let toggleItem = NSMenuItem(title: s.openSpace, action: #selector(toggleMainWindow), keyEquivalent: "")
        toggleItem.target = self
        statusToggleWindowItem = toggleItem
        menu.addItem(toggleItem)

        let runtimeItem = NSMenuItem(title: s.runtimeRunning, action: nil, keyEquivalent: "")
        runtimeItem.isEnabled = false
        statusRuntimeItem = runtimeItem
        menu.addItem(runtimeItem)

        menu.addItem(.separator())

        let browserItem = NSMenuItem(title: s.openInBrowser, action: #selector(openInBrowser), keyEquivalent: "")
        browserItem.target = self
        statusBrowserItem = browserItem
        menu.addItem(browserItem)

        let reloadItem = NSMenuItem(title: s.reload, action: #selector(reloadPage), keyEquivalent: "")
        reloadItem.target = self
        statusReloadItem = reloadItem
        menu.addItem(reloadItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: s.quitHi0, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        statusQuitItem = quitItem
        menu.addItem(quitItem)

        item.menu = menu
        statusItem = item
    }

    private func makeHi0MenuBarImage() -> NSImage {
        let size = NSSize(width: 26, height: 15)
        let image = NSImage(size: size, flipped: true) { rect in
            // Exact Hi0 wordmark geometry from docs/design/brand/hi0-logo.svg (viewBox 44 26 239 134)
            let sx = rect.width / 239.0
            let sy = rect.height / 134.0
            let s = min(sx, sy)
            let ox = (rect.width - 239.0 * s) * 0.5 - 44.0 * s
            let oy = (rect.height - 134.0 * s) * 0.5 - 26.0 * s
            guard let ctx = NSGraphicsContext.current?.cgContext else { return false }
            ctx.saveGState()
            ctx.translateBy(x: ox, y: oy)
            ctx.scaleBy(x: s, y: s)
            NSColor.black.setFill()

            // H: two rounded pillars + smooth inner crossbar
            let hPath = CGMutablePath()
            hPath.move(to: CGPoint(x: 52, y: 50))
            hPath.addArc(center: CGPoint(x: 64, y: 50), radius: 12, startAngle: .pi, endAngle: 0, clockwise: false)
            hPath.addLine(to: CGPoint(x: 76, y: 73))
            hPath.addQuadCurve(to: CGPoint(x: 85, y: 82), control: CGPoint(x: 76, y: 82))
            hPath.addLine(to: CGPoint(x: 111, y: 82))
            hPath.addQuadCurve(to: CGPoint(x: 120, y: 73), control: CGPoint(x: 120, y: 82))
            hPath.addLine(to: CGPoint(x: 120, y: 50))
            hPath.addArc(center: CGPoint(x: 132, y: 50), radius: 12, startAngle: .pi, endAngle: 0, clockwise: false)
            hPath.addLine(to: CGPoint(x: 144, y: 136))
            hPath.addArc(center: CGPoint(x: 132, y: 136), radius: 12, startAngle: 0, endAngle: .pi, clockwise: false)
            hPath.addLine(to: CGPoint(x: 120, y: 113))
            hPath.addQuadCurve(to: CGPoint(x: 111, y: 104), control: CGPoint(x: 120, y: 104))
            hPath.addLine(to: CGPoint(x: 85, y: 104))
            hPath.addQuadCurve(to: CGPoint(x: 76, y: 113), control: CGPoint(x: 76, y: 104))
            hPath.addLine(to: CGPoint(x: 76, y: 136))
            hPath.addArc(center: CGPoint(x: 64, y: 136), radius: 12, startAngle: 0, endAngle: .pi, clockwise: false)
            hPath.closeSubpath()
            ctx.addPath(hPath)
            ctx.fillPath()

            // i: rounded stem + circular tittle
            let iStem = CGPath(roundedRect: CGRect(x: 160, y: 72, width: 24, height: 76), cornerWidth: 12, cornerHeight: 12, transform: nil)
            ctx.addPath(iStem)
            ctx.fillPath()
            ctx.fillEllipse(in: CGRect(x: 158.5, y: 35, width: 27, height: 27))

            // 0: rounded stadium ring (even-odd)
            let zeroPath = CGMutablePath()
            zeroPath.addPath(CGPath(roundedRect: CGRect(x: 200, y: 35.6, width: 75, height: 114.8), cornerWidth: 36.2, cornerHeight: 36.2, transform: nil))
            zeroPath.addPath(CGPath(roundedRect: CGRect(x: 223.2, y: 58.8, width: 28.6, height: 68.4), cornerWidth: 14.3, cornerHeight: 14.3, transform: nil))
            ctx.addPath(zeroPath)
            ctx.fillPath(using: .evenOdd)

            ctx.restoreGState()
            return true
        }
        image.isTemplate = true
        return image
    }

    private func refreshStatusMenuTitles() {
        let s = ShellStrings.forLocale(currentLocale)
        let visible = window?.isVisible == true && window?.isMiniaturized == false
        statusToggleWindowItem?.title = visible ? s.hideWindow : s.openSpace
        statusRuntimeItem?.title = loadedHub ? "\(s.runtimeRunning) · :\(hubPort)" : s.runtimeStarting
        statusBrowserItem?.title = s.openInBrowser
        statusReloadItem?.title = s.reload
        statusQuitItem?.title = s.quitHi0
    }

    func menuWillOpen(_ menu: NSMenu) {
        refreshStatusMenuTitles()
    }

    private func showMainWindow() {
        if window.isMiniaturized {
            window.deminiaturize(nil)
        }
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    @objc private func toggleMainWindow() {
        if window.isVisible && !window.isMiniaturized && NSApp.isActive {
            window.orderOut(nil)
        } else {
            showMainWindow()
        }
    }

    private func setupMenu() {
        let s = ShellStrings.forLocale(currentLocale)
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: s.openInBrowser, action: #selector(openInBrowser), keyEquivalent: "o")
        appMenu.addItem(withTitle: s.reload, action: #selector(reloadPage), keyEquivalent: "r")
        appMenu.addItem(withTitle: s.hideWindow, action: #selector(hideMainWindow), keyEquivalent: "w")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: s.quitHi0, action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu

        let editItem = NSMenuItem()
        mainMenu.addItem(editItem)
        let editMenu = NSMenu(title: s.editMenu)
        editMenu.addItem(withTitle: s.undo, action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: s.redo, action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(.separator())
        editMenu.addItem(withTitle: s.cut, action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: s.copy, action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: s.paste, action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: s.selectAll, action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
    }

    @objc private func hideMainWindow() {
        window.orderOut(nil)
    }

    @objc private func openInBrowser() {
        NSWorkspace.shared.open(hubURL)
    }

    @objc private func reloadPage() {
        if loadedHub {
            webView.reloadFromOrigin()
        } else {
            loadingStarted = false
            ensureHubAndLoad()
        }
    }

    private func showBootPage() {
        let html = """
        <!doctype html>
        <html lang="\(currentLocale)">
        <head>
        <meta charset="utf-8" />
        <style>
          html, body { height: 100%; margin: 0; background: #ffffff; }
          @media (prefers-color-scheme: dark) {
            html, body { background: #000000; }
          }
        </style>
        </head>
        <body></body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    private struct ResolvedRuntime {
        let root: String
        let cliPath: String
        let nodePath: String
        let staticDir: String?
        let mcpStdioPath: String?
    }

    private func showStartupErrorPage(title: String, detail: String) {
        let safeTitle = title
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let safeDetail = detail
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let retryLabel = currentLocale.hasPrefix("en") ? "Retry" : "重试启动"
        let html = """
        <!doctype html>
        <html lang="\(currentLocale)">
        <head>
        <meta charset="utf-8" />
        <style>
          :root { color-scheme: light dark; }
          html, body {
            height: 100%; margin: 0; display: grid; place-items: center;
            font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            background: #F2F5F9; color: #0F1A26;
          }
          .card {
            max-width: 440px; padding: 28px 32px; border-radius: 18px;
            background: #FFFFFF; border: 1px solid rgba(26,48,69,0.08);
            text-align: center; box-shadow: 0 12px 36px rgba(15,26,38,0.08);
          }
          h1 { margin: 0 0 10px; font-size: 18px; font-weight: 600; }
          .detail { margin: 0 0 22px; font-size: 13px; line-height: 1.55; color: #4E5E70; word-break: break-word; }
          button {
            appearance: none; border: 0; border-radius: 999px;
            background: #1868C4; color: #FFFFFF; font-size: 14px; font-weight: 600;
            padding: 10px 28px; cursor: pointer;
          }
          button:hover { background: #1458A8; }
          @media (prefers-color-scheme: dark) {
            html, body { background: #05070A; color: #EAF0F7; }
            .card { background: #0F141D; border-color: rgba(196,226,248,0.12); box-shadow: 0 16px 48px rgba(0,0,0,0.55); }
            .detail { color: #92A2B4; }
          }
        </style>
        </head>
        <body>
          <div class="card">
            <h1>\(safeTitle)</h1>
            <p class="detail">\(safeDetail)</p>
            <button type="button" onclick="window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.hi0Retry && window.webkit.messageHandlers.hi0Retry.postMessage('retry')">\(retryLabel)</button>
          </div>
        </body>
        </html>
        """
        DispatchQueue.main.async { [weak self] in
            self?.webView.loadHTMLString(html, baseURL: nil)
        }
    }

    private func isLocalPortAvailable(_ port: Int) -> Bool {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return false }
        defer { close(fd) }
        var reuse: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &reuse, socklen_t(MemoryLayout<Int32>.size))
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(port).bigEndian
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let res = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return res == 0
    }

    private func pickFreeLocalPort() -> Int? {
        let fd = socket(AF_INET, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = 0
        addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
        let bindRes = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bindRes == 0 else { return nil }
        var boundAddr = sockaddr_in()
        var len = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameRes = withUnsafeMutablePointer(to: &boundAddr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(fd, $0, &len)
            }
        }
        guard nameRes == 0 else { return nil }
        return Int(UInt16(bigEndian: boundAddr.sin_port))
    }

    private func resolveNodeExecutable(bundledRuntimeDir: String?) -> String? {
        var candidates: [String] = []
        if let dir = bundledRuntimeDir {
            candidates.append(dir + "/node")
            candidates.append(dir + "/bin/node")
        }
        if let envNode = ProcessInfo.processInfo.environment["HI0_NODE_BIN"], !envNode.isEmpty {
            candidates.append(envNode)
        }
        candidates.append(contentsOf: [
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "/usr/bin/node",
        ])
        for candidate in candidates {
            if FileManager.default.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }
        return nil
    }

    private func resolveRuntimePaths() -> ResolvedRuntime? {
        let fm = FileManager.default

        // 1. Self-contained runtime inside Hi0.app/Contents/Resources/runtime
        if let resURL = Bundle.main.resourceURL {
            let bundledRoot = resURL.appendingPathComponent("runtime").path
            let bundledCli = bundledRoot + "/packages/wland-hub/dist/cli.js"
            if fm.fileExists(atPath: bundledCli) {
                guard let nodeBin = resolveNodeExecutable(bundledRuntimeDir: bundledRoot) else {
                    logShell("bundled runtime found but node binary missing")
                    return nil
                }
                let bundledStatic = bundledRoot + "/apps/space-console/dist"
                let bundledMcp = bundledRoot + "/packages/mcp-server/dist/stdio.js"
                return ResolvedRuntime(
                    root: bundledRoot,
                    cliPath: bundledCli,
                    nodePath: nodeBin,
                    staticDir: fm.fileExists(atPath: bundledStatic) ? bundledStatic : nil,
                    mcpStdioPath: fm.fileExists(atPath: bundledMcp) ? bundledMcp : nil
                )
            }
        }

        // 2. Explicit HI0_ROOT or workspace walk-up (local developer builds)
        var workspaceRoot: String?
        if let envRoot = ProcessInfo.processInfo.environment["HI0_ROOT"],
           fm.fileExists(atPath: envRoot + "/packages/wland-hub/dist/cli.js") {
            workspaceRoot = envRoot
        } else {
            var current = URL(fileURLWithPath: Bundle.main.bundlePath)
            for _ in 0..<6 {
                current.deleteLastPathComponent()
                let candidate = current.path
                if fm.fileExists(atPath: candidate + "/packages/wland-hub/dist/cli.js") {
                    workspaceRoot = candidate
                    break
                }
            }
        }

        guard let root = workspaceRoot,
              let nodeBin = resolveNodeExecutable(bundledRuntimeDir: nil) else {
            return nil
        }
        let devStatic = root + "/apps/space-console/dist"
        let devMcp = root + "/packages/mcp-server/dist/stdio.js"
        return ResolvedRuntime(
            root: root,
            cliPath: root + "/packages/wland-hub/dist/cli.js",
            nodePath: nodeBin,
            staticDir: fm.fileExists(atPath: devStatic) ? devStatic : nil,
            mcpStdioPath: fm.fileExists(atPath: devMcp) ? devMcp : nil
        )
    }

    private func ensureHubAndLoad() {
        checkStatus { [weak self] alive in
            guard let self else { return }
            if !alive {
                // If default port is occupied by an unrelated non-Hi0 process, pick a free port automatically
                if !self.isLocalPortAvailable(self.hubPort), let freePort = self.pickFreeLocalPort() {
                    self.logShell("port \(self.hubPort) occupied by non-Hi0 service; switching to \(freePort)")
                    self.hubPort = freePort
                }
                if !self.startHubProcess() {
                    return
                }
            }
            self.waitForHubAndLoad(attemptsRemaining: 80)
        }
    }

    @discardableResult
    private func startHubProcess() -> Bool {
        if let proc = hubProcess, proc.isRunning { return true }
        guard let runtime = resolveRuntimePaths() else {
            logShell("runtime or node executable missing")
            showStartupErrorPage(
                title: currentLocale.hasPrefix("en") ? "Hi0 Computer Runtime Missing" : "未找到 Hi0 Computer 运行组件",
                detail: currentLocale.hasPrefix("en")
                    ? "The bundled Hi0 Computer runtime or Node.js (>=22.12) executable could not be found. Reinstall Hi0.app or install Node.js and retry."
                    : "未检测到内置运行组件或 Node.js（>=22.12）。请重新安装完整版 Hi0.app，或安装 Node.js 后点击重试。"
            )
            return false
        }

        let proc = Process()
        proc.currentDirectoryURL = URL(fileURLWithPath: runtime.root)
        proc.executableURL = URL(fileURLWithPath: runtime.nodePath)
        proc.arguments = [runtime.cliPath]

        var env = ProcessInfo.processInfo.environment
        let basePath = env["PATH"] ?? "/usr/bin:/bin"
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + basePath
        env["HI0_HUB_PORT"] = String(hubPort)
        env["HI0_PARENT_STDIN_WATCH"] = "1"
        env["HI0_APP_BUNDLE_PATH"] = Bundle.main.bundlePath
        env["HI0_SHELL_PID"] = String(ProcessInfo.processInfo.processIdentifier)
        if let appVer = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String,
           !appVer.isEmpty {
            env["HI0_APP_VERSION"] = appVer
        }
        if let staticDir = runtime.staticDir {
            env["HI0_CONSOLE_DIST"] = staticDir
        }
        if let mcpStdio = runtime.mcpStdioPath {
            env["HI0_MCP_STDIO_PATH"] = mcpStdio
        }
        proc.environment = env

        let stdinPipe = Pipe()
        proc.standardInput = stdinPipe
        hubStdinPipe = stdinPipe

        let logDir = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Logs/Hi0")
        try? FileManager.default.createDirectory(at: logDir, withIntermediateDirectories: true)
        let logFile = logDir.appendingPathComponent("hi0-hub.log")
        FileManager.default.createFile(atPath: logFile.path, contents: nil)
        if let handle = try? FileHandle(forWritingTo: logFile) {
            proc.standardOutput = handle
            proc.standardError = handle
        }

        proc.terminationHandler = { [weak self] terminated in
            DispatchQueue.main.async {
                guard let self, !self.isTerminating else { return }
                self.logShell("hi0-hub exited unexpectedly status=\(terminated.terminationStatus)")
                if self.hubProcess === terminated {
                    self.hubProcess = nil
                }
                if self.hubRestartAttempts < 3 {
                    self.hubRestartAttempts += 1
                    let delay = Double(self.hubRestartAttempts) * 0.8
                    self.logShell("restarting hi0-hub attempt=\(self.hubRestartAttempts) in \(delay)s")
                    self.loadedHub = false
                    self.loadingStarted = false
                    DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                        self?.ensureHubAndLoad()
                    }
                } else {
                    self.loadedHub = false
                    self.loadingStarted = false
                    self.showStartupErrorPage(
                        title: self.currentLocale.hasPrefix("en") ? "Hi0 Computer Service Stopped" : "Hi0 Computer 本地服务意外停止",
                        detail: self.currentLocale.hasPrefix("en")
                            ? "Local runtime exited (code \(terminated.terminationStatus)). Check ~/Library/Logs/Hi0/hi0-hub.log and click Retry."
                            : "本地服务异常退出（退出码 \(terminated.terminationStatus)）。可查看 ~/Library/Logs/Hi0/hi0-hub.log 并点击重试。"
                    )
                }
            }
        }

        do {
            try proc.run()
            hubProcess = proc
            logShell("started hi0-hub pid=\(proc.processIdentifier) port=\(hubPort)")
            return true
        } catch {
            logShell("failed to start hi0-hub: \(error.localizedDescription)")
            showStartupErrorPage(
                title: currentLocale.hasPrefix("en") ? "Failed to Launch Hi0 Computer" : "无法启动 Hi0 Computer 服务",
                detail: error.localizedDescription
            )
            return false
        }
    }

    private func checkStatus(_ completion: @escaping (Bool) -> Void) {
        let statusURL = hubURL.appendingPathComponent("api/status")
        var req = URLRequest(url: statusURL)
        req.timeoutInterval = 1.0
        URLSession.shared.dataTask(with: req) { data, response, _ in
            var ok = false
            if (response as? HTTPURLResponse)?.statusCode == 200,
               let data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               (json["ok"] as? Bool) == true,
               json["control"] != nil {
                ok = true
            }
            DispatchQueue.main.async {
                completion(ok)
            }
        }.resume()
    }

    private func waitForHubAndLoad(attemptsRemaining: Int) {
        if loadedHub || loadingStarted { return }
        checkStatus { [weak self] alive in
            guard let self else { return }
            if alive {
                if !self.loadedHub && !self.loadingStarted {
                    self.loadingStarted = true
                    self.loadedHub = true
                    self.hubRestartAttempts = 0
                    self.logShell("loading hubURL=\(self.hubURL.absoluteString)")
                    self.webView.load(URLRequest(url: self.hubURL))
                }
                return
            }
            if attemptsRemaining <= 0 {
                self.logShell("hub readiness timed out")
                self.showStartupErrorPage(
                    title: self.currentLocale.hasPrefix("en") ? "Hi0 Computer Startup Timed Out" : "Hi0 Computer 服务启动超时",
                    detail: self.currentLocale.hasPrefix("en")
                        ? "Could not connect to local service at 127.0.0.1:\(self.hubPort). Check ~/Library/Logs/Hi0/hi0-hub.log and click Retry."
                        : "无法连接到本地服务 127.0.0.1:\(self.hubPort)。请检查 ~/Library/Logs/Hi0/hi0-hub.log 后点击重试。"
                )
                return
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.12) {
                self.waitForHubAndLoad(attemptsRemaining: attemptsRemaining - 1)
            }
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
