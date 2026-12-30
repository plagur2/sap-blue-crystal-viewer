import SwiftUI
import Cocoa

/// Dynamic SAP GUI Blue Crystal Palette (High-Contrast Light + Native Dark Mode)
struct SapTheme {
    let dark: Bool

    var shellTop: Color { dark ? Color(red: 0.125, green: 0.180, blue: 0.245) : Color(red: 0.945, green: 0.970, blue: 0.992) }
    var shellMid: Color { dark ? Color(red: 0.095, green: 0.140, blue: 0.195) : Color(red: 0.840, green: 0.905, blue: 0.965) }
    var shellBot: Color { dark ? Color(red: 0.075, green: 0.115, blue: 0.165) : Color(red: 0.755, green: 0.850, blue: 0.938) }
    var canvasTop: Color { dark ? Color(red: 0.070, green: 0.105, blue: 0.148) : Color(red: 0.915, green: 0.950, blue: 0.985) }
    var canvasBot: Color { dark ? Color(red: 0.055, green: 0.085, blue: 0.122) : Color(red: 0.840, green: 0.905, blue: 0.960) }
    var card: Color { dark ? Color(red: 0.105, green: 0.150, blue: 0.205) : Color.white }
    var inputBg: Color { dark ? Color(red: 0.075, green: 0.110, blue: 0.155) : Color.white }
    var primary: Color { dark ? Color(red: 0.24, green: 0.64, blue: 0.95) : Color(red: 0.0, green: 0.486, blue: 0.753) }
    var primaryDark: Color { dark ? Color(red: 0.15, green: 0.48, blue: 0.78) : Color(red: 0.0, green: 0.340, blue: 0.560) }
    var link: Color { dark ? Color(red: 0.42, green: 0.76, blue: 1.0) : Color(red: 0.0, green: 0.340, blue: 0.620) }
    var border: Color { dark ? Color(red: 0.21, green: 0.31, blue: 0.42) : Color(red: 0.58, green: 0.71, blue: 0.83) }
    var gridLine: Color { dark ? Color(red: 0.17, green: 0.25, blue: 0.35) : Color(red: 0.74, green: 0.83, blue: 0.91) }
    var headerTop: Color { dark ? Color(red: 0.145, green: 0.205, blue: 0.275) : Color(red: 0.925, green: 0.958, blue: 0.988) }
    var headerBot: Color { dark ? Color(red: 0.115, green: 0.165, blue: 0.225) : Color(red: 0.830, green: 0.898, blue: 0.958) }
    var rowSelBtn: Color { dark ? Color(red: 0.135, green: 0.195, blue: 0.265) : Color(red: 0.895, green: 0.938, blue: 0.975) }
    var rowSelected: Color { dark ? Color(red: 0.18, green: 0.32, blue: 0.48) : Color(red: 0.80, green: 0.90, blue: 0.985) }
    var zebra: Color { dark ? Color(red: 0.120, green: 0.170, blue: 0.230) : Color(red: 0.960, green: 0.980, blue: 0.996) }
    var fg: Color { dark ? Color(red: 0.91, green: 0.95, blue: 0.99) : Color(red: 0.08, green: 0.13, blue: 0.19) }
    var muted: Color { dark ? Color(red: 0.62, green: 0.72, blue: 0.82) : Color(red: 0.26, green: 0.36, blue: 0.46) }
    var green: Color { dark ? Color(red: 0.30, green: 0.80, blue: 0.44) : Color(red: 0.09, green: 0.48, blue: 0.20) }
    var amber: Color { dark ? Color(red: 0.95, green: 0.70, blue: 0.24) : Color(red: 0.76, green: 0.42, blue: 0.0) }
    var red: Color { dark ? Color(red: 0.98, green: 0.38, blue: 0.36) : Color(red: 0.78, green: 0.08, blue: 0.08) }
}

struct SapBlueCrystalButtonStyle: ButtonStyle {
    let theme: SapTheme
    var primary: Bool = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 12, weight: primary ? .semibold : .regular))
            .foregroundColor(primary ? .white : theme.fg)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(
                LinearGradient(
                    colors: primary
                        ? [theme.primary, theme.primaryDark]
                        : (configuration.isPressed ? [theme.shellBot, theme.shellMid] : [theme.card, theme.shellMid]),
                    startPoint: .top, endPoint: .bottom
                )
            )
            .overlay(RoundedRectangle(cornerRadius: 2).stroke(primary ? theme.primaryDark : theme.border, lineWidth: 1))
            .cornerRadius(2)
    }
}

/// Reusable SAP GUI Table Control Cell with crisp 1px gridlines & exact alignment
struct SapCell: View {
    let text: String
    let width: CGFloat
    let theme: SapTheme
    var bold: Bool = false
    var mono: Bool = true
    var color: Color? = nil
    var align: Alignment = .leading

    var body: some View {
        Text(text)
            .font(mono ? .system(size: 11.5, weight: bold ? .semibold : .regular, design: .monospaced)
                       : .system(size: 11.5, weight: bold ? .semibold : .regular))
            .foregroundColor(color ?? theme.fg)
            .lineLimit(1)
            .truncationMode(.tail)
            .padding(.horizontal, 7)
            .frame(width: width, height: 23, alignment: align)
            .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
    }
}

/// Authentic SAP GUI Table Header Bar (with leading 24px row-selector column + beveled Blue Crystal gradient)
struct SapTableHeader: View {
    let columns: [(title: String, width: CGFloat, align: Alignment)]
    let theme: SapTheme

    var body: some View {
        HStack(spacing: 0) {
            Rectangle()
                .fill(Color.clear)
                .frame(width: 24, height: 24)
                .overlay(Rectangle().frame(width: 1).foregroundColor(theme.border), alignment: .trailing)
            ForEach(Array(columns.enumerated()), id: \.offset) { _, col in
                Text(col.title)
                    .font(.system(size: 11.5, weight: .bold))
                    .foregroundColor(theme.fg)
                    .lineLimit(1)
                    .padding(.horizontal, 7)
                    .frame(width: col.width, height: 24, alignment: col.align)
                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.border), alignment: .trailing)
            }
            Spacer(minLength: 0)
        }
        .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)
    }
}

/// Authentic SAP GUI Row Selector Box (24px leading gutter square on every table row)
struct SapRowSelector: View {
    let selected: Bool
    let theme: SapTheme

    var body: some View {
        ZStack {
            Rectangle().fill(selected ? theme.primary : theme.rowSelBtn)
            if selected {
                Image(systemName: "play.fill")
                    .font(.system(size: 7))
                    .foregroundColor(.white)
            }
        }
        .frame(width: 24, height: 23)
        .overlay(Rectangle().frame(width: 1).foregroundColor(theme.border), alignment: .trailing)
    }
}

struct SapRootView: View {
    @ObservedObject var app: SapAppState
    @FocusState private var okCodeFocused: Bool

    var theme: SapTheme { SapTheme(dark: app.isDarkMode) }

    var body: some View {
        VStack(spacing: 0) {
            // 1. Authentic SAP GUI Blue Crystal Standard Toolbar
            VStack(spacing: 0) {
                Rectangle().fill(theme.primary).frame(height: 3)
                HStack(spacing: 6) {
                    // Classic SAP OK-Code Command Field
                    HStack(spacing: 0) {
                        Button(action: { app.executeOkCode(app.okCodeInput) }) {
                            Image(systemName: "checkmark")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundColor(.white)
                                .frame(width: 22, height: 22)
                                .background(theme.green)
                        }
                        .buttonStyle(.plain)
                        TextField("/nSE24, /nSE11, /nSE16N", text: $app.okCodeInput)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, weight: .semibold, design: .monospaced))
                            .foregroundColor(theme.fg)
                            .padding(.horizontal, 6)
                            .frame(width: 148, height: 22)
                            .background(theme.inputBg)
                            .focused($okCodeFocused)
                            .onSubmit { app.executeOkCode(app.okCodeInput) }
                            .onChange(of: app.focusOkCodeTick) { _, _ in okCodeFocused = true }
                    }
                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))

                    Divider().frame(height: 18)

                    sapIconBtn("square.and.arrow.down", color: theme.primary, tip: "Save (Ctrl+S)") {
                        if app.tcode == .se24 && app.se24InObject { app.saveActiveSe24Edit() }
                    }
                    sapIconBtn("arrow.left", color: theme.green, tip: "Back (F3)") { app.goBack() }
                    sapIconBtn("arrow.up", color: theme.amber, tip: "Exit to SAP Easy Access (/n)") { app.executeOkCode("/n") }
                    sapIconBtn("xmark", color: theme.red, tip: "Cancel") { app.goBack() }

                    Divider().frame(height: 18)

                    Button("SE24") { app.executeOkCode("/nSE24") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se24))
                    Button("SE11") { app.executeOkCode("/nSE11") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se11))
                    Button("SE16N") { app.executeOkCode("/nSE16N") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se16n))
                    Button("SE38") { app.executeOkCode("/nSE38") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se38))
                    Button("SE37") { app.executeOkCode("/nSE37") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se37))
                    Button("SE18") { app.executeOkCode("/nSE18") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se18))
                    Button("SE91") { app.executeOkCode("/nSE91") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se91))
                    Button("SE09") { app.executeOkCode("/nSE09") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se09))
                    Button("SE80") { app.executeOkCode("/nSE80") }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.tcode == .se80))

                    Spacer()

                    // All plagur2 GitHub Repos Dropdown + Local CTS
                    Picker("", selection: Binding(
                        get: { app.selectedRepoFullName },
                        set: { app.selectRepo($0) }
                    )) {
                        ForEach(app.availableRepos) { item in
                            Text(item.isLocal ? "LOCAL: \(item.repo) (SQLite 3)" : "\(item.fullName)\(item.repo == "abap-ado-transport-sync" ? " ★" : "")")
                                .tag(item.fullName)
                        }
                    }
                    .labelsHidden()
                    .frame(width: 240)

                    sapIconBtn("arrow.clockwise", color: theme.primary, tip: "Reload Repository") {
                        app.selectRepo(app.selectedRepoFullName)
                    }

                    // Light / Dark Mode Toggle
                    Button(action: {
                        app.isDarkMode.toggle()
                        NSApp.appearance = NSAppearance(named: app.isDarkMode ? .darkAqua : .aqua)
                    }) {
                        HStack(spacing: 4) {
                            Image(systemName: app.isDarkMode ? "sun.max.fill" : "moon.fill")
                                .font(.system(size: 11))
                            Text(app.isDarkMode ? "Light" : "Dark")
                        }
                    }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    .help("Toggle Blue Crystal Light / Dark Mode")
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(LinearGradient(colors: [theme.shellTop, theme.shellMid, theme.shellBot], startPoint: .top, endPoint: .bottom))

                // 2. Classic SAP Blue Crystal Screen Title Bar
                HStack {
                    Text(app.screenTitle)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(theme.fg)
                    Spacer()
                    Text(app.tcode.rawValue)
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundColor(theme.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(LinearGradient(colors: [theme.card, theme.headerBot], startPoint: .top, endPoint: .bottom))
                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)
            }

            // 3. Main SAP Screen Canvas
            ZStack {
                LinearGradient(colors: [theme.canvasTop, theme.canvasBot], startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea()
                Group {
                    switch app.tcode {
                    case .easyAccess: SapEasyAccessView(app: app, theme: theme)
                    case .se24: Se24View(app: app, theme: theme)
                    case .se11: Se11View(app: app, theme: theme)
                    case .se16n: Se16nView(app: app, theme: theme)
                    case .se38: Se38View(app: app, theme: theme)
                    case .se37: Se37View(app: app, theme: theme)
                    case .se91: Se91View(app: app, theme: theme)
                    case .se18: Se18View(app: app, theme: theme)
                    case .se09: Se09View(app: app, theme: theme)
                    case .se80: Se80View(app: app, theme: theme)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }

            // 3b. Optional Bottom Where-Used Dock (when triggered from SE24 toolbar)
            if app.showWhereUsedPanel {
                VStack(spacing: 0) {
                    HStack {
                        Text("Where-Used List: \(app.whereUsedSymbol) (\(app.whereUsedHits.count) hit(s))")
                            .font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.fg)
                        Spacer()
                        Button("Close") { app.showWhereUsedPanel = false }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    }
                    .padding(.horizontal, 10).padding(.vertical, 4)
                    .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
                    .overlay(Rectangle().frame(height: 2).foregroundColor(theme.primary), alignment: .top)

                    SapTableHeader(columns: [
                        ("Class / Interface", 220, .leading),
                        ("Method", 240, .leading),
                        ("Line", 58, .trailing),
                        ("Code Snippet", 520, .leading),
                    ], theme: theme)
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(Array(app.whereUsedHits.enumerated()), id: \.element.id) { idx, hit in
                                HStack(spacing: 0) {
                                    SapRowSelector(selected: false, theme: theme)
                                    SapCell(text: hit.className, width: 220, theme: theme, bold: true, color: theme.link)
                                    SapCell(text: hit.methodName, width: 240, theme: theme)
                                    SapCell(text: "\(hit.line)", width: 58, theme: theme, align: .trailing)
                                    SapCell(text: hit.snippet, width: 520, theme: theme, color: theme.muted)
                                    Spacer(minLength: 0)
                                }
                                .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                .contentShape(Rectangle())
                                .onTapGesture {
                                    if let obj = app.model.oo[hit.className], let m = obj.methods.first(where: { $0.name == hit.methodName }) {
                                        app.tcode = .se24
                                        app.se24InputName = obj.name
                                        app.se24InObject = true
                                        app.openSe24Method(m)
                                    }
                                }
                            }
                        }
                    }
                    .frame(height: 155)
                    .background(theme.card)
                }
            }

            // 4. Authentic SAP GUI Blue Crystal Bottom Status Bar
            HStack(spacing: 10) {
                Image(systemName: app.statusIsError ? "xmark.octagon.fill" : "checkmark.circle.fill")
                    .foregroundColor(app.statusIsError ? theme.red : theme.green)
                    .font(.system(size: 12))
                Text(app.statusText)
                    .font(.system(size: 11.5))
                    .foregroundColor(app.statusIsError ? theme.red : theme.fg)
                    .lineLimit(1)
                Spacer()
                Group {
                    Divider().frame(height: 13)
                    Text("DEV (100)").fontWeight(.semibold)
                    Divider().frame(height: 13)
                    Text("DEVELOPER")
                    Divider().frame(height: 13)
                    Text(app.tcode.rawValue).fontWeight(.semibold)
                    Divider().frame(height: 13)
                    Text("SQLite \(app.db.sqliteVersion)")
                    Divider().frame(height: 13)
                    Text("INS")
                }
                .font(.system(size: 11, design: .monospaced))
                .foregroundColor(theme.muted)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .top)
        }
        .frame(minWidth: 1120, minHeight: 720)
        .foregroundColor(theme.fg)
        .preferredColorScheme(app.isDarkMode ? .dark : .light)
        .onAppear {
            NSApp.appearance = NSAppearance(named: app.isDarkMode ? .darkAqua : .aqua)
        }
    }

    private func sapIconBtn(_ sfName: String, color: Color, tip: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: sfName)
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(color)
                .frame(width: 24, height: 22)
                .background(LinearGradient(colors: [theme.card, theme.shellMid], startPoint: .top, endPoint: .bottom))
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                .cornerRadius(2)
        }
        .buttonStyle(.plain)
        .help(tip)
    }
}

/* =====================================================================
   SE24 — CLASS BUILDER (INITIAL SCREEN WITH OBJECT BOX -> CLASS DISPLAY)
   ===================================================================== */
struct Se24View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme
    @State private var showAddMethodBar: Bool = false
    @State private var newMethodName: String = ""
    @State private var newMethodLevel: String = "Instance Method"
    @State private var newMethodVis: String = "Public"
    @State private var hideInheritedFilter: Bool = false

    var allClassNames: [String] {
        app.model.oo.values.filter { $0.kind == "CLAS" || $0.kind == "INTF" }.map(\.name).sorted()
    }

    var body: some View {
        if !app.se24InObject {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Class Builder: Initial Screen")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(theme.link)
                    Divider()

                    HStack(spacing: 10) {
                        Text("Object type")
                            .font(.system(size: 12.5, weight: .medium))
                            .foregroundColor(theme.fg)
                            .frame(width: 110, alignment: .leading)
                        TextField("Enter Class or Interface (e.g. ZCL_...)", text: $app.se24InputName)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                            .foregroundColor(theme.fg)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 5)
                            .frame(width: 310)
                            .background(theme.inputBg)
                            .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                            .onSubmit { app.openSe24Object(edit: false) }

                        Menu {
                            ForEach(allClassNames, id: \.self) { name in
                                Button("\(name)  (\(app.model.oo[name]?.kind ?? ""))") {
                                    app.se24InputName = name
                                }
                            }
                        } label: {
                            Label("F4", systemImage: "square.grid.2x2")
                                .font(.system(size: 11.5))
                        }
                        .frame(width: 66)
                    }

                    HStack(spacing: 8) {
                        Spacer().frame(width: 110)
                        Button(action: { app.openSe24Object(edit: false) }) {
                            Label("Display", systemImage: "eyeglasses")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))

                        Button(action: { app.openSe24Object(edit: true) }) {
                            Label("Change", systemImage: "pencil")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))

                        Button(action: {
                            let nm = app.se24InputName.trimmingCharacters(in: .whitespaces).uppercased()
                            let kind = nm.hasPrefix("ZIF_") || nm.hasPrefix("IF_") ? "INTF" : "CLAS"
                            app.createNewSe24Object(name: nm.isEmpty ? "ZCL_NEW_CLASS" : nm, kind: kind, description: "Created in SAP Logon 800")
                        }) {
                            Label("Create", systemImage: "plus.square")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))

                        Button(action: {
                            app.openSe24Object(edit: false)
                            if let obj = app.model.oo[app.se24InputName.uppercased()], let firstM = obj.methods.first(where: { !$0.code.isEmpty }) {
                                app.se24TestMethod = firstM.name
                                app.se24TestMode = true
                            }
                        }) {
                            Label("Test (F8)", systemImage: "play.circle")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    }
                    .padding(.top, 4)
                }
                .padding(16)
                .frame(maxWidth: 640, alignment: .leading)
                .background(theme.card)
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))

                // Authentic SAP GUI Table Control listing all repository classes/interfaces
                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        Text("Repository Classes & Interfaces (\(allClassNames.count)) — Click to select, Double-click to open")
                            .font(.system(size: 11.5, weight: .bold))
                            .foregroundColor(theme.fg)
                        Spacer()
                    }
                    .padding(.horizontal, 8).padding(.vertical, 5)
                    .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                    SapTableHeader(columns: [
                        ("Type", 54, .leading),
                        ("Object Name", 260, .leading),
                        ("Package", 95, .leading),
                        ("Methods", 72, .trailing),
                        ("Short Description", 460, .leading),
                    ], theme: theme)

                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(Array(allClassNames.enumerated()), id: \.element) { idx, name in
                                let obj = app.model.oo[name]!
                                let isSel = app.se24InputName.uppercased() == name
                                HStack(spacing: 0) {
                                    SapRowSelector(selected: isSel, theme: theme)
                                    SapCell(text: obj.kind, width: 54, theme: theme, bold: true, color: obj.kind == "INTF" ? theme.primary : theme.link)
                                    SapCell(text: obj.name, width: 260, theme: theme, bold: true, color: theme.link)
                                    SapCell(text: obj.folder, width: 95, theme: theme, color: theme.muted)
                                    SapCell(text: "\(obj.methods.count)", width: 72, theme: theme, align: .trailing)
                                    SapCell(text: obj.description.isEmpty ? "—" : obj.description, width: 460, theme: theme, mono: false, color: theme.muted)
                                    Spacer(minLength: 0)
                                }
                                .background(isSel ? theme.rowSelected : (idx % 2 == 0 ? theme.card : theme.zebra))
                                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                .contentShape(Rectangle())
                                .onTapGesture(count: 2) {
                                    app.se24InputName = name
                                    app.openSe24Object(edit: false)
                                }
                                .onTapGesture {
                                    app.se24InputName = name
                                }
                            }
                        }
                    }
                    .background(theme.card)
                }
                .overlay(Rectangle().stroke(theme.border, lineWidth: 1))
            }
            .padding(14)
        } else if let obj = app.model.oo[app.se24InputName.uppercased()] {
            if app.se24TestMode {
                se24RunnerScreen(obj)
            } else if let mname = app.se24ActiveMethod {
                se24MethodEditorScreen(obj: obj, methodName: mname)
            } else {
                se24ClassDetailScreen(obj)
            }
        }
    }

    private func se24ClassDetailScreen(_ obj: AbapObject) -> some View {
        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Button(action: { app.se24InObject = false }) { Label("Initial Screen", systemImage: "arrow.uturn.left") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Button(action: { app.se24EditMode.toggle() }) {
                        Label(app.se24EditMode ? "Display" : "Change", systemImage: app.se24EditMode ? "eyeglasses" : "pencil")
                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24EditMode))
                    if app.se24EditMode {
                        Button(action: { app.saveActiveSe24Edit() }) { Label("Save", systemImage: "square.and.arrow.down") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    }
                    Button(action: {
                        if let m = obj.methods.first(where: { !$0.code.isEmpty }) {
                            app.se24TestMethod = m.name
                            app.se24ExecResult = nil
                            app.se24DebugActive = false
                            app.se24TestMode = true
                        }
                    }) {
                        Label("Test (F8)", systemImage: "play.circle")
                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Button(action: { app.runAbapUnitTestsForActiveClass() }) {
                        Label("ABAP Unit", systemImage: "checkmark.seal")
                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.showUnitTestPanel))
                    Spacer()
                    if app.debuggerArmed {
                        Text("/h ARMED").font(.system(size: 11, weight: .bold, design: .monospaced)).foregroundColor(.white)
                            .padding(.horizontal, 6).padding(.vertical, 2).background(theme.red).cornerRadius(2)
                    }
                    Text("Active").font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.green)
                }

                if app.showUnitTestPanel && !app.se24UnitResults.isEmpty {
                    VStack(spacing: 0) {
                        HStack {
                            let passCnt = app.se24UnitResults.filter(\.passed).count
                            Text("ABAP Unit Results — \(passCnt)/\(app.se24UnitResults.count) Passed")
                                .font(.system(size: 11.5, weight: .bold))
                                .foregroundColor(passCnt == app.se24UnitResults.count ? theme.green : theme.red)
                            Spacer()
                            Button("Close") { app.showUnitTestPanel = false }
                                .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        }
                        .padding(.horizontal, 8).padding(.vertical, 4).background(theme.zebra)
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                        ForEach(Array(app.se24UnitResults.enumerated()), id: \.offset) { idx, r in
                            HStack(spacing: 8) {
                                Image(systemName: r.passed ? "checkmark.circle.fill" : "xmark.octagon.fill")
                                    .foregroundColor(r.passed ? theme.green : theme.red)
                                Text(r.method).font(.system(size: 11.5, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg).frame(width: 240, alignment: .leading)
                                Text(String(format: "%.2f ms", r.durationMs)).font(.system(size: 11, design: .monospaced)).foregroundColor(theme.muted).frame(width: 72, alignment: .trailing)
                                Text(r.message).font(.system(size: 11.5, design: .monospaced)).foregroundColor(r.passed ? theme.muted : theme.red)
                                Spacer()
                            }
                            .padding(.horizontal, 8).padding(.vertical, 3)
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                        }
                    }
                    .overlay(Rectangle().stroke(theme.border, lineWidth: 1))
                }

                HStack(spacing: 14) {
                    Text(obj.kind == "INTF" ? "Interface" : "Class").font(.system(size: 12, weight: .semibold)).foregroundColor(theme.muted)
                    Text(obj.name).font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                    Text("Description:").font(.system(size: 12)).foregroundColor(theme.muted)
                    Text(obj.description.isEmpty ? "—" : obj.description).font(.system(size: 12)).foregroundColor(theme.fg)
                    if !obj.superclass.isEmpty {
                        Text("Superclass:").font(.system(size: 12)).foregroundColor(theme.muted)
                        Text(obj.superclass).font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(theme.link)
                            .onTapGesture(count: 2) { app.navigateToDefinition(symbol: obj.superclass) }
                            .help("Double-click to open definition")
                    }
                    Spacer()
                }
            }
            .padding(10)
            .background(LinearGradient(colors: [theme.shellTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            // Authentic SE24 Horizontal TabStrip
            HStack(spacing: 2) {
                ForEach(["Properties", "Interfaces", "Attributes", "Methods", "Source Code"], id: \.self) { t in
                    let active = app.se24Tab == t
                    Button(action: { app.se24Tab = t }) {
                        Text(t)
                            .font(.system(size: 12, weight: active ? .bold : .regular))
                            .foregroundColor(active ? theme.link : theme.muted)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(active ? theme.card : Color.clear)
                            .overlay(
                                VStack(spacing: 0) {
                                    if active { Rectangle().fill(theme.primary).frame(height: 2.5) }
                                    Spacer()
                                }
                            )
                    }.buttonStyle(.plain)
                }
                Spacer()
            }
            .padding(.horizontal, 10)
            .background(theme.shellMid)
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            Group {
                if app.se24Tab == "Methods" {
                    let activeSel = app.se24SelectedMethod.isEmpty ? (obj.methods.first?.name ?? "") : app.se24SelectedMethod
                    let selMeth = obj.methods.first(where: { $0.name == activeSel }) ?? obj.methods.first
                    let visibleMethods = hideInheritedFilter ? obj.methods.filter { !$0.name.contains("~") } : obj.methods

                    VStack(spacing: 0) {
                        // AUTHENTIC SAP SE24 METHODS TOOLBAR (Parameters | Exceptions | Sourcecode | Filter | Copy | Where-Used | + | - | Cut)
                        HStack(spacing: 4) {
                            if app.se24MethodSubView != "list" {
                                Button(action: { app.se24MethodSubView = "list" }) {
                                    Label("Methods", systemImage: "arrow.left")
                                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                                Divider().frame(height: 18)
                            }
                            Button(action: {
                                if let sm = selMeth { app.se24SelectedMethod = sm.name; app.se24MethodSubView = (app.se24MethodSubView == "params" ? "list" : "params") }
                            }) {
                                Label("Parameters", systemImage: "list.bullet.rectangle")
                            }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24MethodSubView == "params"))

                            Button(action: {
                                if let sm = selMeth { app.se24SelectedMethod = sm.name; app.se24MethodSubView = (app.se24MethodSubView == "exceptions" ? "list" : "exceptions") }
                            }) {
                                Label("Exceptions", systemImage: "bolt.fill")
                            }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24MethodSubView == "exceptions"))

                            Button(action: {
                                if let sm = selMeth { app.openSe24Method(sm) }
                            }) {
                                Label("Sourcecode", systemImage: "doc.plaintext")
                            }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))

                            Divider().frame(height: 18)

                            Button(action: { hideInheritedFilter.toggle() }) {
                                Image(systemName: "puzzlepiece.extension")
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: hideInheritedFilter))
                            .help("Toggle Interface / Inherited Methods Filter")

                            Button(action: {
                                if let sm = selMeth {
                                    NSPasteboard.general.clearContents()
                                    NSPasteboard.general.setString(sm.code.isEmpty ? sm.name : sm.code, forType: .string)
                                    app.setStatus("Copied \(obj.name)=>\(sm.name) to clipboard.")
                                }
                            }) {
                                Image(systemName: "doc.on.doc")
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            .help("Copy Selected Method")

                            Button(action: {
                                if let sm = selMeth { app.runWhereUsed(symbol: sm.name) }
                            }) {
                                Image(systemName: "arrow.triangle.branch")
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            .help("Where-Used List (Ctrl+Shift+F3)")

                            Divider().frame(height: 18)

                            Button(action: { showAddMethodBar.toggle() }) {
                                Image(systemName: "plus.rectangle.on.rectangle")
                                    .foregroundColor(theme.green)
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            .help("Insert Row / Add New Method")

                            Button(action: {
                                if app.se24EditMode { app.deleteSelectedMethodFromActiveClass() }
                                else { app.setStatus("Switch to Change Mode first to delete a method.", error: true) }
                            }) {
                                Image(systemName: "minus.rectangle")
                                    .foregroundColor(theme.red)
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            .help("Delete Selected Method (Change Mode)")

                            Button(action: {
                                if let sm = selMeth {
                                    NSPasteboard.general.clearContents()
                                    NSPasteboard.general.setString(sm.code, forType: .string)
                                    if app.se24EditMode { app.deleteSelectedMethodFromActiveClass() }
                                    app.setStatus("Cut/copied \(sm.name) to clipboard.")
                                }
                            }) {
                                Image(systemName: "scissors")
                            }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            .help("Cut Method")

                            Spacer()
                            if let sm = selMeth {
                                Text("Selected: \(sm.name) (\(sm.parameters.count)p / \(sm.exceptions.count)e)")
                                    .font(.system(size: 11, design: .monospaced)).foregroundColor(theme.muted)
                            }
                        }
                        .padding(.horizontal, 8).padding(.vertical, 5)
                        .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                        // Optional Inline Insert Method Bar
                        if showAddMethodBar {
                            HStack(spacing: 8) {
                                Text("New Method:").font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.fg)
                                TextField("Z_MY_METHOD", text: $newMethodName)
                                    .textFieldStyle(.plain).font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                                    .padding(.horizontal, 6).padding(.vertical, 3).frame(width: 200)
                                    .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                Picker("", selection: $newMethodLevel) {
                                    Text("Instance Method").tag("Instance Method")
                                    Text("Static Method").tag("Static Method")
                                }.labelsHidden().frame(width: 135)
                                Picker("", selection: $newMethodVis) {
                                    Text("Public").tag("Public")
                                    Text("Protected").tag("Protected")
                                    Text("Private").tag("Private")
                                }.labelsHidden().frame(width: 95)
                                Button("Add") {
                                    app.addStubMethodToActiveClass(name: newMethodName, level: newMethodLevel, visibility: newMethodVis)
                                    newMethodName = ""
                                    showAddMethodBar = false
                                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                                Button("Cancel") { showAddMethodBar = false }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .background(theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)
                        }

                        if app.se24MethodSubView == "params", let sm = selMeth {
                            // SE24 METHOD PARAMETERS SCREEN
                            HStack {
                                Text("Method \(obj.name) => \(sm.name) — Parameters (\(sm.parameters.count))")
                                    .font(.system(size: 12, weight: .bold, design: .monospaced)).foregroundColor(theme.link)
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 5).background(theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)

                            SapTableHeader(columns: [
                                ("Parameter", 220, .leading),
                                ("Type", 105, .leading),
                                ("Opt.", 48, .center),
                                ("Typing Method", 125, .leading),
                                ("Associated Type", 260, .leading),
                            ], theme: theme)
                            ScrollView {
                                VStack(spacing: 0) {
                                    if sm.parameters.isEmpty {
                                        Text("No explicit parameters declared on \(sm.name).")
                                            .font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                                    } else {
                                        ForEach(Array(sm.parameters.enumerated()), id: \.element.id) { idx, p in
                                            HStack(spacing: 0) {
                                                SapRowSelector(selected: false, theme: theme)
                                                SapCell(text: p.name, width: 220, theme: theme, bold: true)
                                                SapCell(text: p.kind, width: 105, theme: theme, color: theme.link)
                                                Image(systemName: p.optional ? "checkmark.square.fill" : "square")
                                                    .foregroundColor(p.optional ? theme.primary : theme.muted)
                                                    .frame(width: 48, height: 23)
                                                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                                SapCell(text: p.typing, width: 125, theme: theme)
                                                SapCell(text: p.typeName, width: 260, theme: theme, color: theme.link)
                                                    .onTapGesture(count: 2) { app.navigateToDefinition(symbol: p.typeName) }
                                                    .help("Double-click to open type definition")
                                                Spacer(minLength: 0)
                                            }
                                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                        }
                                    }
                                }
                            }
                        } else if app.se24MethodSubView == "exceptions", let sm = selMeth {
                            // SE24 METHOD EXCEPTIONS SCREEN
                            HStack {
                                Text("Method \(obj.name) => \(sm.name) — Exceptions / RAISING (\(sm.exceptions.count))")
                                    .font(.system(size: 12, weight: .bold, design: .monospaced)).foregroundColor(theme.link)
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 5).background(theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)

                            SapTableHeader(columns: [
                                ("Exception Class", 280, .leading),
                                ("Description", 420, .leading),
                            ], theme: theme)
                            ScrollView {
                                VStack(spacing: 0) {
                                    if sm.exceptions.isEmpty {
                                        Text("No RAISING exceptions declared on \(sm.name).")
                                            .font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                                    } else {
                                        ForEach(Array(sm.exceptions.enumerated()), id: \.offset) { idx, ex in
                                            HStack(spacing: 0) {
                                                SapRowSelector(selected: false, theme: theme)
                                                SapCell(text: ex, width: 280, theme: theme, bold: true, color: theme.red)
                                                SapCell(text: app.model.oo[ex]?.description ?? "Exception Class", width: 420, theme: theme, mono: false, color: theme.muted)
                                                Spacer(minLength: 0)
                                            }
                                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                            .contentShape(Rectangle())
                                            .onTapGesture(count: 2) {
                                                if app.model.oo[ex] != nil { app.se24InputName = ex; app.openSe24Object(edit: false) }
                                            }
                                        }
                                    }
                                }
                            }
                        } else {
                            // SE24 MAIN METHODS TABLE
                            SapTableHeader(columns: [
                                ("Method", 300, .leading),
                                ("Level", 130, .leading),
                                ("Visibility", 95, .leading),
                                ("Params", 68, .trailing),
                                ("Exc.", 52, .trailing),
                                ("Actions", 125, .leading),
                                ("Description", 260, .leading),
                            ], theme: theme)
                            ScrollView {
                                VStack(spacing: 0) {
                                    ForEach(Array(visibleMethods.enumerated()), id: \.element.id) { idx, m in
                                        let isSel = activeSel == m.name
                                        HStack(spacing: 0) {
                                            SapRowSelector(selected: isSel, theme: theme)
                                            SapCell(text: m.name, width: 300, theme: theme, bold: true, color: theme.link)
                                            SapCell(text: m.level, width: 130, theme: theme, mono: false)
                                            SapCell(text: m.visibility, width: 95, theme: theme, mono: false)
                                            SapCell(text: "\(m.parameters.count)", width: 68, theme: theme, align: .trailing)
                                            SapCell(text: "\(m.exceptions.count)", width: 52, theme: theme, align: .trailing)
                                            HStack(spacing: 4) {
                                                Button("Code") { app.openSe24Method(m) }
                                                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                                if !m.code.isEmpty {
                                                    Button("F8") {
                                                        app.se24TestMethod = m.name
                                                        app.se24ExecResult = nil
                                                        app.se24TestMode = true
                                                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                                                }
                                            }
                                            .padding(.horizontal, 5)
                                            .frame(width: 125, height: 23, alignment: .leading)
                                            .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                            SapCell(text: m.description.isEmpty ? "—" : m.description, width: 260, theme: theme, mono: false, color: theme.muted)
                                            Spacer(minLength: 0)
                                        }
                                        .background(isSel ? theme.rowSelected : (idx % 2 == 0 ? theme.card : theme.zebra))
                                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                        .contentShape(Rectangle())
                                        .onTapGesture(count: 2) { app.openSe24Method(m) }
                                        .onTapGesture { app.se24SelectedMethod = m.name }
                                    }
                                }
                            }
                        }
                    }
                    .background(theme.card)
                } else if app.se24Tab == "Attributes" {
                    VStack(spacing: 0) {
                        SapTableHeader(columns: [
                            ("Attribute", 260, .leading),
                            ("Level", 145, .leading),
                            ("Visibility", 100, .leading),
                            ("Associated Type", 280, .leading),
                        ], theme: theme)
                        ScrollView {
                            VStack(spacing: 0) {
                                ForEach(Array(obj.attributes.enumerated()), id: \.element.id) { idx, a in
                                    HStack(spacing: 0) {
                                        SapRowSelector(selected: false, theme: theme)
                                        SapCell(text: a.name, width: 260, theme: theme, bold: true)
                                        SapCell(text: a.level, width: 145, theme: theme, mono: false)
                                        SapCell(text: a.visibility, width: 100, theme: theme, mono: false)
                                        SapCell(text: a.typeName, width: 280, theme: theme, color: theme.link)
                                            .onTapGesture(count: 2) { app.navigateToDefinition(symbol: a.typeName) }
                                            .help("Double-click to open type definition")
                                        Spacer(minLength: 0)
                                    }
                                    .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                }
                            }
                        }
                    }.background(theme.card)
                } else if app.se24Tab == "Interfaces" {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 6) {
                            if obj.interfaces.isEmpty {
                                Text("No interfaces implemented.").foregroundColor(theme.muted)
                            } else {
                                ForEach(obj.interfaces, id: \.self) { intf in
                                    Button(intf) {
                                        if app.model.oo[intf] != nil { app.se24InputName = intf; app.openSe24Object(edit: false) }
                                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                }
                            }
                        }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
                    }.background(theme.card)
                } else if app.se24Tab == "Properties" {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Object Name: \(obj.name)").font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                        Text("Object Type: \(obj.kind)").foregroundColor(theme.fg)
                        Text("Description: \(obj.description.isEmpty ? "—" : obj.description)").foregroundColor(theme.fg)
                        Text("Superclass: \(obj.superclass.isEmpty ? "(None)" : obj.superclass)").foregroundColor(theme.fg)
                        Text("Source File: \(obj.filePath)").font(.system(size: 12, design: .monospaced)).foregroundColor(theme.muted)
                        Spacer()
                    }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(theme.card)
                } else {
                    NativeAbapEditor(text: $app.se24EditorText, isEditable: app.se24EditMode, isDarkMode: app.isDarkMode, jumpToLine: app.editorJumpLine, jumpTick: app.editorJumpTick, onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) })
                }
            }
        }
    }

    private func se24MethodEditorScreen(obj: AbapObject, methodName: String) -> some View {
        let mIdx = obj.methods.firstIndex(where: { $0.name == methodName })
        let curM = mIdx.map { obj.methods[$0] }
        let prevM = (mIdx ?? 0) > 0 ? obj.methods[(mIdx ?? 1) - 1] : nil
        let nextM = (mIdx ?? obj.methods.count) + 1 < obj.methods.count ? obj.methods[(mIdx ?? 0) + 1] : nil

        return VStack(spacing: 0) {
            // AUTHENTIC SE24 METHOD CODE VIEWER TOOLBAR (All Classic SAP Buttons!)
            HStack(spacing: 5) {
                Button(action: { app.se24ActiveMethod = nil }) { Label("Methods (F3)", systemImage: "arrow.left") }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))

                Button(action: { app.se24EditMode.toggle() }) {
                    Label(app.se24EditMode ? "Display" : "Change", systemImage: app.se24EditMode ? "eyeglasses" : "pencil")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24EditMode))

                Button(action: { _ = app.checkSe24Syntax() }) {
                    Label("Check", systemImage: "checkmark.shield")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    .help("Syntax Check (Ctrl+F2)")

                Button(action: {
                    if app.checkSe24Syntax() {
                        app.saveActiveSe24Edit()
                        app.setStatus("Activated \(obj.name)=>\(methodName) (Active).")
                    }
                }) {
                    Label("Activate", systemImage: "bolt.fill")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24EditMode))
                    .help("Activate (Ctrl+F3)")

                Divider().frame(height: 18)

                Button(action: { app.runWhereUsed(symbol: methodName) }) {
                    Label("Where-Used", systemImage: "arrow.triangle.branch")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))

                Button(action: { app.se24ShowSignature.toggle() }) {
                    Label("Signature", systemImage: "list.bullet.rectangle")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24ShowSignature))
                    .help("Toggle Method Signature (Parameters & Exceptions)")

                Button(action: { app.prettyPrintSe24Editor() }) {
                    Text("Pretty Printer")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    .disabled(!app.se24EditMode)
                    .help("Pretty Printer (Shift+F1)")

                Menu("Pattern") {
                    Button("SELECT ... INTO TABLE") {
                        app.se24EditorText += "\n    SELECT * FROM e070 INTO TABLE @DATA(lt_rows).\n"
                    }
                    Button("WRITE / Output") {
                        app.se24EditorText += "\n    WRITE / 'Output line'.\n"
                    }
                    Button("TRY ... CATCH") {
                        app.se24EditorText += "\n    TRY.\n      \" ...\n    CATCH cx_root INTO DATA(lx_err).\n    ENDTRY.\n"
                    }
                }
                .disabled(!app.se24EditMode)
                .frame(width: 82)

                Divider().frame(height: 18)

                Button(action: { if let p = prevM { app.openSe24Method(p) } }) { Image(systemName: "chevron.left") }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme)).disabled(prevM == nil).help("Previous Method")
                Button(action: { if let n = nextM { app.openSe24Method(n) } }) { Image(systemName: "chevron.right") }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme)).disabled(nextM == nil).help("Next Method")

                Spacer()

                Button(action: {
                    app.se24TestMethod = methodName
                    app.se24ExecResult = nil
                    app.se24TestMode = true
                }) { Label("Test (F8)", systemImage: "play.circle") }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
            }
            .padding(.horizontal, 8).padding(.vertical, 6)
            .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            // Collapsible Authentic SE24 Signature Panel (Parameters + Exceptions)
            if app.se24ShowSignature, let cm = curM, (!cm.parameters.isEmpty || !cm.exceptions.isEmpty) {
                VStack(spacing: 0) {
                    SapTableHeader(columns: [
                        ("Parameter", 200, .leading),
                        ("Kind", 100, .leading),
                        ("Opt.", 44, .center),
                        ("Typing", 115, .leading),
                        ("Associated Type", 240, .leading),
                    ], theme: theme)
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(Array(cm.parameters.enumerated()), id: \.element.id) { idx, p in
                                HStack(spacing: 0) {
                                    SapRowSelector(selected: false, theme: theme)
                                    SapCell(text: p.name, width: 200, theme: theme, bold: true)
                                    SapCell(text: p.kind, width: 100, theme: theme, color: theme.link)
                                    Image(systemName: p.optional ? "checkmark.square.fill" : "square")
                                        .foregroundColor(p.optional ? theme.primary : theme.muted)
                                        .frame(width: 44, height: 23)
                                        .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                    SapCell(text: p.typing, width: 115, theme: theme)
                                    SapCell(text: p.typeName, width: 240, theme: theme, color: theme.link)
                                        .onTapGesture(count: 2) { app.navigateToDefinition(symbol: p.typeName) }
                                        .help("Double-click to open type definition")
                                    Spacer(minLength: 0)
                                }
                                .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                            }
                        }
                    }
                    .frame(maxHeight: 118)
                    .background(theme.card)

                    if !cm.exceptions.isEmpty {
                        HStack {
                            Text("RAISING:").font(.system(size: 11, weight: .bold)).foregroundColor(theme.muted)
                            Text(cm.exceptions.joined(separator: ", "))
                                .font(.system(size: 11.5, weight: .semibold, design: .monospaced)).foregroundColor(theme.red)
                            Spacer()
                        }
                        .padding(.horizontal, 10).padding(.vertical, 4).background(theme.zebra)
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)
                    }
                }
            }

            NativeAbapEditor(text: $app.se24EditorText, isEditable: app.se24EditMode, isDarkMode: app.isDarkMode, jumpToLine: app.editorJumpLine, jumpTick: app.editorJumpTick, onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) })
        }
    }

    private func se24RunnerScreen(_ obj: AbapObject) -> some View {
        let runnable = obj.methods.filter { !$0.code.isEmpty }
        let curM = runnable.first(where: { $0.name == app.se24TestMethod }) ?? runnable.first
        return ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Button(action: { app.se24TestMode = false; app.se24DebugActive = false }) { Label("Back", systemImage: "arrow.left") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Picker("Method", selection: $app.se24TestMethod) {
                        ForEach(runnable) { m in Text(m.name).tag(m.name) }
                    }.frame(width: 300)
                    Button(action: { app.se24DebugActive = false; app.runSe24MethodF8() }) { Label("Execute (F8)", systemImage: "play.fill") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    Button(action: {
                        app.debuggerArmed = true
                        app.runSe24MethodF8()
                    }) { Label("Debug (/h)", systemImage: "ladybug.fill") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se24DebugActive))
                    Spacer()
                }
                if let m = curM {
                    let imps = m.parameters.filter { $0.kind == "IMPORTING" || $0.kind == "CHANGING" }
                    if !imps.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Import Parameters").font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                            ForEach(imps) { p in
                                HStack {
                                    Text(p.name).font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg).frame(width: 180, alignment: .leading)
                                    TextField(p.typeName, text: Binding(
                                        get: { app.se24TestInputs[p.name] ?? "" },
                                        set: { app.se24TestInputs[p.name] = $0 }
                                    ))
                                    .textFieldStyle(.plain)
                                    .font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                                    .padding(.horizontal, 6).padding(.vertical, 4)
                                    .frame(width: 280).background(theme.inputBg)
                                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                    Text(p.typeName).font(.system(size: 11, design: .monospaced)).foregroundColor(theme.muted)
                                }
                            }
                        }
                        .padding(12).background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                    }
                }
                if let res = app.se24ExecResult {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(res.ok ? "Execution Completed (Native Swift + SQLite \(app.db.sqliteVersion))" : "Execution Error")
                                .font(.system(size: 12.5, weight: .bold))
                                .foregroundColor(res.ok ? theme.green : theme.red)
                            Spacer()
                            Text("\(String(format: "%.2f", res.durationMs)) ms · SY-SUBRC=\(res.sySubrc) · SY-DBCNT=\(res.syDbcnt)")
                                .font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.muted)
                        }
                        if let err = res.error { Text(err).foregroundColor(theme.red).font(.system(size: 12, design: .monospaced)) }
                        if !res.writeOutput.isEmpty {
                            Text("ABAP List Output (WRITE)").font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                            Text(res.writeOutput.joined(separator: "\n"))
                                .font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                                .background(theme.zebra).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.gridLine))
                        }
                        if let ret = res.returning {
                            Text("RETURNING: \(ret)").font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg)
                        }
                        if !res.sqlTrace.isEmpty {
                            Text("Native SQLite 3 Trace (\(res.sqlTrace.count))").font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                            ForEach(res.sqlTrace, id: \.self) { q in
                                Text(q).font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.link)
                            }
                        }

                        // INTERACTIVE NEW ABAP DEBUGGER (/h) PANEL
                        if app.se24DebugActive && !res.trace.isEmpty {
                            let idx = min(max(0, app.se24DebugStepIdx), res.trace.count - 1)
                            let curStep = res.trace[idx]
                            let srcLines = (curM?.code ?? "").components(separatedBy: .newlines)
                            VStack(spacing: 0) {
                                HStack(spacing: 6) {
                                    Image(systemName: "ladybug.fill").foregroundColor(theme.red)
                                    Text("New ABAP Debugger (/h)")
                                        .font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                                    Divider().frame(height: 16)
                                    Button("F5 Step") {
                                        if app.se24DebugStepIdx + 1 < res.trace.count { app.se24DebugStepIdx += 1 }
                                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                                        .disabled(idx + 1 >= res.trace.count)
                                    Button("Prev") {
                                        if app.se24DebugStepIdx > 0 { app.se24DebugStepIdx -= 1 }
                                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                        .disabled(idx == 0)
                                    Button("F8 Continue") {
                                        if let bpNext = ((idx + 1)..<res.trace.count).first(where: { app.se24Breakpoints.contains(res.trace[$0].line) }) {
                                            app.se24DebugStepIdx = bpNext
                                        } else {
                                            app.se24DebugStepIdx = res.trace.count - 1
                                        }
                                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                    Button("Reset") { app.se24DebugStepIdx = 0 }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                                    Spacer()
                                    Text("Step \(idx + 1)/\(res.trace.count) · Line \(curStep.line) · SY-SUBRC=\(curStep.sySubrc) · SY-TABIX=\(curStep.syTabix)")
                                        .font(.system(size: 11, design: .monospaced)).foregroundColor(theme.link)
                                }
                                .padding(8).background(theme.shellMid)
                                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                                HSplitView {
                                    // Source Code with Clickable Breakpoint Gutter + Active Execution Line
                                    ScrollView {
                                        VStack(alignment: .leading, spacing: 0) {
                                            ForEach(Array(srcLines.enumerated()), id: \.offset) { lIdx, lineText in
                                                let lineNo = lIdx + 1
                                                let isCurrent = curStep.line == lineNo
                                                let hasBp = app.se24Breakpoints.contains(lineNo)
                                                HStack(spacing: 4) {
                                                    Button(action: {
                                                        if hasBp { app.se24Breakpoints.remove(lineNo) } else { app.se24Breakpoints.insert(lineNo) }
                                                    }) {
                                                        Image(systemName: hasBp ? "circle.fill" : (isCurrent ? "arrowtriangle.right.fill" : "circle"))
                                                            .font(.system(size: 8))
                                                            .foregroundColor(hasBp ? theme.red : (isCurrent ? theme.amber : theme.gridLine))
                                                            .frame(width: 16)
                                                    }.buttonStyle(.plain)
                                                    Text("\(lineNo)").font(.system(size: 10.5, design: .monospaced)).foregroundColor(theme.muted).frame(width: 28, alignment: .trailing)
                                                    Text(lineText).font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.fg)
                                                    Spacer()
                                                }
                                                .padding(.horizontal, 4).padding(.vertical, 2)
                                                .background(isCurrent ? theme.amber.opacity(0.24) : Color.clear)
                                            }
                                        }
                                    }
                                    .frame(minWidth: 360, minHeight: 220, maxHeight: 320).background(theme.inputBg)

                                    // Live Variables & Locals Inspector
                                    VStack(spacing: 0) {
                                        SapTableHeader(columns: [("Variable", 150, .leading), ("Value", 220, .leading)], theme: theme)
                                        ScrollView {
                                            VStack(spacing: 0) {
                                                let sortedVars = curStep.locals.keys.sorted()
                                                ForEach(Array(sortedVars.enumerated()), id: \.element) { vIdx, k in
                                                    HStack(spacing: 0) {
                                                        SapRowSelector(selected: false, theme: theme)
                                                        SapCell(text: k, width: 150, theme: theme, bold: true, color: theme.link)
                                                        SapCell(text: curStep.locals[k] ?? "", width: 220, theme: theme)
                                                        Spacer(minLength: 0)
                                                    }.background(vIdx % 2 == 0 ? theme.card : theme.zebra)
                                                }
                                            }
                                        }
                                    }
                                    .frame(minWidth: 280, minHeight: 220, maxHeight: 320).background(theme.card)
                                }
                            }
                            .overlay(Rectangle().stroke(theme.border, lineWidth: 1))
                        }

                        // Internal Tables Summary
                        if !res.tables.isEmpty {
                            Text("Internal Tables (\(res.tables.count))").font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                            ForEach(res.tables.keys.sorted(), id: \.self) { tname in
                                let trows = res.tables[tname] ?? []
                                Text("\(tname): \(trows.count) row(s)").font(.system(size: 11.5, weight: .semibold, design: .monospaced)).foregroundColor(theme.link)
                            }
                        }
                    }
                    .padding(12).background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                }
            }.padding(16)
        }
    }
}

/* =====================================================================
   SE11 — ABAP DICTIONARY (ADAPTIVE FOR TABL / STRU / DTEL / DOMA / TTYP / DDLS)
   ===================================================================== */
struct Se11View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme
    @State private var activeTab: String = "Main"
    @State private var showAllKindsInBrowser: Bool = false

    var body: some View {
        if !app.se11InObject {
            se11InitialScreen
        } else if let d = app.model.ddic[app.se11InputName.uppercased()] {
            se11ObjectDetailScreen(d)
                .onChange(of: d.name) { _, _ in activeTab = defaultTab(for: d.kind) }
                .onAppear {
                    if !tabsFor(d).contains(activeTab) { activeTab = defaultTab(for: d.kind) }
                }
        }
    }

    private var se11InitialScreen: some View {
        let browserItems = showAllKindsInBrowser
            ? app.model.ddic.keys.sorted()
            : matchingDdic(app.se11Radio)

        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 10) {
                Text("ABAP Dictionary: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(theme.link)
                Divider()
                ForEach([("TABL", "Database table"), ("DATA_TYPE", "Data type (STRU / DTEL / TTYP)"), ("DOMA", "Domain"), ("DDLS", "View / CDS View")], id: \.0) { kind, label in
                    HStack(spacing: 10) {
                        Button(action: { app.se11Radio = kind }) {
                            HStack(spacing: 6) {
                                Image(systemName: app.se11Radio == kind ? "largecircle.fill.circle" : "circle")
                                    .foregroundColor(theme.primary)
                                Text(label).font(.system(size: 12.5)).foregroundColor(theme.fg)
                            }
                        }.buttonStyle(.plain).frame(width: 215, alignment: .leading)

                        if app.se11Radio == kind {
                            TextField("Object name...", text: $app.se11InputName)
                                .textFieldStyle(.plain)
                                .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                .foregroundColor(theme.fg)
                                .padding(.horizontal, 7).padding(.vertical, 4)
                                .frame(width: 260)
                                .background(theme.inputBg)
                                .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                .onSubmit { openSe11() }
                            Menu("F4") {
                                ForEach(matchingDdic(kind), id: \.self) { nm in Button(nm) { app.se11InputName = nm } }
                            }.frame(width: 55)
                        } else {
                            Rectangle().fill(theme.zebra).frame(width: 260, height: 24)
                                .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.gridLine))
                        }
                    }
                }
                HStack(spacing: 8) {
                    Spacer().frame(width: 215)
                    Button(action: openSe11) { Label("Display", systemImage: "eyeglasses") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    Button(action: {
                        let nm = app.se11InputName.trimmingCharacters(in: .whitespaces).uppercased()
                        app.createNewSe11Object(name: nm.isEmpty ? "ZNEW_DDIC_OBJ" : nm, radioKind: app.se11Radio, description: "Created in SE11")
                    }) { Label("Create", systemImage: "plus.square") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Button(action: {
                        let t = app.se11InputName.trimmingCharacters(in: .whitespaces).uppercased()
                        if !t.isEmpty { app.se16TableName = t; app.tcode = .se16n; app.se16ShowResults = false }
                    }) { Label("Contents (SE16N)", systemImage: "tablecells") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                }.padding(.top, 6)
            }
            .padding(16).frame(maxWidth: 660, alignment: .leading)
            .background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))

            // Authentic SAP GUI Table Control listing repository DDIC objects
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text("Repository DDIC Objects (\(browserItems.count)) — Double-click to open")
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundColor(theme.fg)
                    Spacer()
                    Toggle("Show All Types", isOn: $showAllKindsInBrowser)
                        .toggleStyle(.checkbox)
                        .font(.system(size: 11.5))
                        .foregroundColor(theme.fg)
                }
                .padding(.horizontal, 8).padding(.vertical, 5)
                .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                SapTableHeader(columns: [
                    ("Type", 64, .leading),
                    ("Object Name", 250, .leading),
                    ("Ref / Data Type", 180, .leading),
                    ("Short Description", 440, .leading),
                ], theme: theme)

                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(browserItems.enumerated()), id: \.element) { idx, name in
                            let obj = app.model.ddic[name]!
                            let isSel = app.se11InputName.uppercased() == name
                            let refSummary: String = {
                                switch obj.kind {
                                case "DOMA": return obj.length > 0 ? "\(obj.datatype)(\(obj.length))" : obj.datatype
                                case "DTEL": return !obj.domain.isEmpty ? obj.domain : obj.datatype
                                case "TTYP": return obj.rowType
                                case "TABL", "STRU": return "\(obj.fields.count) fields"
                                default: return obj.datatype
                                }
                            }()
                            HStack(spacing: 0) {
                                SapRowSelector(selected: isSel, theme: theme)
                                SapCell(text: obj.kind, width: 64, theme: theme, bold: true, color: theme.primary)
                                SapCell(text: obj.name, width: 250, theme: theme, bold: true, color: theme.link)
                                SapCell(text: refSummary, width: 180, theme: theme, color: theme.muted)
                                SapCell(text: obj.description.isEmpty ? "—" : obj.description, width: 440, theme: theme, mono: false, color: theme.muted)
                                Spacer(minLength: 0)
                            }
                            .background(isSel ? theme.rowSelected : (idx % 2 == 0 ? theme.card : theme.zebra))
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                            .contentShape(Rectangle())
                            .onTapGesture(count: 2) {
                                app.se11InputName = name
                                openSe11()
                            }
                            .onTapGesture { app.se11InputName = name }
                        }
                    }
                }
                .background(theme.card)
            }
            .overlay(Rectangle().stroke(theme.border, lineWidth: 1))
        }
        .padding(14)
    }

    private func se11ObjectDetailScreen(_ d: DdicObject) -> some View {
        let tabs = tabsFor(d)
        let currentTab = tabs.contains(activeTab) ? activeTab : defaultTab(for: d.kind)
        return VStack(spacing: 0) {
            // SE11 Object Header & Toolbar
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Button(action: { app.se11InObject = false }) { Label("Initial Screen", systemImage: "arrow.uturn.left") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Button(action: { app.runWhereUsed(symbol: d.name) }) { Label("Where-Used", systemImage: "arrow.triangle.branch") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    if d.kind == "TABL" {
                        Button(action: { app.se16TableName = d.name; app.tcode = .se16n; app.se16ShowResults = false }) {
                            Label("Contents (SE16N)", systemImage: "tablecells")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    }
                    Spacer()
                    Text("Active").font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.green)
                }

                HStack(spacing: 12) {
                    Text(kindTitle(d.kind))
                        .font(.system(size: 12, weight: .semibold)).foregroundColor(theme.muted)
                    Text(d.name)
                        .font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
                    Text("Short Description:")
                        .font(.system(size: 12)).foregroundColor(theme.muted)
                    Text(d.description.isEmpty ? "—" : d.description)
                        .font(.system(size: 12)).foregroundColor(theme.fg)
                    Spacer()
                }
            }
            .padding(10)
            .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            // Authentic SE11 Horizontal TabStrip
            HStack(spacing: 2) {
                ForEach(tabs, id: \.self) { t in
                    let active = currentTab == t
                    Button(action: { activeTab = t }) {
                        Text(t)
                            .font(.system(size: 12, weight: active ? .bold : .regular))
                            .foregroundColor(active ? theme.link : theme.muted)
                            .padding(.horizontal, 12).padding(.vertical, 6)
                            .background(active ? theme.card : Color.clear)
                            .overlay(
                                VStack(spacing: 0) {
                                    if active { Rectangle().fill(theme.primary).frame(height: 2.5) }
                                    Spacer()
                                }
                            )
                    }.buttonStyle(.plain)
                }
                Spacer()
            }
            .padding(.horizontal, 10)
            .background(theme.shellMid)
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            // Adaptive Content by DDIC Object Type
            Group {
                switch d.kind {
                case "DOMA":
                    se11DomainBody(d, tab: currentTab)
                case "DTEL":
                    se11DataElementBody(d, tab: currentTab)
                case "TTYP":
                    se11TableTypeBody(d, tab: currentTab)
                case "DDLS":
                    NativeAbapEditor(
                        text: .constant(d.ddl),
                        isEditable: false,
                        isDarkMode: app.isDarkMode,
                        onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) }
                    )
                default: // TABL, STRU
                    se11TableOrStructureBody(d, tab: currentTab)
                }
            }
        }
    }

    // MARK: - SE11 Domain (DOMA)
    @ViewBuilder
    private func se11DomainBody(_ d: DdicObject, tab: String) -> some View {
        if tab == "Definition" {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    se11GroupBox("Format") {
                        se11FormRow("Data Type", value: d.datatype.isEmpty ? "—" : d.datatype, mono: true)
                        se11FormRow("No. Characters", value: "\(d.length)", mono: true)
                        se11FormRow("Decimal Places", value: "\(d.decimals)", mono: true)
                    }
                    se11GroupBox("Output Characteristics") {
                        se11FormRow("Output Length", value: "\(d.outputLen > 0 ? d.outputLen : d.length)", mono: true)
                        se11CheckRow("Sign", checked: d.signFlag)
                        se11CheckRow("Lower Case", checked: d.lowercase)
                    }
                    if !d.valueTable.isEmpty {
                        se11GroupBox("Value Table") {
                            HStack(spacing: 10) {
                                Text("Value Table").font(.system(size: 12)).foregroundColor(theme.muted).frame(width: 150, alignment: .leading)
                                Text(d.valueTable)
                                    .font(.system(size: 12, weight: .bold, design: .monospaced)).foregroundColor(theme.link)
                                    .padding(.horizontal, 8).padding(.vertical, 3)
                                    .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                    .onTapGesture(count: 2) { app.navigateToDefinition(symbol: d.valueTable) }
                                    .help("Double-click to open Value Table")
                                Spacer()
                            }
                        }
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
            }.background(theme.card)
        } else if tab == "Value Range" {
            VStack(spacing: 0) {
                HStack {
                    Text("Single Values / Fixed Values (\(d.fixedValues.count))")
                        .font(.system(size: 12, weight: .bold)).foregroundColor(theme.link)
                    Spacer()
                }
                .padding(.horizontal, 10).padding(.vertical, 6).background(theme.zebra)
                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)

                SapTableHeader(columns: [
                    ("Fix.Val.", 180, .leading),
                    ("Upper Limit", 160, .leading),
                    ("Short Description", 440, .leading),
                ], theme: theme)
                ScrollView {
                    VStack(spacing: 0) {
                        if d.fixedValues.isEmpty {
                            Text("No fixed values defined on domain \(d.name).")
                                .font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                        } else {
                            ForEach(Array(d.fixedValues.enumerated()), id: \.element.id) { idx, fv in
                                HStack(spacing: 0) {
                                    SapRowSelector(selected: false, theme: theme)
                                    SapCell(text: fv.low.isEmpty ? "(initial)" : fv.low, width: 180, theme: theme, bold: true, color: theme.link)
                                    SapCell(text: fv.high, width: 160, theme: theme)
                                    SapCell(text: fv.desc.isEmpty ? "—" : fv.desc, width: 440, theme: theme, mono: false)
                                    Spacer(minLength: 0)
                                }
                                .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                            }
                        }
                    }
                }.background(theme.card)
            }
        } else {
            se11PropertiesBody(d)
        }
    }

    // MARK: - SE11 Data Element (DTEL)
    @ViewBuilder
    private func se11DataElementBody(_ d: DdicObject, tab: String) -> some View {
        if tab == "Data Type" {
            let domObj = !d.domain.isEmpty ? app.model.ddic[d.domain] : nil
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    se11GroupBox("Elementary Type") {
                        HStack(spacing: 10) {
                            Text("Domain").font(.system(size: 12)).foregroundColor(theme.muted).frame(width: 150, alignment: .leading)
                            if !d.domain.isEmpty {
                                Text(d.domain)
                                    .font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.link)
                                    .padding(.horizontal, 8).padding(.vertical, 3)
                                    .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                    .onTapGesture(count: 2) { app.navigateToDefinition(symbol: d.domain) }
                                    .help("Double-click to open Domain \(d.domain)")
                                if let dom = domObj {
                                    Text(dom.description).font(.system(size: 12)).foregroundColor(theme.muted)
                                }
                            } else {
                                Text("(Built-in Type)").font(.system(size: 12)).foregroundColor(theme.muted)
                            }
                            Spacer()
                        }
                        se11FormRow("Data Type", value: d.datatype.isEmpty ? "—" : d.datatype, mono: true)
                        se11FormRow("Length", value: d.length > 0 ? "\(d.length)" : "—", mono: true)
                        se11FormRow("Decimal Places", value: "\(d.decimals)", mono: true)
                        se11FormRow("Output Length", value: d.outputLen > 0 ? "\(d.outputLen)" : (d.length > 0 ? "\(d.length)" : "—"), mono: true)
                        se11FormRow("Reference Kind", value: d.refKind == "D" ? "D — Domain" : (d.refKind.isEmpty ? "—" : d.refKind))
                    }

                    if let dom = domObj, !dom.fixedValues.isEmpty {
                        se11GroupBox("Domain Fixed Values (\(dom.fixedValues.count)) — Double-click domain above to edit") {
                            VStack(spacing: 0) {
                                SapTableHeader(columns: [
                                    ("Fix.Val.", 160, .leading),
                                    ("Short Description", 380, .leading),
                                ], theme: theme)
                                ForEach(Array(dom.fixedValues.enumerated()), id: \.element.id) { idx, fv in
                                    HStack(spacing: 0) {
                                        SapRowSelector(selected: false, theme: theme)
                                        SapCell(text: fv.low.isEmpty ? "(initial)" : fv.low, width: 160, theme: theme, bold: true, color: theme.link)
                                        SapCell(text: fv.desc, width: 380, theme: theme, mono: false)
                                        Spacer(minLength: 0)
                                    }
                                    .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                }
                            }.overlay(Rectangle().stroke(theme.border, lineWidth: 1))
                        }
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
            }.background(theme.card)
        } else if tab == "Field Label" {
            VStack(spacing: 0) {
                SapTableHeader(columns: [
                    ("Label Type", 140, .leading),
                    ("Length", 72, .trailing),
                    ("Field Label", 420, .leading),
                ], theme: theme)
                VStack(spacing: 0) {
                    let rows: [(String, String, String)] = [
                        ("Short", d.scrLen1, d.scrTextS),
                        ("Medium", d.scrLen2, d.scrTextM),
                        ("Long", d.scrLen3, d.scrTextL),
                        ("Heading", d.headLen, d.repText),
                    ]
                    ForEach(Array(rows.enumerated()), id: \.offset) { idx, r in
                        HStack(spacing: 0) {
                            SapRowSelector(selected: false, theme: theme)
                            SapCell(text: r.0, width: 140, theme: theme, bold: true, mono: false)
                            SapCell(text: r.1.isEmpty ? "—" : r.1, width: 72, theme: theme, align: .trailing)
                            SapCell(text: r.2.isEmpty ? "—" : r.2, width: 420, theme: theme, mono: false)
                            Spacer(minLength: 0)
                        }
                        .background(idx % 2 == 0 ? theme.card : theme.zebra)
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                    }
                }
                Spacer()
            }.background(theme.card)
        } else {
            se11PropertiesBody(d)
        }
    }

    // MARK: - SE11 Table Type (TTYP)
    @ViewBuilder
    private func se11TableTypeBody(_ d: DdicObject, tab: String) -> some View {
        let rowObj = !d.rowType.isEmpty ? app.model.ddic[d.rowType] : nil
        if tab == "Line Type" {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    se11GroupBox("Line Type") {
                        HStack(spacing: 10) {
                            Text("Line Type").font(.system(size: 12)).foregroundColor(theme.muted).frame(width: 150, alignment: .leading)
                            Text(d.rowType.isEmpty ? "—" : d.rowType)
                                .font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.link)
                                .padding(.horizontal, 8).padding(.vertical, 3)
                                .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                .onTapGesture(count: 2) { if !d.rowType.isEmpty { app.navigateToDefinition(symbol: d.rowType) } }
                                .help("Double-click to open Line Type \(d.rowType)")
                            if let ro = rowObj {
                                Text("(\(ro.kind)) \(ro.description)").font(.system(size: 12)).foregroundColor(theme.muted)
                            }
                            Spacer()
                        }
                        se11FormRow("Row Kind", value: rowKindLabel(d.rowKind))
                        se11FormRow("Data Type", value: d.datatype, mono: true)
                    }

                    if let ro = rowObj, !ro.fields.isEmpty {
                        se11GroupBox("Line Type Components (\(ro.name) — \(ro.fields.count) fields)") {
                            VStack(spacing: 0) {
                                SapTableHeader(columns: [
                                    ("Component", 190, .leading),
                                    ("Component Type", 200, .leading),
                                    ("Data Type", 85, .leading),
                                    ("Length", 65, .trailing),
                                    ("Short Description", 300, .leading),
                                ], theme: theme)
                                ForEach(Array(ro.fields.enumerated()), id: \.element.id) { idx, f in
                                    HStack(spacing: 0) {
                                        SapRowSelector(selected: false, theme: theme)
                                        SapCell(text: f.name, width: 190, theme: theme, bold: true)
                                        SapCell(text: f.rollname.isEmpty ? "—" : f.rollname, width: 200, theme: theme, color: theme.link)
                                            .onTapGesture(count: 2) { if !f.rollname.isEmpty { app.navigateToDefinition(symbol: f.rollname) } }
                                            .help("Double-click to open \(f.rollname)")
                                        SapCell(text: f.datatype.isEmpty ? "—" : f.datatype, width: 85, theme: theme)
                                        SapCell(text: f.length > 0 ? "\(f.length)" : "—", width: 65, theme: theme, align: .trailing)
                                        SapCell(text: f.description.isEmpty ? "—" : f.description, width: 300, theme: theme, mono: false, color: theme.muted)
                                        Spacer(minLength: 0)
                                    }
                                    .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                }
                            }.overlay(Rectangle().stroke(theme.border, lineWidth: 1))
                        }
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
            }.background(theme.card)
        } else if tab == "Initialization and Access" {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    se11GroupBox("Access Mode") {
                        se11FormRow("Access Mode", value: accessModeLabel(d.accessMode))
                    }
                    se11GroupBox("Key") {
                        se11FormRow("Key Definition", value: keyDefLabel(d.keyDef))
                        se11FormRow("Key Category", value: keyKindLabel(d.keyKind))
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
            }.background(theme.card)
        } else {
            se11PropertiesBody(d)
        }
    }

    // MARK: - SE11 Table (TABL) & Structure (STRU)
    @ViewBuilder
    private func se11TableOrStructureBody(_ d: DdicObject, tab: String) -> some View {
        if tab == "Fields" || tab == "Components" {
            VStack(spacing: 0) {
                SapTableHeader(columns: [
                    (d.kind == "STRU" ? "Component" : "Field", 195, .leading),
                    ("Key", 44, .center),
                    ("Init.", 44, .center),
                    (d.kind == "STRU" ? "Component Type" : "Data Element", 205, .leading),
                    ("Data Type", 82, .leading),
                    ("Length", 64, .trailing),
                    ("Short Description", 300, .leading),
                ], theme: theme)

                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(d.fields.enumerated()), id: \.element.id) { idx, f in
                            HStack(spacing: 0) {
                                SapRowSelector(selected: false, theme: theme)
                                SapCell(text: f.name, width: 195, theme: theme, bold: true)
                                Image(systemName: f.isKey ? "checkmark.square.fill" : "square")
                                    .foregroundColor(f.isKey ? theme.primary : theme.muted)
                                    .frame(width: 44, height: 23)
                                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                Image(systemName: (f.notNull || f.isKey) ? "checkmark.square.fill" : "square")
                                    .foregroundColor((f.notNull || f.isKey) ? theme.primary : theme.muted)
                                    .frame(width: 44, height: 23)
                                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                SapCell(text: f.rollname.isEmpty ? "—" : f.rollname, width: 205, theme: theme, color: theme.link)
                                    .onTapGesture(count: 2) { if !f.rollname.isEmpty { app.navigateToDefinition(symbol: f.rollname) } }
                                    .help("Double-click to open definition")
                                SapCell(text: f.datatype.isEmpty ? "—" : f.datatype, width: 82, theme: theme)
                                SapCell(text: f.length > 0 ? "\(f.length)" : "—", width: 64, theme: theme, align: .trailing)
                                SapCell(text: f.description.isEmpty ? "—" : f.description, width: 300, theme: theme, mono: false, color: theme.muted)
                                Spacer(minLength: 0)
                            }
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                        }
                    }
                }.background(theme.card)
            }
        } else if tab == "Delivery and Maintenance" {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    se11GroupBox("Delivery and Maintenance") {
                        se11FormRow("Delivery Class", value: d.deliveryClass.isEmpty ? "—" : d.deliveryClass, mono: true)
                        se11FormRow("Data Class (TABART)", value: d.tabArt.isEmpty ? "—" : d.tabArt, mono: true)
                        se11FormRow("Size Category (TABKAT)", value: d.tabKat.isEmpty ? "—" : d.tabKat, mono: true)
                        se11FormRow("Buffering", value: d.bufAllow == "N" ? "N — Buffering not allowed" : (d.bufAllow.isEmpty ? "—" : d.bufAllow))
                        se11FormRow("Enhancement Category", value: d.exClass.isEmpty ? "—" : d.exClass, mono: true)
                    }
                }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
            }.background(theme.card)
        } else if tab == "Indexes" {
            VStack(spacing: 0) {
                SapTableHeader(columns: [
                    ("Index", 90, .leading),
                    ("Fields", 280, .leading),
                    ("Short Description", 400, .leading),
                ], theme: theme)
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(d.indexes.enumerated()), id: \.element.id) { idx, ix in
                            HStack(spacing: 0) {
                                SapRowSelector(selected: false, theme: theme)
                                SapCell(text: ix.name, width: 90, theme: theme, bold: true, color: theme.link)
                                SapCell(text: ix.fields.joined(separator: ", "), width: 280, theme: theme)
                                SapCell(text: ix.description, width: 400, theme: theme, mono: false, color: theme.muted)
                                Spacer(minLength: 0)
                            }
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                        }
                    }
                }.background(theme.card)
            }
        } else if tab == "DDL / Source" {
            NativeAbapEditor(
                text: .constant(d.ddl),
                isEditable: false,
                isDarkMode: app.isDarkMode,
                onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) }
            )
        } else {
            se11PropertiesBody(d)
        }
    }

    // MARK: - SE11 Shared Helpers
    private func se11PropertiesBody(_ d: DdicObject) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                se11GroupBox("Object Attributes") {
                    se11FormRow("Object Name", value: d.name, mono: true)
                    se11FormRow("Object Type", value: "\(d.kind) (\(kindTitle(d.kind)))")
                    se11FormRow("Description", value: d.description.isEmpty ? "—" : d.description)
                    se11FormRow("Source File", value: d.filePath, mono: true)
                }
            }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
        }.background(theme.card)
    }

    private func se11GroupBox<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.system(size: 12, weight: .bold)).foregroundColor(theme.link)
            Divider()
            content()
        }
        .padding(12)
        .frame(maxWidth: 760, alignment: .leading)
        .background(theme.zebra.opacity(0.45))
        .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border, lineWidth: 1))
    }

    private func se11FormRow(_ label: String, value: String, mono: Bool = false) -> some View {
        HStack(spacing: 10) {
            Text(label).font(.system(size: 12)).foregroundColor(theme.muted).frame(width: 150, alignment: .leading)
            Text(value)
                .font(mono ? .system(size: 12, weight: .semibold, design: .monospaced) : .system(size: 12))
                .foregroundColor(theme.fg)
                .padding(.horizontal, 8).padding(.vertical, 3)
                .frame(minWidth: 120, alignment: .leading)
                .background(theme.inputBg)
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.gridLine, lineWidth: 1))
            Spacer()
        }
    }

    private func se11CheckRow(_ label: String, checked: Bool) -> some View {
        HStack(spacing: 10) {
            Text(label).font(.system(size: 12)).foregroundColor(theme.muted).frame(width: 150, alignment: .leading)
            Image(systemName: checked ? "checkmark.square.fill" : "square")
                .foregroundColor(checked ? theme.primary : theme.muted)
            Text(checked ? "Enabled" : "No").font(.system(size: 12)).foregroundColor(theme.fg)
            Spacer()
        }
    }

    private func tabsFor(_ d: DdicObject) -> [String] {
        switch d.kind {
        case "DOMA": return ["Definition", "Value Range", "Properties"]
        case "DTEL": return ["Data Type", "Field Label", "Properties"]
        case "TTYP": return ["Line Type", "Initialization and Access", "Properties"]
        case "DDLS": return ["DDL Source"]
        case "STRU":
            var t = ["Components"]
            if !d.ddl.isEmpty { t.append("DDL / Source") }
            t.append("Properties")
            return t
        default: // TABL
            var t = ["Fields", "Delivery and Maintenance"]
            if !d.indexes.isEmpty { t.append("Indexes") }
            if !d.ddl.isEmpty { t.append("DDL / Source") }
            t.append("Properties")
            return t
        }
    }

    private func defaultTab(for kind: String) -> String {
        switch kind {
        case "DOMA": return "Definition"
        case "DTEL": return "Data Type"
        case "TTYP": return "Line Type"
        case "DDLS": return "DDL Source"
        case "STRU": return "Components"
        default: return "Fields"
        }
    }

    private func kindTitle(_ kind: String) -> String {
        switch kind {
        case "DOMA": return "Domain"
        case "DTEL": return "Data Element"
        case "TTYP": return "Table Type"
        case "STRU": return "Structure"
        case "TABL": return "Transparent Table"
        case "DDLS": return "CDS View / DDL Source"
        default: return kind
        }
    }

    private func rowKindLabel(_ rk: String) -> String {
        switch rk {
        case "S": return "S — Structure"
        case "E": return "E — Data Element"
        case "L": return "L — Table Type"
        case "R": return "R — Reference Type"
        default: return rk.isEmpty ? "—" : rk
        }
    }

    private func accessModeLabel(_ am: String) -> String {
        switch am {
        case "T": return "T — Standard Table"
        case "S": return "S — Sorted Table"
        case "H": return "H — Hashed Table"
        case "I": return "I — Index Table"
        case "A": return "A — Any Table"
        default: return am.isEmpty ? "—" : am
        }
    }

    private func keyDefLabel(_ kd: String) -> String {
        switch kd {
        case "D": return "D — Default Key"
        case "G": return "G — Standard Key"
        case "K": return "K — Key Components"
        case "R": return "R — Entire Row"
        default: return kd.isEmpty ? "—" : kd
        }
    }

    private func keyKindLabel(_ kk: String) -> String {
        switch kk {
        case "N": return "N — Non-Unique"
        case "U": return "U — Unique"
        case "G": return "G — Not Specified (Generic)"
        default: return kk.isEmpty ? "—" : kk
        }
    }

    private func matchingDdic(_ kind: String) -> [String] {
        app.model.ddic.values.filter {
            kind == "DATA_TYPE" ? ($0.kind == "STRU" || $0.kind == "DTEL" || $0.kind == "TTYP") : $0.kind == kind
        }.map(\.name).sorted()
    }

    private func openSe11() {
        let k = app.se11InputName.trimmingCharacters(in: .whitespaces).uppercased()
        if let d = app.model.ddic[k] {
            app.se11InputName = k
            activeTab = defaultTab(for: d.kind)
            app.se11InObject = true
            app.setStatus("Displayed \(kindTitle(d.kind)) \(k).")
        } else {
            app.setStatus("Dictionary object \(k) not found.", error: true)
        }
    }
}

/* =====================================================================
   SE16N — GENERAL TABLE DISPLAY (SAP CRITERIA GRID + ALV GRID + SQLITE)
   ===================================================================== */
struct Se16nView: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme
    @State private var selectedRowIdx: Int = -1

    var body: some View {
        let tables = app.db.listTableNames()
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text("Table:").font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                Picker("", selection: $app.se16TableName) {
                    ForEach(tables, id: \.self) { t in Text(t).tag(t) }
                }.labelsHidden().frame(width: 220)
                Text("Max. No. of Hits:").font(.system(size: 12)).foregroundColor(theme.muted)
                TextField("500", text: $app.se16MaxHits)
                    .textFieldStyle(.plain).font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                    .padding(.horizontal, 6).padding(.vertical, 3).frame(width: 65)
                    .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                Button(action: runSe16nQuery) { Label("Execute (F8)", systemImage: "play.fill") }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                Button(app.se16EditMode ? "&SAP_EDIT: ON" : "&SAP_EDIT") {
                    app.se16EditMode.toggle()
                    app.setStatus(app.se16EditMode ? "SE16N &SAP_EDIT activated." : "SE16N &SAP_EDIT deactivated.")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se16EditMode))
                Button(app.se16ShowSql ? "Selection Criteria" : "SQLite SQL Console") { app.se16ShowSql.toggle() }
                    .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                if let seed = app.model.sandboxSeedJson {
                    Button("Reset Seed DB") {
                        let cnt = app.db.loadSeedJson(seed)
                        app.setStatus("Reloaded \(cnt) table(s) from hana-seed.json.")
                        if app.se16ShowResults { runSe16nQuery() }
                    }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                }
                Spacer()
            }
            .padding(10)
            .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            if app.se16ShowSql {
                VStack(alignment: .leading, spacing: 8) {
                    TextEditor(text: $app.se16SqlText)
                        .font(.system(size: 12.5, design: .monospaced))
                        .frame(height: 90)
                        .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                    HStack {
                        Button("Run Native SQLite SQL") {
                            let r = app.db.executeSql(app.se16SqlText)
                            app.se16SqlResult = r
                            app.setStatus(r.message, error: r.error != nil)
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                        Button("SHOW TABLES") { app.se16SqlText = "SHOW TABLES"; app.se16SqlResult = app.db.executeSql("SHOW TABLES") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    }
                    if let res = app.se16SqlResult {
                        alvGrid(res)
                    }
                }.padding(12).background(theme.card)
            } else if app.se16ShowResults, let res = app.se16SqlResult {
                VStack(spacing: 0) {
                    HStack(spacing: 8) {
                        Button("Back to Selection Criteria") { app.se16ShowResults = false }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        if app.se16EditMode {
                            Button(action: {
                                let cols = res.columns
                                guard !cols.isEmpty else { return }
                                let colList = cols.map { "\"\($0)\"" }.joined(separator: ", ")
                                let vals = cols.map { c in c == "MANDT" ? "'800'" : "'NEW_\(Int.random(in: 100...999))'" }.joined(separator: ", ")
                                let ins = app.db.executeSql("INSERT INTO \"\(app.se16TableName)\" (\(colList)) VALUES (\(vals))")
                                app.setStatus(ins.message, error: ins.error != nil)
                                runSe16nQuery()
                            }) { Label("Insert Row", systemImage: "plus.rectangle") }
                                .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))

                            Button(action: {
                                guard selectedRowIdx >= 0 && selectedRowIdx < res.rows.count, let firstCol = res.columns.first else {
                                    app.setStatus("Select a row first to delete.", error: true); return
                                }
                                let row = res.rows[selectedRowIdx]
                                let val = (row[firstCol] ?? "").replacingOccurrences(of: "'", with: "''")
                                let del = app.db.executeSql("DELETE FROM \"\(app.se16TableName)\" WHERE \"\(firstCol)\" = '\(val)'")
                                app.setStatus(del.message, error: del.error != nil)
                                runSe16nQuery()
                            }) { Label("Delete Row", systemImage: "trash") }
                                .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        }
                        Button(action: {
                            var lines = [res.columns.joined(separator: ",")]
                            for row in res.rows {
                                lines.append(res.columns.map { "\"\((row[$0] ?? "").replacingOccurrences(of: "\"", with: "\"\""))\"" }.joined(separator: ","))
                            }
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(lines.joined(separator: "\n"), forType: .string)
                            app.setStatus("Copied \(res.rows.count) row(s) as CSV to clipboard.")
                        }) { Label("Export CSV", systemImage: "square.and.arrow.up") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        Text(res.message).font(.system(size: 12)).foregroundColor(theme.muted)
                        Spacer()
                    }
                    .padding(8).background(theme.shellTop)
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)
                    alvGrid(res)
                }.background(theme.card)
            } else {
                let cols = app.db.executeSql("PRAGMA table_info(\"\(app.se16TableName)\")").rows.compactMap { $0["NAME"] }
                SapTableHeader(columns: [
                    ("Field Name", 220, .leading),
                    ("From Value", 230, .leading),
                    ("To Value", 230, .leading),
                    ("Technical Name", 180, .leading),
                ], theme: theme)
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(cols.enumerated()), id: \.element) { idx, c in
                            HStack(spacing: 0) {
                                SapRowSelector(selected: false, theme: theme)
                                SapCell(text: c, width: 220, theme: theme, bold: true)
                                TextField("", text: Binding(get: { app.se16FromFilters[c] ?? "" }, set: { app.se16FromFilters[c] = $0 }))
                                    .textFieldStyle(.plain).font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.fg)
                                    .padding(.horizontal, 6).frame(width: 230, height: 23)
                                    .background(theme.inputBg)
                                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                TextField("", text: Binding(get: { app.se16ToFilters[c] ?? "" }, set: { app.se16ToFilters[c] = $0 }))
                                    .textFieldStyle(.plain).font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.fg)
                                    .padding(.horizontal, 6).frame(width: 230, height: 23)
                                    .background(theme.inputBg)
                                    .overlay(Rectangle().frame(width: 1).foregroundColor(theme.gridLine), alignment: .trailing)
                                SapCell(text: c, width: 180, theme: theme, color: theme.muted)
                                Spacer(minLength: 0)
                            }
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                        }
                    }
                }.background(theme.card)
            }
        }
    }

    private func runSe16nQuery() {
        var clauses: [String] = []
        for (col, from) in app.se16FromFilters where !from.trimmingCharacters(in: .whitespaces).isEmpty {
            let safe = from.replacingOccurrences(of: "'", with: "''")
            if let to = app.se16ToFilters[col], !to.trimmingCharacters(in: .whitespaces).isEmpty {
                let safeTo = to.replacingOccurrences(of: "'", with: "''")
                clauses.append("\"\(col)\" BETWEEN '\(safe)' AND '\(safeTo)'")
            } else if safe.contains("*") {
                clauses.append("\"\(col)\" LIKE '\(safe.replacingOccurrences(of: "*", with: "%"))'")
            } else {
                clauses.append("\"\(col)\" = '\(safe)'")
            }
        }
        let wherePart = clauses.isEmpty ? "" : " WHERE " + clauses.joined(separator: " AND ")
        let limit = Int(app.se16MaxHits) ?? 500
        let sql = "SELECT * FROM \"\(app.se16TableName)\"\(wherePart) LIMIT \(limit)"
        let res = app.db.executeSql(sql)
        app.se16SqlResult = res
        app.se16ShowResults = true
        selectedRowIdx = -1
        app.setStatus(res.message, error: res.error != nil)
    }

    private func alvGrid(_ res: SqlQueryResult) -> some View {
        ScrollView([.horizontal, .vertical]) {
            VStack(alignment: .leading, spacing: 0) {
                SapTableHeader(columns: res.columns.map { ($0, CGFloat(155), Alignment.leading) }, theme: theme)
                ForEach(Array(res.rows.enumerated()), id: \.offset) { idx, row in
                    let isSel = selectedRowIdx == idx
                    HStack(spacing: 0) {
                        SapRowSelector(selected: isSel, theme: theme)
                        ForEach(res.columns, id: \.self) { c in
                            SapCell(text: row[c] ?? "", width: 155, theme: theme)
                        }
                    }
                    .background(isSel ? theme.rowSelected : (idx % 2 == 0 ? theme.card : theme.zebra))
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                    .contentShape(Rectangle())
                    .onTapGesture { selectedRowIdx = idx }
                }
            }
        }
    }
}

/* =====================================================================
   SE38 / SE09 / SE80 / SAP EASY ACCESS
   ===================================================================== */
struct Se38View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var body: some View {
        let progs = app.model.oo.values.filter { $0.kind == "PROG" }.map(\.name).sorted()
        if !app.se38InObject {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("ABAP Editor: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(theme.link)
                    Divider()
                    HStack {
                        Text("Program").foregroundColor(theme.fg).frame(width: 90, alignment: .leading)
                        TextField("ZREP_...", text: $app.se38InputName)
                            .textFieldStyle(.plain).font(.system(size: 12.5, design: .monospaced)).foregroundColor(theme.fg)
                            .padding(.horizontal, 6).padding(.vertical, 4).frame(width: 280)
                            .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                        Menu("F4") { ForEach(progs, id: \.self) { p in Button(p) { app.se38InputName = p } } }.frame(width: 55)
                    }
                    HStack(spacing: 8) {
                        Spacer().frame(width: 90)
                        Button("Display") { openProg(edit: false) }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                        Button("Change") { openProg(edit: true) }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        Button("Create") {
                            let nm = app.se38InputName.trimmingCharacters(in: .whitespaces).uppercased()
                            app.createNewSe38Program(name: nm.isEmpty ? "ZREP_NEW_REPORT" : nm, description: "Created in SE38")
                        }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    }
                }.padding(18).frame(maxWidth: 560, alignment: .leading).background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                Spacer()
            }.padding(16)
        } else {
            VStack(spacing: 0) {
                HStack {
                    Button("Initial Screen") { app.se38InObject = false }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Button("Execute (F8)") { app.se38ExecResult = app.db.executeAbap(code: app.se38EditorText, inputs: [:]) }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    Spacer()
                }.padding(8).background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
                NativeAbapEditor(text: $app.se38EditorText, isEditable: app.se38EditMode, isDarkMode: app.isDarkMode, jumpToLine: app.editorJumpLine, jumpTick: app.editorJumpTick, onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) })
                if let r = app.se38ExecResult, !r.writeOutput.isEmpty {
                    Text(r.writeOutput.joined(separator: "\n")).font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                        .padding(10).frame(maxWidth: .infinity, alignment: .leading).background(theme.card)
                }
            }
        }
    }
    private func openProg(edit: Bool) {
        let k = app.se38InputName.uppercased()
        if let p = app.model.oo[k] { app.se38EditorText = p.fullSource; app.se38EditMode = edit; app.se38InObject = true }
        else { app.setStatus("Program \(k) not found.", error: true) }
    }
}

struct Se09View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var body: some View {
        let e070 = app.db.executeSql("SELECT TRKORR, TRFUNCTION, TRSTATUS, AS4USER, STRKORR FROM E070").rows
        let e07t = Dictionary(uniqueKeysWithValues: app.db.executeSql("SELECT TRKORR, AS4TEXT FROM E07T").rows.map { ($0["TRKORR"] ?? "", $0["AS4TEXT"] ?? "") })
        VStack(spacing: 0) {
            SapTableHeader(columns: [
                ("Request / Task", 150, .leading),
                ("Type", 60, .center),
                ("Status", 95, .leading),
                ("Owner", 105, .leading),
                ("Short Description", 460, .leading),
            ], theme: theme)
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(Array(e070.enumerated()), id: \.offset) { idx, r in
                        let tr = r["TRKORR"] ?? ""
                        let isTask = !(r["STRKORR"] ?? "").isEmpty
                        HStack(spacing: 0) {
                            SapRowSelector(selected: false, theme: theme)
                            SapCell(text: (isTask ? "  ↳ " : "") + tr, width: 150, theme: theme, bold: !isTask, color: theme.link)
                            SapCell(text: r["TRFUNCTION"] ?? "", width: 60, theme: theme, align: .center)
                            SapCell(text: r["TRSTATUS"] == "R" ? "Released" : "Modifiable", width: 95, theme: theme, bold: true, mono: false, color: r["TRSTATUS"] == "R" ? theme.green : theme.amber)
                            SapCell(text: r["AS4USER"] ?? "", width: 105, theme: theme)
                            SapCell(text: e07t[tr] ?? "—", width: 460, theme: theme, mono: false, color: theme.muted)
                            Spacer(minLength: 0)
                        }
                        .background(idx % 2 == 0 ? theme.card : theme.zebra)
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                    }
                }
            }.background(theme.card)
        }
    }
}

struct Se80View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme
    @State private var expandedGroups: Set<String> = ["CLAS", "INTF", "PROG", "DDIC", "TABL", "STRU", "TTYP", "DTEL", "DOMA", "DDLS"]
    @State private var expandedClasses: Set<String> = []
    @State private var scopeFilter: String = "ALL" // ALL | OO | DDIC | PROG

    private var q: String { app.se80Filter.trimmingCharacters(in: .whitespaces).uppercased() }

    private func matches(_ s: String) -> Bool { q.isEmpty || s.uppercased().contains(q) }

    var body: some View {
        let classes = app.model.oo.values.filter { $0.kind == "CLAS" && (matches($0.name) || $0.methods.contains(where: { matches($0.name) })) }.sorted { $0.name < $1.name }
        let intfs = app.model.oo.values.filter { $0.kind == "INTF" && (matches($0.name) || $0.methods.contains(where: { matches($0.name) })) }.sorted { $0.name < $1.name }
        let progs = app.model.oo.values.filter { $0.kind == "PROG" && matches($0.name) }.sorted { $0.name < $1.name }
        let ddicByKind: (String) -> [DdicObject] = { k in
            app.model.ddic.values.filter { $0.kind == k && matches($0.name) }.sorted { $0.name < $1.name }
        }
        let tabls = ddicByKind("TABL")
        let strus = ddicByKind("STRU")
        let ttyps = ddicByKind("TTYP")
        let dtels = ddicByKind("DTEL")
        let domas = ddicByKind("DOMA")
        let ddlss = ddicByKind("DDLS")
        let totalDdic = tabls.count + strus.count + ttyps.count + dtels.count + domas.count + ddlss.count

        HSplitView {
            // LEFT PANE: Authentic SAP SE80 Repository Browser Tree
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 6) {
                        Image(systemName: "folder.fill.badge.gearshape").foregroundColor(theme.primary)
                        Text("Repository Browser")
                            .font(.system(size: 12, weight: .bold)).foregroundColor(theme.fg)
                        Spacer()
                        Button(action: {
                            expandedGroups = ["CLAS", "INTF", "PROG", "DDIC", "TABL", "STRU", "TTYP", "DTEL", "DOMA", "DDLS"]
                        }) { Image(systemName: "plus.square") }
                            .buttonStyle(.plain).foregroundColor(theme.muted).help("Expand All")
                        Button(action: {
                            expandedGroups.removeAll()
                            expandedClasses.removeAll()
                        }) { Image(systemName: "minus.square") }
                            .buttonStyle(.plain).foregroundColor(theme.muted).help("Collapse All")
                    }

                    Picker("", selection: $scopeFilter) {
                        Text("Package (All Objects)").tag("ALL")
                        Text("Classes & Interfaces").tag("OO")
                        Text("Dictionary Objects").tag("DDIC")
                        Text("Programs").tag("PROG")
                    }
                    .labelsHidden()

                    HStack(spacing: 4) {
                        Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundColor(theme.muted)
                        TextField("Filter objects or methods...", text: $app.se80Filter)
                            .textFieldStyle(.plain).font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.fg)
                        if !app.se80Filter.isEmpty {
                            Button(action: { app.se80Filter = "" }) {
                                Image(systemName: "xmark.circle.fill").font(.system(size: 11)).foregroundColor(theme.muted)
                            }.buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 6).padding(.vertical, 4)
                    .background(theme.inputBg)
                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                }
                .padding(8)
                .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                ScrollView {
                    VStack(alignment: .leading, spacing: 1) {
                        // 1. CLASSES (Expandable -> Methods / Attributes / Interfaces)
                        if (scopeFilter == "ALL" || scopeFilter == "OO") && !classes.isEmpty {
                            se80FolderHeader(id: "CLAS", title: "Classes", count: classes.count, icon: "cube.box.fill", color: theme.primary, indent: 0)
                            if expandedGroups.contains("CLAS") {
                                ForEach(classes) { cls in
                                    let clsExp = expandedClasses.contains(cls.name) || !q.isEmpty
                                    let sel = app.se80SelectedNode == "CLAS:\(cls.name)"
                                    HStack(spacing: 4) {
                                        Button(action: { toggleClass(cls.name) }) {
                                            Image(systemName: clsExp ? "chevron.down" : "chevron.right")
                                                .font(.system(size: 9, weight: .bold))
                                                .foregroundColor(theme.muted)
                                                .frame(width: 12)
                                        }.buttonStyle(.plain)
                                        Image(systemName: "cube.box").font(.system(size: 11)).foregroundColor(theme.link)
                                        Text(cls.name).font(.system(size: 11.5, weight: sel ? .bold : .regular, design: .monospaced)).foregroundColor(theme.fg).lineLimit(1)
                                        Spacer()
                                        Text("\(cls.methods.count)").font(.system(size: 10, design: .monospaced)).foregroundColor(theme.muted)
                                    }
                                    .padding(.leading, 14).padding(.trailing, 6).padding(.vertical, 3)
                                    .background(sel ? theme.rowSelected : Color.clear)
                                    .contentShape(Rectangle())
                                    .onTapGesture { openOoInSe80(cls, edit: false) }
                                    .onTapGesture(count: 2) { toggleClass(cls.name); openOoInSe80(cls, edit: false) }
                                    .contextMenu {
                                        Button("Display Class") { openOoInSe80(cls, edit: false) }
                                        Button("Change Class") { openOoInSe80(cls, edit: true) }
                                        Button("Test (F8)") {
                                            openOoInSe80(cls, edit: false)
                                            app.triggerExecuteF8()
                                        }
                                        Divider()
                                        Button("Where-Used List") { app.runWhereUsed(symbol: cls.name) }
                                    }

                                    if clsExp {
                                        // Methods child nodes
                                        ForEach(cls.methods.filter { matches($0.name) || matches(cls.name) }) { m in
                                            let msel = app.se80SelectedNode == "METH:\(cls.name):\(m.name)"
                                            HStack(spacing: 5) {
                                                Image(systemName: "function").font(.system(size: 10)).foregroundColor(theme.amber)
                                                Text(m.name).font(.system(size: 11, design: .monospaced)).foregroundColor(theme.fg).lineLimit(1)
                                                Spacer()
                                            }
                                            .padding(.leading, 34).padding(.trailing, 6).padding(.vertical, 2)
                                            .background(msel ? theme.rowSelected : Color.clear)
                                            .contentShape(Rectangle())
                                            .onTapGesture { openMethodInSe80(cls: cls, method: m) }
                                            .contextMenu {
                                                Button("Display Source Code") { openMethodInSe80(cls: cls, method: m) }
                                                if !m.code.isEmpty {
                                                    Button("Test Method (F8)") {
                                                        openOoInSe80(cls, edit: false)
                                                        app.se24TestMethod = m.name
                                                        app.se24ExecResult = nil
                                                        app.se24TestMode = true
                                                    }
                                                }
                                                Button("Where-Used List") { app.runWhereUsed(symbol: m.name) }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // 2. INTERFACES
                        if (scopeFilter == "ALL" || scopeFilter == "OO") && !intfs.isEmpty {
                            se80FolderHeader(id: "INTF", title: "Interfaces", count: intfs.count, icon: "point.3.connected.trianglepath.dotted", color: theme.primary, indent: 0)
                            if expandedGroups.contains("INTF") {
                                ForEach(intfs) { intf in
                                    let sel = app.se80SelectedNode == "INTF:\(intf.name)"
                                    HStack(spacing: 5) {
                                        Image(systemName: "circle.hexagongrid").font(.system(size: 11)).foregroundColor(theme.primary)
                                        Text(intf.name).font(.system(size: 11.5, weight: sel ? .bold : .regular, design: .monospaced)).foregroundColor(theme.fg).lineLimit(1)
                                        Spacer()
                                    }
                                    .padding(.leading, 22).padding(.trailing, 6).padding(.vertical, 3)
                                    .background(sel ? theme.rowSelected : Color.clear)
                                    .contentShape(Rectangle())
                                    .onTapGesture { openOoInSe80(intf, edit: false) }
                                    .contextMenu {
                                        Button("Display Interface") { openOoInSe80(intf, edit: false) }
                                        Button("Where-Used List") { app.runWhereUsed(symbol: intf.name) }
                                    }
                                }
                            }
                        }

                        // 3. PROGRAMS
                        if (scopeFilter == "ALL" || scopeFilter == "PROG") && !progs.isEmpty {
                            se80FolderHeader(id: "PROG", title: "Programs", count: progs.count, icon: "doc.text.fill", color: theme.green, indent: 0)
                            if expandedGroups.contains("PROG") {
                                ForEach(progs) { prg in
                                    let sel = app.se80SelectedNode == "PROG:\(prg.name)"
                                    HStack(spacing: 5) {
                                        Image(systemName: "doc.plaintext").font(.system(size: 11)).foregroundColor(theme.green)
                                        Text(prg.name).font(.system(size: 11.5, weight: sel ? .bold : .regular, design: .monospaced)).foregroundColor(theme.fg).lineLimit(1)
                                        Spacer()
                                    }
                                    .padding(.leading, 22).padding(.trailing, 6).padding(.vertical, 3)
                                    .background(sel ? theme.rowSelected : Color.clear)
                                    .contentShape(Rectangle())
                                    .onTapGesture { openProgInSe80(prg, edit: false) }
                                    .contextMenu {
                                        Button("Display Program") { openProgInSe80(prg, edit: false) }
                                        Button("Change Program") { openProgInSe80(prg, edit: true) }
                                        Button("Execute (F8)") {
                                            openProgInSe80(prg, edit: false)
                                            app.se38ExecResult = app.db.executeAbap(code: app.se38EditorText, inputs: [:])
                                        }
                                    }
                                }
                            }
                        }

                        // 4. DICTIONARY OBJECTS (DDIC)
                        if (scopeFilter == "ALL" || scopeFilter == "DDIC") && totalDdic > 0 {
                            se80FolderHeader(id: "DDIC", title: "Dictionary Objects", count: totalDdic, icon: "cylinder.split.1x2.fill", color: theme.amber, indent: 0)
                            if expandedGroups.contains("DDIC") {
                                se80DdicSubFolder(id: "TABL", title: "Database Tables", items: tabls, icon: "tablecells")
                                se80DdicSubFolder(id: "STRU", title: "Structures", items: strus, icon: "list.bullet.rectangle")
                                se80DdicSubFolder(id: "TTYP", title: "Table Types", items: ttyps, icon: "square.stack.3d.up")
                                se80DdicSubFolder(id: "DTEL", title: "Data Elements", items: dtels, icon: "tag")
                                se80DdicSubFolder(id: "DOMA", title: "Domains", items: domas, icon: "slider.horizontal.3")
                                se80DdicSubFolder(id: "DDLS", title: "CDS Views", items: ddlss, icon: "eye")
                            }
                        }
                    }
                    .padding(.vertical, 6)
                }
                .background(theme.card)
            }
            .frame(minWidth: 255, idealWidth: 295, maxWidth: 380)
            .overlay(Rectangle().frame(width: 1).foregroundColor(theme.border), alignment: .trailing)

            // RIGHT PANE: Integrated Multi-Object Workbench (SE24 / SE11 / SE38)
            Group {
                if app.se80DetailPane == "SE11" {
                    Se11View(app: app, theme: theme)
                } else if app.se80DetailPane == "SE38" {
                    Se38View(app: app, theme: theme)
                } else {
                    Se24View(app: app, theme: theme)
                }
            }
        }
    }

    private func se80FolderHeader(id: String, title: String, count: Int, icon: String, color: Color, indent: CGFloat) -> some View {
        let open = expandedGroups.contains(id)
        return Button(action: {
            if open { expandedGroups.remove(id) } else { expandedGroups.insert(id) }
        }) {
            HStack(spacing: 5) {
                Image(systemName: open ? "chevron.down" : "chevron.right")
                    .font(.system(size: 9, weight: .bold)).foregroundColor(theme.muted).frame(width: 12)
                Image(systemName: icon).font(.system(size: 11)).foregroundColor(color)
                Text(title).font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.fg)
                Spacer()
                Text("\(count)").font(.system(size: 10, design: .monospaced)).foregroundColor(theme.muted)
            }
            .padding(.leading, 8 + indent).padding(.trailing, 8).padding(.vertical, 4)
            .contentShape(Rectangle())
        }.buttonStyle(.plain)
    }

    @ViewBuilder
    private func se80DdicSubFolder(id: String, title: String, items: [DdicObject], icon: String) -> some View {
        if !items.isEmpty {
            se80FolderHeader(id: id, title: title, count: items.count, icon: icon, color: theme.link, indent: 12)
            if expandedGroups.contains(id) {
                ForEach(items) { d in
                    let sel = app.se80SelectedNode == "DDIC:\(d.name)"
                    HStack(spacing: 5) {
                        Image(systemName: icon).font(.system(size: 10)).foregroundColor(theme.link)
                        Text(d.name).font(.system(size: 11, weight: sel ? .bold : .regular, design: .monospaced)).foregroundColor(theme.fg).lineLimit(1)
                        Spacer()
                    }
                    .padding(.leading, 36).padding(.trailing, 6).padding(.vertical, 2.5)
                    .background(sel ? theme.rowSelected : Color.clear)
                    .contentShape(Rectangle())
                    .onTapGesture { openDdicInSe80(d) }
                    .contextMenu {
                        Button("Display \(d.kind)") { openDdicInSe80(d) }
                        if d.kind == "TABL" {
                            Button("Table Contents (SE16N)") {
                                app.se16TableName = d.name
                                app.se16ShowResults = false
                                app.tcode = .se16n
                            }
                        }
                        Button("Where-Used List") { app.runWhereUsed(symbol: d.name) }
                    }
                }
            }
        }
    }

    private func toggleClass(_ name: String) {
        if expandedClasses.contains(name) { expandedClasses.remove(name) } else { expandedClasses.insert(name) }
    }

    private func openOoInSe80(_ obj: AbapObject, edit: Bool) {
        app.se80SelectedNode = "\(obj.kind):\(obj.name)"
        app.se80DetailPane = "SE24"
        app.se24InputName = obj.name
        app.openSe24Object(edit: edit)
    }

    private func openMethodInSe80(cls: AbapObject, method: AbapMethod) {
        app.se80SelectedNode = "METH:\(cls.name):\(method.name)"
        app.se80DetailPane = "SE24"
        app.se24InputName = cls.name
        app.openSe24Object(edit: false)
        app.openSe24Method(method)
    }

    private func openProgInSe80(_ prg: AbapObject, edit: Bool) {
        app.se80SelectedNode = "PROG:\(prg.name)"
        app.se80DetailPane = "SE38"
        app.se38InputName = prg.name
        app.se38EditorText = prg.fullSource
        app.se38EditMode = edit
        app.se38InObject = true
        app.setStatus("Displayed program \(prg.name) in SE80.")
    }

    private func openDdicInSe80(_ d: DdicObject) {
        app.se80SelectedNode = "DDIC:\(d.name)"
        app.se80DetailPane = "SE11"
        app.se11InputName = d.name
        app.se11InObject = true
        app.setStatus("Displayed \(d.kind) \(d.name) in SE80.")
    }
}

/* =====================================================================
   SE37 (FUNCTION BUILDER) / SE91 (MESSAGE MAINTENANCE) / SE18-19 (BADI)
   ===================================================================== */
struct Se37View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var allFms: [String] { app.model.functions.keys.sorted() }

    var body: some View {
        if !app.se37InObject {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Function Builder: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(theme.link)
                    Divider()
                    HStack(spacing: 10) {
                        Text("Function Module").font(.system(size: 12.5, weight: .medium)).foregroundColor(theme.fg).frame(width: 120, alignment: .leading)
                        TextField("Z_MY_FUNCTION_MODULE", text: $app.se37InputName)
                            .textFieldStyle(.plain).font(.system(size: 12.5, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg)
                            .padding(.horizontal, 7).padding(.vertical, 5).frame(width: 300)
                            .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                            .onSubmit { openFm(edit: false) }
                        Menu("F4") { ForEach(allFms, id: \.self) { nm in Button(nm) { app.se37InputName = nm } } }.frame(width: 55)
                    }
                    HStack(spacing: 8) {
                        Spacer().frame(width: 120)
                        Button(action: { openFm(edit: false) }) { Label("Display", systemImage: "eyeglasses") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                        Button(action: { openFm(edit: true) }) { Label("Change", systemImage: "pencil") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        Button(action: {
                            openFm(edit: false)
                            if app.se37InObject { app.se37TestMode = true; app.se37ExecResult = nil }
                        }) { Label("Test (F8)", systemImage: "play.circle") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    }.padding(.top, 4)
                }
                .padding(16).frame(maxWidth: 640, alignment: .leading)
                .background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))

                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        Text("Repository Function Modules (\(allFms.count))")
                            .font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.fg)
                        Spacer()
                    }
                    .padding(.horizontal, 8).padding(.vertical, 5)
                    .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                    SapTableHeader(columns: [
                        ("Function Module", 260, .leading),
                        ("Function Group", 160, .leading),
                        ("Params", 72, .trailing),
                        ("Description", 380, .leading),
                    ], theme: theme)
                    ScrollView {
                        VStack(spacing: 0) {
                            if allFms.isEmpty {
                                Text("No .fugr.*.abap Function Modules found in this repository.").font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                            } else {
                                ForEach(Array(allFms.enumerated()), id: \.element) { idx, nm in
                                    let fm = app.model.functions[nm]!
                                    HStack(spacing: 0) {
                                        SapRowSelector(selected: app.se37InputName.uppercased() == nm, theme: theme)
                                        SapCell(text: fm.name, width: 260, theme: theme, bold: true, color: theme.link)
                                        SapCell(text: fm.functionGroup, width: 160, theme: theme)
                                        SapCell(text: "\(fm.parameters.count)", width: 72, theme: theme, align: .trailing)
                                        SapCell(text: fm.description, width: 380, theme: theme, mono: false, color: theme.muted)
                                        Spacer(minLength: 0)
                                    }
                                    .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                    .contentShape(Rectangle())
                                    .onTapGesture(count: 2) { app.se37InputName = nm; openFm(edit: false) }
                                    .onTapGesture { app.se37InputName = nm }
                                }
                            }
                        }
                    }.background(theme.card)
                }.overlay(Rectangle().stroke(theme.border, lineWidth: 1))
            }.padding(14)
        } else if let fm = app.model.functions[app.se37InputName.uppercased()] {
            if app.se37TestMode {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        HStack {
                            Button(action: { app.se37TestMode = false }) { Label("Back", systemImage: "arrow.left") }
                                .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                            Text("Test Function Module: \(fm.name)").font(.system(size: 13, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                            Spacer()
                            Button(action: { app.se37ExecResult = app.db.executeAbap(code: app.se37EditorText, inputs: app.se37TestInputs) }) {
                                Label("Execute (F8)", systemImage: "play.fill")
                            }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                        }
                        ForEach(fm.parameters.filter { $0.kind == "IMPORTING" || $0.kind == "CHANGING" }) { p in
                            HStack {
                                Text(p.name).font(.system(size: 12, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg).frame(width: 180, alignment: .leading)
                                TextField(p.typeName, text: Binding(get: { app.se37TestInputs[p.name] ?? "" }, set: { app.se37TestInputs[p.name] = $0 }))
                                    .textFieldStyle(.plain).font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                                    .padding(.horizontal, 6).padding(.vertical, 4).frame(width: 260)
                                    .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                                Text(p.typeName).font(.system(size: 11, design: .monospaced)).foregroundColor(theme.muted)
                            }
                        }
                        if let res = app.se37ExecResult {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("SY-SUBRC=\(res.sySubrc) · \(String(format: "%.2f", res.durationMs)) ms").font(.system(size: 11.5, design: .monospaced)).foregroundColor(theme.green)
                                if !res.writeOutput.isEmpty {
                                    Text(res.writeOutput.joined(separator: "\n")).font(.system(size: 12, design: .monospaced)).foregroundColor(theme.fg)
                                        .padding(8).frame(maxWidth: .infinity, alignment: .leading).background(theme.zebra)
                                }
                            }.padding(12).background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                        }
                    }.padding(14)
                }
            } else {
                VStack(spacing: 0) {
                    HStack(spacing: 8) {
                        Button("Initial Screen") { app.se37InObject = false }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                        Text(fm.name).font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                        Text("(\(fm.functionGroup))").font(.system(size: 12)).foregroundColor(theme.muted)
                        Spacer()
                        Button(action: { app.se37TestMode = true; app.se37ExecResult = nil }) { Label("Test (F8)", systemImage: "play.circle") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    }
                    .padding(10).background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                    HStack(spacing: 2) {
                        ForEach(["Import", "Export", "Changing", "Tables", "Exceptions", "Source Code"], id: \.self) { t in
                            let act = app.se37Tab == t
                            Button(action: { app.se37Tab = t }) {
                                Text(t).font(.system(size: 12, weight: act ? .bold : .regular)).foregroundColor(act ? theme.link : theme.muted)
                                    .padding(.horizontal, 12).padding(.vertical, 6).background(act ? theme.card : Color.clear)
                                    .overlay(VStack { if act { Rectangle().fill(theme.primary).frame(height: 2.5) }; Spacer() })
                            }.buttonStyle(.plain)
                        }
                        Spacer()
                    }.padding(.horizontal, 10).background(theme.shellMid)
                        .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                    if app.se37Tab == "Source Code" {
                        NativeAbapEditor(text: $app.se37EditorText, isEditable: app.se37EditMode, isDarkMode: app.isDarkMode, jumpToLine: app.editorJumpLine, jumpTick: app.editorJumpTick, onDoubleClickSymbol: { sym, qual in app.navigateToDefinition(symbol: sym, qualifier: qual) })
                    } else if app.se37Tab == "Exceptions" {
                        VStack(spacing: 0) {
                            SapTableHeader(columns: [("Exception", 260, .leading)], theme: theme)
                            ScrollView {
                                VStack(spacing: 0) {
                                    ForEach(Array(fm.exceptions.enumerated()), id: \.offset) { idx, ex in
                                        HStack(spacing: 0) {
                                            SapRowSelector(selected: false, theme: theme)
                                            SapCell(text: ex, width: 260, theme: theme, bold: true, color: theme.red)
                                            Spacer(minLength: 0)
                                        }.background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    }
                                }
                            }.background(theme.card)
                        }
                    } else {
                        let kindMap = ["Import": "IMPORTING", "Export": "EXPORTING", "Changing": "CHANGING", "Tables": "TABLES"]
                        let filtered = fm.parameters.filter { $0.kind == kindMap[app.se37Tab] }
                        VStack(spacing: 0) {
                            SapTableHeader(columns: [("Parameter Name", 220, .leading), ("Typing", 110, .leading), ("Associated Type", 260, .leading)], theme: theme)
                            ScrollView {
                                VStack(spacing: 0) {
                                    ForEach(Array(filtered.enumerated()), id: \.element.id) { idx, p in
                                        HStack(spacing: 0) {
                                            SapRowSelector(selected: false, theme: theme)
                                            SapCell(text: p.name, width: 220, theme: theme, bold: true)
                                            SapCell(text: p.typing, width: 110, theme: theme)
                                            SapCell(text: p.typeName, width: 260, theme: theme, color: theme.link)
                                                .onTapGesture(count: 2) { app.navigateToDefinition(symbol: p.typeName) }
                                            Spacer(minLength: 0)
                                        }.background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    }
                                }
                            }.background(theme.card)
                        }
                    }
                }
            }
        }
    }

    private func openFm(edit: Bool) {
        let k = app.se37InputName.trimmingCharacters(in: .whitespaces).uppercased()
        if let fm = app.model.functions[k] {
            app.se37InputName = k; app.se37EditorText = fm.code; app.se37EditMode = edit; app.se37InObject = true
            app.setStatus("Displayed Function Module \(k).")
        } else {
            app.setStatus("Function Module \(k) not found.", error: true)
        }
    }
}

struct Se91View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var allMsgClasses: [String] { app.model.messages.keys.sorted() }

    var body: some View {
        if !app.se91InObject {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Message Maintenance: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(theme.link)
                    Divider()
                    HStack(spacing: 10) {
                        Text("Message Class").font(.system(size: 12.5, weight: .medium)).foregroundColor(theme.fg).frame(width: 115, alignment: .leading)
                        TextField("ZADO_CTS", text: $app.se91InputName)
                            .textFieldStyle(.plain).font(.system(size: 12.5, weight: .semibold, design: .monospaced)).foregroundColor(theme.fg)
                            .padding(.horizontal, 7).padding(.vertical, 5).frame(width: 260)
                            .background(theme.inputBg).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
                            .onSubmit { openMsgClass() }
                        Menu("F4") { ForEach(allMsgClasses, id: \.self) { nm in Button(nm) { app.se91InputName = nm } } }.frame(width: 55)
                    }
                    HStack(spacing: 8) {
                        Spacer().frame(width: 115)
                        Button(action: openMsgClass) { Label("Display", systemImage: "eyeglasses") }
                            .buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: true))
                    }.padding(.top, 4)
                }
                .padding(16).frame(maxWidth: 620, alignment: .leading)
                .background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))

                VStack(alignment: .leading, spacing: 0) {
                    HStack {
                        Text("Repository Message Classes (\(allMsgClasses.count))")
                            .font(.system(size: 11.5, weight: .bold)).foregroundColor(theme.fg)
                        Spacer()
                    }
                    .padding(.horizontal, 8).padding(.vertical, 5)
                    .background(LinearGradient(colors: [theme.shellTop, theme.shellMid], startPoint: .top, endPoint: .bottom))
                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                    SapTableHeader(columns: [("Message Class", 200, .leading), ("Messages", 80, .trailing), ("Short Text", 460, .leading)], theme: theme)
                    ScrollView {
                        VStack(spacing: 0) {
                            if allMsgClasses.isEmpty {
                                Text("No Message Classes (.msag.xml or MESSAGE statements) found in this repository.")
                                    .font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                            } else {
                                ForEach(Array(allMsgClasses.enumerated()), id: \.element) { idx, nm in
                                    let mc = app.model.messages[nm]!
                                    HStack(spacing: 0) {
                                        SapRowSelector(selected: app.se91InputName.uppercased() == nm, theme: theme)
                                        SapCell(text: mc.name, width: 200, theme: theme, bold: true, color: theme.link)
                                        SapCell(text: "\(mc.messages.count)", width: 80, theme: theme, align: .trailing)
                                        SapCell(text: mc.description.isEmpty ? "—" : mc.description, width: 460, theme: theme, mono: false, color: theme.muted)
                                        Spacer(minLength: 0)
                                    }
                                    .background(idx % 2 == 0 ? theme.card : theme.zebra)
                                    .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                                    .contentShape(Rectangle())
                                    .onTapGesture(count: 2) { app.se91InputName = nm; openMsgClass() }
                                    .onTapGesture { app.se91InputName = nm }
                                }
                            }
                        }
                    }.background(theme.card)
                }.overlay(Rectangle().stroke(theme.border, lineWidth: 1))
            }.padding(14)
        } else if let mc = app.model.messages[app.se91InputName.uppercased()] {
            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    Button("Initial Screen") { app.se91InObject = false }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                    Text("Message Class: \(mc.name)").font(.system(size: 12.5, weight: .bold, design: .monospaced)).foregroundColor(theme.fg)
                    Text("— \(mc.description)").font(.system(size: 12)).foregroundColor(theme.muted)
                    Spacer()
                    Button(action: { app.runWhereUsed(symbol: mc.name) }) { Label("Where-Used", systemImage: "arrow.triangle.branch") }
                        .buttonStyle(SapBlueCrystalButtonStyle(theme: theme))
                }
                .padding(10).background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
                .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

                SapTableHeader(columns: [("Message", 90, .center), ("Message Short Text", 680, .leading)], theme: theme)
                ScrollView {
                    VStack(spacing: 0) {
                        ForEach(Array(mc.messages.enumerated()), id: \.element.id) { idx, m in
                            HStack(spacing: 0) {
                                SapRowSelector(selected: false, theme: theme)
                                SapCell(text: m.number, width: 90, theme: theme, bold: true, color: theme.link, align: .center)
                                SapCell(text: m.text, width: 680, theme: theme, mono: false)
                                Spacer(minLength: 0)
                            }
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                        }
                    }
                }.background(theme.card)
            }
        }
    }

    private func openMsgClass() {
        let k = app.se91InputName.trimmingCharacters(in: .whitespaces).uppercased()
        if app.model.messages[k] != nil { app.se91InputName = k; app.se91InObject = true; app.setStatus("Displayed Message Class \(k).") }
        else { app.setStatus("Message Class \(k) not found.", error: true) }
    }
}

struct Se18View: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var body: some View {
        let defs = app.model.badis.filter { $0.kind == "DEF" }
        let imps = app.model.badis.filter { $0.kind == "IMP" }
        let rows = app.se18Tab == "Definitions" ? defs : imps

        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Button(action: { app.se18Tab = "Definitions" }) {
                    Label("SE18 Definitions (\(defs.count))", systemImage: "point.3.connected.trianglepath.dotted")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se18Tab == "Definitions"))

                Button(action: { app.se18Tab = "Implementations" }) {
                    Label("SE19 Implementations (\(imps.count))", systemImage: "puzzlepiece.extension.fill")
                }.buttonStyle(SapBlueCrystalButtonStyle(theme: theme, primary: app.se18Tab == "Implementations"))
                Spacer()
                Text("Double-click any BAdI row to open in SE24").font(.system(size: 11.5)).foregroundColor(theme.muted)
            }
            .padding(10)
            .background(LinearGradient(colors: [theme.headerTop, theme.headerBot], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.border), alignment: .bottom)

            SapTableHeader(columns: [
                ("Type", 64, .center),
                ("BAdI Object", 260, .leading),
                ("BAdI Interface", 240, .leading),
                ("Description", 360, .leading),
            ], theme: theme)

            ScrollView {
                VStack(spacing: 0) {
                    if rows.isEmpty {
                        Text("No BAdI \(app.se18Tab.lowercased()) found in this repository.")
                            .font(.system(size: 12)).foregroundColor(theme.muted).padding(16)
                    } else {
                        ForEach(Array(rows.enumerated()), id: \.element.id) { idx, b in
                            HStack(spacing: 0) {
                                SapRowSelector(selected: false, theme: theme)
                                SapCell(text: b.kind, width: 64, theme: theme, bold: true, color: b.kind == "DEF" ? theme.primary : theme.green, align: .center)
                                SapCell(text: b.name, width: 260, theme: theme, bold: true, color: theme.link)
                                SapCell(text: b.interfaceName, width: 240, theme: theme, color: theme.link)
                                    .onTapGesture(count: 2) { app.navigateToDefinition(symbol: b.interfaceName) }
                                SapCell(text: b.description, width: 360, theme: theme, mono: false, color: theme.muted)
                                Spacer(minLength: 0)
                            }
                            .background(idx % 2 == 0 ? theme.card : theme.zebra)
                            .overlay(Rectangle().frame(height: 1).foregroundColor(theme.gridLine), alignment: .bottom)
                            .contentShape(Rectangle())
                            .onTapGesture(count: 2) { app.navigateToDefinition(symbol: b.name) }
                        }
                    }
                }
            }.background(theme.card)
        }
    }
}

struct SapEasyAccessView: View {
    @ObservedObject var app: SapAppState
    let theme: SapTheme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 4) {
                Text("Favorites").font(.system(size: 12.5, weight: .bold)).foregroundColor(theme.link).padding(.bottom, 4)
                easyRow("SE24", "Class Builder (Initial Screen)")
                easyRow("SE11", "ABAP Dictionary (Initial Screen)")
                easyRow("SE16N", "General Table Display (Native SQLite 3)")
                easyRow("SE38", "ABAP Editor")
                easyRow("SE37", "Function Builder")
                easyRow("SE18", "BAdI Builder: Definitions (SE18 / SE19)")
                easyRow("SE91", "Message Maintenance")
                easyRow("SE09", "Transport Organizer")
                easyRow("SE80", "Object Navigator")
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.card).overlay(RoundedRectangle(cornerRadius: 2).stroke(theme.border))
            .padding(14)
        }
    }
    private func easyRow(_ code: String, _ desc: String) -> some View {
        Button(action: { app.executeOkCode("/n\(code)") }) {
            HStack(spacing: 8) {
                Image(systemName: "macwindow").foregroundColor(theme.primary)
                Text(code).font(.system(size: 12, weight: .bold, design: .monospaced)).foregroundColor(theme.link).frame(width: 70, alignment: .leading)
                Text(desc).font(.system(size: 12.5)).foregroundColor(theme.fg)
                Spacer()
            }.padding(.vertical, 4).padding(.horizontal, 8)
        }.buttonStyle(.plain)
    }
}
