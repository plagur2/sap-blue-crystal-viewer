import Cocoa
import SwiftUI

final class NativeSapAppDelegate: NSObject, NSApplicationDelegate {
    var window: NSWindow!
    let appState = SapAppState()
    var keyMonitor: Any?

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMainMenu()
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
        installSapShortcuts()
    }

    private func setupMainMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        let appMenu = NSMenu(title: "SAP Logon 800")
        appMenu.addItem(withTitle: "Quit SAP Logon 800", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        mainMenu.addItem(appMenuItem)

        let editMenuItem = NSMenuItem()
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu
        mainMenu.addItem(editMenuItem)

        NSApp.mainMenu = mainMenu
    }

    private func installSapShortcuts() {
        keyMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self = self else { return event }
            let mods = event.modifierFlags.intersection([.command, .control, .shift, .option])
            let keyCode = event.keyCode

            // F3 (99) or Cmd+[ (33): SAP Back
            if (keyCode == 99 && mods.isEmpty) || (keyCode == 33 && mods == .command) {
                DispatchQueue.main.async { self.appState.goBack() }
                return nil
            }
            // F8 (100): SAP Execute / Test
            if keyCode == 100 && mods.isEmpty {
                DispatchQueue.main.async { self.appState.triggerExecuteF8() }
                return nil
            }
            // Ctrl+F2 (120): Syntax Check
            if keyCode == 120 && mods == .control {
                DispatchQueue.main.async {
                    if self.appState.tcode == .se24 && self.appState.se24InObject {
                        _ = self.appState.checkSe24Syntax()
                    }
                }
                return nil
            }
            // Ctrl+F3 (99): Activate (Check + Save)
            if keyCode == 99 && mods == .control {
                DispatchQueue.main.async {
                    if self.appState.tcode == .se24 && self.appState.se24InObject {
                        if self.appState.checkSe24Syntax() {
                            self.appState.saveActiveSe24Edit()
                            self.appState.setStatus("Activated \(self.appState.se24InputName.uppercased()) (Ctrl+F3).")
                        }
                    }
                }
                return nil
            }
            // Shift+F1 (122): Pretty Printer
            if keyCode == 122 && mods == .shift {
                DispatchQueue.main.async {
                    if self.appState.tcode == .se24 && self.appState.se24EditMode {
                        self.appState.prettyPrintSe24Editor()
                    }
                }
                return nil
            }
            // Cmd+S (1): Save
            if keyCode == 1 && mods == .command {
                DispatchQueue.main.async {
                    if self.appState.tcode == .se24 && self.appState.se24InObject {
                        self.appState.saveActiveSe24Edit()
                    }
                }
                return nil
            }
            // Cmd+K (40) or Cmd+L (37): Focus OK-Code Command Field
            if (keyCode == 40 || keyCode == 37) && mods == .command {
                DispatchQueue.main.async { self.appState.focusOkCodeTick += 1 }
                return nil
            }
            return event
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = NativeSapAppDelegate()
app.delegate = delegate
app.run()
