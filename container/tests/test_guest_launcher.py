import io
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

CONTAINER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if CONTAINER_DIR not in sys.path:
    sys.path.insert(0, CONTAINER_DIR)

import guest_launcher  # noqa: E402


class GuestLauncherTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.workspace = os.path.join(self.tmp.name, "workspace")
        self.desktop_sys = os.path.join(self.tmp.name, "usr-apps")
        self.desktop_user = os.path.join(self.tmp.name, "user-apps")
        self.profile_dir = os.path.join(self.tmp.name, "browser-profile")
        self.cache_dir = os.path.join(self.tmp.name, "chromium-cache")
        self.runtime_dir = os.path.join(self.tmp.name, "runtime")
        self.log_dir = os.path.join(self.tmp.name, "logs")
        self.fw_path = os.path.join(self.tmp.name, "hi0-firewall.json")

        for d in (
            self.workspace,
            self.desktop_sys,
            self.desktop_user,
            self.profile_dir,
            self.cache_dir,
            self.runtime_dir,
            self.log_dir,
        ):
            os.makedirs(d, exist_ok=True)

        self.patches = [
            mock.patch.object(guest_launcher, "WORKSPACE_DIR", self.workspace),
            mock.patch.object(guest_launcher, "DESKTOP_APP_DIRS", [self.desktop_sys, self.desktop_user]),
            mock.patch.object(guest_launcher, "PROFILE_DIR", self.profile_dir),
            mock.patch.object(guest_launcher, "CHROMIUM_CACHE_DIR", self.cache_dir),
            mock.patch.object(guest_launcher, "RUNTIME_DIR", self.runtime_dir),
            mock.patch.object(guest_launcher, "WAYLAND_SOCKET", os.path.join(self.runtime_dir, "wayland-0")),
            mock.patch.object(guest_launcher, "WAYLAND_LODPI_SOCKET", os.path.join(self.runtime_dir, "wayland-0-lodpi")),
            mock.patch.object(guest_launcher, "LOG_DIR", self.log_dir),
            mock.patch.object(guest_launcher, "FIREWALL_STATUS_PATH", self.fw_path),
            mock.patch.object(guest_launcher, "PROCESSES", {}),
            mock.patch.object(guest_launcher, "RETIRED_PROCS", []),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def test_catalog_load_has_builtins_curated_cli_and_presets(self) -> None:
        catalog = guest_launcher.load_app_catalog()
        builtin_ids = {a["id"] for a in catalog["builtins"]}
        self.assertEqual(
            builtin_ids,
            {"chromium", "nautilus", "foot", "eog", "gnome-text-editor", "papers", "file-roller"},
        )

        catalog_ids = {a["id"] for a in catalog["catalog"]}
        self.assertTrue(
            {
                "vscode",
                "marimo",
                "jupyterlab",
                "dbeaver",
                "obsidian",
                "siyuan",
                "zotero",
                "libreoffice-writer",
                "libreoffice-calc",
                "libreoffice-impress",
                "okular",
                "losslesscut",
                "blender",
                "inkscape",
                "gimp",
            }.issubset(catalog_ids)
        )
        for item in catalog["catalog"]:
            self.assertIn(item["kind"], ("catalog", "apt", "deb-url", "tarball", "local-service"))
            self.assertIn("title", item)
            if item["kind"] in ("catalog", "apt"):
                self.assertIn("pkg", item)
            elif item["kind"] == "local-service":
                self.assertIn("localService", item)
                self.assertIn("pipPackage", item)
            else:
                self.assertIn("artifactUrl", item)
                self.assertIn("artifactSha256", item)
            self.assertTrue(item.get("bin") or item.get("exec"))
            self.assertIn("category", item)
            self.assertIn("description", item)
            self.assertIn("pinnedInDock", item)

        cli_map = {a["id"]: a for a in catalog["cli"]}
        self.assertEqual(set(cli_map.keys()), {"git", "ripgrep", "jq", "ffmpeg", "pandoc", "nodejs"})
        self.assertEqual(cli_map["ripgrep"]["pkg"], "ripgrep")
        self.assertEqual(cli_map["ripgrep"]["bin"], "rg")
        self.assertEqual(cli_map["nodejs"]["bin"], "node")

        preset_urls = {a["title"]: a["url"] for a in catalog["webAppPresets"]}
        self.assertEqual(
            preset_urls,
            {
                "飞书": "https://www.feishu.cn/messenger/",
                "Google Workspace": "https://drive.google.com/",
                "Microsoft 365": "https://m365.cloud.microsoft/apps",
                "腾讯文档": "https://docs.qq.com/desktop/",
                "Notion": "https://www.notion.so/login",
                "Slack": "https://app.slack.com/client",
                "Linear": "https://linear.app/login",
                "Airtable": "https://airtable.com/login",
                "Overleaf": "https://www.overleaf.com/project",
                "GitHub": "https://github.com/login",
                "Hoppscotch": "https://hoppscotch.io",
                "Figma": "https://www.figma.com/files/recents-and-sharing",
                "Canva": "https://www.canva.com/login",
                "Excalidraw": "https://excalidraw.com",
                "Miro": "https://miro.com/app/dashboard/",
                "你画我猜": "http://127.0.0.1:48081/apps/draw-guess",
            },
        )

    def test_desktop_parsing_filters_and_deduplicates(self) -> None:
        py_bin = sys.executable

        # Valid GUI desktop entry with field codes and a [Desktop Action] block that must NOT clobber Name/Exec
        valid_path = os.path.join(self.desktop_sys, "org.example.Editor.desktop")
        with open(valid_path, "w", encoding="utf-8") as f:
            f.write(
                f"""[Desktop Entry]
Type=Application
Name=Example Editor
Name[zh_CN]=示例编辑器
Comment=Edit plain text
Exec={py_bin} -m http.server %U %%flag
Categories=GTK;Development;TextEditor;
Terminal=false
NoDisplay=false

[Desktop Action new-window]
Name=New Window
Exec={py_bin} --wrong
"""
            )

        # Hidden / NoDisplay / Terminal entries must be skipped
        for fname, extra in (
            ("hidden.desktop", "Hidden=true"),
            ("nodisplay.desktop", "NoDisplay=true"),
            ("term.desktop", "Terminal=true"),
            ("link.desktop", "Type=Link"),
        ):
            with open(os.path.join(self.desktop_sys, fname), "w", encoding="utf-8") as f:
                f.write(
                    f"""[Desktop Entry]
Name=SkipMe
Exec={py_bin}
{extra}
"""
                )

        # Catalog duplicate (e.g. gimp.desktop) should be deduplicated when exclude_ids includes gimp
        with open(os.path.join(self.desktop_sys, "gimp.desktop"), "w", encoding="utf-8") as f:
            f.write(
                f"""[Desktop Entry]
Type=Application
Name=GNU Image Manipulation Program
Exec={py_bin}
"""
            )

        apps = guest_launcher.discover_desktop_apps(exclude_ids={"gimp"}, exclude_bins={"chromium"})
        self.assertEqual(len(apps), 1)
        app = apps[0]
        self.assertEqual(app["id"], "org-example-editor")
        self.assertEqual(app["title"], "Example Editor")
        self.assertEqual(app["kind"], "desktop")
        self.assertEqual(app["category"], "dev")
        self.assertEqual(app["description"], "Edit plain text")
        self.assertEqual(app["execCmd"], [py_bin, "-m", "http.server", "%flag"])

    def test_webapp_crud_url_validation_and_persistence(self) -> None:
        # Reject dangerous schemes
        for bad_url in (
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,<h1>x</h1>",
            "not-a-url",
            "https://",
            "",
        ):
            res = guest_launcher.add_webapp("Bad App", bad_url)
            self.assertFalse(res["ok"], f"Expected rejection for {bad_url}")

        # Create valid Web App -> slugified id & persisted in apps.json
        res = guest_launcher.add_webapp("My Docs!", "https://docs.example.com/guide")
        self.assertTrue(res["ok"])
        self.assertEqual(res["app"]["id"], "webapp-my-docs")
        self.assertEqual(res["app"]["kind"], "webapp")
        self.assertEqual(res["app"]["url"], "https://docs.example.com/guide")
        self.assertTrue(res["app"]["installed"])

        manifest_path = os.path.join(self.workspace, ".hi0", "apps.json")
        self.assertTrue(os.path.isfile(manifest_path))
        with open(manifest_path, "r", encoding="utf-8") as f:
            saved = json.load(f)
        self.assertEqual(len(saved["webApps"]), 1)
        self.assertEqual(saved["webApps"][0]["id"], "webapp-my-docs")

        # CJK-only title falls back to deterministic webapp-<hash>
        cjk_res = guest_launcher.add_webapp("飞书文档", "http://127.0.0.1:8000/app")
        self.assertTrue(cjk_res["ok"])
        self.assertTrue(cjk_res["app"]["id"].startswith("webapp-"))

        # Delete first Web App
        del_res = guest_launcher.delete_webapp("webapp-my-docs")
        self.assertTrue(del_res["ok"])
        ids = {a["id"] for a in del_res["apps"]}
        self.assertNotIn("webapp-my-docs", ids)
        self.assertIn(cjk_res["app"]["id"], ids)

    def test_apps_json_persistence_and_install_validation(self) -> None:
        # Invalid package names rejected without calling sudo
        for bad_pkg in ("../evil", "-rf", "a", "foo;rm -rf /", "UPPERCASE"):
            res = guest_launcher.install_app(bad_pkg)
            self.assertFalse(res["ok"])
            self.assertEqual(res.get("status"), 400)

        # Mock sudo install success -> records package into /workspace/.hi0/apps.json
        fake_done = mock.MagicMock(returncode=0, stdout="", stderr="")
        with mock.patch("subprocess.run", return_value=fake_done) as run_mock, \
             mock.patch.object(guest_launcher, "_is_dpkg_installed", return_value=False), \
             mock.patch.object(guest_launcher, "is_entry_installed", return_value=False):
            res = guest_launcher.install_app("ripgrep")
        self.assertTrue(res["ok"])
        self.assertEqual(res["pkg"], "ripgrep")
        run_mock.assert_called_once()
        self.assertEqual(
            run_mock.call_args[0][0],
            ["sudo", "/usr/local/sbin/hi0-install-app", "ripgrep"],
        )

        manifest = guest_launcher.load_apps_manifest()
        self.assertEqual(manifest["installedPackages"], ["ripgrep"])

        # Corrupt apps.json should degrade gracefully instead of crashing
        manifest_path = guest_launcher.apps_manifest_path()
        with open(manifest_path, "w", encoding="utf-8") as f:
            f.write("{broken json")
        recovered = guest_launcher.load_apps_manifest()
        self.assertEqual(recovered, {"webApps": [], "installedPackages": [], "installedDebs": []})

    def test_chromium_tuning_preserved_and_webapp_launch_flags(self) -> None:
        # Default HiDPI wayland-0 unless HI0_CHROMIUM_LODPI=1 and lodpi socket exists
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("HI0_CHROMIUM_LODPI", None)
            self.assertEqual(guest_launcher._chromium_wayland_display(), "wayland-0")

        lodpi_sock = os.path.join(self.runtime_dir, "wayland-0-lodpi")
        with open(lodpi_sock, "w", encoding="utf-8") as f:
            f.write("")
        with mock.patch.dict(os.environ, {"HI0_CHROMIUM_LODPI": "1"}):
            self.assertEqual(guest_launcher._chromium_wayland_display(), "wayland-0-lodpi")

        cmd = guest_launcher.build_app_cmd(
            "webapp-notion",
            entry={"id": "webapp-notion", "kind": "webapp", "url": "https://www.notion.so"},
        )
        self.assertIn("--ozone-platform=wayland", cmd)
        self.assertIn("--num-raster-threads=4", cmd)
        self.assertIn("--disable-smooth-scrolling", cmd)
        self.assertIn(f"--disk-cache-dir={self.cache_dir}", cmd)
        self.assertIn("--app=https://www.notion.so", cmd)

        # All GTK4 builtin system apps must resolve cleanly to executable commands
        self.assertEqual(guest_launcher.build_app_cmd("nautilus"), ["nautilus", "/workspace"])
        self.assertEqual(guest_launcher.build_app_cmd("eog"), ["eog", "/workspace"])
        self.assertEqual(guest_launcher.build_app_cmd("gnome-text-editor"), ["gnome-text-editor"])
        self.assertEqual(guest_launcher.build_app_cmd("papers"), ["papers"])

    def test_firewall_status_reading_and_http_endpoints(self) -> None:
        # Missing firewall file -> inactive
        status = guest_launcher.status_payload()
        self.assertFalse(status["firewallActive"])
        self.assertEqual(status["blockedCidrs"], [])

        # Active firewall status file
        with open(self.fw_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "firewallActive": True,
                    "blockedCidrs": ["10.0.0.0/8", "192.168.0.0/16"],
                },
                f,
            )

        server = ThreadingHTTPServer(("127.0.0.1", 0), guest_launcher.Handler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            # GET /health
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                health = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(health["ok"])
            self.assertTrue(health["firewallActive"])
            self.assertEqual(health["blockedCidrs"], ["10.0.0.0/8", "192.168.0.0/16"])
            self.assertTrue(any(a["id"] == "chromium" and a["pinnedInDock"] for a in health["apps"]))
            self.assertTrue(any(a["id"] == "webapp-notion" and a["kind"] == "webapp" for a in health["apps"]))

            # POST /apps/webapp
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/apps/webapp",
                data=json.dumps({"title": "Linear Custom", "url": "https://linear.app/team"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                created = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(created["ok"])
            self.assertEqual(created["app"]["id"], "webapp-linear-custom")

            # POST /apps/webapp with invalid URL -> 400
            bad_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/apps/webapp",
                data=json.dumps({"title": "XSS", "url": "javascript:alert(1)"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(bad_req, timeout=5)
            self.assertEqual(ctx.exception.code, 400)

            # DELETE /apps/webapp with JSON body
            del_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/apps/webapp",
                data=json.dumps({"id": "webapp-linear-custom"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="DELETE",
            )
            with urllib.request.urlopen(del_req, timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                deleted = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(deleted["ok"])
            self.assertFalse(any(a["id"] == "webapp-linear-custom" for a in deleted["apps"]))

            # Create and delete via ?id=... query parameter
            req2 = urllib.request.Request(
                f"http://127.0.0.1:{port}/apps/webapp",
                data=json.dumps({"title": "Query App", "url": "https://example.org"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req2, timeout=5) as resp:
                self.assertEqual(resp.status, 200)
            del_q = urllib.request.Request(
                f"http://127.0.0.1:{port}/apps/webapp?id=webapp-query-app",
                method="DELETE",
            )
            with urllib.request.urlopen(del_q, timeout=5) as resp:
                self.assertEqual(resp.status, 200)
                deleted_q = json.loads(resp.read().decode("utf-8"))
            self.assertFalse(any(a["id"] == "webapp-query-app" for a in deleted_q["apps"]))

            # POST /launch for Web App while Chromium is running -> uses --app=<url> & tuned flags
            fake_proc = mock.MagicMock()
            fake_proc.pid = 4242
            fake_proc.poll.return_value = None
            with mock.patch.object(guest_launcher, "is_running", return_value=(True, 1001)), \
                 mock.patch.object(guest_launcher, "_is_pid_alive_non_zombie", return_value=True), \
                 mock.patch.object(guest_launcher, "_is_binary_available", return_value=True), \
                 mock.patch("subprocess.Popen", return_value=fake_proc) as popen_mock:
                launch_req = urllib.request.Request(
                    f"http://127.0.0.1:{port}/launch",
                    data=json.dumps({"app": "webapp-notion"}).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(launch_req, timeout=5) as resp:
                    self.assertEqual(resp.status, 200)
                    launched = json.loads(resp.read().decode("utf-8"))
            self.assertTrue(launched["ok"])
            self.assertEqual(launched["pid"], 4242)
            self.assertTrue(launched.get("cdp"))
            spawn_cmd = popen_mock.call_args[0][0]
            cmd_text = " ".join(spawn_cmd)
            self.assertIn("--remote-debugging-pipe", cmd_text)
            self.assertIn("--app=https://www.notion.so", cmd_text)
            self.assertIn("--num-raster-threads=4", cmd_text)
            self.assertIn(f"--disk-cache-dir={self.cache_dir}", cmd_text)
            self.assertEqual(popen_mock.call_args[1]["env"]["WAYLAND_DISPLAY"], "wayland-0")
        finally:
            server.shutdown()
            server.server_close()

    def test_webapp_reuses_live_cdp_chromium_and_surfaces_transient_app(self) -> None:
        fake_cdp = mock.MagicMock()
        fake_cdp._closed = False
        fake_cdp.call.return_value = {"result": {"targetId": "T-WEBAPP-1"}}
        fake_cdp.get_targets.return_value = [{"targetId": "T-WEBAPP-1", "url": "https://httpbin.org/forms/post"}]
        fake_proc = mock.MagicMock(pid=7001)
        fake_proc.poll.return_value = None

        with mock.patch.object(guest_launcher, "CDP_CLIENT", fake_cdp), \
             mock.patch.object(guest_launcher, "_is_pid_alive_non_zombie", return_value=True), \
             mock.patch.object(guest_launcher, "_is_binary_available", return_value=True), \
             mock.patch("subprocess.run", return_value=mock.MagicMock(returncode=1, stdout="")), \
             mock.patch("subprocess.Popen") as popen_mock:
            guest_launcher.PROCESSES["chromium"] = fake_proc
            res = guest_launcher.launch_app("https://httpbin.org/forms/post")
            self.assertTrue(res["ok"])
            self.assertEqual(res["targetId"], "T-WEBAPP-1")
            self.assertTrue(res["cdp"])
            # Never spawns a second competing Chromium against PROFILE_DIR
            popen_mock.assert_not_called()
            fake_cdp.call.assert_any_call(
                "Target.createTarget",
                {"url": "https://httpbin.org/forms/post", "newWindow": True},
            )
            st = guest_launcher.status_payload()
            transient = [a for a in st["apps"] if a.get("id") == res["app"]]
            self.assertEqual(len(transient), 1)
            self.assertTrue(transient[0]["running"])
            self.assertTrue(transient[0]["transient"])

    def test_parse_proc_stat_filters_zombies(self) -> None:
        self.assertEqual(guest_launcher._parse_proc_stat_state("206 (chromium) Z 1 206"), "Z")
        self.assertEqual(guest_launcher._parse_proc_stat_state("207 (chrome (main)) S 1 207"), "S")
        self.assertEqual(guest_launcher._parse_proc_stat_state("208 (foot) R 1 208"), "R")

    def test_atspi_app_matches_wayland_appid_to_atspi_name(self) -> None:
        self.assertTrue(guest_launcher._atspi_app_matches("org.gnome.TextEditor", "gnome-text-editor"))
        self.assertTrue(guest_launcher._atspi_app_matches("gnome-text-editor", "gnome-text-editor"))
        self.assertTrue(guest_launcher._atspi_app_matches("nautilus", "org.gnome.Nautilus"))
        self.assertFalse(guest_launcher._atspi_app_matches("nautilus", "gnome-text-editor"))

    def test_is_running_skips_cli_and_uses_exact_comm_match(self) -> None:
        with mock.patch("subprocess.run") as run_mock:
            running, pid = guest_launcher.is_running("ripgrep")
        self.assertEqual((running, pid), (False, None))
        run_mock.assert_not_called()

        fake_pgrep = mock.MagicMock(returncode=0, stdout="1234\n")
        with mock.patch.object(guest_launcher, "_is_pid_alive_non_zombie", return_value=True), \
             mock.patch("subprocess.run", return_value=fake_pgrep) as run_mock:
            running, pid = guest_launcher.is_running(
                "custom-editor",
                meta={"id": "custom-editor", "kind": "desktop", "bin": "/usr/bin/super-long-binary-name"},
            )
        self.assertEqual((running, pid), (True, 1234))
        run_mock.assert_called_once_with(
            ["pgrep", "-u", "guiuser", "-x", "super-long-bina"],
            capture_output=True,
            text=True,
        )

    def test_chromium_clears_crash_restore_preferences_and_flags(self) -> None:
        default_dir = os.path.join(self.profile_dir, "Default")
        os.makedirs(default_dir, exist_ok=True)
        prefs_path = os.path.join(default_dir, "Preferences")
        with open(prefs_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "download": {"default_directory": "/workspace/downloads"},
                    "profile": {"exit_type": "Crashed", "exited_cleanly": False, "name": "Person 1"},
                },
                f,
            )

        cmd = guest_launcher.build_app_cmd("chromium")
        self.assertIn("--no-default-browser-check", cmd)
        self.assertIn("--hide-crash-restore-bubble", cmd)
        self.assertIn("--disable-session-crashed-bubble", cmd)

        with open(prefs_path, "r", encoding="utf-8") as f:
            prefs = json.load(f)
        self.assertEqual(prefs["profile"]["exit_type"], "Normal")
        self.assertIs(prefs["profile"]["exited_cleanly"], True)
        self.assertEqual(prefs["profile"]["name"], "Person 1")
        self.assertEqual(prefs["download"]["default_directory"], "/workspace/downloads")
        self.assertIs(prefs["browser"]["custom_chrome_frame"], False)
        self.assertIs(prefs["vertical_tabs"]["enabled"], True)
        self.assertIn("--enable-features=VerticalTabs,VerticalTabsLaunch", cmd)

    def test_relaunch_with_args_forwards_to_running_chromium_and_gtk_apps(self) -> None:
        running_chromium = mock.MagicMock()
        running_chromium.pid = 7001
        running_chromium.poll.return_value = None
        guest_launcher.PROCESSES["chromium"] = running_chromium

        fake_cdp = mock.MagicMock()
        fake_cdp._closed = False
        fake_cdp.call.return_value = {"result": {"targetId": "tab-99"}}
        with mock.patch.object(guest_launcher, "CDP_CLIENT", fake_cdp), \
             mock.patch.object(guest_launcher, "is_entry_installed", return_value=True):
            res = guest_launcher.launch_app("chromium", ["/workspace/out/report.html"])
        self.assertTrue(res["ok"])
        self.assertTrue(res["alreadyRunning"])
        self.assertEqual(res["openedUrl"], "file:///workspace/out/report.html")
        fake_cdp.call.assert_any_call("Target.createTarget", {"url": "file:///workspace/out/report.html"})

        running_nautilus = mock.MagicMock()
        running_nautilus.pid = 7002
        running_nautilus.poll.return_value = None
        guest_launcher.PROCESSES["nautilus"] = running_nautilus

        helper_proc = mock.MagicMock()
        helper_proc.pid = 7003
        helper_proc.poll.return_value = None
        with mock.patch.object(guest_launcher, "is_entry_installed", return_value=True), \
             mock.patch("subprocess.Popen", return_value=helper_proc) as popen_mock:
            nres = guest_launcher.launch_app("nautilus", ["/workspace/out/tcga-lihc-wgcna"])
        self.assertTrue(nres["ok"])
        self.assertTrue(nres["alreadyRunning"])
        self.assertEqual(nres["forwardedArgs"], ["/workspace/out/tcga-lihc-wgcna"])
        self.assertEqual(popen_mock.call_args[0][0], ["nautilus", "/workspace/out/tcga-lihc-wgcna"])

    def test_status_payload_includes_resource_profile(self) -> None:
        fake_disk = mock.MagicMock(total=64 * (1024 ** 3), free=42 * (1024 ** 3))
        fake_meminfo = "MemTotal:        4194304 kB\nMemAvailable:    2097152 kB\n"
        with mock.patch("shutil.disk_usage", return_value=fake_disk), \
             mock.patch("os.cpu_count", return_value=4), \
             mock.patch("os.path.isfile", side_effect=lambda p: p == "/proc/meminfo"), \
             mock.patch("builtins.open", mock.mock_open(read_data=fake_meminfo)):
            res = guest_launcher.read_resource_profile()
        self.assertEqual(res["cpuCores"], 4)
        self.assertEqual(res["memoryTotalMb"], 4096)
        self.assertEqual(res["memoryAvailableMb"], 2048)
        self.assertEqual(res["diskTotalGb"], 64.0)
        self.assertEqual(res["diskFreeGb"], 42.0)

        with mock.patch.object(guest_launcher, "read_resource_profile", return_value=res):
            st = guest_launcher.status_payload()
        self.assertEqual(st["resources"], res)

    def test_apply_theme_and_environment_inspector_and_pkg_validation(self) -> None:
        real_isdir = os.path.isdir
        with mock.patch("os.path.isdir", side_effect=lambda p: False if p == "/home/guiuser" else real_isdir(p)), \
             mock.patch("os.path.expanduser", return_value=self.tmp.name), \
             mock.patch("shutil.which", return_value=None):
            res_light = guest_launcher.apply_theme("light")
            self.assertTrue(res_light["ok"])
            self.assertEqual(res_light["theme"], "light")
            gtk4 = os.path.join(self.tmp.name, ".config", "gtk-4.0", "settings.ini")
            with open(gtk4, "r", encoding="utf-8") as f:
                self.assertIn("gtk-application-prefer-dark-theme=0", f.read())

            res_dark = guest_launcher.apply_theme("dark")
            self.assertEqual(res_dark["theme"], "dark")
            with open(gtk4, "r", encoding="utf-8") as f:
                self.assertIn("gtk-application-prefer-dark-theme=1", f.read())

        env = guest_launcher.inspect_environment()
        self.assertTrue(env["ok"])
        self.assertIn("python", env)
        self.assertIsInstance(env["python"]["packages"], list)
        self.assertIsInstance(env["cliTools"], list)

        # Reject shell metacharacters in Python package installer
        bad = guest_launcher.manage_python_packages("install", ["numpy; rm -rf /"])
        self.assertFalse(bad["ok"])
        self.assertIn("Invalid Python package specifier", bad["error"])

    def test_draw_guess_builtin_webapp_route_and_catalog(self) -> None:
        server = guest_launcher.ThreadingHTTPServer(("127.0.0.1", 0), guest_launcher.Handler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/apps/draw-guess", timeout=3) as resp:
                self.assertEqual(resp.status, 200)
                body = resp.read().decode("utf-8")
                self.assertIn("你画我猜", body)
                self.assertIn('aria-label="画板画布"', body)
                self.assertIn('id="copyPromptBtn"', body)
                self.assertIn('id="agentGateOverlay"', body)
                self.assertNotIn('aria-label="输入猜测"', body)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/apps/draw-guess/icon.svg", timeout=3) as resp:
                self.assertEqual(resp.status, 200)
                svg = resp.read().decode("utf-8")
                self.assertIn("<svg", svg)
        finally:
            server.shutdown()
            server.server_close()

    def test_store_v2_data_driven_launch_and_cdp_loopback_merge(self) -> None:
        merged = guest_launcher.merge_launch_args(
            [
                "--ozone-platform=wayland",
                "--enable-features=UseOzonePlatform",
                "--enable-features=WaylandWindowDecorations,UseOzonePlatform",
                "--remote-debugging-address=0.0.0.0",
            ],
            cdp_port=9230,
            app_id="vscode",
        )
        feature_flags = [a for a in merged if a.startswith("--enable-features=")]
        self.assertEqual(feature_flags, ["--enable-features=UseOzonePlatform,WaylandWindowDecorations"])
        self.assertIn("--remote-debugging-port=9230", merged)
        self.assertIn("--remote-debugging-address=127.0.0.1", merged)
        self.assertNotIn("--remote-debugging-address=0.0.0.0", merged)

        siyuan_cmd = guest_launcher.build_app_cmd("siyuan")
        self.assertEqual(siyuan_cmd[0], "/opt/SiYuan/siyuan")
        self.assertIn("--remote-debugging-port=9233", siyuan_cmd)

        lossless_cmd = guest_launcher.build_app_cmd("losslesscut")
        self.assertEqual(lossless_cmd[0], "/opt/hi0-apps/opt/losslesscut/losslesscut")
        self.assertIn("--remote-debugging-port=9234", lossless_cmd)

        writer_cmd = guest_launcher.build_app_cmd("libreoffice-writer", args=["/workspace/paper.docx"])
        self.assertEqual(
            writer_cmd,
            ["/usr/bin/libreoffice", "--writer", "--nologo", "--norestore", "/workspace/paper.docx"],
        )

        vscode_cmd = guest_launcher.build_app_cmd("vscode")
        self.assertEqual(vscode_cmd[0], "/usr/share/code/code")
        self.assertIn("--remote-debugging-port=9230", vscode_cmd)
        self.assertIn("--remote-debugging-address=127.0.0.1", vscode_cmd)

    def test_pure_wayland_incompatibility_diagnostics_and_early_crash(self) -> None:
        # 1. Known X11-only packages/debs should emit clear warnings; Wayland apps return None
        krita_warn = guest_launcher.check_known_x11_warning("krita")
        self.assertIsNotNone(krita_warn)
        self.assertEqual(krita_warn["code"], "WAYLAND_INCOMPATIBLE")
        self.assertIn("GIMP", krita_warn["suggestion"])

        oo_warn = guest_launcher.check_known_x11_warning("onlyoffice-desktopeditors_10.0.0_arm64.deb")
        self.assertIsNotNone(oo_warn)
        self.assertEqual(oo_warn["code"], "WAYLAND_INCOMPATIBLE")

        self.assertIsNone(guest_launcher.check_known_x11_warning("vscode"))
        self.assertIsNone(guest_launcher.check_known_x11_warning("gimp"))
        self.assertIsNone(guest_launcher.check_known_x11_warning("blender"))

        # 2. Log signature detection for unknown X11-only apps
        for sample in (
            "GHOST: failed to initialize display for back-end(s): ['X11']",
            "qt.qpa.xcb: could not connect to display\nQXcbConnection: Could not connect to display",
            "Exception in thread main java.awt.HeadlessException: No X11 DISPLAY variable was set",
            "Gtk-WARNING **: 10:00:00.000: cannot open display:",
        ):
            diag = guest_launcher.diagnose_wayland_incompatibility("custom-x11-app", sample, exit_code=1)
            self.assertIsNotNone(diag, f"Expected match for: {sample}")
            self.assertEqual(diag["code"], "WAYLAND_INCOMPATIBLE")
            self.assertIn("纯 Wayland", diag["reason"])

        # Clean stderr should not trigger false positive
        self.assertIsNone(
            guest_launcher.diagnose_wayland_incompatibility("custom-ok", "Listening on 127.0.0.1:8000", exit_code=1)
        )

        # 3. End-to-end early-crash probe on a real subprocess simulating an X11-only binary
        log_path = os.path.join(self.log_dir, "hi0-fake-x11.log")
        with open(log_path, "wb") as lf:
            proc = guest_launcher.subprocess.Popen(
                [
                    sys.executable,
                    "-c",
                    "import sys; sys.stderr.write('QXcbConnection: Could not connect to display\\n'); sys.exit(1)",
                ],
                stdout=lf,
                stderr=guest_launcher.subprocess.STDOUT,
            )
        err = guest_launcher._probe_or_watch_launch(
            "fake-x11",
            proc,
            log_path,
            0,
            title="Fake X11 App",
            quick_probe_sec=1.5,
        )
        self.assertIsNotNone(err)
        self.assertFalse(err["ok"])
        self.assertEqual(err["code"], "WAYLAND_INCOMPATIBLE")
        self.assertIn("Fake X11 App", err["error"])
        issues = guest_launcher.get_recent_launch_issues("fake-x11")
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0]["code"], "WAYLAND_INCOMPATIBLE")

    def test_legacy_webapp_landing_urls_auto_migrated_and_vault_events_ram_only(self) -> None:
        manifest_path = guest_launcher.apps_manifest_path()
        os.makedirs(os.path.dirname(manifest_path), exist_ok=True)
        with open(manifest_path, "w", encoding="utf-8") as f:
            json.dump(
                {
                    "webApps": [
                        {
                            "id": "webapp-github",
                            "title": "GitHub",
                            "url": "https://github.com",
                        },
                        {
                            "id": "webapp-custom",
                            "title": "Custom",
                            "url": "https://example.org/app",
                        },
                    ]
                },
                f,
            )
        _, by_id = guest_launcher._resolve_all_apps()
        self.assertEqual(by_id["webapp-github"]["url"], "https://github.com/login")
        self.assertEqual(by_id["webapp-custom"]["url"], "https://example.org/app")

        # Vault events queue pops once and leaves nothing behind
        guest_launcher.pop_vault_events()
        guest_launcher._enqueue_vault_event(
            {
                "kind": "login_form_detected",
                "domain": "github.com",
                "url": "https://github.com/login",
            }
        )
        ev1 = guest_launcher.pop_vault_events()
        self.assertEqual(len(ev1), 1)
        self.assertEqual(ev1[0]["domain"], "github.com")
        self.assertEqual(guest_launcher.pop_vault_events(), [])

    def test_wsl2_dxg_gpu_acceleration_and_software_fallback(self) -> None:
        gpu_path = os.path.join(self.runtime_dir, "gpu.json")
        with mock.patch.object(guest_launcher, "GPU_STATUS_PATH", gpu_path), \
             mock.patch.object(guest_launcher, "CHROMIUM_GPU_FALLBACK", False), \
             mock.patch.object(guest_launcher, "CHROMIUM_GPU_FALLBACK_REASON", None):
            # 1. No gpu.json (macOS / non-WSL2) -> software rendering
            sw = guest_launcher.read_gpu_status()
            self.assertFalse(sw["active"])
            self.assertEqual(sw["backend"], "software")
            self.assertFalse(sw["chromiumGpu"])
            sw_cmd = guest_launcher._chromium_base_cmd(with_cdp_pipe=True)
            self.assertIn("--disable-gpu", sw_cmd)
            self.assertIn("--disable-gpu-compositing", sw_cmd)

            # 2. WSL2 /dev/dxg available -> upgrades Mesa & Blender env to d3d12 + enables Chromium ANGLE GL
            with open(gpu_path, "w", encoding="utf-8") as f:
                json.dump(
                    {
                        "mode": "auto",
                        "available": True,
                        "active": True,
                        "backend": "d3d12",
                        "device": "/dev/dxg",
                        "wslLibDir": "/usr/lib/wsl/lib",
                        "cudaAvailable": True,
                        "adapter": "NVIDIA GeForce RTX 4090",
                    },
                    f,
                )
            with mock.patch.dict(os.environ, {"HI0_GPU": "auto", "HI0_CHROMIUM_GPU": "1"}, clear=False):
                hw = guest_launcher.read_gpu_status()
                self.assertTrue(hw["active"])
                self.assertEqual(hw["backend"], "d3d12")
                self.assertTrue(hw["cudaAvailable"])
                self.assertTrue(hw["chromiumGpu"])
                self.assertEqual(hw["adapter"], "NVIDIA GeForce RTX 4090")

                blender_env = {"LIBGL_ALWAYS_SOFTWARE": "1", "GALLIUM_DRIVER": "llvmpipe", "PATH": "/usr/bin"}
                upgraded = guest_launcher._apply_gpu_env(blender_env, hw)
                self.assertNotIn("LIBGL_ALWAYS_SOFTWARE", upgraded)
                self.assertEqual(upgraded["GALLIUM_DRIVER"], "d3d12")
                self.assertIn("/usr/lib/wsl/lib", upgraded["LD_LIBRARY_PATH"])
                self.assertIn("/usr/lib/wsl/lib", upgraded["PATH"])

                hw_cmd = guest_launcher._chromium_base_cmd(with_cdp_pipe=True)
                self.assertNotIn("--disable-gpu", hw_cmd)
                self.assertIn("--use-gl=angle", hw_cmd)
                self.assertIn("--use-angle=gl", hw_cmd)
                self.assertIn("--ignore-gpu-blocklist", hw_cmd)

                st = guest_launcher.status_payload()
                self.assertEqual(st["gpu"]["backend"], "d3d12")
                self.assertTrue(st["gpu"]["active"])

            # 3. Runtime override HI0_GPU=software disables GPU cleanly
            with mock.patch.dict(os.environ, {"HI0_GPU": "software"}, clear=False):
                forced_sw = guest_launcher.read_gpu_status()
                self.assertFalse(forced_sw["active"])
                self.assertEqual(forced_sw["backend"], "software")
                self.assertFalse(forced_sw["chromiumGpu"])

    def test_catalog_install_preserves_install_kind_and_launch_args_separation(self) -> None:
        _, by_id = guest_launcher._resolve_all_apps()
        self.assertEqual(by_id["vscode"]["kind"], "catalog")
        self.assertEqual(by_id["vscode"]["installKind"], "deb-url")
        self.assertEqual(by_id["obsidian"]["installKind"], "tarball")
        self.assertEqual(by_id["zotero"]["installKind"], "tarball")
        self.assertEqual(by_id["libreoffice-calc"]["installKind"], "apt")

        # Default launch includes /workspace fallback; explicit file/workspace launch must NOT duplicate /workspace
        default_cmd = guest_launcher.build_app_cmd("vscode")
        self.assertIn("/workspace", default_cmd)
        self.assertIn("--ozone-platform=wayland", default_cmd)
        self.assertIn("--remote-debugging-port=9230", default_cmd)

        explicit_cmd = guest_launcher.build_app_cmd("vscode", ["/home/guiuser/project.code-workspace"])
        self.assertNotIn("/workspace", explicit_cmd)
        self.assertIn("/home/guiuser/project.code-workspace", explicit_cmd)
        self.assertIn("--ozone-platform=wayland", explicit_cmd)
        self.assertIn("--remote-debugging-port=9230", explicit_cmd)

        # install_app("vscode") must take the deb-url download path rather than `apt-get install code`
        downloaded: list[tuple[str, str, str | None]] = []

        def fake_download(url: str, dst: str, sha: str | None = None) -> str:
            downloaded.append((url, dst, sha))
            with open(dst, "wb") as fh:
                fh.write(b"fake-deb")
            return sha or "0" * 64

        fake_proc = mock.Mock(returncode=0, stdout="", stderr="")
        with (
            mock.patch.object(guest_launcher, "is_entry_installed", return_value=False),
            mock.patch.object(guest_launcher, "_download_artifact", side_effect=fake_download),
            mock.patch.object(guest_launcher.subprocess, "run", return_value=fake_proc) as run_mock,
        ):
            res = guest_launcher.install_app("vscode")
        self.assertTrue(res.get("ok"), res)
        self.assertEqual(len(downloaded), 1)
        self.assertTrue(downloaded[0][0].endswith(".deb"))
        self.assertEqual(run_mock.call_args[0][0][0:2], ["sudo", "/usr/local/sbin/hi0-install-app"])
        self.assertTrue(run_mock.call_args[0][0][2].endswith(".deb"))

    def test_atspi_observe_skips_collapsed_menus_and_uses_bfs_while_query_finds_menu_items(self) -> None:
        class FakeState:
            def __init__(self, nick: str) -> None:
                self.value_nick = nick

        class FakeStateSet:
            def __init__(self, nicks: list[str]) -> None:
                self._states = [FakeState(n) for n in nicks]

            def get_states(self):
                return self._states

        class FakeExt:
            def __init__(self, x: int, y: int, w: int, h: int) -> None:
                self.x, self.y, self.width, self.height = x, y, w, h

        class FakeAcc:
            def __init__(
                self,
                role: str,
                name: str,
                *,
                states: list[str] | None = None,
                bounds: tuple[int, int, int, int] | None = None,
                actions: list[str] | None = None,
                children: list["FakeAcc"] | None = None,
                pid: int = 1234,
            ) -> None:
                self._role = role
                self._name = name
                self._states = states or []
                self._bounds = bounds
                self._actions = actions or []
                self._children = children or []
                self._pid = pid

            def get_role_name(self) -> str:
                return self._role

            def get_name(self) -> str:
                return self._name

            def get_description(self) -> str:
                return ""

            def get_child_count(self) -> int:
                return len(self._children)

            def get_child_at_index(self, idx: int):
                return self._children[idx]

            def get_state_set(self):
                return FakeStateSet(self._states)

            def get_component_iface(self):
                return self._bounds

            def get_action_iface(self):
                return self._actions if self._actions else None

            def get_text_iface(self):
                return None

            def get_process_id(self) -> int:
                return self._pid

        closed_items = [
            FakeAcc("menu item", f"Hidden Submenu Item {i}", states=["enabled"], actions=["click"])
            for i in range(40)
        ]
        closed_items.append(
            FakeAcc("menu item", "Insert Sheet...", states=["enabled"], actions=["click"])
        )
        file_menu = FakeAcc(
            "menu",
            "File",
            states=["showing", "visible", "enabled"],
            bounds=(10, 10, 40, 24),
            actions=["click"],
            children=closed_items,
        )
        insert_menu = FakeAcc(
            "menu",
            "Insert",
            states=["showing", "visible", "enabled"],
            bounds=(60, 10, 50, 24),
            actions=["click"],
        )
        ok_btn = FakeAcc(
            "push button",
            "OK",
            states=["showing", "visible", "enabled"],
            bounds=(400, 300, 80, 32),
            actions=["click"],
        )
        menubar = FakeAcc("menu bar", "", states=["showing", "visible"], children=[file_menu, insert_menu])
        body = FakeAcc("panel", "", states=["showing", "visible"], children=[ok_btn])
        win = FakeAcc(
            "frame",
            "Sheet1.xlsx - LibreOffice Calc",
            states=["showing", "visible", "active"],
            bounds=(0, 0, 1024, 680),
            children=[menubar, body],
        )
        app = FakeAcc("application", "soffice", children=[win], pid=4321)
        desktop = FakeAcc("desktop frame", "main", children=[app])

        class FakeAtspi:
            class CoordType:
                WINDOW = 1
                SCREEN = 0

            class Component:
                @staticmethod
                def get_extents(comp, _ct):
                    return FakeExt(*comp)

            class Action:
                @staticmethod
                def get_n_actions(ai):
                    return len(ai)

                @staticmethod
                def get_action_name(ai, idx):
                    return ai[idx]

            @staticmethod
            def get_desktop(_idx):
                return desktop

        bridge = guest_launcher.AtspiBridge()
        bridge._atspi = FakeAtspi

        unfiltered = bridge.observe(app_filter="libreoffice-calc", max_nodes=12)
        names = [n["name"] for n in unfiltered["nodes"]]
        self.assertIn("File", names)
        self.assertIn("Insert", names)
        self.assertIn("OK", names)
        self.assertFalse(any("Hidden Submenu Item" in nm for nm in names), names)

        queried = bridge.observe(app_filter="libreoffice-calc", query="Insert Sheet", max_nodes=10)
        qnames = [n["name"] for n in queried["nodes"]]
        self.assertIn("Insert Sheet...", qnames)

    def test_atspi_observe_and_act_support_value_interface_and_child_editable_text(self) -> None:
        class FakeState:
            def __init__(self, nick: str) -> None:
                self.value_nick = nick

        class FakeStateSet:
            def __init__(self, nicks: list[str]) -> None:
                self._states = [FakeState(n) for n in nicks]

            def get_states(self):
                return self._states

        class FakeExt:
            def __init__(self, x: int, y: int, w: int, h: int) -> None:
                self.x, self.y, self.width, self.height = x, y, w, h

        class FakeValueHolder:
            def __init__(self, cur: float, lo: float = -127.0, hi: float = 127.0) -> None:
                self.cur = cur
                self.lo = lo
                self.hi = hi

        class FakeEditableHolder:
            def __init__(self, text: str = "") -> None:
                self.text = text

        class FakeAcc:
            def __init__(
                self,
                role: str,
                name: str,
                *,
                states: list[str] | None = None,
                bounds: tuple[int, int, int, int] | None = None,
                value_holder: FakeValueHolder | None = None,
                editable_holder: FakeEditableHolder | None = None,
                children: list["FakeAcc"] | None = None,
                pid: int = 5678,
            ) -> None:
                self._role = role
                self._name = name
                self._states = states or []
                self._bounds = bounds
                self._value_holder = value_holder
                self._editable_holder = editable_holder
                self._children = children or []
                self._pid = pid

            def get_role_name(self) -> str:
                return self._role

            def get_name(self) -> str:
                return self._name

            def get_description(self) -> str:
                return ""

            def get_child_count(self) -> int:
                return len(self._children)

            def get_child_at_index(self, idx: int):
                return self._children[idx]

            def get_state_set(self):
                return FakeStateSet(self._states)

            def get_component_iface(self):
                return self._bounds

            def get_action_iface(self):
                return None

            def get_text_iface(self):
                return None

            def get_editable_text_iface(self):
                return self._editable_holder

            def get_value_iface(self):
                return self._value_holder

            def get_process_id(self) -> int:
                return self._pid

        brightness_val = FakeValueHolder(0.0, -127.0, 127.0)
        brightness_edit = FakeEditableHolder("0")
        brightness_slider = FakeAcc(
            "spin button",
            "Brightness",
            states=["showing", "visible", "enabled", "focusable"],
            bounds=(100, 120, 220, 28),
            value_holder=brightness_val,
            editable_holder=brightness_edit,
        )
        inner_edit = FakeEditableHolder("0")
        inner_text_child = FakeAcc(
            "text",
            "",
            states=["showing", "visible", "editable"],
            bounds=(100, 160, 180, 26),
            editable_holder=inner_edit,
        )
        composite_spin = FakeAcc(
            "spin button",
            "Contrast",
            states=["showing", "visible", "enabled", "focusable"],
            bounds=(100, 160, 220, 28),
            children=[inner_text_child],
        )
        win = FakeAcc(
            "dialog",
            "Brightness-Contrast",
            states=["showing", "visible", "active"],
            bounds=(0, 0, 420, 300),
            children=[brightness_slider, composite_spin],
        )
        app = FakeAcc("application", "gimp-3.0", children=[win], pid=5678)
        desktop = FakeAcc("desktop frame", "main", children=[app])

        class FakeAtspi:
            class CoordType:
                WINDOW = 1
                SCREEN = 0

            class Component:
                @staticmethod
                def get_extents(comp, _ct):
                    return FakeExt(*comp)

            class Value:
                @staticmethod
                def get_current_value(vi):
                    return vi.cur

                @staticmethod
                def get_minimum_value(vi):
                    return vi.lo

                @staticmethod
                def get_maximum_value(vi):
                    return vi.hi

                @staticmethod
                def set_current_value(vi, val):
                    vi.cur = float(val)
                    return True

            class EditableText:
                @staticmethod
                def set_text_contents(et, val):
                    et.text = str(val)
                    return True

            @staticmethod
            def get_desktop(_idx):
                return desktop

        bridge = guest_launcher.AtspiBridge()
        bridge._atspi = FakeAtspi

        obs = bridge.observe(app_filter="gimp", max_nodes=20)
        by_name = {n["name"]: n for n in obs["nodes"]}
        self.assertEqual(by_name["Brightness"]["value"], 0.0)
        self.assertEqual(by_name["Brightness"]["minValue"], -127.0)
        self.assertEqual(by_name["Brightness"]["maxValue"], 127.0)

        # Setting numeric value on Value-only GimpSpinScale succeeds via atspi_value
        res_val = bridge.act(by_name["Brightness"]["path"], "set_text", "-30")
        self.assertTrue(res_val.get("ok"), res_val)
        self.assertEqual(res_val.get("method"), "atspi_value")
        self.assertEqual(brightness_val.cur, -30.0)

        # Setting text on composite spinbutton delegates to direct EditableText child
        res_child = bridge.act(by_name["Contrast"]["path"], "set_text", "15")
        self.assertTrue(res_child.get("ok"), res_child)
        self.assertEqual(res_child.get("method"), "atspi_editable_text")
        self.assertEqual(inner_edit.text, "15")


if __name__ == "__main__":
    unittest.main()
