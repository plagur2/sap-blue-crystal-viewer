import Cocoa
import WebKit

class SapLogonDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var webView: WKWebView!
    var serverProc: Process?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let port = ProcessInfo.processInfo.environment["SAP_PORT"] ?? "8000"
        let bundleDir = Bundle.main.bundlePath
        let viewerDir = ProcessInfo.processInfo.environment["SAP_VIEWER_DIR"]
            ?? URL(fileURLWithPath: bundleDir).deletingLastPathComponent().deletingLastPathComponent().path
        let repoDir = ProcessInfo.processInfo.environment["SAP_REPO_DIR"] ?? viewerDir

        startLocalEngine(viewerDir: viewerDir, repoDir: repoDir, port: port)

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
        webView = WKWebView(frame: rect, configuration: config)
        webView.navigationDelegate = self
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        // Wait briefly for local engine socket, then open SAP Logon 800
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            if let url = URL(string: "http://127.0.0.1:\(port)/?tcode=LOGON") {
                self.webView.load(URLRequest(url: url))
            }
        }
    }

    func startLocalEngine(viewerDir: String, repoDir: String, port: String) {
        let rustBin = "\(viewerDir)/native-engine/target/release/sap-local-engine"
        let pyScript = "\(viewerDir)/native-engine/sap_local_server.py"
        let proc = Process()
        if FileManager.default.isExecutableFile(atPath: rustBin) {
            proc.executableURL = URL(fileURLWithPath: rustBin)
            proc.arguments = ["--repo", repoDir, "--port", port]
        } else if FileManager.default.fileExists(atPath: pyScript) {
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/env")
            proc.arguments = ["python3", pyScript, "--ui", viewerDir, "--repo", repoDir, "--port", port]
        } else {
            return
        }
        try? proc.run()
        serverProc = proc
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
