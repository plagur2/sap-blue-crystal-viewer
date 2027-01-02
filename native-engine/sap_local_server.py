#!/usr/bin/env python3
"""
Zero-install Native SQLite 3 Local SAP Engine launcher (identical /api/* protocol to the Rust binary).
Uses the system compiled C SQLite 3 library + Python stdlib so you can run locally on macOS/Linux/Windows
even before installing Rust/Cargo.

Usage:
  python3 native-engine/sap_local_server.py --repo /path/to/abap-repo --port 8000
"""

import argparse, json, mimetypes, os, pathlib, re, sqlite3, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

SUPPORTED_EXT = (
    ".abap",
    ".xml",
    ".asdbtab",
    ".asstruc",
    ".asddls",
    ".asbdef",
    "hana-seed.json",
)


def sanitize_ident(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9_]", "", str(s or "")).upper()


class SqliteHanaEngine:
    def __init__(self, db_path: str):
        self.conn = sqlite3.connect(db_path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row

    def sqlite_version(self) -> str:
        return sqlite3.sqlite_version

    def load_seed(self, seed: dict) -> int:
        tables = (seed or {}).get("tables") or {}
        loaded = 0
        cur = self.conn.cursor()
        for raw_name, tdef in tables.items():
            tname = sanitize_ident(raw_name)
            rows = tdef.get("rows") or []
            cols = [sanitize_ident(c) for c in (tdef.get("columns") or [])]
            if not cols and rows and isinstance(rows[0], dict):
                cols = [sanitize_ident(k) for k in rows[0].keys()]
            if not cols:
                continue
            cur.execute(f'DROP TABLE IF EXISTS "{tname}"')
            col_defs = ", ".join(f'"{c}" TEXT' for c in cols)
            cur.execute(f'CREATE TABLE "{tname}" ({col_defs})')
            ph = ", ".join("?" for _ in cols)
            col_list = ", ".join(f'"{c}"' for c in cols)
            for r in rows:
                if not isinstance(r, dict):
                    continue
                upper_r = {k.upper(): v for k, v in r.items()}
                vals = [
                    str(upper_r.get(c, "") if upper_r.get(c, "") is not None else "")
                    for c in cols
                ]
                cur.execute(f'INSERT INTO "{tname}" ({col_list}) VALUES ({ph})', vals)
            loaded += 1
        self.conn.commit()
        return loaded

    def execute_sql(self, raw_sql: str) -> dict:
        sql = str(raw_sql or "").strip().rstrip(";").strip()
        if not sql:
            return {"columns": [], "rows": [], "message": "Empty SQL statement."}
        up = sql.upper()
        if up == "SHOW TABLES":
            return self.execute_sql(
                "SELECT name AS TABLE_NAME FROM sqlite_master WHERE type='table' ORDER BY name"
            )
        cur = self.conn.cursor()
        if up.startswith(("SELECT", "PRAGMA", "WITH")):
            cur.execute(sql)
            cols = [d[0].upper() for d in (cur.description or [])]
            rows = [
                {cols[i]: row[i] for i in range(len(cols))} for row in cur.fetchall()
            ]
            return {
                "columns": cols,
                "rows": rows,
                "message": f"{len(rows)} row(s) returned from native SQLite {sqlite3.sqlite_version}.",
            }
        cur.execute(sql)
        self.conn.commit()
        return {
            "columns": ["AFFECTED_ROWS"],
            "rows": [{"AFFECTED_ROWS": cur.rowcount}],
            "message": f"{cur.rowcount} row(s) affected in native SQLite {sqlite3.sqlite_version}.",
        }

    def execute_abap(self, source: str, inputs: dict) -> dict:
        t0 = time.perf_counter()
        locals_map = {str(k).upper(): v for k, v in (inputs or {}).items()}
        write_out, sql_trace = [], []
        sy_subrc, sy_dbcnt, steps = 0, 0, 0

        def eval_expr(expr: str):
            s = expr.strip()
            if len(s) >= 2 and s[0] == "'" and s[-1] == "'":
                return s[1:-1].replace("''", "'")
            if len(s) >= 2 and s[0] == "|" and s[-1] == "|":
                return re.sub(
                    r"\{([^}]+)\}", lambda m: str(eval_expr(m.group(1))), s[1:-1]
                )
            if re.match(r"^-?\d+$", s):
                return int(s)
            up = s.upper()
            if up == "SY-SUBRC":
                return sy_subrc
            if up == "SY-DBCNT":
                return sy_dbcnt
            m_lines = re.match(r"^LINES\(\s*([^)]+)\s*\)$", up)
            if m_lines:
                v = locals_map.get(m_lines.group(1).strip(), [])
                return len(v) if isinstance(v, list) else 0
            return locals_map.get(up, "")

        stmts, buf = [], []
        for raw in str(source or "").splitlines():
            t = raw.strip()
            if not t or t.startswith("*") or t.startswith('"'):
                continue
            buf.append(t)
            if t.endswith("."):
                stmts.append(" ".join(buf).rstrip(".").strip())
                buf = []
        for s in stmts:
            steps += 1
            up = s.upper()
            if up.startswith(
                (
                    "REPORT ",
                    "PROGRAM ",
                    "CLASS ",
                    "ENDCLASS",
                    "METHOD ",
                    "ENDMETHOD",
                    "PUBLIC SECTION",
                    "PRIVATE SECTION",
                    "PARAMETERS",
                    "START-OF-SELECTION",
                    "FORMAT ",
                )
            ):
                continue
            if up == "ULINE":
                write_out.append("─" * 72)
                continue
            if up.startswith("SKIP"):
                n = int(up[4:].strip() or "1")
                write_out.extend([""] * min(20, max(1, n)))
                continue
            if up.startswith("WRITE"):
                body = s[5:].lstrip(" :")
                line_buf = []
                for part in re.split(r",(?=(?:[^']*'[^']*')*[^']*$)", body):
                    if part.strip().startswith("/") and line_buf:
                        write_out.append(" ".join(line_buf))
                        line_buf = []
                    cleaned = re.sub(
                        r"^/(?:\d+)?(?:\(\d+\))?\s*", "", part.strip()
                    ).strip()
                    if cleaned:
                        line_buf.append(str(eval_expr(cleaned)))
                if line_buf:
                    write_out.append(" ".join(line_buf))
                continue
            if up.startswith("SELECT ") and " INTO " in up:
                is_single = up.startswith("SELECT SINGLE ")
                idx = up.index(" INTO ")
                sql_part = re.sub(
                    r"\bSINGLE\b", "", s[:idx], count=1, flags=re.I
                ).strip()
                tgt = (
                    re.sub(
                        r"^(?:TABLE\s+)?@?(?:DATA|FINAL)\(\s*|\)$",
                        "",
                        s[idx + 6 :].strip(),
                        flags=re.I,
                    )
                    .split()[0]
                    .upper()
                )
                res = self.execute_sql(sql_part)
                rows = res["rows"]
                sy_dbcnt, sy_subrc = len(rows), (0 if rows else 4)
                sql_trace.append(
                    {
                        "op": "SELECT SINGLE" if is_single else "SELECT",
                        "rows": sy_dbcnt,
                        "subrc": sy_subrc,
                        "sql": sql_part,
                    }
                )
                locals_map[tgt] = (rows[0] if rows else {}) if is_single else rows
                continue
            if "=" in s and not up.startswith(("IF ", "ELSEIF ", "WHILE ")):
                lhs_raw, rhs = s.split("=", 1)
                lhs = (
                    re.sub(r"^(?:DATA|FINAL)\(\s*|\)$", "", lhs_raw.strip(), flags=re.I)
                    .split()[-1]
                    .upper()
                )
                locals_map[lhs] = eval_expr(rhs)
                continue
            if up == "RETURN":
                break

        ret = next(
            (v for k, v in locals_map.items() if k.startswith(("RV_", "RT_", "RS_"))),
            None,
        )
        return {
            "ok": True,
            "engine": "native-sqlite-local",
            "durationMs": round((time.perf_counter() - t0) * 1000, 2),
            "steps": steps,
            "returning": ret,
            "locals": locals_map,
            "writeOutput": write_out,
            "sqlTrace": sql_trace,
            "sy": {
                "SUBRC": sy_subrc,
                "DBCNT": sy_dbcnt,
                "SYSID": "DEV",
                "MANDT": "100",
            },
        }


def collect_repo_files(root: pathlib.Path) -> dict:
    out = {}
    for p in root.rglob("*"):
        if not p.is_file():
            continue
        rel = p.relative_to(root).as_posix()
        if rel.startswith((".git/", "target/", "node_modules/")):
            continue
        if rel.endswith(SUPPORTED_EXT):
            try:
                out[rel] = p.read_text("utf-8")
            except Exception:
                pass
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--repo", default=".")
    ap.add_argument("--ui", default="")
    ap.add_argument("--db", default="")
    args = ap.parse_args()

    repo_dir = pathlib.Path(args.repo).resolve()
    ui_dir = (
        pathlib.Path(args.ui).resolve()
        if args.ui
        else pathlib.Path(__file__).resolve().parent.parent
    )
    if args.db == ":memory:":
        db_path = ":memory:"
    else:
        db_file = (
            pathlib.Path(args.db).expanduser()
            if args.db
            else (pathlib.Path.home() / ".sap-logon-800" / "sap_local.db")
        )
        db_file.parent.mkdir(parents=True, exist_ok=True)
        db_path = str(db_file)
    engine = SqliteHanaEngine(db_path)
    seed_file = repo_dir / "sandbox" / "hana-seed.json"
    if seed_file.exists():
        try:
            engine.load_seed(json.loads(seed_file.read_text("utf-8")))
        except Exception:
            pass

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code, payload):
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()
            self.wfile.write(raw)

        def do_OPTIONS(self):
            self._send(200, {"ok": True})

        def log_message(self, *a):
            pass

        def do_GET(self):
            req_path = urlparse(self.path).path
            if req_path == "/api/health":
                self._send(
                    200,
                    {
                        "ok": True,
                        "engine": "native-sqlite-local",
                        "sqliteVersion": engine.sqlite_version(),
                        "sysid": "DEV",
                        "mandt": "100",
                        "repoDir": str(repo_dir),
                    },
                )
            elif req_path == "/api/repo/files":
                self._send(200, {"ok": True, "files": collect_repo_files(repo_dir)})
            elif not req_path.startswith("/api/"):
                rel = "index.html" if req_path in ("", "/") else req_path.lstrip("/")
                target = (ui_dir / rel).resolve()
                if str(target).startswith(str(ui_dir)) and target.is_file():
                    ext_map = {
                        ".html": "text/html; charset=utf-8",
                        ".js": "text/javascript; charset=utf-8",
                        ".mjs": "text/javascript; charset=utf-8",
                        ".css": "text/css; charset=utf-8",
                        ".json": "application/json; charset=utf-8",
                        ".svg": "image/svg+xml",
                    }
                    ctype = (
                        ext_map.get(target.suffix.lower())
                        or mimetypes.guess_type(str(target))[0]
                        or "application/octet-stream"
                    )
                    data = target.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(data)
                    return
                self._send(404, {"ok": False, "error": f"File not found: {rel}"})
            else:
                self._send(404, {"ok": False, "error": "Unknown endpoint"})

        def do_POST(self):
            n = int(self.headers.get("Content-Length") or 0)
            data = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            try:
                if self.path == "/api/sql":
                    self._send(200, engine.execute_sql(data.get("sql", "")))
                elif self.path == "/api/seed":
                    self._send(
                        200, {"ok": True, "tablesLoaded": engine.load_seed(data)}
                    )
                elif self.path == "/api/abap/execute":
                    self._send(
                        200,
                        engine.execute_abap(
                            data.get("code", ""), data.get("inputs") or {}
                        ),
                    )
                elif self.path == "/api/repo/save":
                    rel = data.get("path", "")
                    if not rel or ".." in rel:
                        return self._send(400, {"ok": False, "error": "Invalid path"})
                    full = repo_dir / rel
                    full.parent.mkdir(parents=True, exist_ok=True)
                    full.write_text(data.get("content", ""), "utf-8")
                    self._send(200, {"ok": True, "path": rel})
                else:
                    self._send(404, {"ok": False, "error": "Unknown endpoint"})
            except Exception as exc:
                self._send(400, {"ok": False, "error": str(exc)})

    class ReusableThreadingHTTPServer(ThreadingHTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    try:
        httpd = ReusableThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    except OSError:
        # Port busy -> automatically bind an available ephemeral port
        httpd = ReusableThreadingHTTPServer(("127.0.0.1", 0), Handler)

    actual_port = httpd.server_address[1]
    print(f"READY http://127.0.0.1:{actual_port}", flush=True)
    print(
        f"SAP Logon 800 Native SQLite {engine.sqlite_version()} Engine listening on http://127.0.0.1:{actual_port} (repo={repo_dir})",
        flush=True,
    )
    httpd.serve_forever()


if __name__ == "__main__":
    main()
