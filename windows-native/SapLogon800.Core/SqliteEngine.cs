using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

namespace SapLogon800.Core;

public sealed class NativeSqliteEngine : IDisposable
{
    private readonly SqliteConnection _conn;
    public string SqliteVersion { get; }

    public NativeSqliteEngine(string dbPath)
    {
        if (dbPath != ":memory:")
        {
            var dir = Path.GetDirectoryName(dbPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        }
        _conn = new SqliteConnection($"Data Source={dbPath}");
        _conn.Open();
        using var cmd = _conn.CreateCommand();
        cmd.CommandText = "SELECT sqlite_version()";
        SqliteVersion = cmd.ExecuteScalar()?.ToString() ?? "3.x";
    }

    public void Dispose()
    {
        _conn.Dispose();
    }

    public int LoadSeedJson(string jsonStr)
    {
        try
        {
            using var doc = JsonDocument.Parse(jsonStr);
            if (!doc.RootElement.TryGetProperty("tables", out var tablesEl) || tablesEl.ValueKind != JsonValueKind.Object)
                return 0;

            int loaded = 0;
            foreach (var prop in tablesEl.EnumerateObject())
            {
                if (prop.Value.ValueKind != JsonValueKind.Object) continue;
                var tname = SanitizeIdent(prop.Name);
                if (string.IsNullOrEmpty(tname)) continue;

                var rows = new List<Dictionary<string, string>>();
                if (prop.Value.TryGetProperty("rows", out var rowsEl) && rowsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var rowEl in rowsEl.EnumerateArray())
                    {
                        if (rowEl.ValueKind != JsonValueKind.Object) continue;
                        var dict = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        foreach (var kv in rowEl.EnumerateObject())
                        {
                            dict[kv.Name.ToUpperInvariant()] = kv.Value.ValueKind switch
                            {
                                JsonValueKind.String => kv.Value.GetString() ?? "",
                                JsonValueKind.Null => "",
                                _ => kv.Value.ToString()
                            };
                        }
                        rows.Add(dict);
                    }
                }

                var cols = new List<string>();
                if (prop.Value.TryGetProperty("columns", out var colsEl) && colsEl.ValueKind == JsonValueKind.Array)
                {
                    foreach (var c in colsEl.EnumerateArray())
                    {
                        var sc = SanitizeIdent(c.GetString() ?? "");
                        if (!string.IsNullOrEmpty(sc)) cols.Add(sc);
                    }
                }
                if (cols.Count == 0 && rows.Count > 0)
                {
                    cols = rows[0].Keys.Select(SanitizeIdent).Where(x => !string.IsNullOrEmpty(x)).OrderBy(x => x, StringComparer.Ordinal).ToList();
                }
                if (cols.Count == 0) continue;

                using var tx = _conn.BeginTransaction();
                ExecRaw($"DROP TABLE IF EXISTS \"{tname}\"");
                var colDefs = string.Join(", ", cols.Select(c => $"\"{c}\" TEXT"));
                ExecRaw($"CREATE TABLE \"{tname}\" ({colDefs})");

                var colList = string.Join(", ", cols.Select(c => $"\"{c}\""));
                var paramList = string.Join(", ", cols.Select((_, idx) => $"$p{idx}"));
                using var ins = _conn.CreateCommand();
                ins.Transaction = tx;
                ins.CommandText = $"INSERT INTO \"{tname}\" ({colList}) VALUES ({paramList})";
                var parms = new SqliteParameter[cols.Count];
                for (int i = 0; i < cols.Count; i++)
                {
                    parms[i] = ins.CreateParameter();
                    parms[i].ParameterName = $"$p{i}";
                    ins.Parameters.Add(parms[i]);
                }

                foreach (var r in rows)
                {
                    for (int i = 0; i < cols.Count; i++)
                    {
                        parms[i].Value = r.TryGetValue(cols[i], out var v) ? v : "";
                    }
                    ins.ExecuteNonQuery();
                }
                tx.Commit();
                loaded++;
            }
            return loaded;
        }
        catch
        {
            return 0;
        }
    }

    public List<string> ListTableNames()
    {
        var res = ExecuteSql("SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
        return res.Rows
            .Select(r => r.TryGetValue("TABLE_NAME", out var v) ? v : "")
            .Where(s => !string.IsNullOrEmpty(s))
            .ToList();
    }

    public SqlQueryResult ExecuteSql(string rawSql)
    {
        var sql = rawSql.Trim().TrimEnd(';').Trim();
        if (string.IsNullOrEmpty(sql))
            return new SqlQueryResult(new(), new(), "Empty SQL", null);

        if (sql.Equals("SHOW TABLES", StringComparison.OrdinalIgnoreCase))
            return ExecuteSql("SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name");

        try
        {
            using var cmd = _conn.CreateCommand();
            cmd.CommandText = sql;

            var upper = sql.ToUpperInvariant();
            bool isQuery = upper.StartsWith("SELECT") || upper.StartsWith("PRAGMA") || upper.StartsWith("WITH") || upper.StartsWith("EXPLAIN");
            if (isQuery)
            {
                using var reader = cmd.ExecuteReader();
                var cols = new List<string>(reader.FieldCount);
                for (int i = 0; i < reader.FieldCount; i++)
                    cols.Add(reader.GetName(i).ToUpperInvariant());

                var rows = new List<Dictionary<string, string>>();
                while (reader.Read())
                {
                    var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    for (int i = 0; i < reader.FieldCount; i++)
                    {
                        row[cols[i]] = reader.IsDBNull(i) ? "" : reader.GetValue(i)?.ToString() ?? "";
                    }
                    rows.Add(row);
                }
                return new SqlQueryResult(cols, rows, $"{rows.Count} row(s) returned from native SQLite {SqliteVersion}.", null);
            }
            else
            {
                int changed = cmd.ExecuteNonQuery();
                return new SqlQueryResult(
                    new List<string> { "AFFECTED_ROWS" },
                    new List<Dictionary<string, string>> { new() { ["AFFECTED_ROWS"] = changed.ToString(CultureInfo.InvariantCulture) } },
                    $"{changed} row(s) affected in SQLite {SqliteVersion}.",
                    null);
            }
        }
        catch (Exception ex)
        {
            return new SqlQueryResult(new(), new(), ex.Message, ex.Message);
        }
    }

    public SqlQueryResult SaveTableRows(string tableName, List<string> columns, List<Dictionary<string, string>> rows)
    {
        var tname = SanitizeIdent(tableName);
        if (string.IsNullOrEmpty(tname) || columns.Count == 0)
            return new SqlQueryResult(new(), new(), "Invalid table or columns.", "Invalid table or columns.");
        try
        {
            var safeCols = columns.Select(SanitizeIdent).Where(c => !string.IsNullOrEmpty(c)).ToList();
            using var tx = _conn.BeginTransaction();
            ExecRaw($"DELETE FROM \"{tname}\"");
            var colList = string.Join(", ", safeCols.Select(c => $"\"{c}\""));
            var paramList = string.Join(", ", safeCols.Select((_, i) => $"$p{i}"));
            using var ins = _conn.CreateCommand();
            ins.Transaction = tx;
            ins.CommandText = $"INSERT INTO \"{tname}\" ({colList}) VALUES ({paramList})";
            var parms = new SqliteParameter[safeCols.Count];
            for (int i = 0; i < safeCols.Count; i++)
            {
                parms[i] = ins.CreateParameter();
                parms[i].ParameterName = $"$p{i}";
                ins.Parameters.Add(parms[i]);
            }
            foreach (var r in rows)
            {
                for (int i = 0; i < safeCols.Count; i++)
                    parms[i].Value = r.TryGetValue(safeCols[i], out var v) ? v : "";
                ins.ExecuteNonQuery();
            }
            tx.Commit();
            return new SqlQueryResult(safeCols, rows, $"Saved {rows.Count} row(s) to {tname} (&SAP_EDIT).", null);
        }
        catch (Exception ex)
        {
            return new SqlQueryResult(new(), new(), ex.Message, ex.Message);
        }
    }

    public static string ToCsv(List<string> columns, List<Dictionary<string, string>> rows)
    {
        static string Esc(string s)
        {
            if (s.Contains(',') || s.Contains('"') || s.Contains('\n') || s.Contains('\r'))
                return "\"" + s.Replace("\"", "\"\"") + "\"";
            return s;
        }
        var sb = new StringBuilder();
        sb.AppendLine(string.Join(",", columns.Select(Esc)));
        foreach (var r in rows)
        {
            sb.AppendLine(string.Join(",", columns.Select(c => Esc(r.TryGetValue(c, out var v) ? v : ""))));
        }
        return sb.ToString();
    }

    private void ExecRaw(string sql)
    {
        using var cmd = _conn.CreateCommand();
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    public static string SanitizeIdent(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var ch in s.ToUpperInvariant())
        {
            if (char.IsLetterOrDigit(ch) || ch == '_') sb.Append(ch);
        }
        return sb.ToString();
    }

    /// <summary>
    /// Full Native C# Structured ABAP Interpreter backed directly by SQLite 3 (zero JavaScript).
    /// </summary>
    public AbapExecResult ExecuteAbap(
        string code,
        Dictionary<string, string> inputs,
        SapRepositoryModel? model = null,
        string? currentClass = null,
        int depth = 0)
    {
        var sw = Stopwatch.StartNew();
        if (depth > 12)
        {
            return new AbapExecResult(false, 0, null, new(), new(), new(), new(), new(), 4, 0, "Max ABAP call stack depth (12) exceeded.");
        }

        var locals = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var tables = new Dictionary<string, List<Dictionary<string, string>>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (k, v) in inputs) locals[k.ToUpperInvariant()] = v;

        var writeOut = new List<string>();
        var sqlTrace = new List<string>();
        var trace = new List<AbapExecStep>();
        int sySubrc = 0;
        int syDbcnt = 0;
        int syTabix = 0;
        int syIndex = 0;
        string? thrownError = null;
        bool shouldReturn = false;
        string loopControl = ""; // "" | "EXIT" | "CONTINUE"

        // Build numbered statements
        var stmts = new List<(int Line, string Text)>();
        var buf = new List<string>();
        int startLine = 1;
        var rawLines = code.Replace("\r\n", "\n").Split('\n');
        for (int idx = 0; idx < rawLines.Length; idx++)
        {
            var t = rawLines[idx].Trim();
            if (string.IsNullOrEmpty(t) || t.StartsWith('*') || t.StartsWith('"')) continue;
            var cleanLine = StripInlineComment(t);
            if (buf.Count == 0) startLine = idx + 1;
            buf.Add(cleanLine);
            if (cleanLine.EndsWith('.'))
            {
                var joined = string.Join(" ", buf);
                joined = joined[..^1].Trim();
                if (!string.IsNullOrEmpty(joined)) stmts.Add((startLine, joined));
                buf.Clear();
            }
        }

        string EvalExpr(string raw)
        {
            var s = raw.Trim();
            if (string.IsNullOrEmpty(s)) return "";
            if (s.StartsWith('\'') && s.EndsWith('\'') && s.Length >= 2 && !s[1..^1].Contains('\''))
                return s[1..^1].Replace("''", "'");
            if (s.StartsWith('`') && s.EndsWith('`') && s.Length >= 2)
                return s[1..^1];

            // String template |...|
            if (s.StartsWith('|') && s.EndsWith('|') && s.Length >= 2)
            {
                var inner = s[1..^1];
                while (true)
                {
                    int o = inner.IndexOf('{');
                    if (o < 0) break;
                    int c = inner.IndexOf('}', o + 1);
                    if (c < 0) break;
                    var expr = inner[(o + 1)..c];
                    inner = inner[..o] + EvalExpr(expr) + inner[(c + 1)..];
                }
                return inner;
            }

            // String concatenation &&
            if (s.Contains(" && "))
            {
                return string.Concat(s.Split(" && ").Select(EvalExpr));
            }

            var up = s.ToUpperInvariant();
            if (up == "SY-SUBRC") return sySubrc.ToString(CultureInfo.InvariantCulture);
            if (up == "SY-DBCNT") return syDbcnt.ToString(CultureInfo.InvariantCulture);
            if (up == "SY-TABIX") return syTabix.ToString(CultureInfo.InvariantCulture);
            if (up == "SY-INDEX") return syIndex.ToString(CultureInfo.InvariantCulture);
            if (up == "SY-UNAME") return "DEVELOPER";
            if (up == "SY-MANDT") return "800";
            if (up == "SY-SYSID") return "S4H";
            if (up == "ABAP_TRUE") return "X";
            if (up == "ABAP_FALSE" || up == "SPACE") return "";

            // COND #( WHEN cond THEN a ELSE b )
            if (up.StartsWith("COND ") || up.StartsWith("COND#("))
            {
                int wIdx = up.IndexOf("WHEN ", StringComparison.Ordinal);
                int tIdx = up.IndexOf(" THEN ", StringComparison.Ordinal);
                if (wIdx >= 0 && tIdx > wIdx)
                {
                    var condStr = s[(wIdx + 5)..tIdx];
                    var rest = s[(tIdx + 6)..].Trim().TrimEnd(')').Trim();
                    int eIdx = rest.ToUpperInvariant().IndexOf(" ELSE ", StringComparison.Ordinal);
                    if (eIdx >= 0)
                    {
                        var thenPart = rest[..eIdx];
                        var elsePart = rest[(eIdx + 6)..];
                        return EvalCond(condStr) ? EvalExpr(thenPart) : EvalExpr(elsePart);
                    }
                    return EvalCond(condStr) ? EvalExpr(rest) : "";
                }
            }

            // CONV type( expr )
            if (up.StartsWith("CONV "))
            {
                int lp = s.IndexOf('(');
                int rp = s.LastIndexOf(')');
                if (lp >= 0 && rp > lp) return EvalExpr(s[(lp + 1)..rp]);
            }

            // Built-in functions
            if (up.StartsWith("LINES(") && up.EndsWith(')'))
            {
                var arg = up[6..^1].Trim();
                return (tables.TryGetValue(arg, out var trows) ? trows.Count : 0).ToString(CultureInfo.InvariantCulture);
            }
            if (up.StartsWith("STRLEN(") && up.EndsWith(')'))
            {
                return EvalExpr(s[7..^1]).Length.ToString(CultureInfo.InvariantCulture);
            }
            if (up.StartsWith("TO_UPPER(") && up.EndsWith(')'))
            {
                return EvalExpr(s[9..^1]).ToUpperInvariant();
            }
            if (up.StartsWith("TO_LOWER(") && up.EndsWith(')'))
            {
                return EvalExpr(s[9..^1]).ToLowerInvariant();
            }

            // Cross-method / static method call
            if (model != null)
            {
                var callRes = TryEvalMethodCall(s, model);
                if (callRes != null) return callRes;
            }

            // Arithmetic: +, -, *, /
            (string Op, Func<double, double, double> Fn)[] arithOps =
            {
                (" + ", (a, b) => a + b),
                (" - ", (a, b) => a - b),
                (" * ", (a, b) => a * b),
                (" / ", (a, b) => b == 0 ? 0 : a / b)
            };
            foreach (var (op, fn) in arithOps)
            {
                int opIdx = s.IndexOf(op, StringComparison.Ordinal);
                if (opIdx > 0)
                {
                    var lStr = EvalExpr(s[..opIdx]);
                    var rStr = EvalExpr(s[(opIdx + op.Length)..]);
                    if (double.TryParse(lStr, NumberStyles.Float, CultureInfo.InvariantCulture, out var lv) &&
                        double.TryParse(rStr, NumberStyles.Float, CultureInfo.InvariantCulture, out var rv))
                    {
                        var res = fn(lv, rv);
                        return Math.Abs(res % 1) < 1e-9
                            ? ((long)Math.Round(res)).ToString(CultureInfo.InvariantCulture)
                            : res.ToString(CultureInfo.InvariantCulture);
                    }
                }
            }

            if (locals.TryGetValue(up, out var val)) return val;
            if (double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out _)) return s;
            return s;
        }

        string? TryEvalMethodCall(string raw, SapRepositoryModel mdl)
        {
            var trimmed = raw.Trim();
            if (!trimmed.EndsWith(')')) return null;
            int lp = trimmed.IndexOf('(');
            if (lp < 0) return null;
            var target = trimmed[..lp].Trim().ToUpperInvariant();
            var argsRaw = trimmed[(lp + 1)..^1].Trim();

            string? clsName = null;
            string? methName = null;
            if (target.Contains("=>"))
            {
                var p = target.Split("=>");
                if (p.Length == 2) { clsName = p[0]; methName = p[1]; }
            }
            else if (target.StartsWith("ME->"))
            {
                clsName = currentClass?.ToUpperInvariant();
                methName = target[4..];
            }
            if (clsName == null || methName == null) return null;
            if (!mdl.Oo.TryGetValue(clsName, out var cls)) return null;
            var m = cls.Methods.FirstOrDefault(x => x.Name.Equals(methName, StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(x.Code));
            if (m == null) return null;

            var callInputs = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (!string.IsNullOrEmpty(argsRaw))
            {
                var parts = argsRaw.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                int idx = 0;
                while (idx + 2 < parts.Length)
                {
                    if (parts[idx + 1] == "=")
                    {
                        callInputs[parts[idx].ToUpperInvariant()] = EvalExpr(parts[idx + 2]);
                        idx += 3;
                    }
                    else idx++;
                }
                if (callInputs.Count == 0)
                {
                    var firstImp = m.Parameters.FirstOrDefault(p => p.Kind == "IMPORTING");
                    if (firstImp != null) callInputs[firstImp.Name] = EvalExpr(argsRaw);
                }
            }
            var sub = ExecuteAbap(m.Code, callInputs, mdl, clsName, depth + 1);
            writeOut.AddRange(sub.WriteOutput);
            sqlTrace.AddRange(sub.SqlTrace);
            sySubrc = sub.SySubrc;
            return sub.Returning ?? "";
        }

        bool EvalCond(string raw)
        {
            var s = raw.Trim();
            var up = s.ToUpperInvariant();
            int orIdx = up.IndexOf(" OR ", StringComparison.Ordinal);
            if (orIdx >= 0) return EvalCond(s[..orIdx]) || EvalCond(s[(orIdx + 4)..]);
            int andIdx = up.IndexOf(" AND ", StringComparison.Ordinal);
            if (andIdx >= 0) return EvalCond(s[..andIdx]) && EvalCond(s[(andIdx + 5)..]);
            if (up.StartsWith("NOT ")) return !EvalCond(s[4..]);
            if (up.EndsWith(" IS INITIAL"))
            {
                var lhs = EvalExpr(s[..^11]);
                return string.IsNullOrEmpty(lhs) || lhs == "0" || lhs == "[0 rows]";
            }
            if (up.EndsWith(" IS NOT INITIAL"))
            {
                var lhs = EvalExpr(s[..^15]);
                return !string.IsNullOrEmpty(lhs) && lhs != "0" && lhs != "[0 rows]";
            }

            string[] ops = { " <> ", " NE ", " <= ", " LE ", " >= ", " GE ", " = ", " EQ ", " < ", " LT ", " > ", " GT ", " CS ", " CP " };
            foreach (var op in ops)
            {
                int idx = up.IndexOf(op, StringComparison.Ordinal);
                if (idx >= 0)
                {
                    var l = EvalExpr(s[..idx]);
                    var r = EvalExpr(s[(idx + op.Length)..]);
                    bool lnOk = double.TryParse(l, NumberStyles.Float, CultureInfo.InvariantCulture, out var ln);
                    bool rnOk = double.TryParse(r, NumberStyles.Float, CultureInfo.InvariantCulture, out var rn);
                    bool bothNum = lnOk && rnOk;
                    return op.Trim() switch
                    {
                        "=" or "EQ" => bothNum ? Math.Abs(ln - rn) < 1e-9 : l == r,
                        "<>" or "NE" => bothNum ? Math.Abs(ln - rn) >= 1e-9 : l != r,
                        "<" or "LT" => bothNum ? ln < rn : string.Compare(l, r, StringComparison.Ordinal) < 0,
                        ">" or "GT" => bothNum ? ln > rn : string.Compare(l, r, StringComparison.Ordinal) > 0,
                        "<=" or "LE" => bothNum ? ln <= rn : string.Compare(l, r, StringComparison.Ordinal) <= 0,
                        ">=" or "GE" => bothNum ? ln >= rn : string.Compare(l, r, StringComparison.Ordinal) >= 0,
                        "CS" => l.Contains(r, StringComparison.OrdinalIgnoreCase),
                        "CP" => Regex.IsMatch(l, "^" + Regex.Escape(r).Replace("\\*", ".*").Replace("\\+", ".") + "$", RegexOptions.IgnoreCase),
                        _ => false
                    };
                }
            }

            var v = EvalExpr(s);
            return !string.IsNullOrEmpty(v) && v != "0";
        }

        int FindMatchingEnd(int startIdx, string openPrefix, string closeWord)
        {
            int nest = 0;
            for (int i = startIdx; i < stmts.Count; i++)
            {
                var u = stmts[i].Text.ToUpperInvariant();
                if (u == openPrefix || u.StartsWith(openPrefix + " ")) nest++;
                else if (u == closeWord || u.StartsWith(closeWord + " "))
                {
                    nest--;
                    if (nest == 0) return i;
                }
            }
            return stmts.Count - 1;
        }

        void ExecBlock(int from, int to)
        {
            int i = from;
            while (i <= to && i < stmts.Count)
            {
                if (shouldReturn || thrownError != null || !string.IsNullOrEmpty(loopControl)) return;
                var st = stmts[i];
                var s = st.Text;
                var up = s.ToUpperInvariant();

                if (trace.Count < 250)
                {
                    trace.Add(new AbapExecStep(trace.Count, st.Line, s, sySubrc, syTabix, new Dictionary<string, string>(locals, StringComparer.OrdinalIgnoreCase)));
                }

                // Skip structural headers
                if (up.StartsWith("METHOD ") || up == "ENDMETHOD" || up.StartsWith("REPORT ") ||
                    up.StartsWith("PARAMETERS") || up.StartsWith("START-OF-SELECTION") || up.StartsWith("FORMAT ") ||
                    up.StartsWith("FUNCTION ") || up == "ENDFUNCTION" || up.StartsWith("TYPES ") || up.StartsWith("DATA:"))
                {
                    i++; continue;
                }
                if (up == "RETURN") { shouldReturn = true; return; }
                if (up == "EXIT") { loopControl = "EXIT"; return; }
                if (up == "CONTINUE") { loopControl = "CONTINUE"; return; }
                if (up == "ULINE") { writeOut.Add(new string('─', 72)); i++; continue; }
                if (up.StartsWith("SKIP")) { writeOut.Add(""); i++; continue; }

                // IF / ELSEIF / ELSE / ENDIF
                if (up.StartsWith("IF "))
                {
                    int endIdx = FindMatchingEnd(i, "IF", "ENDIF");
                    var branches = new List<(string? Cond, int Start, int End)>();
                    string? curCond = s[3..];
                    int curStart = i + 1;
                    int nest = 0;
                    for (int j = i + 1; j < endIdx; j++)
                    {
                        var ju = stmts[j].Text.ToUpperInvariant();
                        if (ju.StartsWith("IF ")) nest++;
                        else if (ju == "ENDIF") nest--;
                        else if (nest == 0 && ju.StartsWith("ELSEIF "))
                        {
                            branches.Add((curCond, curStart, j - 1));
                            curCond = stmts[j].Text[7..];
                            curStart = j + 1;
                        }
                        else if (nest == 0 && ju == "ELSE")
                        {
                            branches.Add((curCond, curStart, j - 1));
                            curCond = null;
                            curStart = j + 1;
                        }
                    }
                    branches.Add((curCond, curStart, endIdx - 1));
                    foreach (var br in branches)
                    {
                        if (br.Cond == null || EvalCond(br.Cond))
                        {
                            if (br.Start <= br.End) ExecBlock(br.Start, br.End);
                            break;
                        }
                    }
                    i = endIdx + 1; continue;
                }

                // CASE / WHEN / ENDCASE
                if (up.StartsWith("CASE "))
                {
                    int endIdx = FindMatchingEnd(i, "CASE", "ENDCASE");
                    var caseVal = EvalExpr(s[5..]);
                    var branches = new List<(string? WhenVal, int Start, int End)>();
                    string? curWhen = null;
                    int curStart = -1;
                    int nest = 0;
                    for (int j = i + 1; j < endIdx; j++)
                    {
                        var ju = stmts[j].Text.ToUpperInvariant();
                        if (ju.StartsWith("CASE ")) nest++;
                        else if (ju == "ENDCASE") nest--;
                        else if (nest == 0 && ju.StartsWith("WHEN "))
                        {
                            if (curStart != -1) branches.Add((curWhen, curStart, j - 1));
                            var w = stmts[j].Text[5..].Trim();
                            curWhen = w.Equals("OTHERS", StringComparison.OrdinalIgnoreCase) ? null : w;
                            curStart = j + 1;
                        }
                    }
                    if (curStart != -1) branches.Add((curWhen, curStart, endIdx - 1));
                    foreach (var br in branches)
                    {
                        if (br.WhenVal == null || EvalExpr(br.WhenVal) == caseVal)
                        {
                            if (br.Start <= br.End) ExecBlock(br.Start, br.End);
                            break;
                        }
                    }
                    i = endIdx + 1; continue;
                }

                // LOOP AT <itab> INTO <wa> / ASSIGNING <fs> ... ENDLOOP
                if (up.StartsWith("LOOP AT "))
                {
                    int endIdx = FindMatchingEnd(i, "LOOP", "ENDLOOP");
                    var rest = s[8..].Trim();
                    var toks = rest.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                    var tblName = toks.FirstOrDefault()?.ToUpperInvariant() ?? "";
                    var targetVar = "LS_ROW";
                    int ir = up.IndexOf(" INTO ", StringComparison.Ordinal);
                    int ar = up.IndexOf(" ASSIGNING ", StringComparison.Ordinal);
                    if (ir >= 0)
                    {
                        var after = Regex.Replace(s[(ir + 6)..], @"^(?:DATA|FINAL)\(\s*|\)$", "", RegexOptions.IgnoreCase);
                        targetVar = after.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "LS_ROW";
                    }
                    else if (ar >= 0)
                    {
                        var after = Regex.Replace(s[(ar + 11)..], @"^FIELD-SYMBOL\(\s*|\)$", "", RegexOptions.IgnoreCase);
                        targetVar = after.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "<FS>";
                    }
                    if (tables.TryGetValue(tblName, out var rows))
                    {
                        for (int rIdx = 0; rIdx < rows.Count; rIdx++)
                        {
                            syTabix = rIdx + 1;
                            var row = rows[rIdx];
                            foreach (var (col, val) in row) locals[$"{targetVar}-{col}"] = val;
                            locals[targetVar] = string.Join(", ", row.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"{kv.Key}={kv.Value}"));
                            if (i + 1 <= endIdx - 1) ExecBlock(i + 1, endIdx - 1);
                            if (loopControl == "EXIT") { loopControl = ""; break; }
                            if (loopControl == "CONTINUE") { loopControl = ""; continue; }
                            if (shouldReturn || thrownError != null) break;
                        }
                    }
                    i = endIdx + 1; continue;
                }

                // DO [n TIMES] ... ENDDO
                if (up == "DO" || up.StartsWith("DO "))
                {
                    int endIdx = FindMatchingEnd(i, "DO", "ENDDO");
                    int maxTimes = 1000;
                    if (up.EndsWith(" TIMES"))
                    {
                        var cntExpr = s[3..^6];
                        int.TryParse(EvalExpr(cntExpr), out maxTimes);
                        maxTimes = Math.Clamp(maxTimes, 0, 10000);
                    }
                    for (int iter = 1; iter <= maxTimes; iter++)
                    {
                        syIndex = iter;
                        if (i + 1 <= endIdx - 1) ExecBlock(i + 1, endIdx - 1);
                        if (loopControl == "EXIT") { loopControl = ""; break; }
                        if (loopControl == "CONTINUE") { loopControl = ""; continue; }
                        if (shouldReturn || thrownError != null) break;
                    }
                    i = endIdx + 1; continue;
                }

                // WHILE <cond> ... ENDWHILE
                if (up.StartsWith("WHILE "))
                {
                    int endIdx = FindMatchingEnd(i, "WHILE", "ENDWHILE");
                    var condStr = s[6..];
                    int guardCnt = 0;
                    while (EvalCond(condStr) && guardCnt < 5000)
                    {
                        guardCnt++;
                        syIndex = guardCnt;
                        if (i + 1 <= endIdx - 1) ExecBlock(i + 1, endIdx - 1);
                        if (loopControl == "EXIT") { loopControl = ""; break; }
                        if (loopControl == "CONTINUE") { loopControl = ""; continue; }
                        if (shouldReturn || thrownError != null) break;
                    }
                    i = endIdx + 1; continue;
                }

                // TRY ... CATCH ... ENDTRY
                if (up == "TRY")
                {
                    int endIdx = FindMatchingEnd(i, "TRY", "ENDTRY");
                    int? catchIdx = null;
                    int nest = 0;
                    for (int j = i + 1; j < endIdx; j++)
                    {
                        var ju = stmts[j].Text.ToUpperInvariant();
                        if (ju == "TRY") nest++;
                        else if (ju == "ENDTRY") nest--;
                        else if (nest == 0 && ju.StartsWith("CATCH ")) { catchIdx = j; break; }
                    }
                    int tryEnd = (catchIdx ?? endIdx) - 1;
                    if (i + 1 <= tryEnd) ExecBlock(i + 1, tryEnd);
                    if (thrownError != null && catchIdx.HasValue)
                    {
                        thrownError = null;
                        if (catchIdx.Value + 1 <= endIdx - 1) ExecBlock(catchIdx.Value + 1, endIdx - 1);
                    }
                    i = endIdx + 1; continue;
                }

                // RAISE EXCEPTION
                if (up.StartsWith("RAISE EXCEPTION"))
                {
                    thrownError = s;
                    return;
                }

                // CL_ABAP_UNIT_ASSERT=>ASSERT_*
                if (up.Contains("CL_ABAP_UNIT_ASSERT=>"))
                {
                    var assertErr = EvalAbapUnitAssert(s, EvalExpr);
                    if (assertErr != null)
                    {
                        thrownError = assertErr;
                        return;
                    }
                    i++; continue;
                }

                // WRITE
                if (up.StartsWith("WRITE"))
                {
                    var body = s[5..].Trim().TrimStart(':').Trim();
                    var lineParts = new List<string>();
                    foreach (var piece in body.Split(','))
                    {
                        var t = piece.Trim();
                        if (t.StartsWith('/') && lineParts.Count > 0)
                        {
                            writeOut.Add(string.Join(" ", lineParts));
                            lineParts.Clear();
                        }
                        var cleaned = Regex.Replace(t, @"^/(?:\d+)?(?:\(\d+\))?\s*", "");
                        cleaned = Regex.Replace(cleaned, @"\s+(COLOR\s+\S+|INTENSIFIED|NO-ZERO).*$", "", RegexOptions.IgnoreCase).Trim();
                        if (!string.IsNullOrEmpty(cleaned)) lineParts.Add(EvalExpr(cleaned));
                    }
                    if (lineParts.Count > 0) writeOut.Add(string.Join(" ", lineParts));
                    i++; continue;
                }

                // OPEN SQL: SELECT ... INTO ...
                if (up.StartsWith("SELECT "))
                {
                    int intoIdx = up.IndexOf(" INTO ", StringComparison.Ordinal);
                    if (intoIdx >= 0)
                    {
                        bool isSingle = up.StartsWith("SELECT SINGLE ");
                        var sqlRaw = Regex.Replace(s[..intoIdx], @"\bSINGLE\b", "", RegexOptions.IgnoreCase).Trim();
                        var tgtSection = s[(intoIdx + 6)..].Trim();
                        int wrIdx = tgtSection.ToUpperInvariant().IndexOf(" WHERE ", StringComparison.Ordinal);
                        if (wrIdx >= 0)
                        {
                            sqlRaw += " WHERE " + tgtSection[(wrIdx + 7)..];
                            tgtSection = tgtSection[..wrIdx].Trim();
                        }
                        sqlRaw = ResolveSqlHostVars(sqlRaw, EvalExpr);
                        var tgt = Regex.Replace(tgtSection, @"^(?:CORRESPONDING\s+FIELDS\s+OF\s+)?(?:TABLE\s+)?@?(?:(?:DATA|FINAL)\(\s*)?|\)$", "", RegexOptions.IgnoreCase)
                            .Replace("@", "")
                            .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                            .FirstOrDefault()?.ToUpperInvariant() ?? "LT_RES";

                        var qr = ExecuteSql(sqlRaw);
                        sqlTrace.Add(sqlRaw);
                        if (qr.Error != null)
                        {
                            thrownError = qr.Error; sySubrc = 4; syDbcnt = 0; return;
                        }
                        syDbcnt = qr.Rows.Count;
                        sySubrc = qr.Rows.Count == 0 ? 4 : 0;
                        if (isSingle)
                        {
                            if (qr.Rows.Count > 0)
                            {
                                var first = qr.Rows[0];
                                foreach (var (k, v) in first) locals[$"{tgt}-{k}"] = v;
                                locals[tgt] = string.Join(", ", first.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"{kv.Key}={kv.Value}"));
                            }
                        }
                        else
                        {
                            tables[tgt] = qr.Rows;
                            locals[tgt] = $"[{qr.Rows.Count} rows]";
                        }
                        i++; continue;
                    }
                }

                // READ TABLE
                if (up.StartsWith("READ TABLE "))
                {
                    var rest = s[11..];
                    var tblName = rest.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "";
                    tables.TryGetValue(tblName, out var rows);
                    rows ??= new List<Dictionary<string, string>>();
                    Dictionary<string, string>? matched = null;

                    int idxR = up.IndexOf(" INDEX ", StringComparison.Ordinal);
                    int wkR = up.IndexOf(" WITH KEY ", StringComparison.Ordinal);
                    if (idxR >= 0)
                    {
                        var idxTok = s[(idxR + 7)..].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "1";
                        if (int.TryParse(EvalExpr(idxTok), out var n) && n >= 1 && n <= rows.Count)
                            matched = rows[n - 1];
                    }
                    else if (wkR >= 0)
                    {
                        var afterWk = s[(wkR + 10)..];
                        int ir2 = afterWk.ToUpperInvariant().IndexOf(" INTO ", StringComparison.Ordinal);
                        var keyPart = ir2 >= 0 ? afterWk[..ir2] : afterWk;
                        var kv = keyPart.Split('=');
                        if (kv.Length == 2)
                        {
                            var k = kv[0].Trim().ToUpperInvariant();
                            var v = EvalExpr(kv[1]);
                            matched = rows.FirstOrDefault(r => r.TryGetValue(k, out var rv) && rv == v);
                        }
                    }

                    if (matched != null)
                    {
                        sySubrc = 0;
                        int ir3 = up.IndexOf(" INTO ", StringComparison.Ordinal);
                        if (ir3 >= 0)
                        {
                            var wa = Regex.Replace(s[(ir3 + 6)..], @"^(?:DATA|FINAL)\(\s*|\)$", "", RegexOptions.IgnoreCase)
                                .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "LS_ROW";
                            foreach (var (k, v) in matched) locals[$"{wa}-{k}"] = v;
                            locals[wa] = string.Join(", ", matched.OrderBy(kv => kv.Key, StringComparer.Ordinal).Select(kv => $"{kv.Key}={kv.Value}"));
                        }
                    }
                    else sySubrc = 4;
                    i++; continue;
                }

                // CLEAR / FREE / APPEND / ADD / CONCATENATE
                if (up.StartsWith("CLEAR ") || up.StartsWith("FREE "))
                {
                    var v = s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.ToUpperInvariant() ?? "";
                    locals.Remove(v);
                    tables.Remove(v);
                    i++; continue;
                }
                if (up.StartsWith("APPEND "))
                {
                    int toR = up.IndexOf(" TO ", StringComparison.Ordinal);
                    if (toR > 7)
                    {
                        var srcVar = s[7..toR].Trim().ToUpperInvariant();
                        var dstTbl = s[(toR + 4)..].Trim().ToUpperInvariant();
                        var row = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                        var prefix = srcVar + "-";
                        foreach (var (k, v) in locals)
                        {
                            if (k.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                                row[k[prefix.Length..]] = v;
                        }
                        if (row.Count == 0) row["VALUE"] = EvalExpr(srcVar);
                        if (!tables.TryGetValue(dstTbl, out var list))
                            tables[dstTbl] = list = new List<Dictionary<string, string>>();
                        list.Add(row);
                        locals[dstTbl] = $"[{list.Count} rows]";
                        i++; continue;
                    }
                }
                if (up.StartsWith("ADD "))
                {
                    int toR = up.IndexOf(" TO ", StringComparison.Ordinal);
                    if (toR > 4)
                    {
                        double.TryParse(EvalExpr(s[4..toR]), NumberStyles.Float, CultureInfo.InvariantCulture, out var addVal);
                        var dst = s[(toR + 4)..].Trim().ToUpperInvariant();
                        double.TryParse(locals.TryGetValue(dst, out var curStr) ? curStr : "0", NumberStyles.Float, CultureInfo.InvariantCulture, out var cur);
                        var res = cur + addVal;
                        locals[dst] = Math.Abs(res % 1) < 1e-9
                            ? ((long)Math.Round(res)).ToString(CultureInfo.InvariantCulture)
                            : res.ToString(CultureInfo.InvariantCulture);
                        i++; continue;
                    }
                }
                if (up.StartsWith("CONCATENATE "))
                {
                    int intoR = up.IndexOf(" INTO ", StringComparison.Ordinal);
                    if (intoR > 12)
                    {
                        var lhsPart = s[12..intoR];
                        var rhsPart = s[(intoR + 6)..];
                        var sep = "";
                        var target = rhsPart;
                        int sepR = rhsPart.ToUpperInvariant().IndexOf(" SEPARATED BY ", StringComparison.Ordinal);
                        if (sepR >= 0)
                        {
                            target = rhsPart[..sepR];
                            sep = EvalExpr(rhsPart[(sepR + 14)..]);
                        }
                        var pieces = lhsPart.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Select(EvalExpr);
                        locals[target.Trim().ToUpperInvariant()] = string.Join(sep, pieces);
                        i++; continue;
                    }
                }

                // Assignment: [DATA(]lhs[)] = rhs
                int eqIdx = s.IndexOf(" = ", StringComparison.Ordinal);
                if (eqIdx > 0)
                {
                    var lhsRaw = Regex.Replace(s[..eqIdx], @"^(?:DATA|FINAL)\(\s*|\)$", "", RegexOptions.IgnoreCase);
                    var lhs = lhsRaw.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).LastOrDefault()?.ToUpperInvariant() ?? "LV";
                    var rhs = s[(eqIdx + 3)..];
                    locals[lhs] = EvalExpr(rhs);
                }
                else if (model != null)
                {
                    _ = TryEvalMethodCall(s, model);
                }

                i++;
            }
        }

        if (stmts.Count > 0) ExecBlock(0, stmts.Count - 1);
        sw.Stop();

        var ret = locals.FirstOrDefault(kv =>
            kv.Key.StartsWith("RV_", StringComparison.OrdinalIgnoreCase) ||
            kv.Key.StartsWith("RT_", StringComparison.OrdinalIgnoreCase) ||
            kv.Key.StartsWith("RS_", StringComparison.OrdinalIgnoreCase)).Value;

        return new AbapExecResult(
            thrownError == null,
            Math.Round(sw.Elapsed.TotalMilliseconds, 2),
            ret,
            locals,
            tables,
            writeOut,
            sqlTrace,
            trace,
            sySubrc,
            syDbcnt,
            thrownError);
    }

    private static string? EvalAbapUnitAssert(string stmt, Func<string, string> eval)
    {
        var up = stmt.ToUpperInvariant();
        string? ExtractParam(string name)
        {
            var m = Regex.Match(stmt, $@"\b{name}\s*=\s*([^\)\n]+)", RegexOptions.IgnoreCase);
            if (!m.Success) return null;
            var val = m.Groups[1].Value;
            foreach (var stop in new[] { " EXP =", " ACT =", " MSG =", " QUIT =", " LEVEL =" })
            {
                int sr = val.ToUpperInvariant().IndexOf(stop, StringComparison.Ordinal);
                if (sr >= 0) val = val[..sr];
            }
            return eval(val.Trim(' ', '\t', ')'));
        }

        if (up.Contains("ASSERT_EQUALS"))
        {
            var act = ExtractParam("ACT") ?? "";
            var exp = ExtractParam("EXP") ?? "";
            if (act != exp) return $"ASSERT_EQUALS failed: expected '{exp}', actual '{act}'";
        }
        else if (up.Contains("ASSERT_TRUE"))
        {
            var act = ExtractParam("ACT") ?? "";
            if (string.IsNullOrEmpty(act) || act == "0") return "ASSERT_TRUE failed: actual value was false/initial";
        }
        else if (up.Contains("ASSERT_FALSE"))
        {
            var act = ExtractParam("ACT") ?? "";
            if (!string.IsNullOrEmpty(act) && act != "0") return $"ASSERT_FALSE failed: actual value was '{act}'";
        }
        else if (up.Contains("ASSERT_INITIAL"))
        {
            var act = ExtractParam("ACT") ?? "";
            if (!string.IsNullOrEmpty(act) && act != "0" && act != "[0 rows]") return $"ASSERT_INITIAL failed: actual value was '{act}'";
        }
        else if (up.Contains("ASSERT_NOT_INITIAL"))
        {
            var act = ExtractParam("ACT") ?? "";
            if (string.IsNullOrEmpty(act) || act == "0" || act == "[0 rows]") return "ASSERT_NOT_INITIAL failed: actual value was initial";
        }
        else if (up.Contains("=>FAIL"))
        {
            return $"ABAP Unit FAIL: {ExtractParam("MSG") ?? "Assertion failed"}";
        }
        return null;
    }

    private static string StripInlineComment(string line)
    {
        bool inQuote = false;
        var sb = new StringBuilder(line.Length);
        foreach (var ch in line)
        {
            if (ch == '\'') inQuote = !inQuote;
            if (ch == '"' && !inQuote) break;
            sb.Append(ch);
        }
        return sb.ToString().Trim();
    }

    private static string ResolveSqlHostVars(string sql, Func<string, string> eval)
    {
        return Regex.Replace(sql, @"@([a-zA-Z0-9_-]+)", m =>
        {
            var val = eval(m.Groups[1].Value).Replace("'", "''");
            return $"'{val}'";
        });
    }
}
