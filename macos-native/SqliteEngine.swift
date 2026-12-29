import Foundation
import SQLite3

final class NativeSqliteEngine {
    private var db: OpaquePointer?
    let sqliteVersion: String

    init(dbPath: String) {
        self.sqliteVersion = String(cString: sqlite3_libversion())
        if dbPath != ":memory:" {
            let url = URL(fileURLWithPath: dbPath)
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        }
        sqlite3_open(dbPath, &db)
    }

    deinit {
        if let db = db { sqlite3_close(db) }
    }

    func loadSeedJson(_ jsonStr: String) -> Int {
        guard let data = jsonStr.data(using: .utf8),
              let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let tables = root["tables"] as? [String: Any] else { return 0 }
        var loaded = 0
        for (rawName, val) in tables {
            guard let tdef = val as? [String: Any] else { continue }
            let tname = sanitizeIdent(rawName)
            let rows = (tdef["rows"] as? [[String: Any]]) ?? []
            var cols = ((tdef["columns"] as? [String]) ?? []).map(sanitizeIdent)
            if cols.isEmpty, let first = rows.first {
                cols = first.keys.map(sanitizeIdent).sorted()
            }
            if cols.isEmpty { continue }
            _ = execRaw("DROP TABLE IF EXISTS \"\(tname)\"")
            let colDefs = cols.map { "\"\($0)\" TEXT" }.joined(separator: ", ")
            _ = execRaw("CREATE TABLE \"\(tname)\" (\(colDefs))")
            let ph = Array(repeating: "?", count: cols.count).joined(separator: ", ")
            let colList = cols.map { "\"\($0)\"" }.joined(separator: ", ")
            let sql = "INSERT INTO \"\(tname)\" (\(colList)) VALUES (\(ph))"
            for r in rows {
                var upperMap: [String: String] = [:]
                for (k, v) in r { upperMap[k.uppercased()] = "\(v)" }
                var stmt: OpaquePointer?
                if sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK {
                    for (idx, c) in cols.enumerated() {
                        let s = upperMap[c] ?? ""
                        sqlite3_bind_text(stmt, Int32(idx + 1), (s as NSString).utf8String, -1, nil)
                    }
                    sqlite3_step(stmt)
                }
                sqlite3_finalize(stmt)
            }
            loaded += 1
        }
        return loaded
    }

    func listTableNames() -> [String] {
        let res = executeSql("SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' ORDER BY name")
        return res.rows.compactMap { $0["TABLE_NAME"] }
    }

    func executeSql(_ rawSql: String) -> SqlQueryResult {
        let sql = rawSql.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: ";"))
        if sql.isEmpty { return SqlQueryResult(columns: [], rows: [], message: "Empty SQL", error: nil) }
        let up = sql.uppercased()
        if up == "SHOW TABLES" {
            return executeSql("SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' ORDER BY name")
        }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else {
            let err = db.map { String(cString: sqlite3_errmsg($0)) } ?? "SQLite prepare error"
            return SqlQueryResult(columns: [], rows: [], message: err, error: err)
        }
        defer { sqlite3_finalize(stmt) }
        let colCount = Int(sqlite3_column_count(stmt))
        if colCount > 0 {
            let cols = (0..<colCount).map { String(cString: sqlite3_column_name(stmt, Int32($0))).uppercased() }
            var rows: [[String: String]] = []
            while sqlite3_step(stmt) == SQLITE_ROW {
                var row: [String: String] = [:]
                for i in 0..<colCount {
                    if let cstr = sqlite3_column_text(stmt, Int32(i)) {
                        row[cols[i]] = String(cString: cstr)
                    } else {
                        row[cols[i]] = ""
                    }
                }
                rows.append(row)
            }
            return SqlQueryResult(columns: cols, rows: rows, message: "\(rows.count) row(s) returned from native SQLite \(sqliteVersion).", error: nil)
        } else {
            if sqlite3_step(stmt) == SQLITE_DONE {
                let changed = Int(sqlite3_changes(db))
                return SqlQueryResult(columns: ["AFFECTED_ROWS"], rows: [["AFFECTED_ROWS": "\(changed)"]], message: "\(changed) row(s) affected in SQLite \(sqliteVersion).", error: nil)
            } else {
                let err = db.map { String(cString: sqlite3_errmsg($0)) } ?? "SQLite execution error"
                return SqlQueryResult(columns: [], rows: [], message: err, error: err)
            }
        }
    }

    private func execRaw(_ sql: String) -> Bool {
        sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK
    }

    private func sanitizeIdent(_ s: String) -> String {
        String(s.uppercased().filter { $0.isLetter || $0.isNumber || $0 == "_" })
    }

    /// Native Swift ABAP VM backed directly by SQLite 3 (zero JavaScript).
    func executeAbap(code: String, inputs: [String: String]) -> AbapExecResult {
        let t0 = Date()
        var locals: [String: String] = [:]
        var tables: [String: [[String: String]]] = [:]
        for (k, v) in inputs { locals[k.uppercased()] = v }
        var writeOut: [String] = []
        var sqlTrace: [String] = []
        var sySubrc = 0
        var syDbcnt = 0

        func evalExpr(_ raw: String) -> String {
            let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if s.hasPrefix("'") && s.hasSuffix("'") && s.count >= 2 {
                return String(s.dropFirst().dropLast()).replacingOccurrences(of: "''", with: "'")
            }
            if s.hasPrefix("|") && s.hasSuffix("|") && s.count >= 2 {
                var inner = String(s.dropFirst().dropLast())
                while let o = inner.firstIndex(of: "{"), let c = inner[o...].firstIndex(of: "}") {
                    let expr = String(inner[inner.index(after: o)..<c])
                    inner.replaceSubrange(o...c, with: evalExpr(expr))
                }
                return inner
            }
            let up = s.uppercased()
            if up == "SY-SUBRC" { return "\(sySubrc)" }
            if up == "SY-DBCNT" { return "\(syDbcnt)" }
            if up.hasPrefix("LINES(") && up.hasSuffix(")") {
                let arg = String(up.dropFirst(6).dropLast()).trimmingCharacters(in: .whitespaces)
                return "\(tables[arg]?.count ?? 0)"
            }
            if let v = locals[up] { return v }
            if Int(s) != nil { return s }
            return s
        }

        for stmt in AbapParser.splitStatements(code) {
            let s = stmt.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
            let up = s.uppercased()
            if up.hasPrefix("METHOD ") || up == "ENDMETHOD" || up.hasPrefix("REPORT ") || up.hasPrefix("PARAMETERS") || up.hasPrefix("START-OF-SELECTION") || up.hasPrefix("FORMAT ") { continue }
            if up == "ULINE" { writeOut.append(String(repeating: "─", count: 72)); continue }
            if up.hasPrefix("SKIP") { writeOut.append(""); continue }
            if up.hasPrefix("WRITE") {
                let body = String(s.dropFirst(5)).trimmingCharacters(in: CharacterSet(charactersIn: " :"))
                var lineParts: [String] = []
                for piece in body.components(separatedBy: ",") {
                    let t = piece.trimmingCharacters(in: .whitespaces)
                    if t.hasPrefix("/") && !lineParts.isEmpty {
                        writeOut.append(lineParts.joined(separator: " "))
                        lineParts = []
                    }
                    let cleaned = t.replacingOccurrences(of: #"^/(?:\d+)?(?:\(\d+\))?\s*"#, with: "", options: .regularExpression)
                        .replacingOccurrences(of: #"(?i)\s+(COLOR\s+\S+|INTENSIFIED|NO-ZERO).*$"#, with: "", options: .regularExpression)
                        .trimmingCharacters(in: .whitespaces)
                    if !cleaned.isEmpty { lineParts.append(evalExpr(cleaned)) }
                }
                if !lineParts.isEmpty { writeOut.append(lineParts.joined(separator: " ")) }
                continue
            }
            if up.hasPrefix("SELECT "), let intoRange = up.range(of: " INTO ") {
                let isSingle = up.hasPrefix("SELECT SINGLE ")
                let sqlRaw = String(s[..<intoRange.lowerBound])
                    .replacingOccurrences(of: #"(?i)\bSINGLE\b"#, with: "", options: .regularExpression)
                    .trimmingCharacters(in: .whitespaces)
                let tgtRaw = String(s[intoRange.upperBound...]).trimmingCharacters(in: .whitespaces)
                let tgt = tgtRaw
                    .replacingOccurrences(of: #"(?i)^(TABLE\s+)?@?(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression)
                    .replacingOccurrences(of: "@", with: "")
                    .components(separatedBy: .whitespaces).first?.uppercased() ?? "LT_RES"
                let qr = executeSql(sqlRaw)
                sqlTrace.append(sqlRaw)
                if let err = qr.error {
                    return AbapExecResult(ok: false, durationMs: Date().timeIntervalSince(t0) * 1000, returning: nil, locals: locals, writeOutput: writeOut, sqlTrace: sqlTrace, sySubrc: 4, syDbcnt: 0, error: err)
                }
                syDbcnt = qr.rows.count
                sySubrc = qr.rows.isEmpty ? 4 : 0
                if isSingle {
                    if let first = qr.rows.first {
                        for (k, v) in first { locals["\(tgt)-\(k)"] = v }
                        locals[tgt] = first.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: ", ")
                    }
                } else {
                    tables[tgt] = qr.rows
                    locals[tgt] = "[\(qr.rows.count) rows]"
                }
                continue
            }
            if s.contains(" = ") && !up.hasPrefix("IF ") && !up.hasPrefix("ELSEIF ") {
                let parts = s.components(separatedBy: " = ")
                if parts.count >= 2 {
                    let lhs = parts[0]
                        .replacingOccurrences(of: #"(?i)^(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression)
                        .components(separatedBy: .whitespaces).last?.uppercased() ?? "LV"
                    let rhs = parts.dropFirst().joined(separator: " = ")
                    locals[lhs] = evalExpr(rhs)
                }
            }
            if up == "RETURN" { break }
        }

        let ret = locals.first(where: { $0.key.hasPrefix("RV_") || $0.key.hasPrefix("RT_") || $0.key.hasPrefix("RS_") })?.value
        return AbapExecResult(
            ok: true,
            durationMs: (Date().timeIntervalSince(t0) * 1000 * 100).rounded() / 100,
            returning: ret,
            locals: locals,
            writeOutput: writeOut,
            sqlTrace: sqlTrace,
            sySubrc: sySubrc,
            syDbcnt: syDbcnt,
            error: nil
        )
    }
}
