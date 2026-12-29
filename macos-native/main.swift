import Cocoa
import SwiftUI

final class NativeSapAppDelegate: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    let appState = SapAppState()

    func applicationDidFinishLaunching(_ notification: Notification) {
        let hosting = NSHostingView(rootView: SapRootView(app: appState))
        let rect = NSRect(x: 90, y: 80, width: 1320, height: 840)
        window = NSWindow(
            contentRect: rect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "SAP Logon 800 — Native Blue Crystal Workbench (Swift + SQLite 3)"
        window.contentView = hosting
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = NativeSapAppDelegate()
app.delegate = delegate
app.run()
