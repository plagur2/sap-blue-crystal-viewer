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

    /// Full Native Swift Structured ABAP Interpreter backed directly by SQLite 3 (zero JavaScript).
    func executeAbap(
        code: String,
        inputs: [String: String],
        model: SapRepositoryModel? = nil,
        currentClass: String? = nil,
        depth: Int = 0
    ) -> AbapExecResult {
        let t0 = Date()
        if depth > 12 {
            return AbapExecResult(ok: false, durationMs: 0, returning: nil, locals: [:], tables: [:], writeOutput: [], sqlTrace: [], trace: [], sySubrc: 4, syDbcnt: 0, error: "Max ABAP call stack depth (12) exceeded.")
        }

        var locals: [String: String] = [:]
        var tables: [String: [[String: String]]] = [:]
        for (k, v) in inputs { locals[k.uppercased()] = v }
        var writeOut: [String] = []
        var sqlTrace: [String] = []
        var trace: [AbapExecStep] = []
        var sySubrc = 0
        var syDbcnt = 0
        var syTabix = 0
        var syIndex = 0
        var thrownError: String? = nil
        var shouldReturn = false
        var loopControl = "" // "" | "EXIT" | "CONTINUE"

        // Build numbered statements (preserving approximate line numbers for /h Debugger)
        struct NumberedStmt { let line: Int; let text: String }
        var stmts: [NumberedStmt] = []
        var buf: [String] = []
        var startLine = 1
        for (idx, raw) in code.components(separatedBy: .newlines).enumerated() {
            let t = raw.trimmingCharacters(in: .whitespaces)
            if t.isEmpty || t.hasPrefix("*") || t.hasPrefix("\"") { continue }
            // Strip inline comments outside quotes
            let cleanLine = stripInlineComment(t)
            if buf.isEmpty { startLine = idx + 1 }
            buf.append(cleanLine)
            if cleanLine.hasSuffix(".") {
                let joined = buf.joined(separator: " ").dropLast().trimmingCharacters(in: .whitespacesAndNewlines)
                if !joined.isEmpty { stmts.append(NumberedStmt(line: startLine, text: joined)) }
                buf = []
            }
        }

        func evalExpr(_ raw: String) -> String {
            let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if s.isEmpty { return "" }
            // String literal
            if s.hasPrefix("'") && s.hasSuffix("'") && s.count >= 2 && !s.dropFirst().dropLast().contains("'") {
                return String(s.dropFirst().dropLast()).replacingOccurrences(of: "''", with: "'")
            }
            if s.hasPrefix("`") && s.hasSuffix("`") && s.count >= 2 {
                return String(s.dropFirst().dropLast())
            }
            // String template |...|
            if s.hasPrefix("|") && s.hasSuffix("`") == false && s.hasSuffix("|") && s.count >= 2 {
                var inner = String(s.dropFirst().dropLast())
                while let o = inner.firstIndex(of: "{"), let c = inner[o...].firstIndex(of: "}") {
                    let expr = String(inner[inner.index(after: o)..<c])
                    inner.replaceSubrange(o...c, with: evalExpr(expr))
                }
                return inner
            }
            // String concatenation &&
            if s.contains(" && ") {
                return s.components(separatedBy: " && ").map { evalExpr($0) }.joined()
            }
            let up = s.uppercased()
            // Built-in system fields
            if up == "SY-SUBRC" { return "\(sySubrc)" }
            if up == "SY-DBCNT" { return "\(syDbcnt)" }
            if up == "SY-TABIX" { return "\(syTabix)" }
            if up == "SY-INDEX" { return "\(syIndex)" }
            if up == "SY-UNAME" { return "DEVELOPER" }
            if up == "SY-MANDT" { return "800" }
            if up == "SY-SYSID" { return "S4H" }
            if up == "ABAP_TRUE" { return "X" }
            if up == "ABAP_FALSE" || up == "SPACE" { return "" }

            // COND #( WHEN cond THEN a ELSE b )
            if up.hasPrefix("COND ") || up.hasPrefix("COND#(") {
                if let wRange = up.range(of: "WHEN "), let tRange = up.range(of: " THEN ") {
                    let condStr = String(s[wRange.upperBound..<tRange.lowerBound])
                    let rest = String(s[tRange.upperBound...]).trimmingCharacters(in: CharacterSet(charactersIn: " )"))
                    if let eRange = rest.uppercased().range(of: " ELSE ") {
                        let thenPart = String(rest[..<eRange.lowerBound])
                        let elsePart = String(rest[eRange.upperBound...])
                        return evalCond(condStr) ? evalExpr(thenPart) : evalExpr(elsePart)
                    } else {
                        return evalCond(condStr) ? evalExpr(rest) : ""
                    }
                }
            }
            // CONV type( expr )
            if up.hasPrefix("CONV "), let lp = s.firstIndex(of: "("), let rp = s.lastIndex(of: ")"), lp < rp {
                return evalExpr(String(s[s.index(after: lp)..<rp]))
            }
            // Built-in functions: LINES(), STRLEN(), TO_UPPER(), TO_LOWER()
            if up.hasPrefix("LINES(") && up.hasSuffix(")") {
                let arg = String(up.dropFirst(6).dropLast()).trimmingCharacters(in: .whitespaces)
                return "\(tables[arg]?.count ?? 0)"
            }
            if up.hasPrefix("STRLEN(") && up.hasSuffix(")") {
                let arg = String(s.dropFirst(7).dropLast())
                return "\(evalExpr(arg).count)"
            }
            if up.hasPrefix("TO_UPPER(") && up.hasSuffix(")") {
                return evalExpr(String(s.dropFirst(9).dropLast())).uppercased()
            }
            if up.hasPrefix("TO_LOWER(") && up.hasSuffix(")") {
                return evalExpr(String(s.dropFirst(9).dropLast())).lowercased()
            }

            // Cross-method / static method call: me->meth( ... ) or zcl_foo=>meth( ... )
            if let mdl = model, let callRes = tryEvalMethodCall(s, model: mdl) {
                return callRes
            }

            // Arithmetic: +, -, *, /
            let arithOps: [(String, (Double, Double) -> Double)] = [
                (" + ", { a, b in a + b }),
                (" - ", { a, b in a - b }),
                (" * ", { a, b in a * b }),
                (" / ", { a, b in b == 0 ? 0 : a / b })
            ]
            for (op, fn) in arithOps {
                if let r = s.range(of: op) {
                    let lStr = evalExpr(String(s[..<r.lowerBound]))
                    let rStr = evalExpr(String(s[r.upperBound...]))
                    if let l = Double(lStr), let rv = Double(rStr) {
                        let out = fn(l, rv)
                        return out.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(out))" : "\(out)"
                    }
                }
            }

            if let v = locals[up] { return v }
            if Double(s) != nil { return s }
            return s
        }

        func tryEvalMethodCall(_ raw: String, model: SapRepositoryModel) -> String? {
            let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            guard trimmed.hasSuffix(")"), let lp = trimmed.firstIndex(of: "(") else { return nil }
            let target = String(trimmed[..<lp]).trimmingCharacters(in: .whitespaces).uppercased()
            let argsRaw = String(trimmed[trimmed.index(after: lp)..<trimmed.index(before: trimmed.endIndex)]).trimmingCharacters(in: .whitespaces)

            var clsName: String? = nil
            var methName: String? = nil
            if target.contains("=>") {
                let p = target.components(separatedBy: "=>")
                if p.count == 2 { clsName = p[0]; methName = p[1] }
            } else if target.hasPrefix("ME->") {
                clsName = currentClass?.uppercased()
                methName = String(target.dropFirst(4))
            }
            guard let cn = clsName, let mn = methName,
                  let cls = model.oo[cn],
                  let m = cls.methods.first(where: { $0.name == mn && !$0.code.isEmpty }) else { return nil }

            var callInputs: [String: String] = [:]
            if !argsRaw.isEmpty {
                let parts = argsRaw.components(separatedBy: .whitespaces).filter { !$0.isEmpty }
                var idx = 0
                while idx + 2 < parts.count {
                    if parts[idx + 1] == "=" {
                        callInputs[parts[idx].uppercased()] = evalExpr(parts[idx + 2])
                        idx += 3
                    } else { idx += 1 }
                }
                if callInputs.isEmpty, let firstImp = m.parameters.first(where: { $0.kind == "IMPORTING" }) {
                    callInputs[firstImp.name] = evalExpr(argsRaw)
                }
            }
            let sub = executeAbap(code: m.code, inputs: callInputs, model: model, currentClass: cn, depth: depth + 1)
            writeOut.append(contentsOf: sub.writeOutput)
            sqlTrace.append(contentsOf: sub.sqlTrace)
            sySubrc = sub.sySubrc
            return sub.returning ?? ""
        }

        func evalCond(_ raw: String) -> Bool {
            let s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            let up = s.uppercased()
            if let orR = up.range(of: " OR ") {
                return evalCond(String(s[..<orR.lowerBound])) || evalCond(String(s[orR.upperBound...]))
            }
            if let andR = up.range(of: " AND ") {
                return evalCond(String(s[..<andR.lowerBound])) && evalCond(String(s[andR.upperBound...]))
            }
            if up.hasPrefix("NOT ") {
                return !evalCond(String(s.dropFirst(4)))
            }
            if up.hasSuffix(" IS INITIAL") {
                let lhs = evalExpr(String(s.dropLast(11)))
                return lhs.isEmpty || lhs == "0" || lhs == "[0 rows]"
            }
            if up.hasSuffix(" IS NOT INITIAL") {
                let lhs = evalExpr(String(s.dropLast(15)))
                return !lhs.isEmpty && lhs != "0" && lhs != "[0 rows]"
            }
            let ops = [" <> ", " NE ", " <= ", " LE ", " >= ", " GE ", " = ", " EQ ", " < ", " LT ", " > ", " GT ", " CS ", " CP "]
            for op in ops {
                if let r = up.range(of: op) {
                    let l = evalExpr(String(s[..<r.lowerBound]))
                    let rv = evalExpr(String(s[r.upperBound...]))
                    let ln = Double(l), rn = Double(rv)
                    switch op.trimmingCharacters(in: .whitespaces) {
                    case "=", "EQ": return (ln != nil && rn != nil) ? ln == rn : l == rv
                    case "<>", "NE": return (ln != nil && rn != nil) ? ln != rn : l != rv
                    case "<", "LT": return (ln != nil && rn != nil) ? ln! < rn! : l < rv
                    case ">", "GT": return (ln != nil && rn != nil) ? ln! > rn! : l > rv
                    case "<=", "LE": return (ln != nil && rn != nil) ? ln! <= rn! : l <= rv
                    case ">=", "GE": return (ln != nil && rn != nil) ? ln! >= rn! : l >= rv
                    case "CS": return l.uppercased().contains(rv.uppercased())
                    case "CP":
                        let pat = "^" + NSRegularExpression.escapedPattern(for: rv).replacingOccurrences(of: "\\*", with: ".*").replacingOccurrences(of: "\\+", with: ".") + "$"
                        return l.range(of: pat, options: [.regularExpression, .caseInsensitive]) != nil
                    default: break
                    }
                }
            }
            let v = evalExpr(s)
            return !v.isEmpty && v != "0"
        }

        // Find matching block end (handling nested blocks)
        func findMatchingEnd(from startIdx: Int, openPrefix: String, closeWord: String) -> Int {
            var nest = 0
            for i in startIdx..<stmts.count {
                let u = stmts[i].text.uppercased()
                if u == openPrefix || u.hasPrefix(openPrefix + " ") { nest += 1 }
                else if u == closeWord || u.hasPrefix(closeWord + " ") {
                    nest -= 1
                    if nest == 0 { return i }
                }
            }
            return stmts.count - 1
        }

        func execBlock(_ from: Int, _ to: Int) {
            var i = from
            while i <= to && i < stmts.count {
                if shouldReturn || thrownError != nil || !loopControl.isEmpty { return }
                let st = stmts[i]
                let s = st.text
                let up = s.uppercased()

                if trace.count < 250 {
                    trace.append(AbapExecStep(id: trace.count, line: st.line, statement: s, sySubrc: sySubrc, syTabix: syTabix, locals: locals))
                }

                // Skip structural headers
                if up.hasPrefix("METHOD ") || up == "ENDMETHOD" || up.hasPrefix("REPORT ") || up.hasPrefix("PARAMETERS") || up.hasPrefix("START-OF-SELECTION") || up.hasPrefix("FORMAT ") || up.hasPrefix("FUNCTION ") || up == "ENDFUNCTION" || up.hasPrefix("TYPES ") || up.hasPrefix("DATA:") {
                    i += 1; continue
                }
                if up == "RETURN" { shouldReturn = true; return }
                if up == "EXIT" { loopControl = "EXIT"; return }
                if up == "CONTINUE" { loopControl = "CONTINUE"; return }
                if up == "ULINE" { writeOut.append(String(repeating: "─", count: 72)); i += 1; continue }
                if up.hasPrefix("SKIP") { writeOut.append(""); i += 1; continue }

                // IF / ELSEIF / ELSE / ENDIF
                if up.hasPrefix("IF ") {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "IF", closeWord: "ENDIF")
                    // Collect top-level branches
                    var branches: [(cond: String?, start: Int, end: Int)] = []
                    var curCond: String? = String(s.dropFirst(3))
                    var curStart = i + 1
                    var nest = 0
                    for j in (i + 1)..<endIdx {
                        let ju = stmts[j].text.uppercased()
                        if ju.hasPrefix("IF ") { nest += 1 }
                        else if ju == "ENDIF" { nest -= 1 }
                        else if nest == 0 && ju.hasPrefix("ELSEIF ") {
                            branches.append((curCond, curStart, j - 1))
                            curCond = String(stmts[j].text.dropFirst(7))
                            curStart = j + 1
                        } else if nest == 0 && ju == "ELSE" {
                            branches.append((curCond, curStart, j - 1))
                            curCond = nil
                            curStart = j + 1
                        }
                    }
                    branches.append((curCond, curStart, endIdx - 1))
                    for br in branches {
                        if br.cond == nil || evalCond(br.cond!) {
                            if br.start <= br.end { execBlock(br.start, br.end) }
                            break
                        }
                    }
                    i = endIdx + 1; continue
                }

                // CASE / WHEN / ENDCASE
                if up.hasPrefix("CASE ") {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "CASE", closeWord: "ENDCASE")
                    let caseVal = evalExpr(String(s.dropFirst(5)))
                    var branches: [(whenVal: String?, start: Int, end: Int)] = []
                    var curWhen: String? = nil
                    var curStart = -1
                    var nest = 0
                    for j in (i + 1)..<endIdx {
                        let ju = stmts[j].text.uppercased()
                        if ju.hasPrefix("CASE ") { nest += 1 }
                        else if ju == "ENDCASE" { nest -= 1 }
                        else if nest == 0 && ju.hasPrefix("WHEN ") {
                            if curStart != -1 { branches.append((curWhen, curStart, j - 1)) }
                            let w = String(stmts[j].text.dropFirst(5)).trimmingCharacters(in: .whitespaces)
                            curWhen = w.uppercased() == "OTHERS" ? nil : w
                            curStart = j + 1
                        }
                    }
                    if curStart != -1 { branches.append((curWhen, curStart, endIdx - 1)) }
                    for br in branches {
                        if br.whenVal == nil || evalExpr(br.whenVal!) == caseVal {
                            if br.start <= br.end { execBlock(br.start, br.end) }
                            break
                        }
                    }
                    i = endIdx + 1; continue
                }

                // LOOP AT <itab> INTO <wa> / ASSIGNING <fs> ... ENDLOOP
                if up.hasPrefix("LOOP AT ") {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "LOOP", closeWord: "ENDLOOP")
                    let rest = String(s.dropFirst(8)).trimmingCharacters(in: .whitespaces)
                    let toks = rest.components(separatedBy: .whitespaces).filter { !$0.isEmpty }
                    let tblName = toks.first?.uppercased() ?? ""
                    var targetVar = "LS_ROW"
                    if let ir = up.range(of: " INTO ") {
                        targetVar = String(s[ir.upperBound...])
                            .replacingOccurrences(of: #"(?i)^(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression)
                            .components(separatedBy: .whitespaces).first?.uppercased() ?? "LS_ROW"
                    } else if let ar = up.range(of: " ASSIGNING ") {
                        targetVar = String(s[ar.upperBound...])
                            .replacingOccurrences(of: #"(?i)^FIELD-SYMBOL\(\s*|\)$"#, with: "", options: .regularExpression)
                            .components(separatedBy: .whitespaces).first?.uppercased() ?? "<FS>"
                    }
                    let rows = tables[tblName] ?? []
                    for (rIdx, row) in rows.enumerated() {
                        syTabix = rIdx + 1
                        for (col, val) in row { locals["\(targetVar)-\(col)"] = val }
                        locals[targetVar] = row.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: ", ")
                        if i + 1 <= endIdx - 1 { execBlock(i + 1, endIdx - 1) }
                        if loopControl == "EXIT" { loopControl = ""; break }
                        if loopControl == "CONTINUE" { loopControl = ""; continue }
                        if shouldReturn || thrownError != nil { break }
                    }
                    i = endIdx + 1; continue
                }

                // DO [n TIMES] ... ENDDO
                if up == "DO" || up.hasPrefix("DO ") {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "DO", closeWord: "ENDDO")
                    var maxTimes = 1000
                    if up.hasSuffix(" TIMES") {
                        let cntExpr = String(s.dropFirst(3).dropLast(6))
                        maxTimes = min(10000, max(0, Int(evalExpr(cntExpr)) ?? 0))
                    }
                    for iter in 1...max(1, maxTimes) {
                        if maxTimes == 0 { break }
                        syIndex = iter
                        if i + 1 <= endIdx - 1 { execBlock(i + 1, endIdx - 1) }
                        if loopControl == "EXIT" { loopControl = ""; break }
                        if loopControl == "CONTINUE" { loopControl = ""; continue }
                        if shouldReturn || thrownError != nil { break }
                    }
                    i = endIdx + 1; continue
                }

                // WHILE <cond> ... ENDWHILE
                if up.hasPrefix("WHILE ") {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "WHILE", closeWord: "ENDWHILE")
                    let condStr = String(s.dropFirst(6))
                    var guardCnt = 0
                    while evalCond(condStr) && guardCnt < 5000 {
                        guardCnt += 1
                        syIndex = guardCnt
                        if i + 1 <= endIdx - 1 { execBlock(i + 1, endIdx - 1) }
                        if loopControl == "EXIT" { loopControl = ""; break }
                        if loopControl == "CONTINUE" { loopControl = ""; continue }
                        if shouldReturn || thrownError != nil { break }
                    }
                    i = endIdx + 1; continue
                }

                // TRY ... CATCH ... ENDTRY
                if up == "TRY" {
                    let endIdx = findMatchingEnd(from: i, openPrefix: "TRY", closeWord: "ENDTRY")
                    var catchIdx: Int? = nil
                    var nest = 0
                    for j in (i + 1)..<endIdx {
                        let ju = stmts[j].text.uppercased()
                        if ju == "TRY" { nest += 1 }
                        else if ju == "ENDTRY" { nest -= 1 }
                        else if nest == 0 && ju.hasPrefix("CATCH ") { catchIdx = j; break }
                    }
                    let tryEnd = (catchIdx ?? endIdx) - 1
                    if i + 1 <= tryEnd { execBlock(i + 1, tryEnd) }
                    if thrownError != nil, let ci = catchIdx {
                        thrownError = nil
                        if ci + 1 <= endIdx - 1 { execBlock(ci + 1, endIdx - 1) }
                    }
                    i = endIdx + 1; continue
                }

                // RAISE EXCEPTION
                if up.hasPrefix("RAISE EXCEPTION") {
                    thrownError = s
                    return
                }

                // CL_ABAP_UNIT_ASSERT=>ASSERT_* (Native ABAP Unit support)
                if up.contains("CL_ABAP_UNIT_ASSERT=>") {
                    if let assertErr = evalAbapUnitAssert(s, eval: evalExpr) {
                        thrownError = assertErr
                        return
                    }
                    i += 1; continue
                }

                // WRITE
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
                    i += 1; continue
                }

                // OPEN SQL: SELECT ... INTO ...
                if up.hasPrefix("SELECT "), let intoRange = up.range(of: " INTO ") {
                    let isSingle = up.hasPrefix("SELECT SINGLE ")
                    var sqlRaw = String(s[..<intoRange.lowerBound])
                        .replacingOccurrences(of: #"(?i)\bSINGLE\b"#, with: "", options: .regularExpression)
                        .trimmingCharacters(in: .whitespaces)
                    // Also handle trailing WHERE clause placed after INTO in classic ABAP
                    var tgtSection = String(s[intoRange.upperBound...]).trimmingCharacters(in: .whitespaces)
                    if let wr = tgtSection.uppercased().range(of: " WHERE ") {
                        sqlRaw += " WHERE " + String(tgtSection[wr.upperBound...])
                        tgtSection = String(tgtSection[..<wr.lowerBound]).trimmingCharacters(in: .whitespaces)
                    }
                    // Resolve @lv_host_vars in SQL
                    sqlRaw = resolveSqlHostVars(sqlRaw, eval: evalExpr)
                    let tgt = tgtSection
                        .replacingOccurrences(of: #"(?i)^(CORRESPONDING FIELDS OF\s+)?(TABLE\s+)?@?(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression)
                        .replacingOccurrences(of: "@", with: "")
                        .components(separatedBy: .whitespaces).first?.uppercased() ?? "LT_RES"
                    let qr = executeSql(sqlRaw)
                    sqlTrace.append(sqlRaw)
                    if let err = qr.error {
                        thrownError = err; sySubrc = 4; syDbcnt = 0; return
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
                    i += 1; continue
                }

                // READ TABLE <itab> INDEX <n> / WITH KEY k = v INTO <wa>
                if up.hasPrefix("READ TABLE ") {
                    let rest = String(s.dropFirst(11))
                    let tblName = rest.components(separatedBy: .whitespaces).first?.uppercased() ?? ""
                    let rows = tables[tblName] ?? []
                    var matched: [String: String]? = nil
                    if let idxR = up.range(of: " INDEX ") {
                        let idxTok = String(s[idxR.upperBound...]).components(separatedBy: .whitespaces).first ?? "1"
                        if let n = Int(evalExpr(idxTok)), n >= 1 && n <= rows.count { matched = rows[n - 1] }
                    } else if let wkR = up.range(of: " WITH KEY ") {
                        let afterWk = String(s[wkR.upperBound...])
                        let keyPart = afterWk.uppercased().range(of: " INTO ").map { String(afterWk[..<$0.lowerBound]) } ?? afterWk
                        let kv = keyPart.components(separatedBy: "=")
                        if kv.count == 2 {
                            let k = kv[0].trimmingCharacters(in: .whitespaces).uppercased()
                            let v = evalExpr(kv[1])
                            matched = rows.first(where: { $0[k] == v })
                        }
                    }
                    if let m = matched {
                        sySubrc = 0
                        if let ir = up.range(of: " INTO ") {
                            let wa = String(s[ir.upperBound...]).replacingOccurrences(of: #"(?i)^(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression).components(separatedBy: .whitespaces).first?.uppercased() ?? "LS_ROW"
                            for (k, v) in m { locals["\(wa)-\(k)"] = v }
                            locals[wa] = m.map { "\($0.key)=\($0.value)" }.sorted().joined(separator: ", ")
                        }
                    } else { sySubrc = 4 }
                    i += 1; continue
                }

                // CLEAR / FREE / APPEND / SORT / ADD / SUBTRACT / CONCATENATE
                if up.hasPrefix("CLEAR ") || up.hasPrefix("FREE ") {
                    let v = s.components(separatedBy: .whitespaces).last?.uppercased() ?? ""
                    locals.removeValue(forKey: v)
                    tables.removeValue(forKey: v)
                    i += 1; continue
                }
                if up.hasPrefix("APPEND "), let toR = up.range(of: " TO ") {
                    let srcVar = String(s[s.index(s.startIndex, offsetBy: 7)..<toR.lowerBound]).trimmingCharacters(in: .whitespaces).uppercased()
                    let dstTbl = String(s[toR.upperBound...]).trimmingCharacters(in: .whitespaces).uppercased()
                    var row: [String: String] = [:]
                    let prefix = srcVar + "-"
                    for (k, v) in locals where k.hasPrefix(prefix) { row[String(k.dropFirst(prefix.count))] = v }
                    if row.isEmpty { row["VALUE"] = evalExpr(srcVar) }
                    tables[dstTbl, default: []].append(row)
                    locals[dstTbl] = "[\(tables[dstTbl]?.count ?? 0) rows]"
                    i += 1; continue
                }
                if up.hasPrefix("ADD "), let toR = up.range(of: " TO ") {
                    let addVal = Double(evalExpr(String(s[s.index(s.startIndex, offsetBy: 4)..<toR.lowerBound]))) ?? 0
                    let dst = String(s[toR.upperBound...]).trimmingCharacters(in: .whitespaces).uppercased()
                    let cur = Double(locals[dst] ?? "0") ?? 0
                    let res = cur + addVal
                    locals[dst] = res.truncatingRemainder(dividingBy: 1) == 0 ? "\(Int(res))" : "\(res)"
                    i += 1; continue
                }
                if up.hasPrefix("CONCATENATE "), let intoR = up.range(of: " INTO ") {
                    let lhsPart = String(s[s.index(s.startIndex, offsetBy: 12)..<intoR.lowerBound])
                    let rhsPart = String(s[intoR.upperBound...])
                    var sep = ""
                    var target = rhsPart
                    if let sepR = rhsPart.uppercased().range(of: " SEPARATED BY ") {
                        target = String(rhsPart[..<sepR.lowerBound])
                        sep = evalExpr(String(rhsPart[sepR.upperBound...]))
                    }
                    let pieces = lhsPart.components(separatedBy: .whitespaces).filter { !$0.isEmpty }.map { evalExpr($0) }
                    locals[target.trimmingCharacters(in: .whitespaces).uppercased()] = pieces.joined(separator: sep)
                    i += 1; continue
                }

                // Assignment: [DATA(]lhs[)] = rhs
                if s.contains(" = ") {
                    let parts = s.components(separatedBy: " = ")
                    if parts.count >= 2 {
                        let lhs = parts[0]
                            .replacingOccurrences(of: #"(?i)^(?:DATA|FINAL)\(\s*|\)$"#, with: "", options: .regularExpression)
                            .components(separatedBy: .whitespaces).last?.uppercased() ?? "LV"
                        let rhs = parts.dropFirst().joined(separator: " = ")
                        locals[lhs] = evalExpr(rhs)
                    }
                } else if let mdl = model {
                    // Standalone method call without assignment
                    _ = tryEvalMethodCall(s, model: mdl)
                }

                i += 1
            }
        }

        if !stmts.isEmpty { execBlock(0, stmts.count - 1) }

        let ret = locals.first(where: { $0.key.hasPrefix("RV_") || $0.key.hasPrefix("RT_") || $0.key.hasPrefix("RS_") })?.value
        return AbapExecResult(
            ok: thrownError == nil,
            durationMs: (Date().timeIntervalSince(t0) * 1000 * 100).rounded() / 100,
            returning: ret,
            locals: locals,
            tables: tables,
            writeOutput: writeOut,
            sqlTrace: sqlTrace,
            trace: trace,
            sySubrc: sySubrc,
            syDbcnt: syDbcnt,
            error: thrownError
        )
    }

    private func evalAbapUnitAssert(_ stmt: String, eval: (String) -> String) -> String? {
        let up = stmt.uppercased()
        func extractParam(_ name: String) -> String? {
            guard let r = up.range(of: "\(name)\\s*=\\s*([^\\)\\n]+)", options: .regularExpression) else { return nil }
            var val = String(stmt[r])
            if let eq = val.firstIndex(of: "=") { val = String(val[val.index(after: eq)...]) }
            for stop in [" EXP =", " ACT =", " MSG =", " QUIT =", " LEVEL ="] {
                if let sr = val.uppercased().range(of: stop) { val = String(val[..<sr.lowerBound]) }
            }
            return eval(val.trimmingCharacters(in: CharacterSet(charactersIn: " \t)")))
        }
        if up.contains("ASSERT_EQUALS") {
            let act = extractParam("ACT") ?? ""
            let exp = extractParam("EXP") ?? ""
            if act != exp { return "ASSERT_EQUALS failed: expected '\(exp)', actual '\(act)'" }
        } else if up.contains("ASSERT_TRUE") {
            let act = extractParam("ACT") ?? ""
            if act.isEmpty || act == "0" { return "ASSERT_TRUE failed: actual value was false/initial" }
        } else if up.contains("ASSERT_FALSE") {
            let act = extractParam("ACT") ?? ""
            if !act.isEmpty && act != "0" { return "ASSERT_FALSE failed: actual value was '\(act)'" }
        } else if up.contains("ASSERT_INITIAL") {
            let act = extractParam("ACT") ?? ""
            if !act.isEmpty && act != "0" && act != "[0 rows]" { return "ASSERT_INITIAL failed: actual value was '\(act)'" }
        } else if up.contains("ASSERT_NOT_INITIAL") {
            let act = extractParam("ACT") ?? ""
            if act.isEmpty || act == "0" || act == "[0 rows]" { return "ASSERT_NOT_INITIAL failed: actual value was initial" }
        } else if up.contains("=>FAIL") {
            return "ABAP Unit FAIL: \(extractParam("MSG") ?? "Assertion failed")"
        }
        return nil
    }

    private func stripInlineComment(_ line: String) -> String {
        var inQuote = false
        var out = ""
        for ch in line {
            if ch == "'" { inQuote.toggle() }
            if ch == "\"" && !inQuote { break }
            out.append(ch)
        }
        return out.trimmingCharacters(in: .whitespaces)
    }

    private func resolveSqlHostVars(_ sql: String, eval: (String) -> String) -> String {
        guard let rx = try? NSRegularExpression(pattern: "@([a-zA-Z0-9_-]+)") else { return sql }
        var out = sql
        let matches = rx.matches(in: sql, range: NSRange(location: 0, length: (sql as NSString).length)).reversed()
        for m in matches {
            let fullRange = Range(m.range, in: out)!
            let varRange = Range(m.range(at: 1), in: out)!
            let val = eval(String(out[varRange])).replacingOccurrences(of: "'", with: "''")
            out.replaceSubrange(fullRange, with: "'\(val)'")
        }
        return out
    }
}
