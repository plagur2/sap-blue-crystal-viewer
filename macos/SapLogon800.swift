import Cocoa
import WebKit

class SapLogonDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProc: Process?
    var loadedUI = false
    var stderrLog = ""

    func applicationDidFinishLaunching(_ notification: Notification) {
        let port = ProcessInfo.processInfo.environment["SAP_PORT"] ?? "8000"
        let bundleDir = Bundle.main.bundlePath
        let viewerDir = ProcessInfo.processInfo.environment["SAP_VIEWER_DIR"]
            ?? URL(fileURLWithPath: bundleDir).deletingLastPathComponent().deletingLastPathComponent().path
        let siblingRepo = URL(fileURLWithPath: viewerDir).deletingLastPathComponent().appendingPathComponent("abap-ado-transport-sync").path
        let defaultRepo = FileManager.default.fileExists(atPath: siblingRepo) ? siblingRepo : viewerDir
        let repoDir = ProcessInfo.processInfo.environment["SAP_REPO_DIR"] ?? defaultRepo

        let rect = NSRect(x: 80, y: 80, width: 1400, height: 880)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "SAP GUI 8.00 — Local Native Workbench"
        window.center()

        let config = WKWebViewConfiguration()
        config.preferences.setValue(true, forKey: "developerExtrasEnabled")
        webView = WKWebView(frame: window.contentView!.bounds, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        window.contentView?.addSubview(webView)
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        showSplash("Starting SAP GUI 8.00 Local Native Engine...")

        if !startLocalEngine(viewerDir: viewerDir, repoDir: repoDir, port: port) {
            showSplash("Could not locate native-engine in:\n\(viewerDir)")
            return
        }

        // Safety timeout only if READY line never arrives
        DispatchQueue.main.asyncAfter(deadline: .now() + 8.0) { [weak self] in
            guard let self = self, !self.loadedUI else { return }
            self.showSplash("Local engine did not report READY in time.\n\nstderr:\n\(self.stderrLog.isEmpty ? "(none)" : self.stderrLog)")
        }
    }

    func showSplash(_ message: String) {
        let escaped = message.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
        let html = """
        <!doctype html><html><body style="font-family:-apple-system,sans-serif;background:#f5f6f7;color:#1d2d3e;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
        <div style="background:#fff;border:1px solid #d9dfe5;border-top:4px solid #0854a0;border-radius:4px;padding:24px 30px;max-width:640px;box-shadow:0 4px 16px rgba(0,0,0,.08)">
          <h2 style="margin:0 0 10px 0;color:#0854a0">SAP GUI 8.00</h2>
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
        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe

        let dbDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".sap-logon-800")
        try? FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        let dbFile = dbDir.appendingPathComponent("sap_local.db").path
        proc.currentDirectoryURL = URL(fileURLWithPath: viewerDir)

        if FileManager.default.isExecutableFile(atPath: rustBin) {
            proc.executableURL = URL(fileURLWithPath: rustBin)
            proc.arguments = ["--repo", repoDir, "--port", port, "--db", dbFile]
        } else if FileManager.default.fileExists(atPath: pyScript), let py = findPython3() {
            proc.executableURL = URL(fileURLWithPath: py)
            proc.arguments = ["-u", pyScript, "--ui", viewerDir, "--repo", repoDir, "--port", port, "--db", dbFile]
        } else {
            return false
        }

        // Non-blocking async stdout reader: loads WKWebView the millisecond server prints READY <url>
        outPipe.fileHandleForReading.readabilityHandler = { [weak self] fh in
            let data = fh.availableData
            if data.isEmpty { fh.readabilityHandler = nil; return }
            guard let text = String(data: data, encoding: .utf8) else { return }
            for line in text.split(separator: "\n") {
                if line.hasPrefix("READY ") {
                    let urlStr = String(line.dropFirst(6)).trimmingCharacters(in: .whitespacesAndNewlines)
                    DispatchQueue.main.async {
                        guard let self = self, !self.loadedUI, let url = URL(string: urlStr + "/") else { return }
                        self.loadedUI = true
                        self.webView.load(URLRequest(url: url))
                    }
                }
            }
        }

        // Non-blocking async stderr collector
        errPipe.fileHandleForReading.readabilityHandler = { [weak self] fh in
            let data = fh.availableData
            if data.isEmpty { fh.readabilityHandler = nil; return }
            if let s = String(data: data, encoding: .utf8) {
                DispatchQueue.main.async { self?.stderrLog += s }
            }
        }

        proc.terminationHandler = { [weak self] p in
            DispatchQueue.main.async {
                guard let self = self, !self.loadedUI else { return }
                self.showSplash("Local engine exited (code \(p.terminationStatus)).\n\n\(self.stderrLog)")
            }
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

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showSplash("Failed to load SAP GUI 8.00 UI:\n\(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showSplash("Navigation error:\n\(error.localizedDescription)")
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
