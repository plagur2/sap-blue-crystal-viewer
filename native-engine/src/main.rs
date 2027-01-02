mod abap_vm;
mod sqlite_db;

use abap_vm::execute_abap_source;
use serde_json::{json, Map, Value};
use sqlite_db::SqliteHanaDb;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use tiny_http::{Header, Method, Response, Server};
use walkdir::WalkDir;

fn main() {
    let args: Vec<String> = env::args().collect();
    let mut port = 8000u16;
    let mut repo_dir = PathBuf::from(".");
    let mut db_path = env::var("HOME")
        .map(|h| {
            let dir = PathBuf::from(h).join(".sap-logon-800");
            let _ = fs::create_dir_all(&dir);
            dir.join("sap_local.db").to_string_lossy().into_owned()
        })
        .unwrap_or_else(|_| String::from("sap_local.db"));

    let mut idx = 1;
    while idx < args.len() {
        match args[idx].as_str() {
            "--port" if idx + 1 < args.len() => {
                port = args[idx + 1].parse().unwrap_or(8000);
                idx += 2;
            }
            "--repo" if idx + 1 < args.len() => {
                repo_dir = PathBuf::from(&args[idx + 1]);
                idx += 2;
            }
            "--db" if idx + 1 < args.len() => {
                db_path = args[idx + 1].clone();
                idx += 2;
            }
            _ => idx += 1,
        }
    }

    let mut db = SqliteHanaDb::open(&db_path).expect("Failed to open SQLite DB");
    // Auto-load sandbox/hana-seed.json if present in repo_dir
    let seed_path = repo_dir.join("sandbox").join("hana-seed.json");
    if seed_path.exists() {
        if let Ok(raw) = fs::read_to_string(&seed_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                let _ = db.load_seed(&val);
            }
        }
    }

    let addr = format!("127.0.0.1:{port}");
    let server = Server::http(&addr).expect("Failed to bind local SAP engine port");
    println!(
        "SAP Logon 800 Native Rust + SQLite {} Engine listening on http://{}",
        db.sqlite_version(),
        addr
    );

    for mut req in server.incoming_requests() {
        if *req.method() == Method::Options {
            let _ = req.respond(cors_json(200, &json!({ "ok": true })));
            continue;
        }
        let url = req.url().to_string();
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);

        let resp = match (req.method(), url.as_str()) {
            (&Method::Get, "/api/health") => cors_json(
                200,
                &json!({
                    "ok": true,
                    "engine": "rust-native-sqlite",
                    "sqliteVersion": db.sqlite_version(),
                    "sysid": "DEV",
                    "mandt": "100",
                    "repoDir": repo_dir.to_string_lossy()
                }),
            ),
            (&Method::Get, "/api/repo/files") => {
                let files = collect_abap_files(&repo_dir);
                cors_json(200, &json!({ "ok": true, "files": files }))
            }
            (&Method::Post, "/api/repo/save") => match serde_json::from_str::<Value>(&body) {
                Ok(v) => {
                    let rel = v.get("path").and_then(|p| p.as_str()).unwrap_or("");
                    let content = v.get("content").and_then(|c| c.as_str()).unwrap_or("");
                    if rel.is_empty() || rel.contains("..") {
                        cors_json(
                            400,
                            &json!({ "ok": false, "error": "Invalid relative path" }),
                        )
                    } else {
                        let full = repo_dir.join(rel);
                        if let Some(p) = full.parent() {
                            let _ = fs::create_dir_all(p);
                        }
                        match fs::write(&full, content) {
                            Ok(_) => cors_json(200, &json!({ "ok": true, "path": rel })),
                            Err(e) => {
                                cors_json(500, &json!({ "ok": false, "error": e.to_string() }))
                            }
                        }
                    }
                }
                Err(e) => cors_json(400, &json!({ "ok": false, "error": e.to_string() })),
            },
            (&Method::Post, "/api/seed") => match serde_json::from_str::<Value>(&body) {
                Ok(v) => match db.load_seed(&v) {
                    Ok(n) => cors_json(200, &json!({ "ok": true, "tablesLoaded": n })),
                    Err(e) => cors_json(500, &json!({ "ok": false, "error": e })),
                },
                Err(e) => cors_json(400, &json!({ "ok": false, "error": e.to_string() })),
            },
            (&Method::Post, "/api/sql") => match serde_json::from_str::<Value>(&body) {
                Ok(v) => {
                    let sql = v.get("sql").and_then(|s| s.as_str()).unwrap_or("");
                    match db.execute_sql(sql) {
                        Ok(res) => cors_json(200, &res),
                        Err(e) => cors_json(400, &json!({ "ok": false, "error": e })),
                    }
                }
                Err(e) => cors_json(400, &json!({ "ok": false, "error": e.to_string() })),
            },
            (&Method::Post, "/api/abap/execute") => match serde_json::from_str::<Value>(&body) {
                Ok(v) => {
                    let code = v.get("code").and_then(|s| s.as_str()).unwrap_or("");
                    let inputs = v
                        .get("inputs")
                        .and_then(|m| m.as_object())
                        .cloned()
                        .unwrap_or_else(Map::new);
                    let res = execute_abap_source(code, &inputs, &db);
                    cors_json(200, &res)
                }
                Err(e) => cors_json(400, &json!({ "ok": false, "error": e.to_string() })),
            },
            _ => cors_json(404, &json!({ "ok": false, "error": "Unknown endpoint" })),
        };
        let _ = req.respond(resp);
    }
}

fn collect_abap_files(root: &Path) -> Map<String, Value> {
    let mut out = Map::new();
    for entry in WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let rel = match path.strip_prefix(root) {
            Ok(r) => r.to_string_lossy().replace('\\', "/"),
            Err(_) => continue,
        };
        if rel.starts_with(".git/")
            || rel.starts_with("target/")
            || rel.starts_with("node_modules/")
        {
            continue;
        }
        if rel.ends_with(".abap")
            || rel.ends_with(".xml")
            || rel.ends_with(".asdbtab")
            || rel.ends_with(".asstruc")
            || rel.ends_with(".asddls")
            || rel.ends_with(".asbdef")
            || rel.ends_with("hana-seed.json")
        {
            if let Ok(text) = fs::read_to_string(path) {
                out.insert(rel, Value::String(text));
            }
        }
    }
    out
}

fn cors_json(status: u16, val: &Value) -> Response<std::io::Cursor<Vec<u8>>> {
    let bytes = serde_json::to_vec(val).unwrap_or_default();
    Response::from_data(bytes)
        .with_status_code(status)
        .with_header(Header::from_bytes("Content-Type", "application/json").unwrap())
        .with_header(Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap())
        .with_header(
            Header::from_bytes("Access-Control-Allow-Methods", "GET, POST, OPTIONS").unwrap(),
        )
        .with_header(Header::from_bytes("Access-Control-Allow-Headers", "Content-Type").unwrap())
}
