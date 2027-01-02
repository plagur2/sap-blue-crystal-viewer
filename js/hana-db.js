/**
 * Generic Local HANA-Like In-Memory Column-Store SQL Engine & Mock HTTP State Manager.
 * Auto-discovers SE11 DDIC table schemas from any connected ABAP repository and seeds
 * data from the repository's `sandbox/hana-seed.json` (if present).
 */

function deepClone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function nowMs() {
  return typeof performance !== "undefined" && performance.now
    ? performance.now()
    : Date.now();
}

function shaLike(seedStr) {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57,
    h3 = 0x12345678,
    h4 = 0x9abcdef0,
    h5 = 0x55aa55aa;
  for (let i = 0; i < seedStr.length; i++) {
    const ch = seedStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761) >>> 0;
    h2 = Math.imul(h2 ^ ch, 1597334677) >>> 0;
    h3 = Math.imul(h3 ^ (ch + i), 2246822519) >>> 0;
    h4 = Math.imul(h4 ^ (ch * 3), 3266489917) >>> 0;
    h5 = Math.imul(h5 ^ (ch + 17), 668265263) >>> 0;
  }
  return [h1, h2, h3, h4, h5]
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

export function normalizeRowKeys(row) {
  const out = {};
  for (const [k, v] of Object.entries(row || {})) {
    out[k.toUpperCase()] = v;
  }
  return out;
}

export function matchRange(val, rangeTable) {
  if (!Array.isArray(rangeTable) || rangeTable.length === 0) return true;
  const sVal = String(val ?? "");
  const includes = rangeTable.filter(
    (r) => String(r.SIGN || "I").toUpperCase() === "I",
  );
  const excludes = rangeTable.filter(
    (r) => String(r.SIGN || "I").toUpperCase() === "E",
  );

  const testEntry = (r) => {
    const opt = String(r.OPTION || "EQ").toUpperCase();
    const low = String(r.LOW ?? "");
    const high = String(r.HIGH ?? "");
    switch (opt) {
      case "EQ":
        return sVal === low;
      case "NE":
        return sVal !== low;
      case "GT":
        return sVal > low;
      case "GE":
        return sVal >= low;
      case "LT":
        return sVal < low;
      case "LE":
        return sVal <= low;
      case "BT":
        return sVal >= low && sVal <= high;
      case "NB":
        return !(sVal >= low && sVal <= high);
      case "CP": {
        const rx = new RegExp(
          "^" +
            low
              .replace(/[.+^${}()|[\]\\]/g, "\\$&")
              .replace(/\*/g, ".*")
              .replace(/\+/g, ".") +
            "$",
          "i",
        );
        return rx.test(sVal);
      }
      case "NP": {
        const rx = new RegExp(
          "^" +
            low
              .replace(/[.+^${}()|[\]\\]/g, "\\$&")
              .replace(/\*/g, ".*")
              .replace(/\+/g, ".") +
            "$",
          "i",
        );
        return !rx.test(sVal);
      }
      default:
        return sVal === low;
    }
  };

  const incOk = includes.length === 0 || includes.some(testEntry);
  const excHit = excludes.some(testEntry);
  return incOk && !excHit;
}

export class HanaDB {
  constructor({ model = null, seed = null, storageKey = "" } = {}) {
    this.model = model;
    this.seed = seed ? deepClone(seed) : null;
    this.storageKey = storageKey;
    this.tables = {}; // TABNAME -> { name, keys, columns, description, rows }
    this.mockHttp = null;
    this.mockFunctionModules = {};
    this.system = {
      sysid: "DEV",
      mandt: "100",
      uname: "DEVELOPER",
      langu: "E",
    };
    this.scenarios = [];
    this.sqlTrace = [];
    this.mutations = [];
    this.httpTrace = [];

    this._initFromSeedAndModel();
    this._loadPersistedState();
  }

  _initFromSeedAndModel() {
    this.tables = {};
    this.system = {
      sysid: "DEV",
      mandt: "100",
      uname: "DEVELOPER",
      langu: "E",
      ...(this.seed?.system || {}),
    };
    this.scenarios = deepClone(this.seed?.scenarios || []);
    this.mockHttp = this.seed?.mockHttp
      ? deepClone(this.seed.mockHttp)
      : { type: "generic", repositories: [], pullRequests: [], routes: [] };
    this.mockFunctionModules = {};
    for (const [k, v] of Object.entries(this.seed?.mockFunctionModules || {})) {
      this.mockFunctionModules[k.toUpperCase()] = deepClone(v);
    }

    // 1. Register SE11 transparent tables from MODEL.ddic
    if (this.model?.ddic) {
      for (const d of Object.values(this.model.ddic)) {
        if (d.kind === "TABL") {
          const name = d.name.toUpperCase();
          this.tables[name] = {
            name,
            description: d.description || `SE11 Table ${name}`,
            keys: (d.fields || [])
              .filter((f) => f.key)
              .map((f) => f.name.toUpperCase()),
            columns: (d.fields || []).map((f) => f.name.toUpperCase()),
            rows: [],
          };
        }
      }
    }

    // 2. Register & populate tables from repo seed (`sandbox/hana-seed.json`)
    if (this.seed?.tables) {
      for (const [rawName, def] of Object.entries(this.seed.tables)) {
        const name = rawName.toUpperCase();
        const rows = (def.rows || []).map(normalizeRowKeys);
        const colSet = new Set(this.tables[name]?.columns || []);
        (def.keys || []).forEach((k) => colSet.add(k.toUpperCase()));
        rows.forEach((r) => Object.keys(r).forEach((k) => colSet.add(k)));

        this.tables[name] = {
          name,
          description:
            def.description ||
            this.tables[name]?.description ||
            `HANA Table ${name}`,
          keys: (def.keys || this.tables[name]?.keys || []).map((k) =>
            k.toUpperCase(),
          ),
          columns: [...colSet],
          rows,
        };
      }
    }
  }

  _loadPersistedState() {
    if (!this.storageKey || typeof localStorage === "undefined") return;
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved.tables) {
        for (const [name, t] of Object.entries(saved.tables)) {
          if (this.tables[name]) {
            this.tables[name].rows = (t.rows || []).map(normalizeRowKeys);
          } else {
            this.tables[name] = t;
          }
        }
      }
      if (saved.mockHttp) this.mockHttp = saved.mockHttp;
    } catch {
      // Ignore corrupt localStorage entries
    }
  }

  persist() {
    if (!this.storageKey || typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify({
          tables: this.tables,
          mockHttp: this.mockHttp,
        }),
      );
    } catch {
      // Ignore quota errors
    }
  }

  resetToSeed() {
    if (this.storageKey && typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem(this.storageKey);
      } catch {}
    }
    this.sqlTrace = [];
    this.mutations = [];
    this.httpTrace = [];
    this._initFromSeedAndModel();
  }

  clearRunTraces() {
    this.sqlTrace = [];
    this.mutations = [];
    this.httpTrace = [];
  }

  listTables() {
    return Object.values(this.tables).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }

  getTable(name) {
    const up = String(name || "").toUpperCase();
    if (!this.tables[up]) {
      this.tables[up] = {
        name: up,
        description: `Dynamic Table ${up}`,
        keys: [],
        columns: [],
        rows: [],
      };
    }
    return this.tables[up];
  }

  /* =====================================================================
     ABAP OPEN SQL EXECUTION ENGINE
     ===================================================================== */
  select({
    table,
    fields = ["*"],
    single = false,
    predicate = null,
    orderBy = [],
    sqlText = "",
  }) {
    const t0 = nowMs();
    const tab = this.getTable(table);
    let matched = tab.rows
      .filter((r) => (predicate ? predicate(r) : true))
      .map(deepClone);

    if (orderBy && orderBy.length) {
      matched.sort((a, b) => {
        for (const ob of orderBy) {
          const col = ob.field.toUpperCase();
          const av = a[col] ?? "";
          const bv = b[col] ?? "";
          const cmp =
            typeof av === "number" && typeof bv === "number"
              ? av - bv
              : String(av).localeCompare(String(bv));
          if (cmp !== 0) return ob.desc ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (single) matched = matched.slice(0, 1);

    const projected =
      fields.length === 1 && fields[0] === "*"
        ? matched
        : matched.map((r) => {
            const obj = {};
            for (const f of fields) {
              const up = f.toUpperCase();
              obj[up] = r[up] !== undefined ? r[up] : "";
            }
            return obj;
          });

    const subrc = projected.length > 0 ? 0 : 4;
    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({
      op: single ? "SELECT SINGLE" : "SELECT",
      table: tab.name,
      rows: projected.length,
      subrc,
      durationMs,
      sql:
        sqlText ||
        `${single ? "SELECT SINGLE" : "SELECT"} ${fields.join(", ")} FROM ${tab.name}`,
    });

    return { rows: projected, subrc, dbcnt: projected.length };
  }

  selectAggregate({ table, fn, field, predicate = null, sqlText = "" }) {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const matched = tab.rows.filter((r) => (predicate ? predicate(r) : true));
    const upField = String(field || "*").toUpperCase();
    const upFn = String(fn || "COUNT").toUpperCase();

    let value = 0;
    let subrc = matched.length > 0 ? 0 : 4;

    if (upFn === "COUNT") {
      value = matched.length;
      subrc = 0;
    } else if (matched.length > 0) {
      const vals = matched
        .map((r) => r[upField])
        .filter((v) => v !== undefined && v !== null);
      if (upFn === "MAX") {
        value = vals.reduce(
          (acc, v) => (Number(v) > Number(acc) ? Number(v) : Number(acc)),
          Number(vals[0] || 0),
        );
      } else if (upFn === "MIN") {
        value = vals.reduce(
          (acc, v) => (Number(v) < Number(acc) ? Number(v) : Number(acc)),
          Number(vals[0] || 0),
        );
      } else if (upFn === "SUM") {
        value = vals.reduce((acc, v) => acc + Number(v || 0), 0);
      }
    }

    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({
      op: `SELECT ${upFn}`,
      table: tab.name,
      rows: matched.length,
      subrc,
      durationMs,
      sql:
        sqlText || `SELECT ${upFn}( ${upField} ) FROM ${tab.name} -> ${value}`,
    });

    return { value, subrc, dbcnt: matched.length };
  }

  modify(table, rawRow, sqlText = "") {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const row = normalizeRowKeys(deepClone(rawRow));
    for (const k of Object.keys(row)) {
      if (!tab.columns.includes(k)) tab.columns.push(k);
    }

    let action = "INSERT";
    let idx = -1;
    if (tab.keys.length > 0) {
      idx = tab.rows.findIndex((existing) =>
        tab.keys.every(
          (k) => String(existing[k] ?? "") === String(row[k] ?? ""),
        ),
      );
    }
    if (idx >= 0) {
      tab.rows[idx] = { ...tab.rows[idx], ...row };
      action = "UPDATE";
    } else {
      tab.rows.push(row);
    }

    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({
      op: `MODIFY (${action})`,
      table: tab.name,
      rows: 1,
      subrc: 0,
      durationMs,
      sql:
        sqlText ||
        `MODIFY ${tab.name} (${tab.keys.map((k) => `${k}=${row[k]}`).join(", ")})`,
    });
    this.mutations.push({ action, table: tab.name, row: deepClone(row) });
    this.persist();
    return { subrc: 0, dbcnt: 1, action };
  }

  insert(table, rawRow, sqlText = "") {
    const tab = this.getTable(table);
    const row = normalizeRowKeys(deepClone(rawRow));
    if (tab.keys.length > 0) {
      const exists = tab.rows.some((existing) =>
        tab.keys.every(
          (k) => String(existing[k] ?? "") === String(row[k] ?? ""),
        ),
      );
      if (exists) {
        this.sqlTrace.push({
          op: "INSERT",
          table: tab.name,
          rows: 0,
          subrc: 4,
          durationMs: 0.1,
          sql: sqlText || `INSERT ${tab.name} (duplicate key)`,
        });
        return { subrc: 4, dbcnt: 0 };
      }
    }
    return this.modify(table, row, sqlText || `INSERT ${tab.name}`);
  }

  deleteRows(table, predicate, sqlText = "") {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const before = tab.rows.length;
    const removed = [];
    tab.rows = tab.rows.filter((r) => {
      if (predicate(r)) {
        removed.push(r);
        return false;
      }
      return true;
    });
    const deleted = before - tab.rows.length;
    const subrc = deleted > 0 ? 0 : 4;
    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({
      op: "DELETE",
      table: tab.name,
      rows: deleted,
      subrc,
      durationMs,
      sql: sqlText || `DELETE FROM ${tab.name}`,
    });
    removed.forEach((r) =>
      this.mutations.push({
        action: "DELETE",
        table: tab.name,
        row: deepClone(r),
      }),
    );
    if (deleted > 0) this.persist();
    return { subrc, dbcnt: deleted };
  }

  /* =====================================================================
     AD-HOC HANA SQL CONSOLE (USED IN SE16N SQL CONSOLE)
     ===================================================================== */
  executeSql(rawSql) {
    const sql = String(rawSql || "")
      .trim()
      .replace(/;+\s*$/, "");
    if (!sql) return { columns: [], rows: [], message: "Empty SQL statement." };

    if (/^SHOW\s+TABLES$/i.test(sql)) {
      const rows = this.listTables().map((t) => ({
        TABLE_NAME: t.name,
        ROW_COUNT: t.rows.length,
        PRIMARY_KEYS: t.keys.join(", "),
        DESCRIPTION: t.description,
      }));
      return {
        columns: ["TABLE_NAME", "ROW_COUNT", "PRIMARY_KEYS", "DESCRIPTION"],
        rows,
        message: `${rows.length} table(s) in local HANA DB.`,
      };
    }

    // SELECT <cols> FROM <table> [AS alias] [INNER|LEFT OUTER JOIN ...] [WHERE ...] [GROUP BY ...] [HAVING ...] [ORDER BY ...] [LIMIT n]
    if (/^SELECT\b/i.test(sql)) {
      if (this._externalSqlDriver) {
        return this._externalSqlDriver.executeSql(sql, this.tables);
      }
      return this._executeSelectSql(sql);
    }

    // UPDATE <table> SET col = val [, ...] [WHERE ...]
    const mUpd = sql.match(
      /^UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i,
    );
    if (mUpd) {
      const table = mUpd[1].toUpperCase();
      const setStr = mUpd[2].trim();
      const whereStr = mUpd[3]?.trim() || "";
      const predicate = whereStr
        ? this._compileSimpleWhere(whereStr)
        : () => true;
      const assignments = setStr.split(",").map((pair) => {
        const [k, ...vParts] = pair.split("=");
        return [
          k.trim().toUpperCase(),
          this._parseSqlLiteral(vParts.join("=").trim()),
        ];
      });
      const tab = this.getTable(table);
      let count = 0;
      for (const row of tab.rows) {
        if (predicate(row)) {
          for (const [k, v] of assignments) row[k] = v;
          count++;
        }
      }
      if (count > 0) this.persist();
      return {
        columns: ["UPDATED_ROWS"],
        rows: [{ UPDATED_ROWS: count }],
        message: `Updated ${count} row(s) in ${table}.`,
      };
    }

    // DELETE FROM <table> [WHERE ...]
    const mDel = sql.match(
      /^DELETE\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+([\s\S]+))?$/i,
    );
    if (mDel) {
      const table = mDel[1].toUpperCase();
      const predicate = mDel[2]
        ? this._compileSimpleWhere(mDel[2].trim())
        : () => true;
      const res = this.deleteRows(table, predicate, sql);
      return {
        columns: ["DELETED_ROWS"],
        rows: [{ DELETED_ROWS: res.dbcnt }],
        message: `Deleted ${res.dbcnt} row(s) from ${table}.`,
      };
    }

    throw new Error(
      `Unsupported SQL syntax: "${sql}". Supported: SELECT, UPDATE, DELETE, SHOW TABLES.`,
    );
  }

  setSqlDriver(driver) {
    this._externalSqlDriver = driver || null;
  }

  _evalSqlExpr(expr, row, groupRows = null) {
    const e = String(expr || "").trim();
    // Aggregate functions: COUNT(*), SUM(col), MAX(col), MIN(col), AVG(col)
    const aggM = e.match(
      /^(COUNT|SUM|MAX|MIN|AVG)\s*\(\s*([a-zA-Z0-9_.*]+)\s*\)$/i,
    );
    if (aggM && groupRows) {
      const fn = aggM[1].toUpperCase();
      const col = aggM[2].toUpperCase();
      if (fn === "COUNT")
        return col === "*"
          ? groupRows.length
          : groupRows.filter((r) => r[col] !== undefined && r[col] !== "")
              .length;
      const nums = groupRows.map((r) =>
        Number(this._getJoinedField(r, col) || 0),
      );
      if (!nums.length) return 0;
      if (fn === "SUM") return nums.reduce((a, b) => a + b, 0);
      if (fn === "MAX") return Math.max(...nums);
      if (fn === "MIN") return Math.min(...nums);
      if (fn === "AVG")
        return +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2);
    }
    // COALESCE(a, b, ...)
    const coalM = e.match(/^COALESCE\s*\(([\s\S]+)\)$/i);
    if (coalM) {
      for (const arg of coalM[1].split(",")) {
        const v = this._evalSqlExpr(arg.trim(), row, groupRows);
        if (v !== null && v !== undefined && v !== "") return v;
      }
      return "";
    }
    // CASE WHEN col = val THEN x [WHEN ...] [ELSE y] END
    const caseM = e.match(/^CASE\s+([\s\S]+?)\s+END$/i);
    if (caseM) {
      const body = caseM[1];
      const elseM = body.match(/\bELSE\s+([\s\S]+)$/i);
      const whenPart = elseM ? body.slice(0, elseM.index) : body;
      const rxW = /\bWHEN\s+([\s\S]+?)\s+THEN\s+([\s\S]+?)(?=\bWHEN\b|$)/gi;
      let wm;
      while ((wm = rxW.exec(whenPart)) !== null) {
        if (this._compileSimpleWhere(wm[1].trim())(row)) {
          return this._evalSqlExpr(wm[2].trim(), row, groupRows);
        }
      }
      return elseM ? this._evalSqlExpr(elseM[1].trim(), row, groupRows) : "";
    }
    if ((e.startsWith("'") && e.endsWith("'")) || /^-?\d+(\.\d+)?$/.test(e)) {
      return this._parseSqlLiteral(e);
    }
    return this._getJoinedField(row, e.toUpperCase());
  }

  _getJoinedField(row, col) {
    if (col in row) return row[col];
    const dot = col.indexOf(".");
    if (dot > 0) {
      const bare = col.slice(dot + 1);
      if (bare in row) return row[bare];
    }
    return "";
  }

  _executeSelectSql(sql) {
    const mHead = sql.match(
      /^SELECT\s+([\s\S]+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_]+))?([\s\S]*)$/i,
    );
    if (!mHead) throw new Error(`Invalid SELECT syntax: "${sql}"`);
    const colExpr = mHead[1].trim();
    const baseTable = mHead[2].toUpperCase();
    const rawAlias =
      mHead[3] &&
      !/^(INNER|LEFT|RIGHT|JOIN|WHERE|GROUP|HAVING|ORDER|LIMIT)$/i.test(
        mHead[3],
      )
        ? mHead[3].toUpperCase()
        : "";
    let rest = rawAlias
      ? mHead[4]
      : (mHead[3] ? " " + mHead[3] : "") + mHead[4];

    const baseTab = this.getTable(baseTable);
    const alias1 = rawAlias || baseTable;
    let workingRows = baseTab.rows.map((r) => {
      const out = { ...r };
      for (const [k, v] of Object.entries(r)) out[`${alias1}.${k}`] = v;
      return out;
    });

    // Parse 0..N INNER / LEFT [OUTER] JOIN clauses
    const joinRx =
      /^\s*(INNER|LEFT(?:\s+OUTER)?)\s+JOIN\s+([a-zA-Z0-9_]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_]+))?\s+ON\s+([a-zA-Z0-9_.]+)\s*=\s*([a-zA-Z0-9_.]+)/i;
    let jm;
    while ((jm = rest.match(joinRx)) !== null) {
      const isLeft = /^LEFT/i.test(jm[1]);
      const jTable = jm[2].toUpperCase();
      const jAlias = (jm[3] || jTable).toUpperCase();
      const leftKey = jm[4].toUpperCase();
      const rightKey = jm[5].toUpperCase();
      const rightRows = this.getTable(jTable).rows;
      const joined = [];
      for (const lrow of workingRows) {
        const lv = String(this._getJoinedField(lrow, leftKey) ?? "");
        let matched = false;
        for (const rrow of rightRows) {
          const rObj = { ...rrow };
          for (const [k, v] of Object.entries(rrow)) rObj[`${jAlias}.${k}`] = v;
          const rv = String(this._getJoinedField(rObj, rightKey) ?? "");
          if (lv === rv) {
            matched = true;
            joined.push({
              ...rObj,
              ...lrow,
              ...Object.fromEntries(
                Object.entries(rrow).map(([k, v]) => [`${jAlias}.${k}`, v]),
              ),
            });
          }
        }
        if (!matched && isLeft) joined.push({ ...lrow });
      }
      workingRows = joined;
      rest = rest.slice(jm[0].length);
    }

    // Extract WHERE / GROUP BY / HAVING / ORDER BY / LIMIT
    const extractClause = (rx) => {
      const m = rest.match(rx);
      if (!m) return "";
      rest = rest.replace(m[0], "");
      return m[1].trim();
    };
    const limitStr = extractClause(/\bLIMIT\s+(\d+)\s*$/i);
    const orderStr = extractClause(/\bORDER\s+BY\s+([\s\S]+?)(?=\bLIMIT\b|$)/i);
    const havingStr = extractClause(
      /\bHAVING\s+([\s\S]+?)(?=\bORDER\s+BY\b|\bLIMIT\b|$)/i,
    );
    const groupStr = extractClause(
      /\bGROUP\s+BY\s+([\s\S]+?)(?=\bHAVING\b|\bORDER\s+BY\b|\bLIMIT\b|$)/i,
    );
    const whereStr = extractClause(
      /\bWHERE\s+([\s\S]+?)(?=\bGROUP\s+BY\b|\bHAVING\b|\bORDER\s+BY\b|\bLIMIT\b|$)/i,
    );

    const planWarnings = [];
    if (!whereStr && baseTab.rows.length > 0 && !groupStr) {
      planWarnings.push(`Full table scan on ${baseTable} (no WHERE clause).`);
    } else if (
      whereStr &&
      baseTab.keys.length &&
      !baseTab.keys.some((k) => new RegExp(`\\b${k}\\b`, "i").test(whereStr))
    ) {
      planWarnings.push(
        `Non-key WHERE scan on ${baseTable} (primary keys: ${baseTab.keys.join(", ")}).`,
      );
    }

    if (whereStr) {
      const pred = this._compileSimpleWhere(whereStr);
      workingRows = workingRows.filter(pred);
    }

    // Parse projection list (respecting parentheses for COALESCE / CASE / aggregates)
    const projSpecs =
      colExpr === "*"
        ? null
        : colExpr.split(/,(?![^(]*\))/).map((raw) => {
            const s = raw.trim();
            const asM = s.match(/^([\s\S]+?)\s+AS\s+([a-zA-Z0-9_]+)$/i);
            const expr = asM ? asM[1].trim() : s;
            const label = (
              asM ? asM[2] : expr.replace(/^[a-zA-Z0-9_]+\./, "")
            ).toUpperCase();
            return { expr, label };
          });

    const hasAgg =
      projSpecs &&
      projSpecs.some((p) => /^(COUNT|SUM|MAX|MIN|AVG)\s*\(/i.test(p.expr));
    let outRows = [];
    if (groupStr || hasAgg) {
      const groupCols = groupStr
        ? groupStr.split(",").map((c) => c.trim().toUpperCase())
        : [];
      const groups = new Map();
      for (const r of workingRows) {
        const gk = groupCols
          .map((c) => String(this._getJoinedField(r, c) ?? ""))
          .join("\u0001");
        if (!groups.has(gk)) groups.set(gk, []);
        groups.get(gk).push(r);
      }
      if (!groups.size && !groupCols.length) groups.set("", []);
      for (const gRows of groups.values()) {
        const rep = gRows[0] || {};
        const proj = {};
        for (const spec of projSpecs || []) {
          proj[spec.label] = this._evalSqlExpr(spec.expr, rep, gRows);
        }
        outRows.push(proj);
      }
      if (havingStr) {
        const hPred = this._compileSimpleWhere(havingStr);
        outRows = outRows.filter(hPred);
      }
    } else if (projSpecs) {
      outRows = workingRows.map((r) => {
        const proj = {};
        for (const spec of projSpecs)
          proj[spec.label] = this._evalSqlExpr(spec.expr, r);
        return proj;
      });
    } else {
      outRows = workingRows.map((r) => {
        const clean = {};
        for (const [k, v] of Object.entries(r))
          if (!k.includes(".")) clean[k] = v;
        return clean;
      });
    }

    if (orderStr) {
      const orderBy = orderStr.split(",").map((p) => {
        const toks = p.trim().split(/\s+/);
        return {
          field: toks[0].toUpperCase().replace(/^[A-Z0-9_]+\./, ""),
          desc: /^DESC/i.test(toks[1] || ""),
        };
      });
      outRows.sort((a, b) => {
        for (const o of orderBy) {
          const av = a[o.field] ?? "",
            bv = b[o.field] ?? "";
          const cmp =
            typeof av === "number" && typeof bv === "number"
              ? av - bv
              : String(av).localeCompare(String(bv));
          if (cmp !== 0) return o.desc ? -cmp : cmp;
        }
        return 0;
      });
    }

    const limit = limitStr ? Number(limitStr) : 0;
    if (limit > 0) outRows = outRows.slice(0, limit);
    const cols = projSpecs
      ? projSpecs.map((p) => p.label)
      : baseTab.columns.length
        ? baseTab.columns
        : Object.keys(outRows[0] || {});

    const warnTxt = planWarnings.length ? ` ⚠ ${planWarnings.join(" ")}` : "";
    return {
      columns: cols,
      rows: outRows,
      planWarnings,
      message: `${outRows.length} row(s) selected from ${baseTable}.${warnTxt}`,
    };
  }

  /**
   * Live SE11 CDS View (DDLS) Data Preview: parses `select from <base> { fields }` and executes against HanaDB.
   */
  previewCdsView(ddlsSource) {
    const clean = String(ddlsSource || "")
      .replace(/\/\/.*$/gm, "")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*@.*$/gm, "");
    const m = clean.match(
      /\bselect\s+from\s+([a-zA-Z0-9_]+)(?:\s+as\s+([a-zA-Z0-9_]+))?([\s\S]*?)\{([\s\S]*?)\}/i,
    );
    if (!m)
      throw new Error(
        "Could not parse CDS view `select from <table> { ... }` definition.",
      );
    const baseTable = m[1].toUpperCase();
    const fieldsRaw = m[4]
      .split(",")
      .map((f) =>
        f
          .trim()
          .replace(/^key\s+/i, "")
          .replace(/@[^\s]+\s*/g, "")
          .trim(),
      )
      .filter((f) => f && !f.startsWith("_"));
    const selectList = fieldsRaw.length ? fieldsRaw.join(", ") : "*";
    const sql = `SELECT ${selectList} FROM ${baseTable}`;
    return this.executeSql(sql);
  }

  _parseSqlLiteral(raw) {
    if (
      (raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith('"') && raw.endsWith('"'))
    ) {
      return raw.slice(1, -1);
    }
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    return raw;
  }

  _compileSimpleWhere(whereStr) {
    const orParts = whereStr.split(/\s+OR\s+/i);
    const orFns = orParts.map((orPart) => {
      const andParts = orPart.split(/\s+AND\s+/i);
      const andFns = andParts.map((cond) => {
        const c = cond
          .trim()
          .replace(/^\((.*)\)$/, "$1")
          .trim();
        const mIn = c.match(/^([a-zA-Z0-9_]+)\s+IN\s*\(([\s\S]+)\)$/i);
        if (mIn) {
          const col = mIn[1].toUpperCase();
          const vals = mIn[2]
            .split(",")
            .map((v) => String(this._parseSqlLiteral(v.trim())));
          return (row) => vals.includes(String(row[col] ?? ""));
        }
        const mLike = c.match(/^([a-zA-Z0-9_]+)\s+LIKE\s+(.+)$/i);
        if (mLike) {
          const col = mLike[1].toUpperCase();
          const pat = String(this._parseSqlLiteral(mLike[2].trim()));
          const rx = new RegExp(
            "^" +
              pat
                .replace(/[.+^${}()|[\]\\]/g, "\\$&")
                .replace(/%/g, ".*")
                .replace(/_/g, ".") +
              "$",
            "i",
          );
          return (row) => rx.test(String(row[col] ?? ""));
        }
        const mOp = c.match(/^([a-zA-Z0-9_]+)\s*(=|<>|!=|<=|>=|<|>)\s*(.+)$/);
        if (mOp) {
          const col = mOp[1].toUpperCase();
          const op = mOp[2];
          const lit = this._parseSqlLiteral(mOp[3].trim());
          return (row) => {
            const rv = row[col] ?? "";
            const cmpEq = String(rv) === String(lit);
            if (op === "=") return cmpEq;
            if (op === "<>" || op === "!=") return !cmpEq;
            if (typeof lit === "number" && !Number.isNaN(Number(rv))) {
              const nr = Number(rv);
              if (op === "<") return nr < lit;
              if (op === "<=") return nr <= lit;
              if (op === ">") return nr > lit;
              if (op === ">=") return nr >= lit;
            }
            if (op === "<") return String(rv) < String(lit);
            if (op === "<=") return String(rv) <= String(lit);
            if (op === ">") return String(rv) > String(lit);
            if (op === ">=") return String(rv) >= String(lit);
            return false;
          };
        }
        return () => true;
      });
      return (row) => andFns.every((fn) => fn(row));
    });
    return (row) => orFns.some((fn) => fn(row));
  }

  /**
   * Executes a declarative mock FM from the connected repo's `sandbox/hana-seed.json`.
   * Returns null if no declarative mock is configured for `fmName`.
   */
  executeMockFunctionModule(fmName, expArgs = {}) {
    const def = this.mockFunctionModules[String(fmName || "").toUpperCase()];
    if (!def) return null;

    const subst = (val) => {
      if (typeof val === "string") {
        return val.replace(/\$([A-Z0-9_]+)/gi, (_, k) =>
          String(expArgs[k.toUpperCase()] ?? ""),
        );
      }
      if (Array.isArray(val)) return val.map(subst);
      if (val && typeof val === "object") {
        const out = {};
        for (const [k, v] of Object.entries(val))
          out[k.toUpperCase()] = subst(v);
        return out;
      }
      return val;
    };

    const result = {
      subrc: def.subrc !== undefined ? def.subrc : 0,
      importing: subst(def.importing || {}),
      changing: subst(def.changing || {}),
      tables: subst(def.tables || {}),
      log: def.log ? subst(def.log) : null,
    };

    if (def.queryTable) {
      const qt = def.queryTable;
      const matchSpec = {};
      for (const [col, expr] of Object.entries(qt.match || {})) {
        matchSpec[col.toUpperCase()] = String(subst(expr)).toUpperCase();
      }
      const altCls =
        qt.altClassPoolOnObjType &&
        String(expArgs.OBJECT_TYPE || "").toUpperCase() ===
          qt.altClassPoolOnObjType;
      const res = this.select({
        table: qt.table,
        fields: ["*"],
        predicate: (r) =>
          Object.entries(matchSpec).every(([col, expected]) => {
            const rv = String(r[col] ?? "").toUpperCase();
            if (rv === expected) return true;
            if (
              altCls &&
              col === "PROGNAME" &&
              rv === expected.padEnd(30, "=") + "CP"
            )
              return true;
            return false;
          }),
        sqlText: `MOCK FM ${fmName} -> SELECT * FROM ${qt.table}`,
      });
      if (res.rows.length === 0) {
        result.subrc = 1;
      } else if (qt.splitField && qt.targetTable) {
        const lines = String(
          res.rows[0][qt.splitField.toUpperCase()] || "",
        ).split(/\r?\n/);
        result.tables[qt.targetTable.toUpperCase()] = qt.mapLineTo
          ? lines.map((line) => ({ [qt.mapLineTo.toUpperCase()]: line }))
          : lines;
        result.subrc = 0;
      } else if (qt.targetTable) {
        result.tables[qt.targetTable.toUpperCase()] = res.rows;
        result.subrc = 0;
      }
    }

    return result;
  }

  /* =====================================================================
     STATEFUL MOCK HTTP / REST ROUTER (FOR CL_HTTP_CLIENT CALLS)
     ===================================================================== */
  handleMockHttp({ destination = "", method = "GET", uri = "", body = "" }) {
    const t0 = nowMs();
    const m = String(method || "GET").toUpperCase();
    const [rawPath, rawQuery = ""] = String(uri || "").split("?");
    const path = decodeURIComponent(rawPath);
    const params = {};
    for (const part of rawQuery.split("&")) {
      if (!part) continue;
      const [k, ...vp] = part.split("=");
      params[decodeURIComponent(k)] = decodeURIComponent(vp.join("="));
    }

    let status = 404;
    let reason = "Not Found";
    let respObj = { message: `No mock route matched ${m} ${path}` };

    const finish = () => {
      const respBody =
        typeof respObj === "string" ? respObj : JSON.stringify(respObj);
      const durationMs = +(nowMs() - t0).toFixed(2);
      this.httpTrace.push({
        destination,
        method: m,
        uri,
        status,
        reason,
        durationMs,
        requestBody: body ? body.slice(0, 600) : "",
        responseBody: respBody.slice(0, 600),
      });
      return { status, reason, body: respBody };
    };

    // 1. Custom repo-defined mock routes (generic extensibility for any repo)
    if (Array.isArray(this.mockHttp?.routes)) {
      for (const route of this.mockHttp.routes) {
        if (
          route.method?.toUpperCase() === m &&
          new RegExp(route.pattern, "i").test(uri)
        ) {
          status = route.status || 200;
          reason = route.reason || "OK";
          respObj = route.response;
          return finish();
        }
      }
    }

    // 2. Stateful Azure DevOps Git API 7.1 simulation
    if (this.mockHttp?.type === "azure_devops_git") {
      const repos =
        this.mockHttp.repositories || (this.mockHttp.repositories = []);
      const prs =
        this.mockHttp.pullRequests || (this.mockHttp.pullRequests = []);
      const findRepo = (idOrName) =>
        repos.find(
          (r) =>
            r.id.toLowerCase() === idOrName.toLowerCase() ||
            r.name.toLowerCase() === idOrName.toLowerCase(),
        );

      // GET /.../_apis/git/repositories/{repo}/refs
      let match = path.match(
        /\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/refs$/i,
      );
      if (match && m === "GET") {
        const repo = findRepo(match[2]);
        if (!repo) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Repository ${match[2]} not found.` };
          return finish();
        }
        const filter = params.filter || "";
        const refPrefix = filter ? `refs/${filter}` : "refs/";
        const value = Object.entries(repo.refs || {})
          .filter(([refName]) =>
            refName.toLowerCase().startsWith(refPrefix.toLowerCase()),
          )
          .map(([name, objectId]) => ({ name, objectId }));
        status = 200;
        reason = "OK";
        respObj = { value, count: value.length };
        return finish();
      }

      // GET /.../_apis/git/repositories/{repo}/items
      match = path.match(
        /\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/items$/i,
      );
      if (match && m === "GET") {
        const repo = findRepo(match[2]);
        if (!repo) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Repository ${match[2]} not found.` };
          return finish();
        }
        const value = (repo.paths || []).map((p) => ({
          path: p,
          gitObjectType: "blob",
        }));
        status = 200;
        reason = "OK";
        respObj = { value, count: value.length };
        return finish();
      }

      // POST /.../_apis/git/repositories/{repo}/pushes
      match = path.match(
        /\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pushes$/i,
      );
      if (match && m === "POST") {
        const repo = findRepo(match[2]);
        if (!repo) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Repository ${match[2]} not found.` };
          return finish();
        }
        const req = JSON.parse(body || "{}");
        const refUpd = (req.refUpdates || [])[0] || {};
        const commitReq = (req.commits || [])[0] || {};
        const newSha = shaLike(
          `${repo.id}:${refUpd.name}:${Date.now()}:${commitReq.comment || ""}`,
        );
        repo.refs = repo.refs || {};
        if (refUpd.name) repo.refs[refUpd.name] = newSha;
        repo.paths = repo.paths || [];
        for (const ch of commitReq.changes || []) {
          const p = ch.item?.path;
          if (!p) continue;
          if (ch.changeType === "delete")
            repo.paths = repo.paths.filter((x) => x !== p);
          else if (!repo.paths.includes(p)) repo.paths.push(p);
        }
        repo.size = (repo.size || 0) + (body || "").length;
        this.persist();
        status = 201;
        reason = "Created";
        respObj = {
          pushId: Math.floor(Math.random() * 9000) + 1000,
          commits: [{ commitId: newSha, comment: commitReq.comment || "" }],
          refUpdates: [
            {
              name: refUpd.name,
              oldObjectId: refUpd.oldObjectId,
              newObjectId: newSha,
            },
          ],
        };
        return finish();
      }

      // GET /.../_apis/git/repositories/{repo}/pullrequests/{prId}
      match = path.match(
        /\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pullrequests\/(\d+)$/i,
      );
      if (match && m === "GET") {
        const prId = Number(match[3]);
        const pr = prs.find((p) => Number(p.pullRequestId) === prId);
        if (!pr) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Pull request #${prId} not found.` };
          return finish();
        }
        status = 200;
        reason = "OK";
        respObj = deepClone(pr);
        return finish();
      }

      // PATCH /.../_apis/git/repositories/{repo}/pullrequests/{prId}
      if (match && m === "PATCH") {
        const prId = Number(match[3]);
        const pr = prs.find((p) => Number(p.pullRequestId) === prId);
        if (!pr) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Pull request #${prId} not found.` };
          return finish();
        }
        Object.assign(pr, JSON.parse(body || "{}"));
        this.persist();
        status = 200;
        reason = "OK";
        respObj = deepClone(pr);
        return finish();
      }

      // GET / POST /.../_apis/git/repositories/{repo}/pullrequests
      match = path.match(
        /\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pullrequests$/i,
      );
      if (match && m === "GET") {
        const repo = findRepo(match[2]);
        const src = params["searchCriteria.sourceRefName"] || "";
        const tgt = params["searchCriteria.targetRefName"] || "";
        const st = (params["searchCriteria.status"] || "active").toLowerCase();
        const filtered = prs.filter(
          (p) =>
            (!repo || p.repositoryId === repo.id) &&
            (!src || p.sourceRefName === src) &&
            (!tgt || p.targetRefName === tgt) &&
            (st === "all" || String(p.status).toLowerCase() === st),
        );
        status = 200;
        reason = "OK";
        respObj = { value: deepClone(filtered), count: filtered.length };
        return finish();
      }
      if (match && m === "POST") {
        const repo = findRepo(match[2]);
        if (!repo) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Repository ${match[2]} not found.` };
          return finish();
        }
        const req = JSON.parse(body || "{}");
        if (!req.sourceRefName || !req.targetRefName) {
          status = 400;
          reason = "Bad Request";
          respObj = {
            message: "Both source and target reference are required.",
          };
          return finish();
        }
        const existing = prs.find(
          (p) =>
            p.repositoryId === repo.id &&
            p.sourceRefName === req.sourceRefName &&
            p.targetRefName === req.targetRefName &&
            p.status === "active",
        );
        if (existing) {
          status = 409;
          reason = "Conflict";
          respObj = {
            message: `An active pull request #${existing.pullRequestId} already exists.`,
          };
          return finish();
        }
        const nextId =
          prs.reduce(
            (mx, p) => Math.max(mx, Number(p.pullRequestId) || 0),
            100,
          ) + 1;
        const newPr = {
          pullRequestId: nextId,
          repositoryId: repo.id,
          project: match[1],
          status: "active",
          title: req.title || `PR #${nextId}`,
          description: req.description || "",
          sourceRefName: req.sourceRefName,
          targetRefName: req.targetRefName,
          reviewers: req.reviewers || [],
        };
        prs.push(newPr);
        this.persist();
        status = 201;
        reason = "Created";
        respObj = deepClone(newPr);
        return finish();
      }

      // GET /.../_apis/git/repositories/{repoName}
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)$/i);
      if (match && m === "GET") {
        const repo = findRepo(match[2]);
        if (!repo) {
          status = 404;
          reason = "Not Found";
          respObj = { message: `Repository '${match[2]}' does not exist.` };
          return finish();
        }
        status = 200;
        reason = "OK";
        respObj = {
          id: repo.id,
          name: repo.name,
          url: repo.url,
          webUrl: repo.webUrl,
          defaultBranch: repo.defaultBranch,
          size: repo.size,
        };
        return finish();
      }

      // POST /.../_apis/git/repositories
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories$/i);
      if (match && m === "POST") {
        const req = JSON.parse(body || "{}");
        const newRepo = {
          id: `repo-${shaLike(req.name || "new").slice(0, 8)}`,
          name: req.name || "new-repo",
          project: match[1],
          url: `${this.mockHttp.baseUrl}/${match[1]}/_apis/git/repositories/${req.name}`,
          webUrl: `${this.mockHttp.baseUrl}/${match[1]}/_git/${req.name}`,
          defaultBranch: "",
          size: 0,
          refs: {},
          paths: [],
        };
        repos.push(newRepo);
        this.persist();
        status = 201;
        reason = "Created";
        respObj = {
          id: newRepo.id,
          name: newRepo.name,
          url: newRepo.url,
          webUrl: newRepo.webUrl,
          defaultBranch: "",
          size: 0,
        };
        return finish();
      }
    }

    return finish();
  }
}
