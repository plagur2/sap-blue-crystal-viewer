import Foundation

enum AbapParser {
    static let supportedSuffixes = [
        ".clas.abap", ".clas.xml", ".intf.abap", ".intf.xml",
        ".prog.abap", ".prog.xml", ".tabl.xml", ".tabl.asdbtab",
        ".stru.asstruc", ".dtel.xml", ".doma.xml", ".ttyp.xml",
        ".ddls.asddls", "hana-seed.json", ".sap-sandbox.json"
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
                        rollname: xmlTag(b, "ROLLNAME").uppercased(),
                        datatype: xmlTag(b, "DATATYPE").uppercased(),
                        length: Int(xmlTag(b, "LENG")) ?? 0
                    )
                }
                model.ddic[name] = DdicObject(
                    name: name, kind: isStru ? "STRU" : "TABL",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: xmlTag(text, "CONTFLAG"),
                    fields: fields, domain: "", datatype: "", length: 0,
                    fixedValues: [], ddl: fileMap[ddlPath] ?? "", filePath: path
                )
            } else if low.hasSuffix(".dtel.xml") {
                let name = xmlTag(text, "ROLLNAME").uppercased()
                if name.isEmpty { continue }
                model.ddic[name] = DdicObject(
                    name: name, kind: "DTEL",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: "", fields: [],
                    domain: xmlTag(text, "DOMNAME").uppercased(),
                    datatype: "", length: 0, fixedValues: [], ddl: "", filePath: path
                )
            } else if low.hasSuffix(".doma.xml") {
                let name = xmlTag(text, "DOMNAME").uppercased()
                if name.isEmpty { continue }
                let fvs = xmlBlocks(text, "DD07V").map { (xmlTag($0, "DOMVALUE_L"), xmlTag($0, "DDTEXT")) }
                model.ddic[name] = DdicObject(
                    name: name, kind: "DOMA",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: "", fields: [], domain: "",
                    datatype: xmlTag(text, "DATATYPE").uppercased(),
                    length: Int(xmlTag(text, "LENG")) ?? 0,
                    fixedValues: fvs, ddl: "", filePath: path
                )
            } else if low.hasSuffix(".ttyp.xml") {
                let name = xmlTag(text, "TYPENAME").uppercased()
                if name.isEmpty { continue }
                model.ddic[name] = DdicObject(
                    name: name, kind: "TTYP",
                    description: xmlTag(text, "DDTEXT"),
                    deliveryClass: "", fields: [], domain: xmlTag(text, "ROWTYPE").uppercased(),
                    datatype: "TTYP", length: 0, fixedValues: [], ddl: "", filePath: path
                )
            } else if low.hasSuffix(".ddls.asddls") {
                let fname = URL(fileURLWithPath: path).lastPathComponent
                let name = fname.components(separatedBy: ".").first?.uppercased() ?? "ZCDS"
                model.ddic[name] = DdicObject(
                    name: name, kind: "DDLS", description: "CDS Data Definition",
                    deliveryClass: "", fields: [], domain: "", datatype: "DDLS", length: 0,
                    fixedValues: [], ddl: text, filePath: path
                )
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
