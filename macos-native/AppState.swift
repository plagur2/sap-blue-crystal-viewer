import Cocoa
import Foundation
import SwiftUI

final class SapAppState: ObservableObject {
    @Published var model = SapRepositoryModel()
    @Published var tcode: SapTCode = .se24
    @Published var isDarkMode: Bool = (NSApp?.effectiveAppearance.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua)
    @Published var okCodeInput: String = ""
    @Published var focusOkCodeTick: Int = 0
    @Published var statusText: String = "Initializing SAP Logon 800 Native..."
    @Published var statusIsError: Bool = false

    // Repositories dropdown (default local CTS + all plagur2 GitHub repos)
    @Published var availableRepos: [GitHubRepoItem] = []
    @Published var selectedRepoFullName: String = "local/abap-ado-transport-sync"
    @Published var localRepoURL: URL? = nil

    // SE24 State (starts on authentic Class Builder: Initial Screen!)
    @Published var se24InputName: String = ""
    @Published var se24InObject: Bool = false
    @Published var se24EditMode: Bool = false
    @Published var se24Tab: String = "Methods"
    @Published var se24ActiveMethod: String? = nil
    @Published var se24SelectedMethod: String = ""
    @Published var se24MethodSubView: String = "list" // list | params | exceptions
    @Published var se24ShowSignature: Bool = true
    @Published var se24EditorText: String = ""
    @Published var editorJumpLine: Int? = nil
    @Published var editorJumpTick: Int = 0
    @Published var whereUsedSymbol: String = ""
    @Published var whereUsedHits: [WhereUsedHit] = []
    @Published var showWhereUsedPanel: Bool = false
    @Published var se24TestMode: Bool = false
    @Published var se24TestMethod: String = ""
    @Published var se24TestInputs: [String: String] = [:]
    @Published var se24ExecResult: AbapExecResult? = nil
    @Published var debuggerArmed: Bool = false
    @Published var se24DebugActive: Bool = false
    @Published var se24DebugStepIdx: Int = 0
    @Published var se24Breakpoints: Set<Int> = []
    @Published var se24UnitResults: [(method: String, passed: Bool, durationMs: Double, message: String)] = []
    @Published var showUnitTestPanel: Bool = false

    // SE11 State (starts on authentic ABAP Dictionary: Initial Screen!)
    @Published var se11Radio: String = "TABL"
    @Published var se11InputName: String = ""
    @Published var se11InObject: Bool = false
    @Published var se11Tab: String = "Fields"

    // SE16N State (starts on authentic Selection Criteria!)
    @Published var se16TableName: String = ""
    @Published var se16MaxHits: String = "500"
    @Published var se16ShowResults: Bool = false
    @Published var se16ShowSql: Bool = false
    @Published var se16EditMode: Bool = false
    @Published var se16FromFilters: [String: String] = [:]
    @Published var se16ToFilters: [String: String] = [:]
    @Published var se16SqlText: String = "SELECT * FROM E070"
    @Published var se16SqlResult: SqlQueryResult? = nil

    // SE38 State
    @Published var se38InputName: String = ""
    @Published var se38InObject: Bool = false
    @Published var se38EditMode: Bool = false
    @Published var se38EditorText: String = ""
    @Published var se38ExecResult: AbapExecResult? = nil

    // SE37 State
    @Published var se37InputName: String = ""
    @Published var se37InObject: Bool = false
    @Published var se37Tab: String = "Source Code"
    @Published var se37EditMode: Bool = false
    @Published var se37EditorText: String = ""
    @Published var se37TestMode: Bool = false
    @Published var se37TestInputs: [String: String] = [:]
    @Published var se37ExecResult: AbapExecResult? = nil

    // SE91 State
    @Published var se91InputName: String = ""
    @Published var se91InObject: Bool = false

    // SE18 / SE19 State
    @Published var se18Tab: String = "Implementations" // Definitions | Implementations

    // SE80 State
    @Published var se80Filter: String = ""
    @Published var se80DetailPane: String = "SE24" // SE24 | SE11 | SE38
    @Published var se80SelectedNode: String = ""

    // Navigation history for F3 Back (full object context)
    struct NavSnapshot {
        let tcode: SapTCode
        let se24InputName: String
        let se24InObject: Bool
        let se24Tab: String
        let se24ActiveMethod: String?
        let se24EditorText: String
        let se24TestMode: Bool
        let se11InputName: String
        let se11InObject: Bool
        let se16TableName: String
        let se16ShowResults: Bool
        let se38InputName: String
        let se38InObject: Bool
    }
    @Published var history: [NavSnapshot] = []

    let db: NativeSqliteEngine

    init() {
        let dbFile = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".sap-logon-800")
            .appendingPathComponent("sap_native.db").path
        self.db = NativeSqliteEngine(dbPath: dbFile)

        // Default local CTS repo auto-discovery
        let envRepo = ProcessInfo.processInfo.environment["SAP_REPO_DIR"]
        let defaultCts = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent(".gemini/antigravity/scratch/abap-ado-transport-sync")
        let repoUrl = envRepo.map { URL(fileURLWithPath: $0) } ?? defaultCts

        let localItem = GitHubRepoItem(fullName: "local/abap-ado-transport-sync", owner: "local", repo: "abap-ado-transport-sync", defaultBranch: "local", isLocal: true)
        let ghCtsItem = GitHubRepoItem(fullName: "plagur2/abap-ado-transport-sync", owner: "plagur2", repo: "abap-ado-transport-sync", defaultBranch: "main", isLocal: false)
        self.availableRepos = [localItem, ghCtsItem]

        if FileManager.default.fileExists(atPath: repoUrl.path) {
            self.localRepoURL = repoUrl
            self.selectedRepoFullName = localItem.fullName
            loadLocalRepo(repoUrl)
        } else {
            self.selectedRepoFullName = ghCtsItem.fullName
            loadGitHubRepo(owner: "plagur2", repo: "abap-ado-transport-sync", branch: "main")
        }
        fetchAllPlagur2Repos()
    }

    var screenTitle: String {
        switch tcode {
        case .easyAccess: return "SAP Easy Access"
        case .se24:
            if se24TestMode { return "Test Class \(se24InputName.uppercased()) — Execution Environment" }
            if let m = se24ActiveMethod { return "Class Builder: \(se24EditMode ? "Change" : "Display") Method \(se24InputName.uppercased())=>\(m)" }
            if se24InObject { return "Class Builder: \(se24EditMode ? "Change" : "Display") Class \(se24InputName.uppercased())" }
            return "Class Builder: Initial Screen"
        case .se11:
            if se11InObject { return "Dictionary: Display \(model.ddic[se11InputName.uppercased()]?.kind ?? "Object") \(se11InputName.uppercased())" }
            return "ABAP Dictionary: Initial Screen"
        case .se16n:
            return se16ShowResults ? "General Table Display: \(se16TableName) — ALV Grid" : "General Table Display"
        case .se38:
            if se38InObject { return "ABAP Editor: \(se38EditMode ? "Change" : "Display") Report \(se38InputName.uppercased())" }
            return "ABAP Editor: Initial Screen"
        case .se37:
            if se37TestMode { return "Test Function Module: \(se37InputName.uppercased())" }
            if se37InObject { return "Function Builder: Display \(se37InputName.uppercased())" }
            return "Function Builder: Initial Screen"
        case .se91:
            if se91InObject { return "Message Maintenance: Display Messages (\(se91InputName.uppercased()))" }
            return "Message Maintenance: Initial Screen"
        case .se18:
            return se18Tab == "Definitions" ? "BAdI Builder: Definitions (SE18)" : "BAdI Builder: Implementations (SE19)"
        case .se09: return "Transport Organizer"
        case .se80: return "Object Navigator"
        }
    }

    func pushHistory() {
        history.append(NavSnapshot(
            tcode: tcode,
            se24InputName: se24InputName,
            se24InObject: se24InObject,
            se24Tab: se24Tab,
            se24ActiveMethod: se24ActiveMethod,
            se24EditorText: se24EditorText,
            se24TestMode: se24TestMode,
            se11InputName: se11InputName,
            se11InObject: se11InObject,
            se16TableName: se16TableName,
            se16ShowResults: se16ShowResults,
            se38InputName: se38InputName,
            se38InObject: se38InObject
        ))
        if history.count > 60 { history.removeFirst() }
    }

    func goBack() {
        if let prev = history.popLast() {
            tcode = prev.tcode
            se24InputName = prev.se24InputName
            se24InObject = prev.se24InObject
            se24Tab = prev.se24Tab
            se24ActiveMethod = prev.se24ActiveMethod
            se24EditorText = prev.se24EditorText
            se24TestMode = prev.se24TestMode
            se11InputName = prev.se11InputName
            se11InObject = prev.se11InObject
            se16TableName = prev.se16TableName
            se16ShowResults = prev.se16ShowResults
            se38InputName = prev.se38InputName
            se38InObject = prev.se38InObject
            setStatus("Returned to \(screenTitle).")
            return
        }
        // Smart SAP F3 back within current transaction
        if tcode == .se24 {
            if se24TestMode { se24TestMode = false }
            else if se24ActiveMethod != nil { se24ActiveMethod = nil }
            else if se24InObject { se24InObject = false }
            else { tcode = .easyAccess }
        } else if tcode == .se11 && se11InObject {
            se11InObject = false
        } else if tcode == .se16n && se16ShowResults {
            se16ShowResults = false
        } else if tcode == .se38 && se38InObject {
            se38InObject = false
        } else if tcode == .se37 {
            if se37TestMode { se37TestMode = false }
            else if se37InObject { se37InObject = false }
            else { tcode = .easyAccess }
        } else if tcode == .se91 && se91InObject {
            se91InObject = false
        } else {
            tcode = .easyAccess
        }
    }

    /// Trigger authentic SAP F8 (Execute / Test) for the current screen
    func triggerExecuteF8() {
        switch tcode {
        case .se24:
            if se24TestMode {
                runSe24MethodF8()
            } else if se24InObject, let obj = model.oo[se24InputName.uppercased()] {
                if let activeM = se24ActiveMethod {
                    se24TestMethod = activeM
                    se24ExecResult = nil
                    se24TestMode = true
                } else if let selM = obj.methods.first(where: { $0.name == se24SelectedMethod && !$0.code.isEmpty }) ?? obj.methods.first(where: { !$0.code.isEmpty }) {
                    se24TestMethod = selM.name
                    se24ExecResult = nil
                    se24TestMode = true
                }
            }
        case .se38:
            if se38InObject {
                se38ExecResult = db.executeAbap(code: se38EditorText, inputs: [:])
                setStatus("Executed report \(se38InputName.uppercased()) (F8).")
            }
        case .se37:
            if se37TestMode {
                se37ExecResult = db.executeAbap(code: se37EditorText, inputs: se37TestInputs)
                setStatus("Executed Function Module \(se37InputName.uppercased()) (F8).")
            } else if se37InObject {
                se37ExecResult = nil
                se37TestMode = true
            }
        case .se16n:
            if !se16TableName.isEmpty {
                let limit = Int(se16MaxHits) ?? 500
                let res = db.executeSql("SELECT * FROM \"\(se16TableName)\" LIMIT \(limit)")
                se16SqlResult = res
                se16ShowResults = true
                setStatus(res.message, error: res.error != nil)
            }
        default:
            break
        }
    }

    func setStatus(_ msg: String, error: Bool = false) {
        statusText = msg
        statusIsError = error
    }

    func executeOkCode(_ raw: String) {
        let cmd = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if cmd.isEmpty { return }
        okCodeInput = ""
        if cmd == "&SAP_EDIT" {
            se16EditMode.toggle()
            setStatus(se16EditMode ? "SAP editing function (&SAP_EDIT) is activated in SE16N." : "SAP editing function deactivated.")
            return
        }
        if cmd == "/H" {
            debuggerArmed.toggle()
            setStatus(debuggerArmed ? "Debugging switched on (/h) — next F8 opens the Native ABAP Debugger." : "Debugging switched off.")
            return
        }
        if cmd == "/N" {
            tcode = .easyAccess; se24InObject = false; se24ActiveMethod = nil; se24TestMode = false
            se11InObject = false; se16ShowResults = false; se38InObject = false; history.removeAll()
            setStatus("Exited to SAP Easy Access.")
            return
        }
        let target = cmd.hasPrefix("/N") || cmd.hasPrefix("/O") ? String(cmd.dropFirst(2)) : cmd
        if target == "SE19" {
            pushHistory()
            tcode = .se18
            se18Tab = "Implementations"
            setStatus("Started transaction SE19 (BAdI Implementations).")
            return
        }
        if let tx = SapTCode(rawValue: target) {
            pushHistory()
            tcode = tx
            if tx == .se18 { se18Tab = "Definitions" }
            se24InObject = false; se24ActiveMethod = nil; se24TestMode = false
            se11InObject = false; se16ShowResults = false; se38InObject = false
            se37InObject = false; se37TestMode = false; se91InObject = false
            setStatus("Started transaction \(tx.rawValue).")
        } else {
            setStatus("Transaction \(target) does not exist. Try SE24, SE11, SE16N, SE38, SE37, SE91, SE18, SE19, SE09, SE80, or /n.", error: true)
        }
    }

    func loadLocalRepo(_ url: URL) {
        let parsed = AbapParser.loadLocalDirectory(url)
        applyLoadedModel(parsed, label: "LOCAL \(url.lastPathComponent)")
    }

    func applyLoadedModel(_ parsed: SapRepositoryModel, label: String) {
        self.model = parsed
        var seedCount = 0
        if let seed = parsed.sandboxSeedJson {
            seedCount = db.loadSeedJson(seed)
        }
        let sortedClasses = parsed.oo.values.filter { $0.kind == "CLAS" || $0.kind == "INTF" }.map(\.name).sorted()
        if se24InputName.isEmpty || parsed.oo[se24InputName.uppercased()] == nil {
            se24InputName = sortedClasses.first ?? ""
        }
        let sortedTables = parsed.ddic.values.filter { $0.kind == "TABL" }.map(\.name).sorted()
        if se11InputName.isEmpty || parsed.ddic[se11InputName.uppercased()] == nil {
            se11InputName = sortedTables.first ?? parsed.ddic.keys.sorted().first ?? ""
        }
        let dbTables = db.listTableNames()
        if se16TableName.isEmpty || !dbTables.contains(se16TableName) {
            se16TableName = dbTables.first(where: { $0.hasPrefix("Z") }) ?? dbTables.first ?? ""
        }
        let progs = parsed.oo.values.filter { $0.kind == "PROG" }.map(\.name).sorted()
        se38InputName = progs.first ?? ""
        se37InputName = parsed.functions.keys.sorted().first ?? ""
        se91InputName = parsed.messages.keys.sorted().first ?? ""
        setStatus("Connected to \(label): \(parsed.oo.count) OO, \(parsed.ddic.count) DDIC, \(parsed.functions.count) FMs, \(parsed.badis.count) BAdIs, \(seedCount) SQLite tables (SQLite \(db.sqliteVersion)).")
    }

    func selectRepo(_ fullName: String) {
        selectedRepoFullName = fullName
        guard let item = availableRepos.first(where: { $0.fullName == fullName }) else { return }
        se24InObject = false; se24ActiveMethod = nil; se24TestMode = false; se11InObject = false
        if item.isLocal, let url = localRepoURL {
            loadLocalRepo(url)
        } else {
            loadGitHubRepo(owner: item.owner, repo: item.repo, branch: item.defaultBranch)
        }
    }

    func fetchAllPlagur2Repos() {
        guard let url = URL(string: "https://api.github.com/users/plagur2/repos?per_page=100&sort=updated") else { return }
        var req = URLRequest(url: url)
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        URLSession.shared.dataTask(with: req) { [weak self] data, _, _ in
            guard let data = data,
                  let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return }
            let fetched = arr.compactMap { r -> GitHubRepoItem? in
                guard let fn = r["full_name"] as? String,
                      let name = r["name"] as? String,
                      let owner = (r["owner"] as? [String: Any])?["login"] as? String else { return nil }
                let br = (r["default_branch"] as? String) ?? "main"
                return GitHubRepoItem(fullName: fn, owner: owner, repo: name, defaultBranch: br, isLocal: false)
            }
            DispatchQueue.main.async {
                guard let self = self else { return }
                var list: [GitHubRepoItem] = []
                if self.localRepoURL != nil {
                    list.append(GitHubRepoItem(fullName: "local/abap-ado-transport-sync", owner: "local", repo: "abap-ado-transport-sync", defaultBranch: "local", isLocal: true))
                }
                let sorted = fetched.sorted { a, b in
                    if a.repo == "abap-ado-transport-sync" { return true }
                    if b.repo == "abap-ado-transport-sync" { return false }
                    return a.fullName < b.fullName
                }
                list.append(contentsOf: sorted)
                if !list.isEmpty { self.availableRepos = list }
            }
        }.resume()
    }

    func loadGitHubRepo(owner: String, repo: String, branch: String) {
        setStatus("Loading \(owner)/\(repo)@\(branch) from GitHub...")
        guard let treeUrl = URL(string: "https://api.github.com/repos/\(owner)/\(repo)/git/trees/\(branch)?recursive=1") else { return }
        var req = URLRequest(url: treeUrl)
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        URLSession.shared.dataTask(with: req) { [weak self] data, _, err in
            guard let self = self else { return }
            if let err = err {
                DispatchQueue.main.async { self.setStatus("GitHub error: \(err.localizedDescription)", error: true) }
                return
            }
            guard let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let tree = json["tree"] as? [[String: Any]] else {
                DispatchQueue.main.async { self.setStatus("Could not read tree for \(owner)/\(repo)@\(branch).", error: true) }
                return
            }
            let paths = tree.compactMap { item -> String? in
                guard (item["type"] as? String) == "blob", let p = item["path"] as? String else { return nil }
                let low = p.lowercased()
                return AbapParser.supportedSuffixes.contains(where: { low.hasSuffix($0) }) ? p : nil
            }
            let group = DispatchGroup()
            var fileMap: [String: String] = [:]
            let lock = NSLock()
            for p in paths {
                guard let rawUrl = URL(string: "https://raw.githubusercontent.com/\(owner)/\(repo)/\(branch)/\(p)") else { continue }
                group.enter()
                URLSession.shared.dataTask(with: rawUrl) { d, _, _ in
                    if let d = d, let txt = String(data: d, encoding: .utf8) {
                        lock.lock(); fileMap[p] = txt; lock.unlock()
                    }
                    group.leave()
                }.resume()
            }
            group.notify(queue: .main) {
                let parsed = AbapParser.buildModel(from: fileMap)
                self.applyLoadedModel(parsed, label: "\(owner)/\(repo)@\(branch)")
            }
        }.resume()
    }

    func openSe24Object(edit: Bool) {
        let key = se24InputName.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard let obj = model.oo[key] else {
            setStatus("Class/Interface \(key) does not exist in repository.", error: true)
            return
        }
        pushHistory()
        se24InputName = obj.name
        se24EditMode = edit
        se24InObject = true
        se24ActiveMethod = nil
        se24MethodSubView = "list"
        se24SelectedMethod = obj.methods.first?.name ?? ""
        se24TestMode = false
        se24EditorText = obj.fullSource
        setStatus("\(edit ? "Change" : "Display") \(obj.kind) \(obj.name).")
    }

    func openSe24Method(_ m: AbapMethod) {
        pushHistory()
        se24ActiveMethod = m.name
        se24EditorText = m.code.isEmpty ? "* Interface declaration — no implementation body." : m.code
        setStatus("Opened method \(se24InputName)=>\(m.name).")
    }

    func saveActiveSe24Edit() {
        let key = se24InputName.uppercased()
        guard var obj = model.oo[key] else { return }
        if let mname = se24ActiveMethod, let idx = obj.methods.firstIndex(where: { $0.name == mname }) {
            let oldCode = obj.methods[idx].code
            obj.methods[idx].code = se24EditorText
            if !oldCode.isEmpty {
                obj.fullSource = obj.fullSource.replacingOccurrences(of: oldCode, with: se24EditorText)
            }
        } else {
            obj.fullSource = se24EditorText
        }
        model.oo[key] = obj
        if selectedRepoFullName.hasPrefix("local/"), let base = localRepoURL {
            let target = base.appendingPathComponent(obj.filePath)
            try? obj.fullSource.write(to: target, atomically: true, encoding: .utf8)
            setStatus("Saved \(obj.filePath) directly to local filesystem.")
        } else {
            setStatus("Saved changes to \(obj.name) in workspace (ready for F8).")
        }
    }

    /// Authentic SAP Forward Navigation: Double-click any method, class, interface, table, or DDIC type to jump to its definition.
    func navigateToDefinition(symbol rawSym: String, qualifier rawQual: String = "") {
        let sym = rawSym.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        let qual = rawQual.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !sym.isEmpty else { return }

        // 1. Qualified call: `CLASS=>METHOD` or `CLASS=>ATTR`
        if !qual.isEmpty, let targetObj = model.oo[qual] {
            if let m = targetObj.methods.first(where: { $0.name == sym || $0.name.hasSuffix("~" + sym) }) {
                pushHistory()
                tcode = .se24; se24InputName = targetObj.name; se24InObject = true; se24TestMode = false
                se24SelectedMethod = m.name
                openSe24Method(m)
                setStatus("Navigated to \(targetObj.name)=>\(m.name).")
                return
            }
            if targetObj.attributes.contains(where: { $0.name == sym }) {
                pushHistory()
                tcode = .se24; se24InputName = targetObj.name; se24InObject = true; se24ActiveMethod = nil; se24Tab = "Attributes"
                setStatus("Navigated to attribute \(targetObj.name)=>\(sym).")
                return
            }
        }

        // 2. Own method or attribute on currently open SE24 class (e.g. `me->helper( )` or bare `helper( )`)
        if tcode == .se24, let curObj = model.oo[se24InputName.uppercased()] {
            if let m = curObj.methods.first(where: { $0.name == sym || $0.name.hasSuffix("~" + sym) }) {
                se24SelectedMethod = m.name
                openSe24Method(m)
                setStatus("Navigated to \(curObj.name)=>\(m.name).")
                return
            }
            if curObj.attributes.contains(where: { $0.name == sym }) {
                pushHistory()
                se24ActiveMethod = nil; se24Tab = "Attributes"
                setStatus("Navigated to attribute \(curObj.name)=>\(sym).")
                return
            }
        }

        // 3. Global OO object (Class / Interface / Program)
        if let ooObj = model.oo[sym] {
            pushHistory()
            if ooObj.kind == "PROG" {
                tcode = .se38; se38InputName = ooObj.name; se38EditorText = ooObj.fullSource; se38InObject = true
            } else {
                tcode = .se24; se24InputName = ooObj.name; se24InObject = true; se24ActiveMethod = nil; se24TestMode = false
                se24Tab = ooObj.methods.isEmpty ? "Attributes" : "Methods"
                se24SelectedMethod = ooObj.methods.first?.name ?? ""
                se24EditorText = ooObj.fullSource
            }
            setStatus("Opened \(ooObj.kind) \(ooObj.name).")
            return
        }

        // 4. SE11 DDIC Object (Table, Structure, Data Element, Domain, Table Type, CDS View)
        if let dd = model.ddic[sym] {
            pushHistory()
            tcode = .se11; se11InputName = dd.name; se11InObject = true
            setStatus("Opened SE11 \(dd.kind) \(dd.name).")
            return
        }

        // 4b. SE37 Function Module or SE91 Message Class
        if let fm = model.functions[sym] {
            pushHistory()
            tcode = .se37; se37InputName = fm.name; se37EditorText = fm.code; se37InObject = true; se37TestMode = false
            setStatus("Opened Function Module \(fm.name) in SE37.")
            return
        }
        if let mc = model.messages[sym] {
            pushHistory()
            tcode = .se91; se91InputName = mc.name; se91InObject = true
            setStatus("Opened Message Class \(mc.name) in SE91.")
            return
        }

        // 5. Method on any class in repository (e.g. `lo_client->get_pull_request( )`)
        for obj in model.oo.values.sorted(by: { $0.name < $1.name }) {
            if let m = obj.methods.first(where: { $0.name == sym || $0.name.hasSuffix("~" + sym) }) {
                pushHistory()
                tcode = .se24; se24InputName = obj.name; se24InObject = true; se24TestMode = false
                se24SelectedMethod = m.name
                openSe24Method(m)
                setStatus("Navigated to \(obj.name)=>\(m.name).")
                return
            }
        }

        // 6. Local SQLite table (e.g. E070, E071)
        if db.listTableNames().contains(sym) {
            pushHistory()
            tcode = .se16n; se16TableName = sym; se16ShowResults = false
            setStatus("Opened local SQLite table \(sym) in SE16N.")
            return
        }

        // 7. LOCAL OBJECT NAVIGATION (local variables, DATA(...), FIELD-SYMBOLS, TYPES, CONSTANTS, FORM, local classes/methods, parameters)
        // 7a. Check current active editor text first (method body / report / FM)
        let activeCode: String = {
            switch tcode {
            case .se38: return se38EditorText
            case .se37: return se37EditorText
            default: return se24EditorText
            }
        }()
        if let lineNo = findLocalDeclarationLine(symbol: sym, in: activeCode) {
            jumpEditor(to: lineNo)
            setStatus("Navigated to local definition of \(sym) at line \(lineNo).")
            return
        }

        // 7b. Check parameters of the currently open SE24 method
        if tcode == .se24 || (tcode == .se80 && se80DetailPane == "SE24"),
           let curObj = model.oo[se24InputName.uppercased()],
           let mname = se24ActiveMethod,
           let curM = curObj.methods.first(where: { $0.name == mname }),
           let param = curM.parameters.first(where: { $0.name == sym }) {
            se24ShowSignature = true
            setStatus("Local Parameter \(param.name): \(param.kind) \(param.typing) \(param.typeName) (shown in Signature).")
            return
        }

        // 7c. Check full source of current SE24 class (local TYPES, CONSTANTS, DATA, local CLASS/METHOD in class definition)
        if (tcode == .se24 || (tcode == .se80 && se80DetailPane == "SE24")),
           let curObj = model.oo[se24InputName.uppercased()],
           let lineNo = findLocalDeclarationLine(symbol: sym, in: curObj.fullSource) {
            pushHistory()
            se24ActiveMethod = nil
            se24Tab = "Source Code"
            se24EditorText = curObj.fullSource
            jumpEditor(to: lineNo)
            setStatus("Navigated to local definition of \(sym) in \(curObj.name) at line \(lineNo).")
            return
        }

        // 7d. Check companion local include files (.clas.locals_def.abap / .clas.locals_imp.abap)
        if (tcode == .se24 || (tcode == .se80 && se80DetailPane == "SE24")),
           let curObj = model.oo[se24InputName.uppercased()] {
            let basePrefix = curObj.filePath.replacingOccurrences(of: ".clas.abap", with: ".clas.locals_")
            for (path, content) in model.fileMap where path.hasPrefix(basePrefix) {
                if let lineNo = findLocalDeclarationLine(symbol: sym, in: content) {
                    pushHistory()
                    se24ActiveMethod = nil
                    se24Tab = "Source Code"
                    se24EditorText = content
                    jumpEditor(to: lineNo)
                    setStatus("Navigated to \(sym) in \(URL(fileURLWithPath: path).lastPathComponent) at line \(lineNo).")
                    return
                }
            }
        }

        setStatus("No repository or local definition found for \"\(sym)\".")
    }

    private func jumpEditor(to line: Int) {
        editorJumpLine = line
        editorJumpTick += 1
    }

    private func findLocalDeclarationLine(symbol sym: String, in source: String) -> Int? {
        let esc = NSRegularExpression.escapedPattern(for: sym)
        let patterns = [
            "(?i)^\\s*(?:CLASS-)?(?:DATA|CONSTANTS|TYPES|STATICS|PARAMETERS|SELECT-OPTIONS|FIELD-SYMBOLS)\\b[:\\s]+(?:BEGIN\\s+OF\\s+)?" + esc + "\\b",
            "(?i)\\b(?:DATA|FINAL|FIELD-SYMBOL)\\(\\s*" + esc + "\\s*\\)",
            "(?i)^\\s*" + esc + "\\s+(?:TYPE|LIKE|VALUE)\\b",
            "(?i)^\\s*(?:CLASS|INTERFACE|FORM|METHOD)\\s+" + esc + "\\b",
            "(?i)^\\s*(?:CLASS-)?METHODS\\s+" + esc + "\\b",
        ]
        let lines = source.components(separatedBy: .newlines)
        for pat in patterns {
            guard let rx = try? NSRegularExpression(pattern: pat) else { continue }
            for (idx, line) in lines.enumerated() {
                let t = line.trimmingCharacters(in: .whitespaces)
                if t.hasPrefix("*") || t.hasPrefix("\"") { continue }
                let ns = line as NSString
                if rx.firstMatch(in: line, range: NSRange(location: 0, length: ns.length)) != nil {
                    return idx + 1
                }
            }
        }
        return nil
    }

    func runWhereUsed(symbol: String) {
        let sym = symbol.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !sym.isEmpty else { return }
        var hits: [WhereUsedHit] = []
        for obj in model.oo.values.sorted(by: { $0.name < $1.name }) {
            for m in obj.methods {
                let lines = m.code.components(separatedBy: .newlines)
                for (i, ln) in lines.enumerated() {
                    if ln.uppercased().contains(sym) {
                        hits.append(WhereUsedHit(className: obj.name, methodName: m.name, line: i + 1, snippet: ln.trimmingCharacters(in: .whitespaces)))
                    }
                }
            }
        }
        whereUsedSymbol = sym
        whereUsedHits = hits
        showWhereUsedPanel = true
        setStatus("Where-Used List for \(sym): \(hits.count) hit(s) found.")
    }

    func prettyPrintSe24Editor() {
        let kw = NativeAbapEditor.keywords
        let decBefore = ["ENDIF", "ELSEIF", "ELSE", "ENDLOOP", "ENDCASE", "WHEN", "ENDDO", "ENDWHILE", "ENDTRY", "CATCH", "CLEANUP", "ENDMETHOD", "ENDCLASS", "ENDINTERFACE"]
        let incAfter = ["IF", "ELSEIF", "ELSE", "LOOP", "CASE", "WHEN", "DO", "WHILE", "TRY", "CATCH", "CLEANUP", "METHOD"]
        var indent = 0
        var out: [String] = []
        for raw in se24EditorText.components(separatedBy: .newlines) {
            let t = raw.trimmingCharacters(in: .whitespaces)
            if t.isEmpty { out.append(""); continue }
            let first = t.components(separatedBy: CharacterSet(charactersIn: " .(")).first?.uppercased() ?? ""
            if decBefore.contains(first) { indent = max(0, indent - 1) }
            if t.hasPrefix("*") || t.hasPrefix("\"") {
                out.append(String(repeating: "  ", count: indent) + t)
            } else {
                // Uppercase ABAP keywords outside quotes
                let formatted = t.components(separatedBy: " ").map { tok -> String in
                    let bare = tok.trimmingCharacters(in: CharacterSet(charactersIn: ".,()")).uppercased()
                    if !tok.hasPrefix("'") && !tok.hasPrefix("|") && kw.contains(bare) { return tok.uppercased() }
                    return tok
                }.joined(separator: " ")
                out.append(String(repeating: "  ", count: indent) + formatted)
            }
            if incAfter.contains(first) { indent += 1 }
        }
        se24EditorText = out.joined(separator: "\n")
        setStatus("Pretty Printer applied (keywords uppercased & indentation normalized).")
    }

    func checkSe24Syntax() -> Bool {
        let pairs: [String: String] = ["IF": "ENDIF", "LOOP": "ENDLOOP", "CASE": "ENDCASE", "TRY": "ENDTRY", "DO": "ENDDO", "WHILE": "ENDWHILE", "METHOD": "ENDMETHOD"]
        let closers = Set(pairs.values)
        var stack: [(String, String, Int)] = []
        for (i, raw) in se24EditorText.components(separatedBy: .newlines).enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            if t.isEmpty || t.hasPrefix("*") || t.hasPrefix("\"") { continue }
            let first = t.components(separatedBy: CharacterSet(charactersIn: " .:(")).first?.uppercased() ?? ""
            if let exp = pairs[first] {
                stack.append((first, exp, i + 1))
            } else if closers.contains(first) {
                guard let top = stack.popLast(), top.1 == first else {
                    setStatus("Syntax error at line \(i + 1): unexpected \(first).", error: true)
                    return false
                }
            }
        }
        if let unclosed = stack.last {
            setStatus("Syntax error at line \(unclosed.2): unclosed \(unclosed.0) (missing \(unclosed.1)).", error: true)
            return false
        }
        setStatus("Syntax Check (Ctrl+F2): No syntax errors found.")
        return true
    }

    func addStubMethodToActiveClass(name: String, level: String, visibility: String) {
        let key = se24InputName.uppercased()
        let mname = name.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !mname.isEmpty, var obj = model.oo[key] else { return }
        if obj.methods.contains(where: { $0.name == mname }) {
            setStatus("Method \(mname) already exists in \(obj.name).", error: true)
            return
        }
        let stub = "  METHOD \(mname.lowercased()).\n    \" TODO: implement \(mname.lowercased())\n  ENDMETHOD."
        let newM = AbapMethod(name: mname, level: level, visibility: visibility, description: "New method", parameters: [], exceptions: [], code: stub)
        obj.methods.append(newM)
        if let r = obj.fullSource.range(of: #"(?im)^\s*ENDCLASS\s*\."#, options: [.regularExpression, .backwards]) {
            obj.fullSource.insert(contentsOf: "\n\(stub)\n", at: r.lowerBound)
        }
        model.oo[key] = obj
        se24SelectedMethod = mname
        setStatus("Added method \(mname) to \(obj.name).")
    }

    func deleteSelectedMethodFromActiveClass() {
        let key = se24InputName.uppercased()
        let mname = se24SelectedMethod
        guard !mname.isEmpty, var obj = model.oo[key] else { return }
        obj.methods.removeAll { $0.name == mname }
        model.oo[key] = obj
        se24SelectedMethod = obj.methods.first?.name ?? ""
        setStatus("Removed method \(mname) from \(obj.name) (in workspace).")
    }

    func createNewSe24Object(name raw: String, kind: String, description: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !name.isEmpty else { setStatus("Enter a class or interface name first.", error: true); return }
        if model.oo[name] != nil { setStatus("Object \(name) already exists.", error: true); return }
        let low = name.lowercased()
        let isIntf = kind == "INTF"
        let relPath = isIntf ? "src/core/\(low).intf.abap" : "src/core/\(low).clas.abap"
        let xmlPath = isIntf ? "src/core/\(low).intf.xml" : "src/core/\(low).clas.xml"
        let src = isIntf
            ? "INTERFACE \(low) PUBLIC.\n  METHODS run\n    RETURNING VALUE(rv_ok) TYPE abap_bool.\nENDINTERFACE.\n"
            : "CLASS \(low) DEFINITION PUBLIC FINAL CREATE PUBLIC.\n  PUBLIC SECTION.\n    METHODS run\n      RETURNING VALUE(rv_msg) TYPE string.\nENDCLASS.\n\nCLASS \(low) IMPLEMENTATION.\n  METHOD run.\n    rv_msg = 'Hello from \(name)'.\n    WRITE / rv_msg.\n  ENDMETHOD.\nENDCLASS.\n"
        let xml = isIntf
            ? "<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><VSEOINTERF><CLSNAME>\(name)</CLSNAME><LANGU>E</LANGU><DESCRIPT>\(description)</DESCRIPT></VSEOINTERF></asx:values></asx:abap></abapGit>\n"
            : "<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><VSEOCLASS><CLSNAME>\(name)</CLSNAME><LANGU>E</LANGU><DESCRIPT>\(description)</DESCRIPT></VSEOCLASS></asx:values></asx:abap></abapGit>\n"
        let obj = AbapParser.parseOoObject(path: relPath, raw: src, xmlStr: xml)
        model.oo[name] = obj
        writeLocalFileIfConnected(relPath: relPath, content: src)
        writeLocalFileIfConnected(relPath: xmlPath, content: xml)
        se24InputName = name
        openSe24Object(edit: true)
        setStatus("Created \(kind) \(name) (\(relPath)).")
    }

    func createNewSe38Program(name raw: String, description: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !name.isEmpty else { setStatus("Enter a program name first.", error: true); return }
        if model.oo[name] != nil { setStatus("Program \(name) already exists.", error: true); return }
        let low = name.lowercased()
        let relPath = "src/reports/\(low).prog.abap"
        let src = "REPORT \(low).\n* \(description)\n\nSTART-OF-SELECTION.\n  WRITE / 'Report \(name) executed on Native SQLite 3'.\n"
        let obj = AbapParser.parseOoObject(path: relPath, raw: src, xmlStr: "<TEXT>\(description)</TEXT>")
        model.oo[name] = obj
        writeLocalFileIfConnected(relPath: relPath, content: src)
        se38InputName = name
        se38EditorText = src
        se38EditMode = true
        se38InObject = true
        setStatus("Created program \(name) (\(relPath)).")
    }

    func createNewSe11Object(name raw: String, radioKind: String, description: String) {
        let name = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !name.isEmpty else { setStatus("Enter a Dictionary object name first.", error: true); return }
        if model.ddic[name] != nil { setStatus("Dictionary object \(name) already exists.", error: true); return }
        let low = name.lowercased()
        let (kind, relPath, xml): (String, String, String)
        if radioKind == "DOMA" {
            kind = "DOMA"
            relPath = "src/ddic/domains/\(low).doma.xml"
            xml = "<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD01V><DOMNAME>\(name)</DOMNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000040</LENG><OUTPUTLEN>000040</OUTPUTLEN><DDTEXT>\(description)</DDTEXT></DD01V></asx:values></asx:abap></abapGit>\n"
        } else if radioKind == "DATA_TYPE" {
            kind = "DTEL"
            relPath = "src/ddic/data_elements/\(low).dtel.xml"
            xml = "<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD04V><ROLLNAME>\(name)</ROLLNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000040</LENG><DDTEXT>\(description)</DDTEXT><SCRTEXT_S>\(name)</SCRTEXT_S><SCRTEXT_M>\(description)</SCRTEXT_M><SCRTEXT_L>\(description)</SCRTEXT_L></DD04V></asx:values></asx:abap></abapGit>\n"
        } else {
            kind = "TABL"
            relPath = "src/ddic/tables/\(low).tabl.xml"
            xml = "<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD02V><TABNAME>\(name)</TABNAME><DDLANGUAGE>E</DDLANGUAGE><TABCLASS>TRANSP</TABCLASS><CONTFLAG>A</CONTFLAG><DDTEXT>\(description)</DDTEXT></DD02V><DD03P_TABLE><DD03P><FIELDNAME>MANDT</FIELDNAME><KEYFLAG>X</KEYFLAG><NOTNULL>X</NOTNULL><ROLLNAME>MANDT</ROLLNAME><DATATYPE>CLNT</DATATYPE><LENG>000003</LENG></DD03P><DD03P><FIELDNAME>ID</FIELDNAME><KEYFLAG>X</KEYFLAG><NOTNULL>X</NOTNULL><DATATYPE>CHAR</DATATYPE><LENG>000020</LENG></DD03P></DD03P_TABLE></asx:values></asx:abap></abapGit>\n"
            _ = db.executeSql("CREATE TABLE IF NOT EXISTS \"\(name)\" (\"MANDT\" TEXT, \"ID\" TEXT)")
        }
        writeLocalFileIfConnected(relPath: relPath, content: xml)
        model.fileMap[relPath] = xml
        let rebuilt = AbapParser.buildModel(from: model.fileMap)
        if let created = rebuilt.ddic[name] { model.ddic[name] = created }
        se11InputName = name
        se11InObject = true
        setStatus("Created \(kind) \(name) (\(relPath)).")
    }

    private func writeLocalFileIfConnected(relPath: String, content: String) {
        guard selectedRepoFullName.hasPrefix("local/"), let base = localRepoURL else { return }
        let target = base.appendingPathComponent(relPath)
        try? FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? content.write(to: target, atomically: true, encoding: .utf8)
    }

    func runSe24MethodF8() {
        let key = se24InputName.uppercased()
        guard let obj = model.oo[key],
              let m = obj.methods.first(where: { $0.name == se24TestMethod }) else {
            setStatus("Select a method to execute.", error: true)
            return
        }
        let res = db.executeAbap(code: m.code, inputs: se24TestInputs, model: model, currentClass: obj.name)
        se24ExecResult = res
        if debuggerArmed {
            se24DebugActive = true
            se24DebugStepIdx = 0
            debuggerArmed = false
            setStatus("New ABAP Debugger (/h) stopped at step 1 of \(res.trace.count).")
        } else {
            setStatus(res.ok ? "Executed \(obj.name)=>\(m.name) natively in \(res.durationMs) ms (SQLite \(db.sqliteVersion))." : (res.error ?? "Execution error"), error: !res.ok)
        }
    }

    func runAbapUnitTestsForActiveClass() {
        let key = se24InputName.uppercased()
        guard let obj = model.oo[key] else { return }
        let testMethods = obj.methods.filter { m in
            !m.code.isEmpty && (m.name.hasPrefix("TEST") || obj.name.contains("UNIT_TEST") || obj.fullSource.uppercased().contains("FOR TESTING"))
        }
        guard !testMethods.isEmpty else {
            setStatus("No ABAP Unit test methods found in \(obj.name).", error: true)
            return
        }
        var results: [(method: String, passed: Bool, durationMs: Double, message: String)] = []
        for m in testMethods {
            let res = db.executeAbap(code: m.code, inputs: [:], model: model, currentClass: obj.name)
            results.append((m.name, res.ok, res.durationMs, res.ok ? "Passed (SY-SUBRC=\(res.sySubrc))" : (res.error ?? "Failed")))
        }
        se24UnitResults = results
        showUnitTestPanel = true
        let passed = results.filter(\.passed).count
        setStatus("ABAP Unit (\(obj.name)): \(passed)/\(results.count) test(s) passed.", error: passed < results.count)
    }
}
