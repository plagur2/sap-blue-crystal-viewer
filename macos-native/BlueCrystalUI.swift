import SwiftUI

/// Authentic SAP GUI Blue Crystal Native Theme Palette (macOS SwiftUI + AppKit, Zero WebView/JS)
enum BlueCrystal {
    static let shellTop = Color(red: 0.937, green: 0.965, blue: 0.988)
    static let shellMid = Color(red: 0.827, green: 0.898, blue: 0.961)
    static let shellBot = Color(red: 0.741, green: 0.843, blue: 0.933)
    static let canvasTop = Color(red: 0.918, green: 0.953, blue: 0.984)
    static let canvasBot = Color(red: 0.835, green: 0.902, blue: 0.957)
    static let primary = Color(red: 0.0, green: 0.486, blue: 0.753)      // #007cc0
    static let primaryDark = Color(red: 0.0, green: 0.353, blue: 0.573)  // #005a92
    static let border = Color(red: 0.612, green: 0.737, blue: 0.847)     // #9cbcd8
    static let gridLine = Color(red: 0.784, green: 0.863, blue: 0.929)   // #c8dced
    static let headerRow = Color(red: 0.882, green: 0.933, blue: 0.976)
    static let zebra = Color(red: 0.965, green: 0.980, blue: 0.992)
    static let fg = Color(red: 0.106, green: 0.165, blue: 0.220)
    static let muted = Color(red: 0.298, green: 0.392, blue: 0.478)
    static let green = Color(red: 0.118, green: 0.478, blue: 0.220)
    static let amber = Color(red: 0.780, green: 0.440, blue: 0.0)
    static let red = Color(red: 0.800, green: 0.100, blue: 0.100)
}

struct SapBlueCrystalButtonStyle: ButtonStyle {
    var primary: Bool = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 12, weight: primary ? .semibold : .regular))
            .foregroundColor(primary ? .white : BlueCrystal.fg)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(
                LinearGradient(
                    colors: primary
                        ? [Color(red: 0.0, green: 0.56, blue: 0.86), BlueCrystal.primaryDark]
                        : (configuration.isPressed ? [BlueCrystal.shellBot, BlueCrystal.shellMid] : [.white, BlueCrystal.shellMid]),
                    startPoint: .top, endPoint: .bottom
                )
            )
            .overlay(RoundedRectangle(cornerRadius: 2).stroke(primary ? BlueCrystal.primaryDark : BlueCrystal.border, lineWidth: 1))
            .cornerRadius(2)
    }
}

struct SapRootView: View {
    @ObservedObject var app: SapAppState

    var body: some View {
        VStack(spacing: 0) {
            // 1. Authentic SAP GUI Blue Crystal Standard Toolbar (Top accent bar + OK-Code + Classic Icons + GitHub Repos Dropdown)
            VStack(spacing: 0) {
                Rectangle().fill(BlueCrystal.primary).frame(height: 3)
                HStack(spacing: 6) {
                    // Classic SAP OK-Code Box
                    HStack(spacing: 0) {
                        Button(action: { app.executeOkCode(app.okCodeInput) }) {
                            Image(systemName: "checkmark")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundColor(.white)
                                .frame(width: 22, height: 22)
                                .background(BlueCrystal.green)
                        }
                        .buttonStyle(.plain)
                        TextField("/nSE24, /nSE11, /nSE16N", text: $app.okCodeInput)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12, weight: .semibold, design: .monospaced))
                            .padding(.horizontal, 6)
                            .frame(width: 148, height: 22)
                            .background(Color.white)
                            .onSubmit { app.executeOkCode(app.okCodeInput) }
                    }
                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))

                    Divider().frame(height: 18)

                    // Classic SAP Standard Icons: Save | Green Back (F3) | Amber Exit (/n) | Red Cancel
                    sapIconBtn("square.and.arrow.down", color: BlueCrystal.primaryDark, tip: "Save (Ctrl+S)") {
                        if app.tcode == .se24 && app.se24InObject { app.saveActiveSe24Edit() }
                    }
                    sapIconBtn("arrow.left", color: BlueCrystal.green, tip: "Back (F3)") { app.goBack() }
                    sapIconBtn("arrow.up", color: BlueCrystal.amber, tip: "Exit to SAP Easy Access (/n)") { app.executeOkCode("/n") }
                    sapIconBtn("xmark", color: BlueCrystal.red, tip: "Cancel") { app.goBack() }

                    Divider().frame(height: 18)

                    // Quick T-Code shortcuts in toolbar
                    Button("SE24") { app.executeOkCode("/nSE24") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se24))
                    Button("SE11") { app.executeOkCode("/nSE11") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se11))
                    Button("SE16N") { app.executeOkCode("/nSE16N") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se16n))
                    Button("SE38") { app.executeOkCode("/nSE38") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se38))
                    Button("SE09") { app.executeOkCode("/nSE09") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se09))
                    Button("SE80") { app.executeOkCode("/nSE80") }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.tcode == .se80))

                    Spacer()

                    // All plagur2 GitHub Repos Dropdown + Default CTS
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
                    .frame(width: 245)

                    sapIconBtn("arrow.clockwise", color: BlueCrystal.primaryDark, tip: "Reload Repository") {
                        app.selectRepo(app.selectedRepoFullName)
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(LinearGradient(colors: [BlueCrystal.shellTop, BlueCrystal.shellMid, BlueCrystal.shellBot], startPoint: .top, endPoint: .bottom))

                // 2. Classic SAP Blue Crystal Screen Title Bar
                HStack {
                    Text(app.screenTitle)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundColor(BlueCrystal.fg)
                    Spacer()
                    Text(app.tcode.rawValue)
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundColor(BlueCrystal.muted)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 5)
                .background(LinearGradient(colors: [.white, BlueCrystal.headerRow], startPoint: .top, endPoint: .bottom))
                .overlay(Rectangle().frame(height: 1).foregroundColor(BlueCrystal.border), alignment: .bottom)
            }

            // 3. Main SAP Screen Canvas (Blue Crystal Gradient — Authentic Initial Screen First!)
            ZStack {
                LinearGradient(colors: [BlueCrystal.canvasTop, BlueCrystal.canvasBot], startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea()
                Group {
                    switch app.tcode {
                    case .easyAccess: SapEasyAccessView(app: app)
                    case .se24: Se24View(app: app)
                    case .se11: Se11View(app: app)
                    case .se16n: Se16nView(app: app)
                    case .se38: Se38View(app: app)
                    case .se09: Se09View(app: app)
                    case .se80: Se80View(app: app)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }

            // 4. Authentic SAP GUI Blue Crystal Bottom Status Bar
            HStack(spacing: 10) {
                Image(systemName: app.statusIsError ? "xmark.octagon.fill" : "checkmark.circle.fill")
                    .foregroundColor(app.statusIsError ? BlueCrystal.red : BlueCrystal.green)
                    .font(.system(size: 12))
                Text(app.statusText)
                    .font(.system(size: 11.5))
                    .foregroundColor(app.statusIsError ? BlueCrystal.red : BlueCrystal.fg)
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
                .foregroundColor(BlueCrystal.muted)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(LinearGradient(colors: [BlueCrystal.shellTop, BlueCrystal.shellMid], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(BlueCrystal.border), alignment: .top)
        }
        .frame(minWidth: 1100, minHeight: 720)
    }

    private func sapIconBtn(_ sfName: String, color: Color, tip: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: sfName)
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(color)
                .frame(width: 24, height: 22)
                .background(LinearGradient(colors: [.white, BlueCrystal.shellMid], startPoint: .top, endPoint: .bottom))
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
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

    var allClassNames: [String] {
        app.model.oo.values.filter { $0.kind == "CLAS" || $0.kind == "INTF" }.map(\.name).sorted()
    }

    var body: some View {
        if !app.se24InObject {
            // AUTHENTIC SE24: INITIAL SCREEN (Clean Blue Crystal Canvas with Object Type Input Box)
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Class Builder: Initial Screen")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(BlueCrystal.primaryDark)
                    Divider()

                    HStack(spacing: 10) {
                        Text("Object type")
                            .font(.system(size: 12.5, weight: .medium))
                            .frame(width: 110, alignment: .leading)
                        TextField("Enter Class or Interface (e.g. ZCL_...)", text: $app.se24InputName)
                            .textFieldStyle(.plain)
                            .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                            .padding(.horizontal, 7)
                            .padding(.vertical, 5)
                            .frame(width: 310)
                            .background(Color.white)
                            .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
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
                        }.buttonStyle(SapBlueCrystalButtonStyle(primary: true))

                        Button(action: { app.openSe24Object(edit: true) }) {
                            Label("Change", systemImage: "pencil")
                        }.buttonStyle(SapBlueCrystalButtonStyle())

                        Button(action: {
                            app.openSe24Object(edit: false)
                            if let obj = app.model.oo[app.se24InputName.uppercased()], let firstM = obj.methods.first(where: { !$0.code.isEmpty }) {
                                app.se24TestMethod = firstM.name
                                app.se24TestMode = true
                            }
                        }) {
                            Label("Test (F8)", systemImage: "play.circle")
                        }.buttonStyle(SapBlueCrystalButtonStyle())
                    }
                    .padding(.top, 4)
                }
                .padding(18)
                .frame(maxWidth: 640, alignment: .leading)
                .background(Color.white)
                .overlay(RoundedRectangle(cornerRadius: 3).stroke(BlueCrystal.border, lineWidth: 1))

                // Quick Pick Table of available Classes/Interfaces in Repo
                VStack(alignment: .leading, spacing: 6) {
                    Text("Repository Classes & Interfaces (\(allClassNames.count)) — Double-click to open")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(BlueCrystal.muted)
                    ScrollView {
                        VStack(spacing: 0) {
                            ForEach(Array(allClassNames.enumerated()), id: \.element) { idx, name in
                                let obj = app.model.oo[name]!
                                HStack {
                                    Text(obj.kind)
                                        .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                                        .foregroundColor(obj.kind == "INTF" ? BlueCrystal.primary : BlueCrystal.primaryDark)
                                        .frame(width: 44, alignment: .leading)
                                    Text(obj.name)
                                        .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                        .frame(width: 260, alignment: .leading)
                                    Text(obj.description.isEmpty ? "src/\(obj.folder)/" : obj.description)
                                        .font(.system(size: 12))
                                        .foregroundColor(BlueCrystal.muted)
                                        .lineLimit(1)
                                    Spacer()
                                    Text("\(obj.methods.count) methods")
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundColor(BlueCrystal.muted)
                                }
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(app.se24InputName.uppercased() == name ? BlueCrystal.shellMid : (idx % 2 == 0 ? Color.white : BlueCrystal.zebra))
                                .contentShape(Rectangle())
                                .onTapGesture(count: 2) {
                                    app.se24InputName = name
                                    app.openSe24Object(edit: false)
                                }
                                .onTapGesture {
                                    app.se24InputName = name
                                }
                                Divider()
                            }
                        }
                    }
                    .background(Color.white)
                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
                }
            }
            .padding(16)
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
            // SE24 Application Toolbar + Class Header Strip
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Button(action: { app.se24InObject = false }) { Label("Initial Screen", systemImage: "arrow.uturn.left") }
                        .buttonStyle(SapBlueCrystalButtonStyle())
                    Button(action: { app.se24EditMode.toggle() }) {
                        Label(app.se24EditMode ? "Display" : "Change", systemImage: app.se24EditMode ? "eyeglasses" : "pencil")
                    }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.se24EditMode))
                    if app.se24EditMode {
                        Button(action: { app.saveActiveSe24Edit() }) { Label("Save", systemImage: "square.and.arrow.down") }
                            .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                    }
                    Button(action: {
                        if let m = obj.methods.first(where: { !$0.code.isEmpty }) {
                            app.se24TestMethod = m.name
                            app.se24ExecResult = nil
                            app.se24TestMode = true
                        }
                    }) {
                        Label("Test (F8)", systemImage: "play.circle")
                    }.buttonStyle(SapBlueCrystalButtonStyle())
                    Spacer()
                    Text("Active").font(.system(size: 11.5, weight: .bold)).foregroundColor(BlueCrystal.green)
                }

                HStack(spacing: 14) {
                    Text(obj.kind == "INTF" ? "Interface" : "Class").font(.system(size: 12, weight: .semibold)).foregroundColor(BlueCrystal.muted)
                    Text(obj.name).font(.system(size: 13, weight: .bold, design: .monospaced))
                        .padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Color.white).overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
                    Text("Description:").font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                    Text(obj.description.isEmpty ? "—" : obj.description).font(.system(size: 12))
                    if !obj.superclass.isEmpty {
                        Text("Superclass:").font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                        Text(obj.superclass).font(.system(size: 12, weight: .semibold, design: .monospaced))
                    }
                    Spacer()
                }
            }
            .padding(10)
            .background(LinearGradient(colors: [BlueCrystal.shellTop, BlueCrystal.headerRow], startPoint: .top, endPoint: .bottom))
            .overlay(Rectangle().frame(height: 1).foregroundColor(BlueCrystal.border), alignment: .bottom)

            // Authentic SE24 Horizontal TabStrip
            HStack(spacing: 2) {
                ForEach(["Properties", "Interfaces", "Attributes", "Methods", "Source Code"], id: \.self) { t in
                    let active = app.se24Tab == t
                    Button(action: { app.se24Tab = t }) {
                        Text(t)
                            .font(.system(size: 12, weight: active ? .bold : .regular))
                            .foregroundColor(active ? BlueCrystal.primaryDark : BlueCrystal.muted)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(active ? Color.white : Color.clear)
                            .overlay(
                                VStack(spacing: 0) {
                                    if active { Rectangle().fill(BlueCrystal.primary).frame(height: 2.5) }
                                    Spacer()
                                }
                            )
                    }.buttonStyle(.plain)
                }
                Spacer()
            }
            .padding(.horizontal, 10)
            .background(BlueCrystal.shellMid)
            .overlay(Rectangle().frame(height: 1).foregroundColor(BlueCrystal.border), alignment: .bottom)

            // Tab Content
            Group {
                if app.se24Tab == "Methods" {
                    VStack(spacing: 0) {
                        HStack {
                            Text("Method").frame(width: 280, alignment: .leading)
                            Text("Level").frame(width: 130, alignment: .leading)
                            Text("Visibility").frame(width: 90, alignment: .leading)
                            Text("Parameters").frame(width: 90, alignment: .leading)
                            Text("Action").frame(width: 130, alignment: .leading)
                            Spacer()
                        }
                        .font(.system(size: 11.5, weight: .bold))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(BlueCrystal.headerRow)
                        Divider()
                        ScrollView {
                            VStack(spacing: 0) {
                                ForEach(Array(obj.methods.enumerated()), id: \.element.id) { idx, m in
                                    HStack {
                                        Text(m.name).font(.system(size: 12, weight: .semibold, design: .monospaced))
                                            .foregroundColor(BlueCrystal.primaryDark)
                                            .frame(width: 280, alignment: .leading)
                                        Text(m.level).font(.system(size: 12)).frame(width: 130, alignment: .leading)
                                        Text(m.visibility).font(.system(size: 12)).frame(width: 90, alignment: .leading)
                                        Text("\(m.parameters.count) param(s)").font(.system(size: 11.5)).foregroundColor(BlueCrystal.muted).frame(width: 90, alignment: .leading)
                                        HStack(spacing: 6) {
                                            Button("Code") { app.openSe24Method(m) }.buttonStyle(SapBlueCrystalButtonStyle())
                                            if !m.code.isEmpty {
                                                Button("F8") {
                                                    app.se24TestMethod = m.name
                                                    app.se24ExecResult = nil
                                                    app.se24TestMode = true
                                                }.buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                                            }
                                        }.frame(width: 130, alignment: .leading)
                                        Spacer()
                                    }
                                    .padding(.horizontal, 10).padding(.vertical, 5)
                                    .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                                    .contentShape(Rectangle())
                                    .onTapGesture(count: 2) { app.openSe24Method(m) }
                                    Divider()
                                }
                            }
                        }
                    }
                    .background(Color.white)
                } else if app.se24Tab == "Attributes" {
                    ScrollView {
                        VStack(spacing: 0) {
                            HStack {
                                Text("Attribute").frame(width: 240, alignment: .leading)
                                Text("Level").frame(width: 130, alignment: .leading)
                                Text("Visibility").frame(width: 90, alignment: .leading)
                                Text("Associated Type").frame(width: 220, alignment: .leading)
                                Spacer()
                            }
                            .font(.system(size: 11.5, weight: .bold))
                            .padding(.horizontal, 10).padding(.vertical, 5)
                            .background(BlueCrystal.headerRow)
                            Divider()
                            ForEach(Array(obj.attributes.enumerated()), id: \.element.id) { idx, a in
                                HStack {
                                    Text(a.name).font(.system(size: 12, weight: .semibold, design: .monospaced)).frame(width: 240, alignment: .leading)
                                    Text(a.level).font(.system(size: 12)).frame(width: 130, alignment: .leading)
                                    Text(a.visibility).font(.system(size: 12)).frame(width: 90, alignment: .leading)
                                    Text(a.typeName).font(.system(size: 12, design: .monospaced)).frame(width: 220, alignment: .leading)
                                    Spacer()
                                }
                                .padding(.horizontal, 10).padding(.vertical, 5)
                                .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                                Divider()
                            }
                        }
                    }.background(Color.white)
                } else if app.se24Tab == "Interfaces" {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 6) {
                            if obj.interfaces.isEmpty {
                                Text("No interfaces implemented.").foregroundColor(BlueCrystal.muted)
                            } else {
                                ForEach(obj.interfaces, id: \.self) { intf in
                                    Button(intf) {
                                        if app.model.oo[intf] != nil { app.se24InputName = intf; app.openSe24Object(edit: false) }
                                    }.buttonStyle(SapBlueCrystalButtonStyle())
                                }
                            }
                        }.padding(14).frame(maxWidth: .infinity, alignment: .leading)
                    }.background(Color.white)
                } else if app.se24Tab == "Properties" {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Object Name: \(obj.name)").font(.system(size: 12.5, weight: .bold, design: .monospaced))
                        Text("Object Type: \(obj.kind)")
                        Text("Description: \(obj.description.isEmpty ? "—" : obj.description)")
                        Text("Superclass: \(obj.superclass.isEmpty ? "(None)" : obj.superclass)")
                        Text("Source File: \(obj.filePath)").font(.system(size: 12, design: .monospaced)).foregroundColor(BlueCrystal.muted)
                        Spacer()
                    }.padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Color.white)
                } else {
                    NativeAbapEditor(text: $app.se24EditorText, isEditable: app.se24EditMode)
                }
            }
        }
    }

    private func se24MethodEditorScreen(obj: AbapObject, methodName: String) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Button(action: { app.se24ActiveMethod = nil }) { Label("Back to Methods (F3)", systemImage: "arrow.left") }
                    .buttonStyle(SapBlueCrystalButtonStyle())
                Text("\(obj.name) => \(methodName)").font(.system(size: 13, weight: .bold, design: .monospaced))
                Spacer()
                Button(action: { app.se24EditMode.toggle() }) {
                    Label(app.se24EditMode ? "Display" : "Change", systemImage: app.se24EditMode ? "eyeglasses" : "pencil")
                }.buttonStyle(SapBlueCrystalButtonStyle(primary: app.se24EditMode))
                if app.se24EditMode {
                    Button(action: { app.saveActiveSe24Edit() }) { Label("Save", systemImage: "square.and.arrow.down") }
                        .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                }
                Button(action: {
                    app.se24TestMethod = methodName
                    app.se24ExecResult = nil
                    app.se24TestMode = true
                }) { Label("Test (F8)", systemImage: "play.circle") }
                    .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
            }
            .padding(8)
            .background(BlueCrystal.headerRow)
            .overlay(Rectangle().frame(height: 1).foregroundColor(BlueCrystal.border), alignment: .bottom)

            NativeAbapEditor(text: $app.se24EditorText, isEditable: app.se24EditMode)
        }
    }

    private func se24RunnerScreen(_ obj: AbapObject) -> some View {
        let runnable = obj.methods.filter { !$0.code.isEmpty }
        let curM = runnable.first(where: { $0.name == app.se24TestMethod }) ?? runnable.first
        return ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Button(action: { app.se24TestMode = false }) { Label("Back", systemImage: "arrow.left") }
                        .buttonStyle(SapBlueCrystalButtonStyle())
                    Picker("Method", selection: $app.se24TestMethod) {
                        ForEach(runnable) { m in Text(m.name).tag(m.name) }
                    }.frame(width: 320)
                    Button(action: { app.runSe24MethodF8() }) { Label("Execute (F8)", systemImage: "play.fill") }
                        .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                    Spacer()
                }
                if let m = curM {
                    let imps = m.parameters.filter { $0.kind == "IMPORTING" || $0.kind == "CHANGING" }
                    if !imps.isEmpty {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Import Parameters").font(.system(size: 12, weight: .bold))
                            ForEach(imps) { p in
                                HStack {
                                    Text(p.name).font(.system(size: 12, weight: .semibold, design: .monospaced)).frame(width: 180, alignment: .leading)
                                    TextField(p.typeName, text: Binding(
                                        get: { app.se24TestInputs[p.name] ?? "" },
                                        set: { app.se24TestInputs[p.name] = $0 }
                                    ))
                                    .textFieldStyle(.roundedBorder)
                                    .font(.system(size: 12, design: .monospaced))
                                    .frame(width: 280)
                                    Text(p.typeName).font(.system(size: 11, design: .monospaced)).foregroundColor(BlueCrystal.muted)
                                }
                            }
                        }
                        .padding(12).background(Color.white).overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
                    }
                }
                if let res = app.se24ExecResult {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text(res.ok ? "Execution Completed (Native Swift + SQLite \(app.db.sqliteVersion))" : "Execution Error")
                                .font(.system(size: 12.5, weight: .bold))
                                .foregroundColor(res.ok ? BlueCrystal.green : BlueCrystal.red)
                            Spacer()
                            Text("\(String(format: "%.2f", res.durationMs)) ms · SY-SUBRC=\(res.sySubrc) · SY-DBCNT=\(res.syDbcnt)")
                                .font(.system(size: 11.5, design: .monospaced)).foregroundColor(BlueCrystal.muted)
                        }
                        if let err = res.error { Text(err).foregroundColor(BlueCrystal.red).font(.system(size: 12, design: .monospaced)) }
                        if !res.writeOutput.isEmpty {
                            Text("ABAP List Output (WRITE)").font(.system(size: 12, weight: .bold))
                            Text(res.writeOutput.joined(separator: "\n"))
                                .font(.system(size: 12, design: .monospaced))
                                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                                .background(BlueCrystal.zebra).overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.gridLine))
                        }
                        if let ret = res.returning {
                            Text("RETURNING: \(ret)").font(.system(size: 12, weight: .semibold, design: .monospaced))
                        }
                        if !res.sqlTrace.isEmpty {
                            Text("Native SQLite 3 Trace (\(res.sqlTrace.count))").font(.system(size: 12, weight: .bold))
                            ForEach(res.sqlTrace, id: \.self) { q in
                                Text(q).font(.system(size: 11.5, design: .monospaced)).foregroundColor(BlueCrystal.primaryDark)
                            }
                        }
                    }
                    .padding(12).background(Color.white).overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border, lineWidth: 1))
                }
            }.padding(16)
        }
    }
}

/* =====================================================================
   SE11 — ABAP DICTIONARY (INITIAL SCREEN WITH RADIO BUTTONS -> DISPLAY)
   ===================================================================== */
struct Se11View: View {
    @ObservedObject var app: SapAppState

    var body: some View {
        if !app.se11InObject {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("ABAP Dictionary: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(BlueCrystal.primaryDark)
                    Divider()
                    ForEach([("TABL", "Database table"), ("DATA_TYPE", "Data type (STRU / DTEL / TTYP)"), ("DOMA", "Domain"), ("DDLS", "View / CDS View")], id: \.0) { kind, label in
                        HStack(spacing: 10) {
                            Button(action: { app.se11Radio = kind }) {
                                HStack(spacing: 6) {
                                    Image(systemName: app.se11Radio == kind ? "largecircle.fill.circle" : "circle")
                                        .foregroundColor(BlueCrystal.primary)
                                    Text(label).font(.system(size: 12.5)).foregroundColor(BlueCrystal.fg)
                                }
                            }.buttonStyle(.plain).frame(width: 210, alignment: .leading)

                            if app.se11Radio == kind {
                                TextField("Object name...", text: $app.se11InputName)
                                    .textFieldStyle(.plain)
                                    .font(.system(size: 12.5, weight: .semibold, design: .monospaced))
                                    .padding(.horizontal, 7).padding(.vertical, 4)
                                    .frame(width: 260)
                                    .background(Color.white)
                                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border))
                                    .onSubmit { openSe11() }
                                Menu("F4") {
                                    ForEach(matchingDdic(kind), id: \.self) { nm in Button(nm) { app.se11InputName = nm } }
                                }.frame(width: 55)
                            } else {
                                Rectangle().fill(Color.gray.opacity(0.1)).frame(width: 260, height: 24)
                                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.gridLine))
                            }
                        }
                    }
                    HStack(spacing: 8) {
                        Spacer().frame(width: 210)
                        Button(action: openSe11) { Label("Display", systemImage: "eyeglasses") }
                            .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                        Button(action: {
                            let t = app.se11InputName.trimmingCharacters(in: .whitespaces).uppercased()
                            if !t.isEmpty { app.se16TableName = t; app.tcode = .se16n; app.se16ShowResults = false }
                        }) { Label("Contents (SE16N)", systemImage: "tablecells") }
                            .buttonStyle(SapBlueCrystalButtonStyle())
                    }.padding(.top, 6)
                }
                .padding(18).frame(maxWidth: 660, alignment: .leading)
                .background(Color.white).overlay(RoundedRectangle(cornerRadius: 3).stroke(BlueCrystal.border))
                Spacer()
            }.padding(16)
        } else if let d = app.model.ddic[app.se11InputName.uppercased()] {
            VStack(spacing: 0) {
                HStack(spacing: 10) {
                    Button("Initial Screen") { app.se11InObject = false }.buttonStyle(SapBlueCrystalButtonStyle())
                    Text("\(d.kind): \(d.name)").font(.system(size: 13, weight: .bold, design: .monospaced))
                    Text("— \(d.description)").font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                    Spacer()
                    if d.kind == "TABL" {
                        Button("Contents (SE16N)") { app.se16TableName = d.name; app.tcode = .se16n; app.se16ShowResults = false }
                            .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                    }
                }
                .padding(10).background(BlueCrystal.headerRow)
                Divider()
                ScrollView {
                    VStack(spacing: 0) {
                        HStack {
                            Text("Field").frame(width: 200, alignment: .leading)
                            Text("Key").frame(width: 45, alignment: .center)
                            Text("Data Element").frame(width: 200, alignment: .leading)
                            Text("Data Type").frame(width: 90, alignment: .leading)
                            Text("Length").frame(width: 70, alignment: .trailing)
                            Spacer()
                        }
                        .font(.system(size: 11.5, weight: .bold)).padding(.horizontal, 10).padding(.vertical, 5).background(BlueCrystal.headerRow)
                        Divider()
                        ForEach(Array(d.fields.enumerated()), id: \.element.id) { idx, f in
                            HStack {
                                Text(f.name).font(.system(size: 12, weight: .semibold, design: .monospaced)).frame(width: 200, alignment: .leading)
                                Image(systemName: f.isKey ? "checkmark.square.fill" : "square").foregroundColor(f.isKey ? BlueCrystal.primary : BlueCrystal.muted).frame(width: 45)
                                Text(f.rollname.isEmpty ? "—" : f.rollname).font(.system(size: 12, design: .monospaced)).frame(width: 200, alignment: .leading)
                                Text(f.datatype).font(.system(size: 12, design: .monospaced)).frame(width: 90, alignment: .leading)
                                Text("\(f.length)").font(.system(size: 12, design: .monospaced)).frame(width: 70, alignment: .trailing)
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                            Divider()
                        }
                    }
                }.background(Color.white)
            }
        }
    }

    private func matchingDdic(_ kind: String) -> [String] {
        app.model.ddic.values.filter {
            kind == "DATA_TYPE" ? ($0.kind == "STRU" || $0.kind == "DTEL" || $0.kind == "TTYP") : $0.kind == kind
        }.map(\.name).sorted()
    }

    private func openSe11() {
        let k = app.se11InputName.trimmingCharacters(in: .whitespaces).uppercased()
        if app.model.ddic[k] != nil { app.se11InputName = k; app.se11InObject = true; app.setStatus("Displayed \(k).") }
        else { app.setStatus("Dictionary object \(k) not found.", error: true) }
    }
}

/* =====================================================================
   SE16N — GENERAL TABLE DISPLAY (CRITERIA + ALV + NATIVE SQLITE 3 SQL)
   ===================================================================== */
struct Se16nView: View {
    @ObservedObject var app: SapAppState

    var body: some View {
        let tables = app.db.listTableNames()
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text("Table:").font(.system(size: 12, weight: .bold))
                Picker("", selection: $app.se16TableName) {
                    ForEach(tables, id: \.self) { t in Text(t).tag(t) }
                }.labelsHidden().frame(width: 220)
                Text("Max. Hits:").font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                TextField("500", text: $app.se16MaxHits).textFieldStyle(.roundedBorder).frame(width: 65)
                Button(action: runSe16nQuery) { Label("Execute (F8)", systemImage: "play.fill") }
                    .buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                Button(app.se16ShowSql ? "Table Criteria" : "SQLite SQL Console") { app.se16ShowSql.toggle() }
                    .buttonStyle(SapBlueCrystalButtonStyle())
                Spacer()
            }
            .padding(10).background(BlueCrystal.headerRow)
            Divider()

            if app.se16ShowSql {
                VStack(alignment: .leading, spacing: 8) {
                    TextEditor(text: $app.se16SqlText)
                        .font(.system(size: 12.5, design: .monospaced))
                        .frame(height: 90)
                        .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border))
                    HStack {
                        Button("Run Native SQLite SQL") {
                            let r = app.db.executeSql(app.se16SqlText)
                            app.se16SqlResult = r
                            app.setStatus(r.message, error: r.error != nil)
                        }.buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                        Button("SHOW TABLES") { app.se16SqlText = "SHOW TABLES"; app.se16SqlResult = app.db.executeSql("SHOW TABLES") }
                            .buttonStyle(SapBlueCrystalButtonStyle())
                    }
                    if let res = app.se16SqlResult {
                        alvGrid(res)
                    }
                }.padding(12).background(Color.white)
            } else if app.se16ShowResults, let res = app.se16SqlResult {
                VStack(spacing: 0) {
                    HStack {
                        Button("Back to Selection Criteria") { app.se16ShowResults = false }.buttonStyle(SapBlueCrystalButtonStyle())
                        Text(res.message).font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                        Spacer()
                    }.padding(8).background(BlueCrystal.zebra)
                    alvGrid(res)
                }.background(Color.white)
            } else {
                // SE16N Selection Criteria Grid
                let cols = app.db.executeSql("PRAGMA table_info(\"\(app.se16TableName)\")").rows.compactMap { $0["NAME"] }
                ScrollView {
                    VStack(spacing: 0) {
                        HStack {
                            Text("Field Name").frame(width: 210, alignment: .leading)
                            Text("From Value").frame(width: 220, alignment: .leading)
                            Text("To Value").frame(width: 220, alignment: .leading)
                            Spacer()
                        }.font(.system(size: 11.5, weight: .bold)).padding(.horizontal, 10).padding(.vertical, 5).background(BlueCrystal.headerRow)
                        Divider()
                        ForEach(Array(cols.enumerated()), id: \.element) { idx, c in
                            HStack {
                                Text(c).font(.system(size: 12, weight: .semibold, design: .monospaced)).frame(width: 210, alignment: .leading)
                                TextField("", text: Binding(get: { app.se16FromFilters[c] ?? "" }, set: { app.se16FromFilters[c] = $0 }))
                                    .textFieldStyle(.roundedBorder).font(.system(size: 12, design: .monospaced)).frame(width: 220)
                                TextField("", text: Binding(get: { app.se16ToFilters[c] ?? "" }, set: { app.se16ToFilters[c] = $0 }))
                                    .textFieldStyle(.roundedBorder).font(.system(size: 12, design: .monospaced)).frame(width: 220)
                                Spacer()
                            }
                            .padding(.horizontal, 10).padding(.vertical, 4)
                            .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                            Divider()
                        }
                    }
                }.background(Color.white)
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
        app.setStatus(res.message, error: res.error != nil)
    }

    private func alvGrid(_ res: SqlQueryResult) -> some View {
        ScrollView([.horizontal, .vertical]) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 0) {
                    ForEach(res.columns, id: \.self) { c in
                        Text(c).font(.system(size: 11.5, weight: .bold, design: .monospaced))
                            .frame(width: 150, alignment: .leading).padding(.horizontal, 6).padding(.vertical, 4)
                            .background(BlueCrystal.headerRow)
                            .overlay(Rectangle().stroke(BlueCrystal.gridLine, lineWidth: 0.5))
                    }
                }
                ForEach(Array(res.rows.enumerated()), id: \.offset) { idx, row in
                    HStack(spacing: 0) {
                        ForEach(res.columns, id: \.self) { c in
                            Text(row[c] ?? "").font(.system(size: 11.5, design: .monospaced)).lineLimit(1)
                                .frame(width: 150, alignment: .leading).padding(.horizontal, 6).padding(.vertical, 3)
                                .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                                .overlay(Rectangle().stroke(BlueCrystal.gridLine, lineWidth: 0.5))
                        }
                    }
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
    var body: some View {
        let progs = app.model.oo.values.filter { $0.kind == "PROG" }.map(\.name).sorted()
        if !app.se38InObject {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("ABAP Editor: Initial Screen").font(.system(size: 13, weight: .bold)).foregroundColor(BlueCrystal.primaryDark)
                    Divider()
                    HStack {
                        Text("Program").frame(width: 90, alignment: .leading)
                        TextField("ZREP_...", text: $app.se38InputName).textFieldStyle(.roundedBorder).font(.system(size: 12.5, design: .monospaced)).frame(width: 280)
                        Menu("F4") { ForEach(progs, id: \.self) { p in Button(p) { app.se38InputName = p } } }.frame(width: 55)
                    }
                    HStack(spacing: 8) {
                        Spacer().frame(width: 90)
                        Button("Display") { openProg(edit: false) }.buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                        Button("Change") { openProg(edit: true) }.buttonStyle(SapBlueCrystalButtonStyle())
                    }
                }.padding(18).frame(maxWidth: 560, alignment: .leading).background(Color.white).overlay(RoundedRectangle(cornerRadius: 3).stroke(BlueCrystal.border))
                Spacer()
            }.padding(16)
        } else {
            VStack(spacing: 0) {
                HStack {
                    Button("Initial Screen") { app.se38InObject = false }.buttonStyle(SapBlueCrystalButtonStyle())
                    Button("Execute (F8)") { app.se38ExecResult = app.db.executeAbap(code: app.se38EditorText, inputs: [:]) }.buttonStyle(SapBlueCrystalButtonStyle(primary: true))
                    Spacer()
                }.padding(8).background(BlueCrystal.headerRow)
                NativeAbapEditor(text: $app.se38EditorText, isEditable: app.se38EditMode)
                if let r = app.se38ExecResult, !r.writeOutput.isEmpty {
                    Text(r.writeOutput.joined(separator: "\n")).font(.system(size: 12, design: .monospaced))
                        .padding(10).frame(maxWidth: .infinity, alignment: .leading).background(Color.white)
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
    var body: some View {
        let e070 = app.db.executeSql("SELECT TRKORR, TRFUNCTION, TRSTATUS, AS4USER, STRKORR FROM E070").rows
        let e07t = Dictionary(uniqueKeysWithValues: app.db.executeSql("SELECT TRKORR, AS4TEXT FROM E07T").rows.map { ($0["TRKORR"] ?? "", $0["AS4TEXT"] ?? "") })
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text("Transport Organizer — Local SQLite 3 (E070 / E07T)").font(.system(size: 13, weight: .bold)).foregroundColor(BlueCrystal.primaryDark)
                ForEach(Array(e070.enumerated()), id: \.offset) { idx, r in
                    let tr = r["TRKORR"] ?? ""
                    let isTask = !(r["STRKORR"] ?? "").isEmpty
                    HStack {
                        if isTask { Spacer().frame(width: 24) }
                        Image(systemName: isTask ? "doc.text" : "shippingbox.fill").foregroundColor(BlueCrystal.primary)
                        Text(tr).font(.system(size: 12, weight: .bold, design: .monospaced)).frame(width: 115, alignment: .leading)
                        Text(r["TRSTATUS"] == "R" ? "Released" : "Modifiable")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundColor(r["TRSTATUS"] == "R" ? BlueCrystal.green : BlueCrystal.amber)
                            .frame(width: 80, alignment: .leading)
                        Text(r["AS4USER"] ?? "").font(.system(size: 11.5, design: .monospaced)).frame(width: 90, alignment: .leading)
                        Text(e07t[tr] ?? "").font(.system(size: 12)).foregroundColor(BlueCrystal.muted)
                        Spacer()
                    }
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(idx % 2 == 0 ? Color.white : BlueCrystal.zebra)
                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.gridLine, lineWidth: 0.5))
                }
            }.padding(14)
        }
    }
}

struct Se80View: View {
    @ObservedObject var app: SapAppState
    var body: some View {
        HSplitView {
            VStack(alignment: .leading, spacing: 6) {
                Text("Repository Browser (SE80)").font(.system(size: 11.5, weight: .bold)).foregroundColor(BlueCrystal.muted)
                TextField("Filter...", text: $app.se80Filter).textFieldStyle(.roundedBorder)
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        ForEach(app.model.oo.keys.sorted().filter { app.se80Filter.isEmpty || $0.contains(app.se80Filter.uppercased()) }, id: \.self) { name in
                            Button(action: {
                                app.se24InputName = name
                                app.openSe24Object(edit: false)
                                app.tcode = .se24
                            }) {
                                HStack {
                                    Image(systemName: "cube.box").foregroundColor(BlueCrystal.primary)
                                    Text(name).font(.system(size: 11.5, design: .monospaced))
                                    Spacer()
                                }.padding(.vertical, 3).padding(.horizontal, 6)
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
            .padding(10).frame(minWidth: 230, maxWidth: 300).background(BlueCrystal.shellTop)
            Se24View(app: app)
        }
    }
}

struct SapEasyAccessView: View {
    @ObservedObject var app: SapAppState
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text("Favorites").font(.system(size: 12.5, weight: .bold)).foregroundColor(BlueCrystal.primaryDark)
                easyRow("SE24", "Class Builder (Initial Screen)")
                easyRow("SE11", "ABAP Dictionary (Initial Screen)")
                easyRow("SE16N", "General Table Display (Native SQLite 3)")
                easyRow("SE38", "ABAP Editor")
                easyRow("SE09", "Transport Organizer")
                easyRow("SE80", "Object Navigator")
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.white).overlay(RoundedRectangle(cornerRadius: 2).stroke(BlueCrystal.border))
            .padding(14)
        }
    }
    private func easyRow(_ code: String, _ desc: String) -> some View {
        Button(action: { app.executeOkCode("/n\(code)") }) {
            HStack(spacing: 8) {
                Image(systemName: "macwindow").foregroundColor(BlueCrystal.primary)
                Text(code).font(.system(size: 12, weight: .bold, design: .monospaced)).frame(width: 70, alignment: .leading)
                Text(desc).font(.system(size: 12.5)).foregroundColor(BlueCrystal.fg)
                Spacer()
            }.padding(.vertical, 4).padding(.horizontal, 8)
        }.buttonStyle(.plain)
    }
}
