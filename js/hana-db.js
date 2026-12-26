/**
 * Generic Local HANA-Like In-Memory Column-Store SQL Engine & Mock HTTP State Manager.
 * Auto-discovers SE11 DDIC table schemas from any connected ABAP repository and seeds
 * data from the repository's `sandbox/hana-seed.json` (if present).
 */

function deepClone(v) {
  return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
}

function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function shaLike(seedStr) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57, h3 = 0x12345678, h4 = 0x9abcdef0, h5 = 0x55aa55aa;
  for (let i = 0; i < seedStr.length; i++) {
    const ch = seedStr.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761) >>> 0;
    h2 = Math.imul(h2 ^ ch, 1597334677) >>> 0;
    h3 = Math.imul(h3 ^ (ch + i), 2246822519) >>> 0;
    h4 = Math.imul(h4 ^ (ch * 3), 3266489917) >>> 0;
    h5 = Math.imul(h5 ^ (ch + 17), 668265263) >>> 0;
  }
  return [h1, h2, h3, h4, h5].map(x => x.toString(16).padStart(8, '0')).join('');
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
  const sVal = String(val ?? '');
  const includes = rangeTable.filter(r => String(r.SIGN || 'I').toUpperCase() === 'I');
  const excludes = rangeTable.filter(r => String(r.SIGN || 'I').toUpperCase() === 'E');

  const testEntry = (r) => {
    const opt = String(r.OPTION || 'EQ').toUpperCase();
    const low = String(r.LOW ?? '');
    const high = String(r.HIGH ?? '');
    switch (opt) {
      case 'EQ': return sVal === low;
      case 'NE': return sVal !== low;
      case 'GT': return sVal > low;
      case 'GE': return sVal >= low;
      case 'LT': return sVal < low;
      case 'LE': return sVal <= low;
      case 'BT': return sVal >= low && sVal <= high;
      case 'NB': return !(sVal >= low && sVal <= high);
      case 'CP': {
        const rx = new RegExp('^' + low.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\+/g, '.') + '$', 'i');
        return rx.test(sVal);
      }
      case 'NP': {
        const rx = new RegExp('^' + low.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\+/g, '.') + '$', 'i');
        return !rx.test(sVal);
      }
      default: return sVal === low;
    }
  };

  const incOk = includes.length === 0 || includes.some(testEntry);
  const excHit = excludes.some(testEntry);
  return incOk && !excHit;
}

export class HanaDB {
  constructor({ model = null, seed = null, storageKey = '' } = {}) {
    this.model = model;
    this.seed = seed ? deepClone(seed) : null;
    this.storageKey = storageKey;
    this.tables = {};       // TABNAME -> { name, keys, columns, description, rows }
    this.mockHttp = null;
    this.mockFunctionModules = {};
    this.system = { sysid: 'DEV', mandt: '100', uname: 'DEVELOPER', langu: 'E' };
    this.scenarios = [];
    this.sqlTrace = [];
    this.mutations = [];
    this.httpTrace = [];

    this._initFromSeedAndModel();
    this._loadPersistedState();
  }

  _initFromSeedAndModel() {
    this.tables = {};
    this.system = { sysid: 'DEV', mandt: '100', uname: 'DEVELOPER', langu: 'E', ...(this.seed?.system || {}) };
    this.scenarios = deepClone(this.seed?.scenarios || []);
    this.mockHttp = this.seed?.mockHttp ? deepClone(this.seed.mockHttp) : { type: 'generic', repositories: [], pullRequests: [], routes: [] };
    this.mockFunctionModules = {};
    for (const [k, v] of Object.entries(this.seed?.mockFunctionModules || {})) {
      this.mockFunctionModules[k.toUpperCase()] = deepClone(v);
    }

    // 1. Register SE11 transparent tables from MODEL.ddic
    if (this.model?.ddic) {
      for (const d of Object.values(this.model.ddic)) {
        if (d.kind === 'TABL') {
          const name = d.name.toUpperCase();
          this.tables[name] = {
            name,
            description: d.description || `SE11 Table ${name}`,
            keys: (d.fields || []).filter(f => f.key).map(f => f.name.toUpperCase()),
            columns: (d.fields || []).map(f => f.name.toUpperCase()),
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
        (def.keys || []).forEach(k => colSet.add(k.toUpperCase()));
        rows.forEach(r => Object.keys(r).forEach(k => colSet.add(k)));

        this.tables[name] = {
          name,
          description: def.description || this.tables[name]?.description || `HANA Table ${name}`,
          keys: (def.keys || this.tables[name]?.keys || []).map(k => k.toUpperCase()),
          columns: [...colSet],
          rows,
        };
      }
    }
  }

  _loadPersistedState() {
    if (!this.storageKey || typeof localStorage === 'undefined') return;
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
    if (!this.storageKey || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({
        tables: this.tables,
        mockHttp: this.mockHttp,
      }));
    } catch {
      // Ignore quota errors
    }
  }

  resetToSeed() {
    if (this.storageKey && typeof localStorage !== 'undefined') {
      try { localStorage.removeItem(this.storageKey); } catch {}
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
    return Object.values(this.tables).sort((a, b) => a.name.localeCompare(b.name));
  }

  getTable(name) {
    const up = String(name || '').toUpperCase();
    if (!this.tables[up]) {
      this.tables[up] = { name: up, description: `Dynamic Table ${up}`, keys: [], columns: [], rows: [] };
    }
    return this.tables[up];
  }

  /* =====================================================================
     ABAP OPEN SQL EXECUTION ENGINE
     ===================================================================== */
  select({ table, fields = ['*'], single = false, predicate = null, orderBy = [], sqlText = '' }) {
    const t0 = nowMs();
    const tab = this.getTable(table);
    let matched = tab.rows.filter(r => (predicate ? predicate(r) : true)).map(deepClone);

    if (orderBy && orderBy.length) {
      matched.sort((a, b) => {
        for (const ob of orderBy) {
          const col = ob.field.toUpperCase();
          const av = a[col] ?? '';
          const bv = b[col] ?? '';
          const cmp = (typeof av === 'number' && typeof bv === 'number')
            ? av - bv
            : String(av).localeCompare(String(bv));
          if (cmp !== 0) return ob.desc ? -cmp : cmp;
        }
        return 0;
      });
    }

    if (single) matched = matched.slice(0, 1);

    const projected = (fields.length === 1 && fields[0] === '*')
      ? matched
      : matched.map(r => {
          const obj = {};
          for (const f of fields) {
            const up = f.toUpperCase();
            obj[up] = r[up] !== undefined ? r[up] : '';
          }
          return obj;
        });

    const subrc = projected.length > 0 ? 0 : 4;
    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({
      op: single ? 'SELECT SINGLE' : 'SELECT',
      table: tab.name,
      rows: projected.length,
      subrc,
      durationMs,
      sql: sqlText || `${single ? 'SELECT SINGLE' : 'SELECT'} ${fields.join(', ')} FROM ${tab.name}`,
    });

    return { rows: projected, subrc, dbcnt: projected.length };
  }

  selectAggregate({ table, fn, field, predicate = null, sqlText = '' }) {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const matched = tab.rows.filter(r => (predicate ? predicate(r) : true));
    const upField = String(field || '*').toUpperCase();
    const upFn = String(fn || 'COUNT').toUpperCase();

    let value = 0;
    let subrc = matched.length > 0 ? 0 : 4;

    if (upFn === 'COUNT') {
      value = matched.length;
      subrc = 0;
    } else if (matched.length > 0) {
      const vals = matched.map(r => r[upField]).filter(v => v !== undefined && v !== null);
      if (upFn === 'MAX') {
        value = vals.reduce((acc, v) => (Number(v) > Number(acc) ? Number(v) : Number(acc)), Number(vals[0] || 0));
      } else if (upFn === 'MIN') {
        value = vals.reduce((acc, v) => (Number(v) < Number(acc) ? Number(v) : Number(acc)), Number(vals[0] || 0));
      } else if (upFn === 'SUM') {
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
      sql: sqlText || `SELECT ${upFn}( ${upField} ) FROM ${tab.name} -> ${value}`,
    });

    return { value, subrc, dbcnt: matched.length };
  }

  modify(table, rawRow, sqlText = '') {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const row = normalizeRowKeys(deepClone(rawRow));
    for (const k of Object.keys(row)) {
      if (!tab.columns.includes(k)) tab.columns.push(k);
    }

    let action = 'INSERT';
    let idx = -1;
    if (tab.keys.length > 0) {
      idx = tab.rows.findIndex(existing =>
        tab.keys.every(k => String(existing[k] ?? '') === String(row[k] ?? ''))
      );
    }
    if (idx >= 0) {
      tab.rows[idx] = { ...tab.rows[idx], ...row };
      action = 'UPDATE';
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
      sql: sqlText || `MODIFY ${tab.name} (${tab.keys.map(k => `${k}=${row[k]}`).join(', ')})`,
    });
    this.mutations.push({ action, table: tab.name, row: deepClone(row) });
    this.persist();
    return { subrc: 0, dbcnt: 1, action };
  }

  insert(table, rawRow, sqlText = '') {
    const tab = this.getTable(table);
    const row = normalizeRowKeys(deepClone(rawRow));
    if (tab.keys.length > 0) {
      const exists = tab.rows.some(existing =>
        tab.keys.every(k => String(existing[k] ?? '') === String(row[k] ?? ''))
      );
      if (exists) {
        this.sqlTrace.push({ op: 'INSERT', table: tab.name, rows: 0, subrc: 4, durationMs: 0.1, sql: sqlText || `INSERT ${tab.name} (duplicate key)` });
        return { subrc: 4, dbcnt: 0 };
      }
    }
    return this.modify(table, row, sqlText || `INSERT ${tab.name}`);
  }

  deleteRows(table, predicate, sqlText = '') {
    const t0 = nowMs();
    const tab = this.getTable(table);
    const before = tab.rows.length;
    const removed = [];
    tab.rows = tab.rows.filter(r => {
      if (predicate(r)) { removed.push(r); return false; }
      return true;
    });
    const deleted = before - tab.rows.length;
    const subrc = deleted > 0 ? 0 : 4;
    const durationMs = +(nowMs() - t0).toFixed(2);
    this.sqlTrace.push({ op: 'DELETE', table: tab.name, rows: deleted, subrc, durationMs, sql: sqlText || `DELETE FROM ${tab.name}` });
    removed.forEach(r => this.mutations.push({ action: 'DELETE', table: tab.name, row: deepClone(r) }));
    if (deleted > 0) this.persist();
    return { subrc, dbcnt: deleted };
  }

  /* =====================================================================
     AD-HOC HANA SQL CONSOLE (USED IN SE16N SQL CONSOLE)
     ===================================================================== */
  executeSql(rawSql) {
    const sql = String(rawSql || '').trim().replace(/;+\s*$/, '');
    if (!sql) return { columns: [], rows: [], message: 'Empty SQL statement.' };

    if (/^SHOW\s+TABLES$/i.test(sql)) {
      const rows = this.listTables().map(t => ({
        TABLE_NAME: t.name,
        ROW_COUNT: t.rows.length,
        PRIMARY_KEYS: t.keys.join(', '),
        DESCRIPTION: t.description,
      }));
      return { columns: ['TABLE_NAME', 'ROW_COUNT', 'PRIMARY_KEYS', 'DESCRIPTION'], rows, message: `${rows.length} table(s) in local HANA DB.` };
    }

    // SELECT <cols> FROM <table> [WHERE ...] [ORDER BY ...] [LIMIT n]
    const mSel = sql.match(/^SELECT\s+([\s\S]+?)\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+(\d+))?$/i);
    if (mSel) {
      const colExpr = mSel[1].trim();
      const table = mSel[2].toUpperCase();
      const whereStr = mSel[3]?.trim() || '';
      const orderStr = mSel[4]?.trim() || '';
      const limit = mSel[5] ? Number(mSel[5]) : 0;

      const predicate = whereStr ? this._compileSimpleWhere(whereStr) : null;
      const orderBy = orderStr
        ? orderStr.split(',').map(p => {
            const toks = p.trim().split(/\s+/);
            return { field: toks[0], desc: /^DESC/i.test(toks[1] || '') };
          })
        : [];

      const aggM = colExpr.match(/^(COUNT|MAX|MIN|SUM)\s*\(\s*([a-zA-Z0-9_*]+)\s*\)$/i);
      if (aggM) {
        const res = this.selectAggregate({ table, fn: aggM[1], field: aggM[2], predicate, sqlText: sql });
        const key = `${aggM[1].toUpperCase()}(${aggM[2].toUpperCase()})`;
        return { columns: [key], rows: [{ [key]: res.value }], message: `1 row returned (${aggM[1].toUpperCase()} = ${res.value}).` };
      }

      const fields = colExpr === '*' ? ['*'] : colExpr.split(',').map(c => c.trim().toUpperCase());
      const res = this.select({ table, fields, predicate, orderBy, sqlText: sql });
      const rows = limit > 0 ? res.rows.slice(0, limit) : res.rows;
      const cols = fields[0] === '*'
        ? (this.getTable(table).columns.length ? this.getTable(table).columns : Object.keys(rows[0] || {}))
        : fields;
      return { columns: cols, rows, message: `${rows.length} row(s) selected from ${table} (sy-subrc = ${res.subrc}).` };
    }

    // UPDATE <table> SET col = val [, ...] [WHERE ...]
    const mUpd = sql.match(/^UPDATE\s+([a-zA-Z0-9_]+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i);
    if (mUpd) {
      const table = mUpd[1].toUpperCase();
      const setStr = mUpd[2].trim();
      const whereStr = mUpd[3]?.trim() || '';
      const predicate = whereStr ? this._compileSimpleWhere(whereStr) : () => true;
      const assignments = setStr.split(',').map(pair => {
        const [k, ...vParts] = pair.split('=');
        return [k.trim().toUpperCase(), this._parseSqlLiteral(vParts.join('=').trim())];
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
      return { columns: ['UPDATED_ROWS'], rows: [{ UPDATED_ROWS: count }], message: `Updated ${count} row(s) in ${table}.` };
    }

    // DELETE FROM <table> [WHERE ...]
    const mDel = sql.match(/^DELETE\s+FROM\s+([a-zA-Z0-9_]+)(?:\s+WHERE\s+([\s\S]+))?$/i);
    if (mDel) {
      const table = mDel[1].toUpperCase();
      const predicate = mDel[2] ? this._compileSimpleWhere(mDel[2].trim()) : () => true;
      const res = this.deleteRows(table, predicate, sql);
      return { columns: ['DELETED_ROWS'], rows: [{ DELETED_ROWS: res.dbcnt }], message: `Deleted ${res.dbcnt} row(s) from ${table}.` };
    }

    throw new Error(`Unsupported SQL syntax: "${sql}". Supported: SELECT, UPDATE, DELETE, SHOW TABLES.`);
  }

  _parseSqlLiteral(raw) {
    if ((raw.startsWith("'") && raw.endsWith("'")) || (raw.startsWith('"') && raw.endsWith('"'))) {
      return raw.slice(1, -1);
    }
    if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
    return raw;
  }

  _compileSimpleWhere(whereStr) {
    const orParts = whereStr.split(/\s+OR\s+/i);
    const orFns = orParts.map(orPart => {
      const andParts = orPart.split(/\s+AND\s+/i);
      const andFns = andParts.map(cond => {
        const c = cond.trim().replace(/^\((.*)\)$/, '$1').trim();
        const mIn = c.match(/^([a-zA-Z0-9_]+)\s+IN\s*\(([\s\S]+)\)$/i);
        if (mIn) {
          const col = mIn[1].toUpperCase();
          const vals = mIn[2].split(',').map(v => String(this._parseSqlLiteral(v.trim())));
          return (row) => vals.includes(String(row[col] ?? ''));
        }
        const mLike = c.match(/^([a-zA-Z0-9_]+)\s+LIKE\s+(.+)$/i);
        if (mLike) {
          const col = mLike[1].toUpperCase();
          const pat = String(this._parseSqlLiteral(mLike[2].trim()));
          const rx = new RegExp('^' + pat.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i');
          return (row) => rx.test(String(row[col] ?? ''));
        }
        const mOp = c.match(/^([a-zA-Z0-9_]+)\s*(=|<>|!=|<=|>=|<|>)\s*(.+)$/);
        if (mOp) {
          const col = mOp[1].toUpperCase();
          const op = mOp[2];
          const lit = this._parseSqlLiteral(mOp[3].trim());
          return (row) => {
            const rv = row[col] ?? '';
            const cmpEq = String(rv) === String(lit);
            if (op === '=') return cmpEq;
            if (op === '<>' || op === '!=') return !cmpEq;
            if (typeof lit === 'number' && !Number.isNaN(Number(rv))) {
              const nr = Number(rv);
              if (op === '<') return nr < lit;
              if (op === '<=') return nr <= lit;
              if (op === '>') return nr > lit;
              if (op === '>=') return nr >= lit;
            }
            if (op === '<') return String(rv) < String(lit);
            if (op === '<=') return String(rv) <= String(lit);
            if (op === '>') return String(rv) > String(lit);
            if (op === '>=') return String(rv) >= String(lit);
            return false;
          };
        }
        return () => true;
      });
      return (row) => andFns.every(fn => fn(row));
    });
    return (row) => orFns.some(fn => fn(row));
  }

  /**
   * Executes a declarative mock FM from the connected repo's `sandbox/hana-seed.json`.
   * Returns null if no declarative mock is configured for `fmName`.
   */
  executeMockFunctionModule(fmName, expArgs = {}) {
    const def = this.mockFunctionModules[String(fmName || '').toUpperCase()];
    if (!def) return null;

    const subst = (val) => {
      if (typeof val === 'string') {
        return val.replace(/\$([A-Z0-9_]+)/gi, (_, k) => String(expArgs[k.toUpperCase()] ?? ''));
      }
      if (Array.isArray(val)) return val.map(subst);
      if (val && typeof val === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(val)) out[k.toUpperCase()] = subst(v);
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
      const altCls = qt.altClassPoolOnObjType && String(expArgs.OBJECT_TYPE || '').toUpperCase() === qt.altClassPoolOnObjType;
      const res = this.select({
        table: qt.table,
        fields: ['*'],
        predicate: (r) => Object.entries(matchSpec).every(([col, expected]) => {
          const rv = String(r[col] ?? '').toUpperCase();
          if (rv === expected) return true;
          if (altCls && col === 'PROGNAME' && rv === expected.padEnd(30, '=') + 'CP') return true;
          return false;
        }),
        sqlText: `MOCK FM ${fmName} -> SELECT * FROM ${qt.table}`,
      });
      if (res.rows.length === 0) {
        result.subrc = 1;
      } else if (qt.splitField && qt.targetTable) {
        const lines = String(res.rows[0][qt.splitField.toUpperCase()] || '').split(/\r?\n/);
        result.tables[qt.targetTable.toUpperCase()] = qt.mapLineTo
          ? lines.map(line => ({ [qt.mapLineTo.toUpperCase()]: line }))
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
  handleMockHttp({ destination = '', method = 'GET', uri = '', body = '' }) {
    const t0 = nowMs();
    const m = String(method || 'GET').toUpperCase();
    const [rawPath, rawQuery = ''] = String(uri || '').split('?');
    const path = decodeURIComponent(rawPath);
    const params = {};
    for (const part of rawQuery.split('&')) {
      if (!part) continue;
      const [k, ...vp] = part.split('=');
      params[decodeURIComponent(k)] = decodeURIComponent(vp.join('='));
    }

    let status = 404;
    let reason = 'Not Found';
    let respObj = { message: `No mock route matched ${m} ${path}` };

    const finish = () => {
      const respBody = typeof respObj === 'string' ? respObj : JSON.stringify(respObj);
      const durationMs = +(nowMs() - t0).toFixed(2);
      this.httpTrace.push({
        destination,
        method: m,
        uri,
        status,
        reason,
        durationMs,
        requestBody: body ? body.slice(0, 600) : '',
        responseBody: respBody.slice(0, 600),
      });
      return { status, reason, body: respBody };
    };

    // 1. Custom repo-defined mock routes (generic extensibility for any repo)
    if (Array.isArray(this.mockHttp?.routes)) {
      for (const route of this.mockHttp.routes) {
        if (route.method?.toUpperCase() === m && new RegExp(route.pattern, 'i').test(uri)) {
          status = route.status || 200;
          reason = route.reason || 'OK';
          respObj = route.response;
          return finish();
        }
      }
    }

    // 2. Stateful Azure DevOps Git API 7.1 simulation
    if (this.mockHttp?.type === 'azure_devops_git') {
      const repos = this.mockHttp.repositories || (this.mockHttp.repositories = []);
      const prs = this.mockHttp.pullRequests || (this.mockHttp.pullRequests = []);
      const findRepo = (idOrName) => repos.find(r =>
        r.id.toLowerCase() === idOrName.toLowerCase() || r.name.toLowerCase() === idOrName.toLowerCase()
      );

      // GET /.../_apis/git/repositories/{repo}/refs
      let match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/refs$/i);
      if (match && m === 'GET') {
        const repo = findRepo(match[2]);
        if (!repo) { status = 404; reason = 'Not Found'; respObj = { message: `Repository ${match[2]} not found.` }; return finish(); }
        const filter = params.filter || '';
        const refPrefix = filter ? `refs/${filter}` : 'refs/';
        const value = Object.entries(repo.refs || {})
          .filter(([refName]) => refName.toLowerCase().startsWith(refPrefix.toLowerCase()))
          .map(([name, objectId]) => ({ name, objectId }));
        status = 200; reason = 'OK'; respObj = { value, count: value.length };
        return finish();
      }

      // GET /.../_apis/git/repositories/{repo}/items
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/items$/i);
      if (match && m === 'GET') {
        const repo = findRepo(match[2]);
        if (!repo) { status = 404; reason = 'Not Found'; respObj = { message: `Repository ${match[2]} not found.` }; return finish(); }
        const value = (repo.paths || []).map(p => ({ path: p, gitObjectType: 'blob' }));
        status = 200; reason = 'OK'; respObj = { value, count: value.length };
        return finish();
      }

      // POST /.../_apis/git/repositories/{repo}/pushes
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pushes$/i);
      if (match && m === 'POST') {
        const repo = findRepo(match[2]);
        if (!repo) { status = 404; reason = 'Not Found'; respObj = { message: `Repository ${match[2]} not found.` }; return finish(); }
        const req = JSON.parse(body || '{}');
        const refUpd = (req.refUpdates || [])[0] || {};
        const commitReq = (req.commits || [])[0] || {};
        const newSha = shaLike(`${repo.id}:${refUpd.name}:${Date.now()}:${commitReq.comment || ''}`);
        repo.refs = repo.refs || {};
        if (refUpd.name) repo.refs[refUpd.name] = newSha;
        repo.paths = repo.paths || [];
        for (const ch of (commitReq.changes || [])) {
          const p = ch.item?.path;
          if (!p) continue;
          if (ch.changeType === 'delete') repo.paths = repo.paths.filter(x => x !== p);
          else if (!repo.paths.includes(p)) repo.paths.push(p);
        }
        repo.size = (repo.size || 0) + (body || '').length;
        this.persist();
        status = 201; reason = 'Created';
        respObj = {
          pushId: Math.floor(Math.random() * 9000) + 1000,
          commits: [{ commitId: newSha, comment: commitReq.comment || '' }],
          refUpdates: [{ name: refUpd.name, oldObjectId: refUpd.oldObjectId, newObjectId: newSha }],
        };
        return finish();
      }

      // GET /.../_apis/git/repositories/{repo}/pullrequests/{prId}
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pullrequests\/(\d+)$/i);
      if (match && m === 'GET') {
        const prId = Number(match[3]);
        const pr = prs.find(p => Number(p.pullRequestId) === prId);
        if (!pr) { status = 404; reason = 'Not Found'; respObj = { message: `Pull request #${prId} not found.` }; return finish(); }
        status = 200; reason = 'OK'; respObj = deepClone(pr);
        return finish();
      }

      // PATCH /.../_apis/git/repositories/{repo}/pullrequests/{prId}
      if (match && m === 'PATCH') {
        const prId = Number(match[3]);
        const pr = prs.find(p => Number(p.pullRequestId) === prId);
        if (!pr) { status = 404; reason = 'Not Found'; respObj = { message: `Pull request #${prId} not found.` }; return finish(); }
        Object.assign(pr, JSON.parse(body || '{}'));
        this.persist();
        status = 200; reason = 'OK'; respObj = deepClone(pr);
        return finish();
      }

      // GET / POST /.../_apis/git/repositories/{repo}/pullrequests
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)\/pullrequests$/i);
      if (match && m === 'GET') {
        const repo = findRepo(match[2]);
        const src = params['searchCriteria.sourceRefName'] || '';
        const tgt = params['searchCriteria.targetRefName'] || '';
        const st = (params['searchCriteria.status'] || 'active').toLowerCase();
        const filtered = prs.filter(p =>
          (!repo || p.repositoryId === repo.id) &&
          (!src || p.sourceRefName === src) &&
          (!tgt || p.targetRefName === tgt) &&
          (st === 'all' || String(p.status).toLowerCase() === st)
        );
        status = 200; reason = 'OK'; respObj = { value: deepClone(filtered), count: filtered.length };
        return finish();
      }
      if (match && m === 'POST') {
        const repo = findRepo(match[2]);
        if (!repo) { status = 404; reason = 'Not Found'; respObj = { message: `Repository ${match[2]} not found.` }; return finish(); }
        const req = JSON.parse(body || '{}');
        if (!req.sourceRefName || !req.targetRefName) {
          status = 400; reason = 'Bad Request'; respObj = { message: 'Both source and target reference are required.' };
          return finish();
        }
        const existing = prs.find(p => p.repositoryId === repo.id && p.sourceRefName === req.sourceRefName && p.targetRefName === req.targetRefName && p.status === 'active');
        if (existing) {
          status = 409; reason = 'Conflict'; respObj = { message: `An active pull request #${existing.pullRequestId} already exists.` };
          return finish();
        }
        const nextId = prs.reduce((mx, p) => Math.max(mx, Number(p.pullRequestId) || 0), 100) + 1;
        const newPr = {
          pullRequestId: nextId,
          repositoryId: repo.id,
          project: match[1],
          status: 'active',
          title: req.title || `PR #${nextId}`,
          description: req.description || '',
          sourceRefName: req.sourceRefName,
          targetRefName: req.targetRefName,
          reviewers: req.reviewers || [],
        };
        prs.push(newPr);
        this.persist();
        status = 201; reason = 'Created'; respObj = deepClone(newPr);
        return finish();
      }

      // GET /.../_apis/git/repositories/{repoName}
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories\/([^/]+)$/i);
      if (match && m === 'GET') {
        const repo = findRepo(match[2]);
        if (!repo) { status = 404; reason = 'Not Found'; respObj = { message: `Repository '${match[2]}' does not exist.` }; return finish(); }
        status = 200; reason = 'OK';
        respObj = { id: repo.id, name: repo.name, url: repo.url, webUrl: repo.webUrl, defaultBranch: repo.defaultBranch, size: repo.size };
        return finish();
      }

      // POST /.../_apis/git/repositories
      match = path.match(/\/([^/]+)\/_apis\/git\/repositories$/i);
      if (match && m === 'POST') {
        const req = JSON.parse(body || '{}');
        const newRepo = {
          id: `repo-${shaLike(req.name || 'new').slice(0, 8)}`,
          name: req.name || 'new-repo',
          project: match[1],
          url: `${this.mockHttp.baseUrl}/${match[1]}/_apis/git/repositories/${req.name}`,
          webUrl: `${this.mockHttp.baseUrl}/${match[1]}/_git/${req.name}`,
          defaultBranch: '',
          size: 0,
          refs: {},
          paths: [],
        };
        repos.push(newRepo);
        this.persist();
        status = 201; reason = 'Created';
        respObj = { id: newRepo.id, name: newRepo.name, url: newRepo.url, webUrl: newRepo.webUrl, defaultBranch: '', size: 0 };
        return finish();
      }
    }

    return finish();
  }
}
