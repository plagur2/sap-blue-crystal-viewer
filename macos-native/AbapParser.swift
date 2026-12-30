import Foundation

enum AbapParser {
    static let supportedSuffixes = [
        ".clas.abap", ".clas.xml", ".intf.abap", ".intf.xml",
        ".prog.abap", ".prog.xml", ".tabl.xml", ".tabl.asdbtab",
        ".stru.asstruc", ".dtel.xml", ".doma.xml", ".ttyp.xml",
        ".ddls.asddls", ".fugr.xml", ".msag.xml", ".abap",
        "hana-seed.json", ".sap-sandbox.json"
    ]

    static func loadLocalDirectory(_ dirURL: URL) -> SapRepositoryModel {
        var fileMap: [String: String] = [:]
        let fm = FileManager.default
        guard let enumerator = fm.enumerator(at: dirURL, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]) else {
            return SapRepositoryModel()
        }
        for case let url as URL in enumerator {
            let rel = url.path.replacingOccurrences(of: dirURL.path + "/", with: "")
            if rel.hasPrefix(".git/") || rel.hasPrefix("dist/") || rel.hasPrefix("target/") || rel.hasPrefix("node_modules/") { continue }
            let low = rel.lowercased()
            if supportedSuffixes.contains(where: { low.hasSuffix($0) }) {
                if let text = try? String(contentsOf: url, encoding: .utf8) {
                    fileMap[rel] = text
                }
            }
        }
        return buildModel(from: fileMap)
    }

    static func buildModel(from fileMap: [String: String]) -> SapRepositoryModel {
        var model = SapRepositoryModel(oo: [:], ddic: [:], fileMap: fileMap, sandboxSeedJson: nil)

        // 1. Parse OO objects (CLAS, INTF, PROG)
        for (path, raw) in fileMap {
            let low = path.lowercased()
            if low.hasSuffix(".clas.abap") || low.hasSuffix(".intf.abap") || low.hasSuffix(".prog.abap") {
                let xmlPath = String(path.dropLast(5)) + ".xml"
                let xmlStr = fileMap[xmlPath] ?? ""
                let obj = parseOoObject(path: path, raw: raw, xmlStr: xmlStr)
                model.oo[obj.name] = obj
            } else if low.hasSuffix("hana-seed.json") || low.hasSuffix(".sap-sandbox.json") {
                model.sandboxSeedJson = raw
            }
        }

        // 2. Parse SE11 DDIC objects
        for (path, text) in fileMap {
            let low = path.lowercased()
            if low.hasSuffix(".tabl.xml") {
                let name = xmlTag(text, "TABNAME").uppercased()
                if name.isEmpty { continue }
                let isStru = xmlTag(text, "TABCLASS").uppercased() == "INTTAB"
                let ddlPath = path.replacingOccurrences(of: ".tabl.xml", with: isStru ? ".stru.asstruc" : ".tabl.asdbtab")
                let fields = xmlBlocks(text, "DD03P").compactMap { b -> DdicField? in
                    let fn = xmlTag(b, "FIELDNAME").uppercased()
                    if fn.isEmpty { return nil }
                    return DdicField(
                        name: fn,
                        isKey: xmlTag(b, "KEYFLAG").uppercased() == "X",
                        notNull: xmlTag(b, "NOTNULL").uppercased() == "X",
                        rollname: xmlTag(b, "ROLLNAME").uppercased(),
                        compType: xmlTag(b, "COMPTYPE").uppercased(),
                        datatype: xmlTag(b, "DATATYPE").uppercased(),
                        length: Int(xmlTag(b, "LENG")) ?? 0,
                        description: xmlTag(b, "DDTEXT")
                    )
                }
                // Parse secondary indexes (DD12V + DD17V)
                var idxFields: [String: [String]] = [:]
                for b in xmlBlocks(text, "DD17V") {
                    let iname = xmlTag(b, "INDEXNAME").uppercased()
                    let fname = xmlTag(b, "FIELDNAME").uppercased()
                    if !iname.isEmpty && !fname.isEmpty { idxFields[iname, default: []].append(fname) }
                }
                let indexes = xmlBlocks(text, "DD12V").compactMap { b -> DdicIndex? in
                    let iname = xmlTag(b, "INDEXNAME").uppercased()
                    if iname.isEmpty { return nil }
                    return DdicIndex(name: iname, description: xmlTag(b, "DDTEXT"), fields: idxFields[iname] ?? [])
                }
                model.ddic[name] = DdicObject(
                    name: name, kind: isStru ? "STRU" : "TABL",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: xmlTag(text, "CONTFLAG"),
                    fields: fields, domain: "", datatype: isStru ? "STRU" : "TRANSP", length: 0,
                    decimals: 0, outputLen: 0, lowercase: false, signFlag: false, valueTable: "",
                    fixedValues: [],
                    scrTextS: "", scrTextM: "", scrTextL: "", repText: "",
                    scrLen1: "", scrLen2: "", scrLen3: "", headLen: "", refKind: "",
                    rowType: "", rowKind: "", accessMode: "", keyDef: "", keyKind: "",
                    tabArt: xmlTag(text, "TABART"), tabKat: xmlTag(text, "TABKAT"),
                    bufAllow: xmlTag(text, "BUFALLOW"), exClass: xmlTag(text, "EXCLASS"),
                    indexes: indexes,
                    ddl: fileMap[ddlPath] ?? "", rawXml: text, filePath: path
                )
            } else if low.hasSuffix(".dtel.xml") {
                let name = xmlTag(text, "ROLLNAME").uppercased()
                if name.isEmpty { continue }
                model.ddic[name] = DdicObject(
                    name: name, kind: "DTEL",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: "", fields: [],
                    domain: xmlTag(text, "DOMNAME").uppercased(),
                    datatype: xmlTag(text, "DATATYPE").uppercased(),
                    length: Int(xmlTag(text, "LENG")) ?? 0,
                    decimals: Int(xmlTag(text, "DECIMALS")) ?? 0,
                    outputLen: Int(xmlTag(text, "OUTPUTLEN")) ?? 0,
                    lowercase: xmlTag(text, "LOWERCASE").uppercased() == "X",
                    signFlag: false, valueTable: "",
                    fixedValues: [],
                    scrTextS: xmlTag(text, "SCRTEXT_S"),
                    scrTextM: xmlTag(text, "SCRTEXT_M"),
                    scrTextL: xmlTag(text, "SCRTEXT_L"),
                    repText: xmlTag(text, "REPTEXT"),
                    scrLen1: xmlTag(text, "SCRLEN1"),
                    scrLen2: xmlTag(text, "SCRLEN2"),
                    scrLen3: xmlTag(text, "SCRLEN3"),
                    headLen: xmlTag(text, "HEADLEN"),
                    refKind: xmlTag(text, "REFKIND"),
                    rowType: "", rowKind: "", accessMode: "", keyDef: "", keyKind: "",
                    tabArt: "", tabKat: "", bufAllow: "", exClass: "",
                    indexes: [], ddl: "", rawXml: text, filePath: path
                )
            } else if low.hasSuffix(".doma.xml") {
                let name = xmlTag(text, "DOMNAME").uppercased()
                if name.isEmpty { continue }
                let dd01v = xmlBlocks(text, "DD01V").first ?? text
                let fvs = xmlBlocks(text, "DD07V").map {
                    DdicFixedValue(low: xmlTag($0, "DOMVALUE_L"), high: xmlTag($0, "DOMVALUE_H"), desc: xmlTag($0, "DDTEXT"))
                }
                model.ddic[name] = DdicObject(
                    name: name, kind: "DOMA",
                    description: xmlTag(dd01v, "DDTEXT"),
                    deliveryClass: "", fields: [], domain: "",
                    datatype: xmlTag(dd01v, "DATATYPE").uppercased(),
                    length: Int(xmlTag(dd01v, "LENG")) ?? 0,
                    decimals: Int(xmlTag(dd01v, "DECIMALS")) ?? 0,
                    outputLen: Int(xmlTag(dd01v, "OUTPUTLEN")) ?? 0,
                    lowercase: xmlTag(dd01v, "LOWERCASE").uppercased() == "X",
                    signFlag: xmlTag(dd01v, "SIGNFLAG").uppercased() == "X",
                    valueTable: xmlTag(dd01v, "ENTITYTAB").uppercased(),
                    fixedValues: fvs,
                    scrTextS: "", scrTextM: "", scrTextL: "", repText: "",
                    scrLen1: "", scrLen2: "", scrLen3: "", headLen: "", refKind: "",
                    rowType: "", rowKind: "", accessMode: "", keyDef: "", keyKind: "",
                    tabArt: "", tabKat: "", bufAllow: "", exClass: "",
                    indexes: [], ddl: "", rawXml: text, filePath: path
                )
            } else if low.hasSuffix(".ttyp.xml") {
                let name = xmlTag(text, "TYPENAME").uppercased()
                if name.isEmpty { continue }
                let rowType = xmlTag(text, "ROWTYPE").uppercased()
                model.ddic[name] = DdicObject(
                    name: name, kind: "TTYP",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: "", fields: [], domain: rowType,
                    datatype: xmlTag(text, "DATATYPE").uppercased().isEmpty ? "TTYP" : xmlTag(text, "DATATYPE").uppercased(),
                    length: 0, decimals: 0, outputLen: 0, lowercase: false, signFlag: false, valueTable: "",
                    fixedValues: [],
                    scrTextS: "", scrTextM: "", scrTextL: "", repText: "",
                    scrLen1: "", scrLen2: "", scrLen3: "", headLen: "", refKind: "",
                    rowType: rowType,
                    rowKind: xmlTag(text, "ROWKIND").uppercased(),
                    accessMode: xmlTag(text, "ACCESSMODE").uppercased(),
                    keyDef: xmlTag(text, "KEYDEF").uppercased(),
                    keyKind: xmlTag(text, "KEYKIND").uppercased(),
                    tabArt: "", tabKat: "", bufAllow: "", exClass: "",
                    indexes: [], ddl: "", rawXml: text, filePath: path
                )
            } else if low.hasSuffix(".ddls.asddls") {
                let fname = URL(fileURLWithPath: path).lastPathComponent
                let name = fname.components(separatedBy: ".").first?.uppercased() ?? "ZCDS"
                model.ddic[name] = DdicObject(
                    name: name, kind: "DDLS", description: "CDS Data Definition",
                    deliveryClass: "", fields: [], domain: "", datatype: "DDLS", length: 0,
                    decimals: 0, outputLen: 0, lowercase: false, signFlag: false, valueTable: "",
                    fixedValues: [],
                    scrTextS: "", scrTextM: "", scrTextL: "", repText: "",
                    scrLen1: "", scrLen2: "", scrLen3: "", headLen: "", refKind: "",
                    rowType: "", rowKind: "", accessMode: "", keyDef: "", keyKind: "",
                    tabArt: "", tabKat: "", bufAllow: "", exClass: "",
                    indexes: [], ddl: text, rawXml: "", filePath: path
                )
            }
        }

        // 2b. Resolve inherited DDIC types/lengths/descriptions (DTEL -> DOMA, TABL/STRU fields -> DTEL/STRU/TTYP)
        for (k, var d) in model.ddic where d.kind == "DTEL" {
            if !d.domain.isEmpty, let dom = model.ddic[d.domain] {
                if d.datatype.isEmpty { d.datatype = dom.datatype }
                if d.length == 0 { d.length = dom.length }
                if d.decimals == 0 { d.decimals = dom.decimals }
                if d.outputLen == 0 { d.outputLen = dom.outputLen }
                model.ddic[k] = d
            }
        }
        for (k, var d) in model.ddic where d.kind == "TABL" || d.kind == "STRU" {
            var resolved: [DdicField] = []
            for f in d.fields {
                var dt = f.datatype
                var ln = f.length
                var desc = f.description
                if !f.rollname.isEmpty, let ref = model.ddic[f.rollname] {
                    if dt.isEmpty { dt = ref.datatype.isEmpty ? ref.kind : ref.datatype }
                    if ln == 0 { ln = ref.length }
                    if desc.isEmpty { desc = ref.description }
                }
                resolved.append(DdicField(
                    name: f.name, isKey: f.isKey, notNull: f.notNull,
                    rollname: f.rollname, compType: f.compType,
                    datatype: dt, length: ln, description: desc
                ))
            }
            d.fields = resolved
            model.ddic[k] = d
        }
        // 3. Parse Function Modules (.fugr.*.abap) for SE37
        for (path, text) in fileMap {
            let low = path.lowercased()
            if low.contains(".fugr.") && low.hasSuffix(".abap") {
                let fname = URL(fileURLWithPath: path).lastPathComponent
                let comps = fname.components(separatedBy: ".")
                let fg = comps.first?.uppercased() ?? "ZFUGR"
                if let r = text.range(of: #"(?im)^\s*FUNCTION\s+([a-zA-Z0-9_/]+)\s*\."#, options: .regularExpression) {
                    let fmName = String(text[r]).replacingOccurrences(of: #"(?i)^\s*FUNCTION\s+|\.$"#, with: "", options: .regularExpression).trimmingCharacters(in: .whitespaces).uppercased()
                    if !fmName.isEmpty {
                        let (params, excs) = parseFunctionSignature(text)
                        model.functions[fmName] = FunctionModule(
                            name: fmName, functionGroup: fg, description: "Function Module in \(fg)",
                            parameters: params, exceptions: excs, code: text, filePath: path
                        )
                    }
                }
            } else if low.hasSuffix(".msag.xml") {
                let arbgb = xmlTag(text, "ARBGB").uppercased()
                if arbgb.isEmpty { continue }
                let msgs = xmlBlocks(text, "T100").compactMap { b -> SapMessage? in
                    let nr = xmlTag(b, "MSGNR")
                    return nr.isEmpty ? nil : SapMessage(number: nr, text: xmlTag(b, "TEXT"))
                }.sorted { $0.number < $1.number }
                model.messages[arbgb] = MessageClass(
                    name: arbgb, description: xmlTag(text, "STEXT"),
                    messages: msgs, filePath: path
                )
            }
        }

        // 4. Discover BAdI Definitions & Implementations for SE18 / SE19
        var badis: [BadiEntry] = []
        for obj in model.oo.values.sorted(by: { $0.name < $1.name }) {
            let lowPath = obj.filePath.lowercased()
            if obj.kind == "INTF" && (obj.name.contains("BADI") || obj.name.hasPrefix("IF_EX_") || lowPath.contains("/badi/")) {
                badis.append(BadiEntry(
                    name: obj.name, kind: "DEF", interfaceName: obj.name,
                    implClass: "", description: obj.description.isEmpty ? "BAdI Definition Interface" : obj.description,
                    filePath: obj.filePath
                ))
            } else if obj.kind == "CLAS" {
                let badiIntf = obj.interfaces.first(where: { $0.contains("BADI") || $0.hasPrefix("IF_EX_") })
                if badiIntf != nil || obj.name.contains("_IM_") || lowPath.contains("/badi/") {
                    badis.append(BadiEntry(
                        name: obj.name, kind: "IMP",
                        interfaceName: badiIntf ?? obj.interfaces.first ?? "IF_BADI_INTERFACE",
                        implClass: obj.name,
                        description: obj.description.isEmpty ? "BAdI Implementation Class" : obj.description,
                        filePath: obj.filePath
                    ))
                }
            }
        }
        model.badis = badis

        // 5. Discover inline MESSAGE references if no .msag.xml exists
        if model.messages.isEmpty {
            var scanned: [String: [String: String]] = [:]
            for obj in model.oo.values {
                let lines = obj.fullSource.components(separatedBy: .newlines)
                for line in lines {
                    let up = line.uppercased()
                    if let r = up.range(of: #"MESSAGE\s+[EWIASX](\d{3})\(([A-Z0-9_/]+)\)"#, options: .regularExpression) {
                        let m = String(up[r])
                        if let nrR = m.range(of: #"\d{3}"#, options: .regularExpression),
                           let clsR = m.range(of: #"\(([A-Z0-9_/]+)\)"#, options: .regularExpression) {
                            let nr = String(m[nrR])
                            let cls = String(m[clsR]).trimmingCharacters(in: CharacterSet(charactersIn: "()"))
                            scanned[cls, default: [:]][nr] = line.trimmingCharacters(in: .whitespaces)
                        }
                    }
                }
            }
            for (cls, mp) in scanned {
                let msgs = mp.keys.sorted().map { SapMessage(number: $0, text: mp[$0] ?? "") }
                model.messages[cls] = MessageClass(name: cls, description: "Scanned from ABAP MESSAGE statements", messages: msgs, filePath: "(scanned)")
            }
        }

        return model
    }

    static func parseOoObject(path: String, raw: String, xmlStr: String) -> AbapObject {
        let low = path.lowercased()
        let kind = low.hasSuffix(".intf.abap") ? "INTF" : (low.hasSuffix(".prog.abap") ? "PROG" : "CLAS")
        let fname = URL(fileURLWithPath: path).lastPathComponent
        let name = (fname.components(separatedBy: ".").first ?? "ZOBJ").uppercased()
        let comps = path.components(separatedBy: "/")
        let folder = comps.count >= 3 ? comps[1] : "src"
        let desc = xmlTag(xmlStr, "DESCRIPT").isEmpty ? xmlTag(xmlStr, "TEXT") : xmlTag(xmlStr, "DESCRIPT")

        if kind == "PROG" {
            return AbapObject(name: name, kind: "PROG", folder: folder, description: desc.isEmpty ? "ABAP Program" : desc, superclass: "", interfaces: [], attributes: [], methods: [], fullSource: raw, filePath: path)
        }

        // Split definition vs implementation
        var defCode = raw
        var implCode = ""
        if kind == "CLAS", let r = raw.range(of: #"(?im)^\s*CLASS\s+\S+\s+IMPLEMENTATION\s*\."#, options: .regularExpression) {
            defCode = String(raw[..<r.lowerBound])
            implCode = String(raw[r.lowerBound...])
        }

        var superclass = ""
        if let sr = defCode.range(of: #"(?i)INHERITING\s+FROM\s+([a-zA-Z0-9_/]+)"#, options: .regularExpression) {
            superclass = defCode[sr].components(separatedBy: .whitespaces).last?.uppercased() ?? ""
        }

        var interfaces: [String] = []
        var attributes: [AbapAttribute] = []
        var methods: [AbapMethod] = []
        var vis = "Public"

        for stmt in splitStatements(defCode) {
            let up = stmt.uppercased()
            if up.hasPrefix("PUBLIC SECTION") { vis = "Public"; continue }
            if up.hasPrefix("PROTECTED SECTION") { vis = "Protected"; continue }
            if up.hasPrefix("PRIVATE SECTION") { vis = "Private"; continue }
            if up.hasPrefix("INTERFACES ") {
                let iname = stmt.dropFirst(11).trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
                if !iname.isEmpty { interfaces.append(iname) }
            } else if up.hasPrefix("DATA ") || up.hasPrefix("CLASS-DATA ") || up.hasPrefix("CONSTANTS ") {
                let lvl = up.hasPrefix("CONSTANTS ") ? "Constant" : (up.hasPrefix("CLASS-DATA ") ? "Static Attribute" : "Instance Attribute")
                let parts = stmt.components(separatedBy: .whitespaces).filter { !$0.isEmpty }
                if parts.count >= 4 {
                    let aname = parts[1].replacingOccurrences(of: ":", with: "").uppercased()
                    let tname = parts.count >= 4 ? parts[3].uppercased() : ""
                    attributes.append(AbapAttribute(name: aname, level: lvl, visibility: vis, typeName: tname, initialValue: ""))
                }
            } else if up.hasPrefix("METHODS ") || up.hasPrefix("CLASS-METHODS ") {
                let lvl = up.hasPrefix("CLASS-METHODS ") ? "Static Method" : "Instance Method"
                let body = stmt.replacingOccurrences(of: #"(?i)^(CLASS-METHODS|METHODS)\s+"#, with: "", options: .regularExpression)
                let toks = body.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }
                if let mname = toks.first?.uppercased() {
                    let (params, excs) = parseMethodSignature(body)
                    methods.append(AbapMethod(name: mname, level: lvl, visibility: vis, description: "", parameters: params, exceptions: excs, code: ""))
                }
            }
        }

        // Extract METHOD ... ENDMETHOD bodies
        var implMap: [String: String] = [:]
        var curM: String? = nil
        var buf: [String] = []
        for line in implCode.components(separatedBy: .newlines) {
            let t = line.trimmingCharacters(in: .whitespaces)
            if t.uppercased().hasPrefix("METHOD ") && t.hasSuffix(".") {
                curM = String(t.dropFirst(7).dropLast()).trimmingCharacters(in: .whitespaces).uppercased()
                buf = [line]
            } else if let cm = curM {
                buf.append(line)
                if t.uppercased() == "ENDMETHOD." {
                    implMap[cm] = buf.joined(separator: "\n")
                    curM = nil
                    buf = []
                }
            }
        }

        for idx in methods.indices {
            if let body = implMap[methods[idx].name] {
                methods[idx].code = body
                implMap.removeValue(forKey: methods[idx].name)
            }
        }
        for (mname, body) in implMap.sorted(by: { $0.key < $1.key }) {
            methods.append(AbapMethod(name: mname, level: "Instance Method", visibility: "Public", description: "Interface implementation", parameters: [], exceptions: [], code: body))
        }

        return AbapObject(name: name, kind: kind, folder: folder, description: desc, superclass: superclass, interfaces: interfaces, attributes: attributes, methods: methods, fullSource: raw, filePath: path)
    }

    static func parseMethodSignature(_ sig: String) -> ([AbapParam], [String]) {
        var out: [AbapParam] = []
        var excs: [String] = []
        var curKind = ""
        for rawLine in sig.components(separatedBy: .newlines) {
            let line = rawLine.trimmingCharacters(in: .whitespaces)
            let up = line.uppercased()
            for k in ["IMPORTING", "EXPORTING", "CHANGING", "RETURNING", "RAISING"] {
                if up.hasPrefix(k) { curKind = k }
            }
            if curKind.isEmpty { continue }
            if curKind == "RAISING" {
                let clean = line.replacingOccurrences(of: #"(?i)^RAISING\s+"#, with: "", options: .regularExpression)
                for tok in clean.components(separatedBy: .whitespaces).filter({ !$0.isEmpty }) {
                    let u = tok.uppercased().replacingOccurrences(of: "RESUMABLE(", with: "").replacingOccurrences(of: ")", with: "")
                    if !u.isEmpty && u != "RESUMABLE" { excs.append(u) }
                }
                continue
            }
            let clean = line.replacingOccurrences(of: #"(?i)^(IMPORTING|EXPORTING|CHANGING|RETURNING)\s+"#, with: "", options: .regularExpression)
            if let r = clean.range(of: #"(?i)^(?:VALUE|REFERENCE)?\(?\s*([a-zA-Z0-9_]+)\s*\)?\s+(TYPE\s+REF\s+TO|TYPE|LIKE)\s+([^\s]+)"#, options: .regularExpression) {
                let matched = String(clean[r])
                let toks = matched.replacingOccurrences(of: "VALUE(", with: "").replacingOccurrences(of: "REFERENCE(", with: "").replacingOccurrences(of: ")", with: "").components(separatedBy: .whitespaces).filter { !$0.isEmpty }
                if toks.count >= 3 {
                    out.append(AbapParam(name: toks[0].uppercased(), kind: curKind, typing: toks[1].uppercased(), typeName: toks.last!.uppercased(), optional: up.contains("OPTIONAL") || up.contains("DEFAULT")))
                }
            }
        }
        return (out, excs)
    }

    static func parseFunctionSignature(_ src: String) -> ([AbapParam], [String]) {
        var params: [AbapParam] = []
        var excs: [String] = []
        var curKind = ""
        for raw in src.components(separatedBy: .newlines) {
            let t = raw.trimmingCharacters(in: .whitespaces)
            guard t.hasPrefix("*\"") else { continue }
            let body = t.dropFirst(2).trimmingCharacters(in: .whitespaces)
            let up = body.uppercased()
            if up.hasPrefix("IMPORTING") { curKind = "IMPORTING"; continue }
            if up.hasPrefix("EXPORTING") { curKind = "EXPORTING"; continue }
            if up.hasPrefix("CHANGING") { curKind = "CHANGING"; continue }
            if up.hasPrefix("TABLES") { curKind = "TABLES"; continue }
            if up.hasPrefix("EXCEPTIONS") { curKind = "EXCEPTIONS"; continue }
            if up.hasPrefix("----") || body.isEmpty { continue }
            if curKind == "EXCEPTIONS" {
                let ex = body.components(separatedBy: .whitespaces).first?.uppercased() ?? ""
                if !ex.isEmpty { excs.append(ex) }
            } else if !curKind.isEmpty {
                let cleaned = body.replacingOccurrences(of: "VALUE(", with: "").replacingOccurrences(of: "REFERENCE(", with: "").replacingOccurrences(of: ")", with: "")
                let toks = cleaned.components(separatedBy: .whitespaces).filter { !$0.isEmpty }
                if toks.count >= 3 {
                    params.append(AbapParam(name: toks[0].uppercased(), kind: curKind, typing: toks[1].uppercased(), typeName: toks[2].uppercased(), optional: up.contains("OPTIONAL")))
                }
            }
        }
        return (params, excs)
    }

    static func splitStatements(_ code: String) -> [String] {
        var stmts: [String] = []
        var buf: [String] = []
        for raw in code.components(separatedBy: .newlines) {
            let t = raw.trimmingCharacters(in: .whitespaces)
            if t.isEmpty || t.hasPrefix("*") || t.hasPrefix("\"") { continue }
            buf.append(t)
            if t.hasSuffix(".") {
                stmts.append(buf.joined(separator: "\n").dropLast().trimmingCharacters(in: .whitespacesAndNewlines))
                buf = []
            }
        }
        return stmts
    }

    static func xmlTag(_ xml: String, _ tag: String) -> String {
        guard let r = xml.range(of: "(?is)<\(tag)>([\\s\\S]*?)</\(tag)>", options: .regularExpression) else { return "" }
        let s = String(xml[r])
        return s.replacingOccurrences(of: "(?is)^<\(tag)>|</\(tag)>$", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    static func xmlBlocks(_ xml: String, _ tag: String) -> [String] {
        guard let rx = try? NSRegularExpression(pattern: "<\(tag)>([\\s\\S]*?)</\(tag)>", options: [.caseInsensitive]) else { return [] }
        let ns = xml as NSString
        return rx.matches(in: xml, range: NSRange(location: 0, length: ns.length)).map { ns.substring(with: $0.range(at: 1)) }
    }
}
