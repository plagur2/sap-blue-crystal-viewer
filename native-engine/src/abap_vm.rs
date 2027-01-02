use crate::sqlite_db::SqliteHanaDb;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::time::Instant;

/// Native Rust ABAP Statement VM backed directly by SQLite 3 (zero JavaScript).
pub fn execute_abap_source(source: &str, inputs: &Map<String, Value>, db: &SqliteHanaDb) -> Value {
    let t0 = Instant::now();
    let mut locals: HashMap<String, Value> = HashMap::new();
    for (k, v) in inputs {
        locals.insert(k.to_uppercase(), v.clone());
    }
    let mut write_output: Vec<String> = Vec::new();
    let mut sql_trace: Vec<Value> = Vec::new();
    let mut sy_subrc: i64 = 0;
    let mut sy_dbcnt: i64 = 0;
    let mut steps: usize = 0;

    let stmts = split_statements(source);
    let mut i = 0usize;
    while i < stmts.len() {
        let s = stmts[i].trim();
        i += 1;
        if s.is_empty() {
            continue;
        }
        steps += 1;
        let up = s.to_uppercase();

        if up.starts_with("REPORT ")
            || up.starts_with("PROGRAM ")
            || up.starts_with("CLASS ")
            || up.starts_with("ENDCLASS")
            || up.starts_with("METHOD ")
            || up.starts_with("ENDMETHOD")
            || up.starts_with("PUBLIC SECTION")
            || up.starts_with("PRIVATE SECTION")
            || up.starts_with("PARAMETERS")
            || up.starts_with("START-OF-SELECTION")
            || up.starts_with("FORMAT ")
        {
            continue;
        }

        if up == "ULINE" {
            write_output.push("─".repeat(72));
            continue;
        }
        if up.starts_with("SKIP") {
            let n = up
                .trim_start_matches("SKIP")
                .trim()
                .parse::<usize>()
                .unwrap_or(1)
                .min(20);
            for _ in 0..n {
                write_output.push(String::new());
            }
            continue;
        }
        if up.starts_with("WRITE") {
            let body = s[5..].trim().trim_start_matches(':').trim();
            let mut line_buf: Vec<String> = Vec::new();
            for raw_item in split_top_level_commas(body) {
                let starts_nl = raw_item.trim_start().starts_with('/');
                if starts_nl && !line_buf.is_empty() {
                    write_output.push(line_buf.join(" "));
                    line_buf.clear();
                }
                let cleaned = raw_item.trim().trim_start_matches('/').trim();
                if !cleaned.is_empty() {
                    line_buf.push(val_to_string(&eval_expr(
                        cleaned, &locals, sy_subrc, sy_dbcnt,
                    )));
                }
            }
            if !line_buf.is_empty() {
                write_output.push(line_buf.join(" "));
            }
            continue;
        }
        if up.starts_with("SELECT ") {
            let is_single = up.starts_with("SELECT SINGLE ");
            // Strip INTO [TABLE] [@]DATA(var) / [@]var
            if let Some(into_pos) = up.find(" INTO ") {
                let sql_part = s[..into_pos].replace("SINGLE ", "").replace("single ", "");
                let target_raw = s[into_pos + 6..].trim();
                let target_var = extract_target_var(target_raw);
                let res = db.execute_sql(&sql_part);
                match res {
                    Ok(v) => {
                        let rows = v
                            .get("rows")
                            .and_then(|r| r.as_array())
                            .cloned()
                            .unwrap_or_default();
                        sy_dbcnt = rows.len() as i64;
                        sy_subrc = if rows.is_empty() { 4 } else { 0 };
                        sql_trace.push(json!({
                            "op": if is_single { "SELECT SINGLE" } else { "SELECT" },
                            "rows": sy_dbcnt,
                            "subrc": sy_subrc,
                            "sql": sql_part
                        }));
                        if is_single {
                            locals.insert(target_var, rows.into_iter().next().unwrap_or(json!({})));
                        } else {
                            locals.insert(target_var, Value::Array(rows));
                        }
                    }
                    Err(e) => {
                        return json!({
                            "ok": false,
                            "engine": "rust-native-sqlite",
                            "error": e,
                            "writeOutput": write_output,
                            "sqlTrace": sql_trace
                        });
                    }
                }
            }
            continue;
        }
        if up.starts_with("DATA(") || up.starts_with("FINAL(") || up.contains(" = ") {
            if let Some(eq_pos) = s.find('=') {
                let lhs = extract_target_var(s[..eq_pos].trim());
                let rhs = s[eq_pos + 1..].trim();
                let val = eval_expr(rhs, &locals, sy_subrc, sy_dbcnt);
                locals.insert(lhs, val);
            }
            continue;
        }
        if up == "RETURN" {
            break;
        }
    }

    let elapsed = (t0.elapsed().as_secs_f64() * 1000.0 * 100.0).round() / 100.0;
    let returning = locals
        .iter()
        .find(|(k, _)| k.starts_with("RV_") || k.starts_with("RT_") || k.starts_with("RS_"))
        .map(|(_, v)| v.clone());

    json!({
        "ok": true,
        "engine": "rust-native-sqlite",
        "durationMs": elapsed,
        "steps": steps,
        "returning": returning,
        "locals": locals,
        "writeOutput": write_output,
        "sqlTrace": sql_trace,
        "sy": { "SUBRC": sy_subrc, "DBCNT": sy_dbcnt, "SYSID": "DEV", "MANDT": "100" }
    })
}

fn split_statements(code: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut buf = String::new();
    for line in code.lines() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('*') || t.starts_with('"') {
            continue;
        }
        if !buf.is_empty() {
            buf.push(' ');
        }
        buf.push_str(t);
        if t.ends_with('.') {
            out.push(buf.trim_end_matches('.').trim().to_string());
            buf.clear();
        }
    }
    if !buf.is_empty() {
        out.push(buf);
    }
    out
}

fn split_top_level_commas(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_sq = false;
    let mut in_pipe = false;
    for ch in s.chars() {
        if ch == '\'' && !in_pipe {
            in_sq = !in_sq;
        } else if ch == '|' && !in_sq {
            in_pipe = !in_pipe;
        } else if ch == ',' && !in_sq && !in_pipe {
            out.push(cur.trim().to_string());
            cur.clear();
            continue;
        }
        cur.push(ch);
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

fn extract_target_var(raw: &str) -> String {
    let cleaned = raw
        .trim()
        .trim_start_matches("TABLE ")
        .trim_start_matches("table ")
        .trim_start_matches('@')
        .trim();
    if let Some(s) = cleaned
        .strip_prefix("DATA(")
        .or_else(|| cleaned.strip_prefix("data("))
        .or_else(|| cleaned.strip_prefix("FINAL("))
        .or_else(|| cleaned.strip_prefix("final("))
    {
        return s.trim_end_matches(')').trim().to_uppercase();
    }
    cleaned
        .split_whitespace()
        .next()
        .unwrap_or("LV_RES")
        .to_uppercase()
}

fn eval_expr(raw: &str, locals: &HashMap<String, Value>, sy_subrc: i64, sy_dbcnt: i64) -> Value {
    let s = raw.trim();
    if s.starts_with('\'') && s.ends_with('\'') && s.len() >= 2 {
        return Value::String(s[1..s.len() - 1].replace("''", "'"));
    }
    if s.starts_with('|') && s.ends_with('|') && s.len() >= 2 {
        let inner = &s[1..s.len() - 1];
        let mut out = String::new();
        let mut rest = inner;
        while let Some(o) = rest.find('{') {
            out.push_str(&rest[..o]);
            if let Some(c) = rest[o + 1..].find('}') {
                let expr = rest[o + 1..o + 1 + c].trim();
                out.push_str(&val_to_string(&eval_expr(expr, locals, sy_subrc, sy_dbcnt)));
                rest = &rest[o + 2 + c..];
            } else {
                break;
            }
        }
        out.push_str(rest);
        return Value::String(out);
    }
    if let Ok(n) = s.parse::<i64>() {
        return json!(n);
    }
    let up = s.to_uppercase();
    if up == "SY-SUBRC" {
        return json!(sy_subrc);
    }
    if up == "SY-DBCNT" {
        return json!(sy_dbcnt);
    }
    if up.starts_with("LINES(") && up.ends_with(')') {
        let arg = s[6..s.len() - 1].trim().to_uppercase();
        if let Some(Value::Array(arr)) = locals.get(&arg) {
            return json!(arr.len());
        }
        return json!(0);
    }
    locals
        .get(&up)
        .cloned()
        .unwrap_or(Value::String(String::new()))
}

fn val_to_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_native_select_and_write() {
        let mut db = SqliteHanaDb::open(":memory:").unwrap();
        let seed = json!({
            "tables": {
                "E070": { "columns": ["TRKORR", "TRSTATUS"], "rows": [{ "TRKORR": "DEVK900101", "TRSTATUS": "D" }] }
            }
        });
        db.load_seed(&seed).unwrap();
        let src = "SELECT trkorr, trstatus FROM e070 INTO TABLE @DATA(lt_tr).\nDATA(lv_cnt) = lines( lt_tr ).\nWRITE / |Found { lv_cnt } transports|.";
        let res = execute_abap_source(src, &Map::new(), &db);
        assert_eq!(res["ok"], true);
        assert_eq!(res["writeOutput"][0], "Found 1 transports");
    }
}
