use rusqlite::{types::Value, Connection};
use serde_json::{json, Map, Value as JsonValue};

pub struct SqliteHanaDb {
    pub conn: Connection,
}

impl SqliteHanaDb {
    pub fn open(path: &str) -> Result<Self, String> {
        let conn = if path == ":memory:" {
            Connection::open_in_memory()
        } else {
            Connection::open(path)
        }
        .map_err(|e| format!("SQLite open failed: {e}"))?;
        Ok(Self { conn })
    }

    pub fn load_seed(&mut self, seed: &JsonValue) -> Result<usize, String> {
        let tables = match seed.get("tables").and_then(|t| t.as_object()) {
            Some(m) => m,
            None => return Ok(0),
        };
        let mut count = 0usize;
        for (raw_name, def) in tables {
            let tname = sanitize_ident(raw_name);
            let rows = def
                .get("rows")
                .and_then(|r| r.as_array())
                .cloned()
                .unwrap_or_default();
            let mut cols: Vec<String> = def
                .get("columns")
                .and_then(|c| c.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(sanitize_ident))
                        .collect()
                })
                .unwrap_or_default();
            if cols.is_empty() {
                if let Some(first) = rows.first().and_then(|r| r.as_object()) {
                    cols = first.keys().map(|k| sanitize_ident(k)).collect();
                }
            }
            if cols.is_empty() {
                continue;
            }
            let drop_sql = format!("DROP TABLE IF EXISTS \"{tname}\"");
            self.conn
                .execute(&drop_sql, [])
                .map_err(|e| e.to_string())?;
            let col_defs = cols
                .iter()
                .map(|c| format!("\"{c}\" TEXT"))
                .collect::<Vec<_>>()
                .join(", ");
            let create_sql = format!("CREATE TABLE \"{tname}\" ({col_defs})");
            self.conn
                .execute(&create_sql, [])
                .map_err(|e| e.to_string())?;

            let placeholders = (0..cols.len()).map(|_| "?").collect::<Vec<_>>().join(", ");
            let col_list = cols
                .iter()
                .map(|c| format!("\"{c}\""))
                .collect::<Vec<_>>()
                .join(", ");
            let ins_sql = format!("INSERT INTO \"{tname}\" ({col_list}) VALUES ({placeholders})");
            for r in &rows {
                if let Some(obj) = r.as_object() {
                    let params: Vec<String> = cols
                        .iter()
                        .map(|c| {
                            obj.iter()
                                .find(|(k, _)| k.eq_ignore_ascii_case(c))
                                .map(|(_, v)| json_to_cell(v))
                                .unwrap_or_default()
                        })
                        .collect();
                    let refs: Vec<&dyn rusqlite::ToSql> =
                        params.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
                    self.conn
                        .execute(&ins_sql, refs.as_slice())
                        .map_err(|e| e.to_string())?;
                }
            }
            count += 1;
        }
        Ok(count)
    }

    pub fn execute_sql(&self, raw_sql: &str) -> Result<JsonValue, String> {
        let sql = raw_sql.trim().trim_end_matches(';').trim();
        if sql.is_empty() {
            return Ok(json!({ "columns": [], "rows": [], "message": "Empty SQL statement." }));
        }
        let up = sql.to_uppercase();
        if up == "SHOW TABLES" {
            return self.execute_sql(
                "SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' ORDER BY name",
            );
        }
        if up.starts_with("SELECT") || up.starts_with("PRAGMA") || up.starts_with("WITH") {
            let mut stmt = self
                .conn
                .prepare(sql)
                .map_err(|e| format!("SQLite error: {e}"))?;
            let cols: Vec<String> = stmt
                .column_names()
                .iter()
                .map(|c| c.to_uppercase())
                .collect();
            let mut rows_out: Vec<JsonValue> = Vec::new();
            let mut q = stmt
                .query([])
                .map_err(|e| format!("SQLite query error: {e}"))?;
            while let Some(row) = q.next().map_err(|e| e.to_string())? {
                let mut obj = Map::new();
                for (i, col) in cols.iter().enumerate() {
                    let val = match row.get_ref(i).map_err(|e| e.to_string())? {
                        rusqlite::types::ValueRef::Null => JsonValue::String(String::new()),
                        rusqlite::types::ValueRef::Integer(n) => json!(n),
                        rusqlite::types::ValueRef::Real(f) => json!(f),
                        rusqlite::types::ValueRef::Text(b) => {
                            JsonValue::String(String::from_utf8_lossy(b).into_owned())
                        }
                        rusqlite::types::ValueRef::Blob(b) => {
                            JsonValue::String(format!("<{} bytes>", b.len()))
                        }
                    };
                    obj.insert(col.clone(), val);
                }
                rows_out.push(JsonValue::Object(obj));
            }
            let n = rows_out.len();
            return Ok(json!({
                "columns": cols,
                "rows": rows_out,
                "message": format!("{n} row(s) returned from native SQLite 3.")
            }));
        }
        let changed = self
            .conn
            .execute(sql, [])
            .map_err(|e| format!("SQLite exec error: {e}"))?;
        Ok(json!({
            "columns": ["AFFECTED_ROWS"],
            "rows": [{ "AFFECTED_ROWS": changed }],
            "message": format!("{changed} row(s) affected in native SQLite 3.")
        }))
    }

    pub fn sqlite_version(&self) -> String {
        self.conn
            .query_row("SELECT sqlite_version()", [], |r| r.get::<_, String>(0))
            .unwrap_or_else(|_| "3.x".to_string())
    }
}

fn sanitize_ident(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect::<String>()
        .to_uppercase()
}

fn json_to_cell(v: &JsonValue) -> String {
    match v {
        JsonValue::Null => String::new(),
        JsonValue::String(s) => s.clone(),
        JsonValue::Number(n) => n.to_string(),
        JsonValue::Bool(b) => {
            if *b {
                "X".into()
            } else {
                String::new()
            }
        }
        other => other.to_string(),
    }
}

#[allow(dead_code)]
fn _unused(_: Value) {}
