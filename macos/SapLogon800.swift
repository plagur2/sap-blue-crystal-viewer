import Cocoa
import WebKit

class SapLogonDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProc: Process?
    var stderrPipe: Pipe?
    var serverPort: String = "8000"

    func applicationDidFinishLaunching(_ notification: Notification) {
        serverPort = ProcessInfo.processInfo.environment["SAP_PORT"] ?? "8000"
        let bundleDir = Bundle.main.bundlePath
        let viewerDir = ProcessInfo.processInfo.environment["SAP_VIEWER_DIR"]
            ?? URL(fileURLWithPath: bundleDir).deletingLastPathComponent().deletingLastPathComponent().path
        let siblingRepo = URL(fileURLWithPath: viewerDir).deletingLastPathComponent().appendingPathComponent("abap-ado-transport-sync").path
        let defaultRepo = FileManager.default.fileExists(atPath: siblingRepo) ? siblingRepo : viewerDir
        let repoDir = ProcessInfo.processInfo.environment["SAP_REPO_DIR"] ?? defaultRepo

        let rect = NSRect(x: 100, y: 100, width: 1380, height: 860)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "SAP Logon 800 — Local Native Workbench"
        window.center()

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        showSplash("Starting SAP Logon 800 Local Native Engine on 127.0.0.1:\(serverPort)...")

        let started = startLocalEngine(viewerDir: viewerDir, repoDir: repoDir, port: serverPort)
        if !started {
            showSplash("Could not locate native-engine in:\n\(viewerDir)\n\nSet SAP_VIEWER_DIR or run from dist/ inside sap-blue-crystal-viewer.")
            return
        }
        pollHealthAndLoad(attemptsLeft: 40)
    }

    func showSplash(_ message: String) {
        let escaped = message.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
        let html = """
        <!doctype html><html><body style="font-family:-apple-system,sans-serif;background:#f5f6f7;color:#1d2d3e;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
        <div style="background:#fff;border:1px solid #d9dfe5;border-top:4px solid #0070f2;border-radius:6px;padding:24px 30px;max-width:620px;box-shadow:0 6px 20px rgba(0,0,0,.08)">
          <h2 style="margin:0 0 10px 0;color:#0070f2">SAP Logon 800</h2>
          <pre style="white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:12px;margin:0">\(escaped)</pre>
        </div></body></html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    func findPython3() -> String? {
        for cand in ["/usr/local/bin/python3", "/opt/homebrew/bin/python3", "/usr/bin/python3"] {
            if FileManager.default.isExecutableFile(atPath: cand) { return cand }
        }
        return nil
    }

    func startLocalEngine(viewerDir: String, repoDir: String, port: String) -> Bool {
        let rustBin = "\(viewerDir)/native-engine/target/release/sap-local-engine"
        let pyScript = "\(viewerDir)/native-engine/sap_local_server.py"
        let proc = Process()
        let pipe = Pipe()
        proc.standardError = pipe
        stderrPipe = pipe

        let dbDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".sap-logon-800")
        try? FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        let dbFile = dbDir.appendingPathComponent("sap_local.db").path
        proc.currentDirectoryURL = URL(fileURLWithPath: viewerDir)

        if FileManager.default.isExecutableFile(atPath: rustBin) {
            proc.executableURL = URL(fileURLWithPath: rustBin)
            proc.arguments = ["--repo", repoDir, "--port", port, "--db", dbFile]
        } else if FileManager.default.fileExists(atPath: pyScript), let py = findPython3() {
            proc.executableURL = URL(fileURLWithPath: py)
            proc.arguments = [pyScript, "--ui", viewerDir, "--repo", repoDir, "--port", port, "--db", dbFile]
        } else {
            return false
        }
        do {
            try proc.run()
            serverProc = proc
            return true
        } catch {
            showSplash("Failed to launch local engine: \(error.localizedDescription)")
            return false
        }
    }

    func pollHealthAndLoad(attemptsLeft: Int) {
        guard let healthUrl = URL(string: "http://127.0.0.1:\(serverPort)/api/health") else { return }
        let task = URLSession.shared.dataTask(with: healthUrl) { _, resp, _ in
            if let http = resp as? HTTPURLResponse, http.statusCode == 200 {
                DispatchQueue.main.async {
                    if let uiUrl = URL(string: "http://127.0.0.1:\(self.serverPort)/?tcode=LOGON") {
                        self.webView.load(URLRequest(url: uiUrl))
                    }
                }
                return
            }
            if attemptsLeft > 0 {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
                    self.pollHealthAndLoad(attemptsLeft: attemptsLeft - 1)
                }
            } else {
                var errTxt = "Timed out waiting for http://127.0.0.1:\(self.serverPort)/api/health."
                if let data = self.stderrPipe?.fileHandleForReading.availableData, !data.isEmpty,
                   let s = String(data: data, encoding: .utf8) {
                    errTxt += "\n\nServer stderr:\n" + s
                }
                DispatchQueue.main.async { self.showSplash(errTxt) }
            }
        }
        task.resume()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showSplash("Failed to load SAP Logon 800 UI:\n\(error.localizedDescription)")
    }

    func applicationWillTerminate(_ notification: Notification) {
        serverProc?.terminate()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = SapLogonDelegate()
app.delegate = delegate
app.run()
