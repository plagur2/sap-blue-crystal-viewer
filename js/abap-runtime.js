/**
 * Generic In-Browser ABAP 7.40+ Runtime Interpreter.
 * Executes real ABAP OO methods from MODEL.oo against a local HanaDB instance,
 * with built-in adapters for Open SQL, /UI2/CL_JSON, CL_HTTP_CLIENT, READ REPORT,
 * CL_OO_CLASSNAME_SERVICE, and standard SAP Function Modules (SVRS, BAL, TMS, DDIF).
 */
import { splitAbapStatements } from "./abap-parser.js";
import { matchRange, normalizeRowKeys } from "./hana-db.js";
import { recordRunMetrics } from "./basis-tools.js";

const MAX_STEPS = 80000;
const MAX_CALL_DEPTH = 40;

class FlowSignal {
  constructor(kind, payload = null) {
    this.kind = kind; // RETURN | EXIT | CONTINUE | EXCEPTION | MESSAGE_CANCEL
    this.payload = payload;
  }
}

function nowMs() {
  return typeof performance !== "undefined" && performance.now
    ? performance.now()
    : Date.now();
}

function deepClone(v) {
  if (v === null || v === undefined || typeof v !== "object") return v;
  if (v.__abapObj) return v; // keep object references
  if (Array.isArray(v)) return v.map(deepClone);
  const out = {};
  for (const [k, val] of Object.entries(v)) out[k] = deepClone(val);
  return out;
}

function isInitial(val) {
  if (val === null || val === undefined) return true;
  if (typeof val === "string") return val.trim() === "";
  if (typeof val === "number") return val === 0;
  if (typeof val === "boolean") return val === false;
  if (Array.isArray(val)) return val.length === 0;
  if (typeof val === "object") {
    if (val.__abapObj) return false;
    return Object.values(val).every(isInitial);
  }
  return false;
}

function toAbapBool(cond) {
  return cond ? "X" : "";
}

function toCamelCase(snake) {
  return String(snake || "")
    .toLowerCase()
    .replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
}

function toSnakeUpper(camel) {
  return String(camel || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[-\s]+/g, "_")
    .toUpperCase();
}

function serializeAbapToJson(val, { camelCase = true, compress = true } = {}) {
  const transform = (v) => {
    if (v === null || v === undefined) return "";
    if (Array.isArray(v)) return v.map(transform);
    if (typeof v === "object" && !v.__abapObj) {
      const out = {};
      for (const [k, fv] of Object.entries(v)) {
        if (compress && isInitial(fv)) continue;
        const key = camelCase ? toCamelCase(k) : k.toLowerCase();
        out[key] = transform(fv);
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(transform(val));
}

function deserializeJsonToAbap(jsonVal, targetTemplate) {
  if (jsonVal === null || jsonVal === undefined) return targetTemplate;
  if (Array.isArray(jsonVal)) {
    return jsonVal.map((item) => deserializeJsonToAbap(item, {}));
  }
  if (typeof jsonVal === "object") {
    const out =
      targetTemplate &&
      typeof targetTemplate === "object" &&
      !Array.isArray(targetTemplate)
        ? { ...targetTemplate }
        : {};
    for (const [k, v] of Object.entries(jsonVal)) {
      const abapKey = toSnakeUpper(k);
      if (typeof v === "boolean") out[abapKey] = v ? "X" : "";
      else out[abapKey] = deserializeJsonToAbap(v, out[abapKey]);
    }
    return out;
  }
  if (typeof jsonVal === "boolean") return jsonVal ? "X" : "";
  return jsonVal;
}

/* =====================================================================
   TOP-LEVEL TOKENIZER & SPLITTER HELPERS (RESPECTS STRINGS & PARENS)
   ===================================================================== */
function splitTopLevel(str, delimiterChar = ",", { keepEmpty = false } = {}) {
  const parts = [];
  let cur = "",
    depth = 0,
    sq = false,
    pipe = false,
    pipeBrace = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'" && !pipe) {
      sq = !sq;
      cur += ch;
      continue;
    }
    if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
      if (!pipe) {
        pipe = true;
        pipeBrace = 0;
      } else if (pipeBrace === 0) {
        pipe = false;
      }
      cur += ch;
      continue;
    }
    if (pipe) {
      if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
      else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0) pipeBrace--;
      cur += ch;
      continue;
    }
    if (!sq) {
      if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      else if (depth === 0 && ch === delimiterChar) {
        if (keepEmpty || cur.trim()) parts.push(cur.trim());
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (keepEmpty || cur.trim()) parts.push(cur.trim());
  return parts;
}

function findMatchingParen(str, openIdx, openCh = "(", closeCh = ")") {
  let depth = 0,
    sq = false,
    pipe = false,
    pipeBrace = 0;
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === "'" && !pipe) {
      sq = !sq;
      continue;
    }
    if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
      if (!pipe) {
        pipe = true;
        pipeBrace = 0;
      } else if (pipeBrace === 0) {
        pipe = false;
      }
      continue;
    }
    if (pipe) {
      if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
      else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0) pipeBrace--;
      continue;
    }
    if (!sq) {
      if (ch === openCh) depth++;
      else if (ch === closeCh) {
        depth--;
        if (depth === 0) return i;
      }
    }
  }
  return -1;
}

function splitByKeywordTopLevel(str, kwRegex) {
  // Finds all top-level matches of kwRegex outside quotes/templates/parens
  const matches = [];
  let depth = 0,
    sq = false,
    pipe = false,
    pipeBrace = 0;
  const rx = new RegExp(kwRegex.source, "gi");
  let i = 0;
  while (i < str.length) {
    const ch = str[i];
    if (ch === "'" && !pipe) {
      sq = !sq;
      i++;
      continue;
    }
    if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
      if (!pipe) {
        pipe = true;
        pipeBrace = 0;
      } else if (pipeBrace === 0) {
        pipe = false;
      }
      i++;
      continue;
    }
    if (pipe) {
      if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
      else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0) pipeBrace--;
      i++;
      continue;
    }
    if (!sq) {
      if (ch === "(" || ch === "[") {
        depth++;
        i++;
        continue;
      }
      if (ch === ")" || ch === "]") {
        depth = Math.max(0, depth - 1);
        i++;
        continue;
      }
      if (depth === 0) {
        rx.lastIndex = i;
        const m = rx.exec(str);
        if (m && m.index === i) {
          const prev = i > 0 ? str[i - 1] : " ";
          const next =
            i + m[0].length < str.length ? str[i + m[0].length] : " ";
          if (!/[a-zA-Z0-9_-]/.test(prev) && !/[a-zA-Z0-9_-]/.test(next)) {
            matches.push({ index: i, length: m[0].length, text: m[0] });
            i += m[0].length;
            continue;
          }
        }
      }
    }
    i++;
  }
  return matches;
}

function expandChainedStatement(stmtObj) {
  const s = stmtObj.stmt.replace(/\.$/, "").trim();
  const m = s.match(/^(DATA|CLEAR|CONSTANTS|CONDENSE)\s*:\s*([\s\S]+)$/i);
  if (!m) return [{ ...stmtObj, stmt: s }];
  const kw = m[1].toUpperCase();
  return splitTopLevel(m[2], ",").map((part) => ({
    ...stmtObj,
    stmt: `${kw} ${part}`,
  }));
}

/* =====================================================================
   CONTROL-FLOW BLOCK PARSER
   ===================================================================== */
function parseMethodBlocks(code) {
  const rawStmts = splitAbapStatements(code).flatMap(expandChainedStatement);
  // Strip outer METHOD ... / ENDMETHOD
  const inner = rawStmts.filter(
    (x) => !/^(METHOD\s+\S+|ENDMETHOD)$/i.test(x.stmt.trim()),
  );

  let pos = 0;
  function parseUntil(stopRx) {
    const nodes = [];
    while (pos < inner.length) {
      const cur = inner[pos];
      const up = cur.stmt.toUpperCase();
      if (stopRx && stopRx.test(up)) break;

      if (/^IF\s+/.test(up)) {
        pos++;
        const branches = [
          {
            cond: cur.stmt.replace(/^IF\s+/i, "").trim(),
            body: parseUntil(/^(ELSEIF\s+|ELSE$|ENDIF$)/i),
            line: cur.line,
          },
        ];
        let elseBody = [];
        while (pos < inner.length) {
          const h = inner[pos];
          const hup = h.stmt.toUpperCase();
          if (/^ELSEIF\s+/.test(hup)) {
            pos++;
            branches.push({
              cond: h.stmt.replace(/^ELSEIF\s+/i, "").trim(),
              body: parseUntil(/^(ELSEIF\s+|ELSE$|ENDIF$)/i),
              line: h.line,
            });
          } else if (/^ELSE$/.test(hup)) {
            pos++;
            elseBody = parseUntil(/^ENDIF$/i);
          } else if (/^ENDIF$/.test(hup)) {
            pos++;
            break;
          } else break;
        }
        nodes.push({ kind: "IF", branches, elseBody, line: cur.line });
      } else if (/^CASE\s+/.test(up)) {
        pos++;
        const expr = cur.stmt.replace(/^CASE\s+/i, "").trim();
        const cases = [];
        let others = [];
        while (pos < inner.length) {
          const h = inner[pos];
          const hup = h.stmt.toUpperCase();
          if (/^WHEN\s+OTHERS$/i.test(hup)) {
            pos++;
            others = parseUntil(/^ENDCASE$/i);
          } else if (/^WHEN\s+/.test(hup)) {
            pos++;
            const whenExpr = h.stmt.replace(/^WHEN\s+/i, "").trim();
            cases.push({
              whenExpr,
              body: parseUntil(/^(WHEN\s+|ENDCASE$)/i),
              line: h.line,
            });
          } else if (/^ENDCASE$/.test(hup)) {
            pos++;
            break;
          } else {
            pos++;
          }
        }
        nodes.push({ kind: "CASE", expr, cases, others, line: cur.line });
      } else if (/^LOOP\s+AT\s+/.test(up)) {
        pos++;
        const body = parseUntil(/^ENDLOOP$/i);
        if (pos < inner.length && /^ENDLOOP$/i.test(inner[pos].stmt)) pos++;
        nodes.push({ kind: "LOOP", header: cur.stmt, body, line: cur.line });
      } else if (/^WHILE\s+/.test(up)) {
        pos++;
        const cond = cur.stmt.replace(/^WHILE\s+/i, "").trim();
        const body = parseUntil(/^ENDWHILE$/i);
        if (pos < inner.length && /^ENDWHILE$/i.test(inner[pos].stmt)) pos++;
        nodes.push({ kind: "WHILE", cond, body, line: cur.line });
      } else if (/^DO\b/.test(up)) {
        pos++;
        const body = parseUntil(/^ENDDO$/i);
        if (pos < inner.length && /^ENDDO$/i.test(inner[pos].stmt)) pos++;
        nodes.push({ kind: "DO", header: cur.stmt, body, line: cur.line });
      } else if (/^TRY$/.test(up)) {
        pos++;
        const tryBody = parseUntil(/^(CATCH\s+|CLEANUP$|ENDTRY$)/i);
        const catches = [];
        let cleanupBody = [];
        while (pos < inner.length) {
          const h = inner[pos];
          const hup = h.stmt.toUpperCase();
          if (/^CATCH\s+/.test(hup)) {
            pos++;
            catches.push({
              header: h.stmt,
              body: parseUntil(/^(CATCH\s+|CLEANUP$|ENDTRY$)/i),
              line: h.line,
            });
          } else if (/^CLEANUP$/.test(hup)) {
            pos++;
            cleanupBody = parseUntil(/^ENDTRY$/i);
          } else if (/^ENDTRY$/.test(hup)) {
            pos++;
            break;
          } else break;
        }
        nodes.push({
          kind: "TRY",
          tryBody,
          catches,
          cleanupBody,
          line: cur.line,
        });
      } else {
        pos++;
        nodes.push({ kind: "STMT", stmt: cur.stmt, line: cur.line });
      }
    }
    return nodes;
  }

  return parseUntil(null);
}

/* =====================================================================
   GENERIC ABAP RUNTIME ENGINE
   ===================================================================== */
export class AbapRuntime {
  constructor(model, db) {
    this.model = model;
    this.db = db;
    this.constantsCache = {};
    this.astCache = new Map();
    this.steps = 0;
    this.callDepth = 0;
    this.callTrace = [];
    this.logs = [];
    this.externalCalls = [];
    this.writeOutput = [];
    this.alvOutputs = [];
    this.sy = this._defaultSy();
    this._indexConstants();
  }

  _defaultSy() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const sys = this.db?.system || {};
    return {
      SUBRC: 0,
      DBCNT: 0,
      INDEX: 0,
      TABIX: 0,
      UNAME: sys.uname || "DEVELOPER",
      SYSID: sys.sysid || "DEV",
      MANDT: sys.mandt || "100",
      LANGU: sys.langu || "E",
      DATUM: `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`,
      UZEIT: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
    };
  }

  _indexConstants() {
    this.constantsCache = {
      CL_ABAP_CHAR_UTILITIES: {
        NEWLINE: "\n",
        CR_LF: "\r\n",
        HORIZONTAL_TAB: "\t",
      },
      IF_HTTP_CLIENT: { CO_DISABLED: 0, CO_ENABLED: 1 },
      IF_HTTP_REQUEST: {
        CO_REQUEST_METHOD_GET: "GET",
        CO_REQUEST_METHOD_POST: "POST",
        CO_REQUEST_METHOD_PUT: "PUT",
        CO_REQUEST_METHOD_PATCH: "PATCH",
        CO_REQUEST_METHOD_DELETE: "DELETE",
      },
      "/UI2/CL_JSON": {
        "PRETTY_MODE-CAMEL_CASE": "camel_case",
        "PRETTY_MODE-LOW_CASE": "low_case",
        "PRETTY_MODE-NONE": "none",
      },
    };
    for (const obj of Object.values(this.model?.oo || {})) {
      const map = {};
      for (const attr of obj.attributes || []) {
        if (attr.level === "Constant" && attr.initialValue !== undefined) {
          map[attr.name.toUpperCase()] = this._parseSimpleLiteral(
            attr.initialValue,
          );
        }
      }
      this.constantsCache[obj.name.toUpperCase()] = map;
    }
  }

  _parseSimpleLiteral(raw) {
    const s = String(raw || "").trim();
    if (
      (s.startsWith("'") && s.endsWith("'")) ||
      (s.startsWith("`") && s.endsWith("`"))
    ) {
      return s.slice(1, -1).replace(/''/g, "'");
    }
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (/^ABAP_TRUE$/i.test(s)) return "X";
    if (/^ABAP_FALSE$/i.test(s)) return "";
    return s;
  }

  defaultValueForType(typeName) {
    const u = String(typeName || "")
      .toUpperCase()
      .trim();
    if (
      !u ||
      u === "ANY" ||
      u === "CLIKE" ||
      u === "STRING" ||
      u.startsWith("CHAR") ||
      u === "TRKORR" ||
      u === "TRKORR_P" ||
      u === "PGMID" ||
      u === "TROBJTYPE" ||
      u === "TRFUNCTION" ||
      u === "MANDT" ||
      u === "TMSSYSNAM" ||
      u === "RFCDEST" ||
      u === "DEVCLASS" ||
      u === "SOBJ_NAME" ||
      u === "VERSNO" ||
      u === "PROGNAME" ||
      u === "SEOCLSNAME" ||
      u === "UNAME" ||
      u === "SYMSGTY" ||
      u === "TRATTR" ||
      u === "TRVALUE" ||
      u === "TRREF" ||
      u === "TMSDOMNAM" ||
      u === "D" ||
      u === "T"
    ) {
      return "";
    }
    if (
      u === "I" ||
      u === "INT4" ||
      u === "INT8" ||
      u === "P" ||
      u === "F" ||
      u === "DECFLOAT34"
    )
      return 0;
    if (
      u === "STRING_TABLE" ||
      u === "INT4_TABLE" ||
      u === "TRKORRS" ||
      u === "BAL_T_LOGH" ||
      u.includes("TABLE OF") ||
      u.startsWith("RANGE OF")
    )
      return [];
    if (u.startsWith("REF TO ")) return null;

    const ddic = this.model?.ddic?.[u];
    if (ddic) {
      if (ddic.kind === "TTYP") return [];
      if (ddic.kind === "TABL" || ddic.kind === "STRU") {
        const obj = {};
        for (const f of ddic.fields || []) {
          obj[f.name.toUpperCase()] = this.defaultValueForType(
            f.rollname || f.datatype,
          );
        }
        return obj;
      }
      if (ddic.kind === "DTEL") {
        return this.defaultValueForType(ddic.domain);
      }
      if (ddic.kind === "DOMA") {
        const dt = (ddic.datatype || "").toUpperCase();
        if (
          [
            "INT1",
            "INT2",
            "INT4",
            "INT8",
            "DEC",
            "FLTP",
            "QUAN",
            "CURR",
          ].includes(dt)
        )
          return 0;
        return "";
      }
    }
    return "";
  }

  /* =====================================================================
     PUBLIC ENTRY POINT: EXECUTE ANY METHOD ON ANY CLASS
     ===================================================================== */
  executeMethod({ className, methodName, inputs = {}, instanceAttrs = null }) {
    const t0 = nowMs();
    this.steps = 0;
    this.callDepth = 0;
    this.callTrace = [];
    this.logs = [];
    this.externalCalls = [];
    this.writeOutput = [];
    this.alvOutputs = [];
    this.sy = this._defaultSy();
    this.db.clearRunTraces();

    const clsUp = String(className || "").toUpperCase();
    const methUp = String(methodName || "").toUpperCase();
    const cls = this.model?.oo?.[clsUp];
    if (!cls) {
      return {
        ok: false,
        error: `Class ${clsUp} not found in loaded repository.`,
        durationMs: 0,
      };
    }
    const meth = this._findMethod(clsUp, methUp);
    if (!meth) {
      return {
        ok: false,
        error: `Method ${clsUp}=>${methUp} not found.`,
        durationMs: 0,
      };
    }

    let instance = null;
    if (meth.level !== "Static Method") {
      instance = this.instantiateClass(clsUp, {});
      if (instanceAttrs)
        Object.assign(instance.attrs, normalizeRowKeys(instanceAttrs));
    }

    try {
      const result = this._invokeMethod({
        className: clsUp,
        methodName: meth.name,
        instance,
        args: normalizeRowKeys(inputs),
      });
      this._flushAppLogs();
      recordRunMetrics(this.db, {
        sqlTrace: this.db.sqlTrace,
        callTrace: this.callTrace,
      });
      return {
        ok: true,
        className: clsUp,
        methodName: meth.name,
        returning: result.returning,
        exporting: result.exporting,
        changing: result.changing,
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        steps: this.steps,
        callTrace: this.callTrace,
        sqlTrace: [...this.db.sqlTrace],
        mutations: [...this.db.mutations],
        httpTrace: [...this.db.httpTrace],
        externalCalls: [...this.externalCalls],
        writeOutput: [...this.writeOutput],
        alvOutputs: [...this.alvOutputs],
        logs: [...this.logs],
      };
    } catch (err) {
      this._flushAppLogs();
      if (
        err instanceof FlowSignal &&
        (err.kind === "EXCEPTION" || err.kind === "MESSAGE_CANCEL")
      ) {
        const excObj = err.payload;
        let errText = "";
        if (err.kind === "MESSAGE_CANCEL") {
          errText = String(
            excObj?.message || "Cancelled via MESSAGE ... RAISING cancel",
          );
        } else if (excObj?.__abapObj) {
          try {
            const tr = this._invokeMethod({
              className: excObj.className,
              methodName: "IF_MESSAGE~GET_TEXT",
              instance: excObj,
              args: {},
            });
            errText =
              tr.returning || excObj.attrs.MV_MESSAGE || excObj.className;
          } catch {
            errText = excObj.attrs?.MV_MESSAGE || excObj.className;
          }
        } else {
          errText = String(excObj || "ABAP Exception raised");
        }
        const excType =
          err.kind === "MESSAGE_CANCEL"
            ? "RAISING CANCEL (BAdI Block)"
            : excObj?.className || "CX_ROOT";
        this._recordDump(excType, `${clsUp}=>${meth.name}`, errText);
        return {
          ok: false,
          abapException: true,
          exceptionType: excType,
          exceptionAttrs: excObj?.attrs ? deepClone(excObj.attrs) : null,
          error: errText,
          sy: { ...this.sy },
          durationMs: +(nowMs() - t0).toFixed(2),
          steps: this.steps,
          callTrace: this.callTrace,
          sqlTrace: [...this.db.sqlTrace],
          mutations: [...this.db.mutations],
          httpTrace: [...this.db.httpTrace],
          logs: [...this.logs],
        };
      }
      this._recordDump(
        "RUNTIME_ERROR",
        `${clsUp}=>${meth.name}`,
        err.message || String(err),
      );
      return {
        ok: false,
        error: err.message || String(err),
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        steps: this.steps,
        callTrace: this.callTrace,
        sqlTrace: [...this.db.sqlTrace],
        mutations: [...this.db.mutations],
        httpTrace: [...this.db.httpTrace],
        externalCalls: [...this.externalCalls],
        writeOutput: [...this.writeOutput],
        alvOutputs: [...this.alvOutputs],
        logs: [...this.logs],
      };
    }
  }

  _recordDump(exceptionType, source, error) {
    if (!this.db) return;
    if (!this.db.runtimeDumps) this.db.runtimeDumps = [];
    this.db.runtimeDumps.unshift({
      exceptionType,
      source,
      error,
      sySubrc: this.sy?.SUBRC ?? 0,
      callTrace: [...this.callTrace],
      timestamp: new Date().toLocaleTimeString(),
    });
    if (this.db.runtimeDumps.length > 50) this.db.runtimeDumps.length = 50;
  }

  _flushAppLogs() {
    if (!this.db || !this.logs.length) return;
    if (!this.db.appLogs) this.db.appLogs = [];
    const ts = new Date().toLocaleTimeString();
    for (const l of this.logs) {
      this.db.appLogs.unshift({ ...l, timestamp: ts });
    }
    if (this.db.appLogs.length > 200) this.db.appLogs.length = 200;
  }

  /**
   * Execute an SE38 Executable Program (PROG) with Selection Screen parameters.
   */
  executeProgram({ progName, params = {} }) {
    const t0 = nowMs();
    this.steps = 0;
    this.callDepth = 0;
    this.callTrace = [];
    this.logs = [];
    this.externalCalls = [];
    this.writeOutput = [];
    this.alvOutputs = [];
    this.sy = this._defaultSy();
    this.db.clearRunTraces();

    const up = String(progName || "").toUpperCase();
    const prog = this.model?.oo?.[up];
    if (!prog || prog.kind !== "PROG") {
      return {
        ok: false,
        error: `Program ${up} not found.`,
        durationMs: 0,
        writeOutput: [],
      };
    }
    const locals = normalizeRowKeys(params);
    // Strip declarative REPORT / PARAMETERS / SELECT-OPTIONS / START-OF-SELECTION lines and run body
    const execLines = (prog.fullSource || "").split(/\r?\n/).filter((ln) => {
      const t = ln.trim().toUpperCase();
      return !/^(REPORT|PROGRAM|TABLES|PARAMETERS|SELECT-OPTIONS|START-OF-SELECTION|END-OF-SELECTION|INITIALIZATION)\b/.test(
        t,
      );
    });
    const ctx = {
      className: up,
      methodName: "START-OF-SELECTION",
      instance: null,
      locals,
      fieldSymbols: {},
      forms: {},
      params: [],
      supplied: new Set(Object.keys(locals)),
    };
    try {
      this._execBlock(parseMethodBlocks(execLines.join("\n")), ctx);
      this._flushAppLogs();
      recordRunMetrics(this.db, {
        sqlTrace: this.db.sqlTrace,
        callTrace: this.callTrace,
      });
      return {
        ok: true,
        progName: up,
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        steps: this.steps,
        sqlTrace: [...this.db.sqlTrace],
        mutations: [...this.db.mutations],
        writeOutput: [...this.writeOutput],
        alvOutputs: [...this.alvOutputs],
        logs: [...this.logs],
      };
    } catch (err) {
      this._flushAppLogs();
      const msg =
        err instanceof FlowSignal
          ? err.payload?.message || err.kind
          : err.message || String(err);
      if (err instanceof FlowSignal && err.kind === "RETURN") {
        return {
          ok: true,
          progName: up,
          sy: { ...this.sy },
          durationMs: +(nowMs() - t0).toFixed(2),
          steps: this.steps,
          sqlTrace: [...this.db.sqlTrace],
          mutations: [...this.db.mutations],
          writeOutput: [...this.writeOutput],
          alvOutputs: [...this.alvOutputs],
          logs: [...this.logs],
        };
      }
      this._recordDump("PROG_RUNTIME_ERROR", up, msg);
      return {
        ok: false,
        progName: up,
        error: msg,
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        sqlTrace: [...this.db.sqlTrace],
        mutations: [...this.db.mutations],
        writeOutput: [...this.writeOutput],
        logs: [...this.logs],
      };
    }
  }

  /**
   * Execute an SE37 Function Module (repo ABAP FM or declarative seed mock).
   */
  executeFunctionModule({ fmName, inputs = {} }) {
    const t0 = nowMs();
    this.steps = 0;
    this.callDepth = 0;
    this.callTrace = [];
    this.logs = [];
    this.externalCalls = [];
    this.writeOutput = [];
    this.sy = this._defaultSy();
    this.db.clearRunTraces();

    const up = String(fmName || "").toUpperCase();
    const normIn = normalizeRowKeys(inputs);
    const repoFm = this.model?.functionModules?.[up];
    if (repoFm && repoFm.code) {
      const locals = deepClone(normIn);
      const fmCtx = {
        className: repoFm.fugr || up,
        methodName: up,
        instance: null,
        locals,
        fieldSymbols: {},
        forms: {},
        params: repoFm.parameters || [],
        supplied: new Set(Object.keys(locals)),
      };
      try {
        this._execBlock(parseMethodBlocks(repoFm.code), fmCtx);
      } catch (err) {
        if (!(err instanceof FlowSignal && err.kind === "RETURN")) {
          this._flushAppLogs();
          const msg =
            err instanceof FlowSignal
              ? err.payload?.message || err.kind
              : err.message || String(err);
          this._recordDump("FM_RUNTIME_ERROR", `FM:${up}`, msg);
          return {
            ok: false,
            error: msg,
            sy: { ...this.sy },
            durationMs: +(nowMs() - t0).toFixed(2),
            exporting: {},
            changing: {},
            tables: {},
            writeOutput: [...this.writeOutput],
          };
        }
      }
      this._flushAppLogs();
      const exporting = {},
        changing = {},
        tables = {};
      for (const p of repoFm.parameters || []) {
        if (p.kind === "EXPORTING") exporting[p.name] = locals[p.name];
        else if (p.kind === "CHANGING") changing[p.name] = locals[p.name];
        else if (p.kind === "TABLES") tables[p.name] = locals[p.name];
      }
      if (!Object.keys(exporting).length) {
        for (const [k, v] of Object.entries(locals)) {
          if (!(k in normIn)) exporting[k] = v;
        }
      }
      return {
        ok: true,
        fmName: up,
        exporting,
        changing,
        tables,
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        sqlTrace: [...this.db.sqlTrace],
        mutations: [...this.db.mutations],
        writeOutput: [...this.writeOutput],
        logs: [...this.logs],
      };
    }
    const mockRes = this.db.executeMockFunctionModule(up, normIn);
    if (mockRes) {
      this.sy.SUBRC = mockRes.subrc;
      if (mockRes.log) this.logs.push(mockRes.log);
      this._flushAppLogs();
      recordRunMetrics(this.db, {
        sqlTrace: this.db.sqlTrace,
        callTrace: this.callTrace,
      });
      return {
        ok: true,
        fmName: up,
        exporting: mockRes.importing,
        changing: mockRes.changing,
        tables: mockRes.tables,
        sy: { ...this.sy },
        durationMs: +(nowMs() - t0).toFixed(2),
        sqlTrace: [],
        mutations: [],
        writeOutput: [],
        logs: [...this.logs],
      };
    }
    return {
      ok: false,
      error: `Function Module ${up} not found in repository or seed mocks.`,
      durationMs: 0,
    };
  }

  /**
   * Run ABAP Unit Test classes & FOR TESTING methods (Ctrl+Shift+F10).
   * Supports class_setup -> (setup -> test -> teardown) -> class_teardown lifecycle
   * and isolates each test suite with a HanaDB table snapshot.
   */
  runUnitTests({ className = "" } = {}) {
    const t0 = nowMs();
    const targetUp = String(className || "").toUpperCase();
    const candidates = Object.values(this.model?.oo || []).filter((o) => {
      if (o.kind !== "CLAS") return false;
      if (targetUp && o.name !== targetUp) return false;
      return o.forTesting || (o.methods || []).some((m) => m.forTesting);
    });

    const suites = [];
    let total = 0,
      passed = 0,
      failed = 0;

    for (const cls of candidates) {
      const testMethods = (cls.methods || []).filter(
        (m) => m.forTesting && m.code,
      );
      if (!testMethods.length) continue;

      const dbSnap = deepClone(this.db.tables);
      const suiteRes = { className: cls.name, methods: [] };

      const runLifecycle = (mName, inst) => {
        const m = this._findMethod(cls.name, mName);
        if (m && m.code) {
          this._invokeMethod({
            className: cls.name,
            methodName: m.name,
            instance: inst,
            args: {},
          });
        }
      };

      try {
        runLifecycle("CLASS_SETUP", null);
      } catch (err) {
        // Record class_setup failure on all tests in suite
        for (const tm of testMethods) {
          total++;
          failed++;
          suiteRes.methods.push({
            methodName: tm.name,
            passed: false,
            durationMs: 0,
            assertions: 0,
            error: `CLASS_SETUP failed: ${err.message || err}`,
          });
        }
        suites.push(suiteRes);
        this.db.tables = dbSnap;
        continue;
      }

      for (const tm of testMethods) {
        total++;
        const mt0 = nowMs();
        this.steps = 0;
        this.callDepth = 0;
        this.callTrace = [];
        this.logs = [];
        this.writeOutput = [];
        this.sy = this._defaultSy();
        this._unitAssertions = 0;
        const inst = this.instantiateClass(cls.name, {});
        let ok = true,
          errMsg = "";
        try {
          runLifecycle("SETUP", inst);
          this._invokeMethod({
            className: cls.name,
            methodName: tm.name,
            instance: inst,
            args: {},
          });
        } catch (err) {
          ok = false;
          if (err instanceof FlowSignal && err.kind === "EXCEPTION") {
            errMsg =
              err.payload?.attrs?.MV_MESSAGE ||
              err.payload?.className ||
              String(err.payload || "Assertion failed");
          } else {
            errMsg = err.message || String(err);
          }
        } finally {
          try {
            runLifecycle("TEARDOWN", inst);
          } catch {}
        }
        if (ok) passed++;
        else failed++;
        suiteRes.methods.push({
          methodName: tm.name,
          passed: ok,
          durationMs: +(nowMs() - mt0).toFixed(2),
          assertions: this._unitAssertions || 0,
          error: errMsg,
        });
      }

      try {
        runLifecycle("CLASS_TEARDOWN", null);
      } catch {}
      this.db.tables = dbSnap;
      suites.push(suiteRes);
    }

    return {
      total,
      passed,
      failed,
      durationMs: +(nowMs() - t0).toFixed(2),
      suites,
    };
  }

  instantiateClass(className, ctorArgs = {}) {
    const clsUp = String(className || "").toUpperCase();
    const cls = this.model?.oo?.[clsUp];
    const obj = { __abapObj: true, className: clsUp, attrs: {} };
    if (cls) {
      for (const a of cls.attributes || []) {
        if (a.level !== "Constant") {
          obj.attrs[a.name.toUpperCase()] = a.initialValue
            ? this._parseSimpleLiteral(a.initialValue)
            : this.defaultValueForType(
                a.typing === "TYPE REF TO" ? `REF TO ${a.type}` : a.type,
              );
        }
      }
      const ctor = this._findMethod(clsUp, "CONSTRUCTOR");
      if (ctor && ctor.code) {
        this._invokeMethod({
          className: clsUp,
          methodName: "CONSTRUCTOR",
          instance: obj,
          args: ctorArgs,
        });
      }
    }
    return obj;
  }

  _findMethod(className, methodName) {
    let curClsName = String(className || "").toUpperCase();
    const target = String(methodName || "").toUpperCase();
    const visited = new Set();

    while (curClsName && !visited.has(curClsName)) {
      visited.add(curClsName);
      const cls = this.model?.oo?.[curClsName];
      if (!cls) break;
      const exact = cls.methods.find((m) => m.name === target);
      if (exact) return exact;
      // Match interface-qualified method (e.g. GET_PULL_REQUEST -> ZIF_ADO_GIT_CLIENT~GET_PULL_REQUEST)
      const intfMatch = cls.methods.find((m) => m.name.endsWith("~" + target));
      if (intfMatch) return intfMatch;
      // Match unqualified when target is qualified
      if (target.includes("~")) {
        const short = target.split("~").pop();
        const shortMatch = cls.methods.find((m) => m.name === short);
        if (shortMatch) return shortMatch;
      }
      curClsName = cls.superclass;
    }
    return null;
  }

  _getMethodAst(className, method) {
    const key = `${className}::${method.name}`;
    if (!this.astCache.has(key)) {
      this.astCache.set(key, parseMethodBlocks(method.code || ""));
    }
    return this.astCache.get(key);
  }

  _resolveSignatureParams(className, method) {
    if (method.parameters && method.parameters.length) return method.parameters;
    // If interface method implementation (e.g. ZIF_...~METH or IF_EX_CTS_REQUEST_CHECK~CHECK_BEFORE_RELEASE)
    if (method.name.includes("~")) {
      const [intfName, mShort] = method.name.split("~");
      const intf = this.model?.oo?.[intfName];
      const im = intf?.methods?.find((m) => m.name === mShort);
      if (im?.parameters?.length) return im.parameters;
      if (
        intfName === "IF_EX_CTS_REQUEST_CHECK" &&
        mShort === "CHECK_BEFORE_RELEASE"
      ) {
        return [
          { name: "REQUEST", kind: "IMPORTING", type: "TRKORR" },
          { name: "TYPE", kind: "IMPORTING", type: "TRFUNCTION" },
          { name: "OWNER", kind: "IMPORTING", type: "UNAME", optional: true },
        ];
      }
      if (
        intfName === "IF_MESSAGE" &&
        (mShort === "GET_TEXT" || mShort === "GET_LONGTEXT")
      ) {
        return [{ name: "RESULT", kind: "RETURNING", type: "STRING" }];
      }
    }
    return [];
  }

  _invokeMethod({
    className,
    methodName,
    instance = null,
    args = {},
    suppliedSet = null,
  }) {
    if (++this.callDepth > MAX_CALL_DEPTH) {
      throw new Error(
        `Maximum ABAP call stack depth (${MAX_CALL_DEPTH}) exceeded at ${className}=>${methodName}.`,
      );
    }
    const t0 = nowMs();

    // Handle built-in SAP standard classes
    const builtin = this._tryBuiltinClassMethod(
      className,
      methodName,
      instance,
      args,
    );
    if (builtin !== undefined) {
      this.callDepth--;
      return builtin;
    }

    const meth = this._findMethod(className, methodName);
    if (!meth || !meth.code) {
      this.callDepth--;
      return { returning: "", exporting: {}, changing: {} };
    }

    const params = this._resolveSignatureParams(className, meth);
    const locals = {};
    const supplied =
      suppliedSet || new Set(Object.keys(args).map((k) => k.toUpperCase()));

    // Handle single positional unnamed argument (passed as __POS_0)
    if (args.__POS_0 !== undefined) {
      const impParams = params.filter((p) => p.kind === "IMPORTING");
      if (impParams.length >= 1) {
        args[impParams[0].name] = args.__POS_0;
        supplied.add(impParams[0].name);
      }
    }

    for (const p of params) {
      if (args[p.name] !== undefined) {
        locals[p.name] = deepClone(args[p.name]);
      } else if (p.default) {
        locals[p.name] = this.evalExpr(p.default, {
          locals: {},
          instance: null,
          className,
          supplied: new Set(),
        });
      } else {
        locals[p.name] = this.defaultValueForType(
          p.typing === "TYPE REF TO" ? `REF TO ${p.type}` : p.type,
        );
      }
    }
    if (!params.length) {
      for (const [k, v] of Object.entries(args)) {
        if (k !== "__POS_0") locals[k.toUpperCase()] = deepClone(v);
      }
    }

    const ctx = {
      className,
      methodName: meth.name,
      instance,
      locals,
      fieldSymbols: {}, // '<FS>' -> { get, set }
      forms: {},
      params,
      supplied,
    };
    const ast = this._getMethodAst(className, meth);
    const traceEntry = {
      depth: this.callDepth - 1,
      target: `${className}=>${meth.name}`,
      status: "OK",
      durationMs: 0,
    };
    this.callTrace.push(traceEntry);

    try {
      this._execBlock(ast, ctx);
    } catch (sig) {
      if (sig instanceof FlowSignal && sig.kind === "RETURN") {
        // Normal method return
      } else {
        traceEntry.status = sig instanceof FlowSignal ? sig.kind : "ERROR";
        traceEntry.durationMs = +(nowMs() - t0).toFixed(2);
        this.callDepth--;
        throw sig;
      }
    }

    traceEntry.durationMs = +(nowMs() - t0).toFixed(2);
    const retParam = params.find((p) => p.kind === "RETURNING");
    const exporting = {};
    const changing = {};
    for (const p of params) {
      if (p.kind === "EXPORTING") exporting[p.name] = locals[p.name];
      if (p.kind === "CHANGING") changing[p.name] = locals[p.name];
    }
    if (!params.length) {
      for (const [k, v] of Object.entries(locals)) {
        if (/^(ER_|ET_|ES_|EV_)/.test(k)) exporting[k] = v;
      }
    }

    this.callDepth--;
    return {
      returning: retParam ? locals[retParam.name] : undefined,
      exporting,
      changing,
    };
  }

  /* =====================================================================
     BUILT-IN SAP SYSTEM CLASSES (/UI2/CL_JSON, CL_HTTP_CLIENT, CL_OO_*)
     ===================================================================== */
  _tryBuiltinClassMethod(className, methodName, instance, args) {
    const cls = String(className || "").toUpperCase();
    const m = String(methodName || "").toUpperCase();

    if (m === "COPY_DATA_TO_REF") {
      return {
        returning: undefined,
        exporting: {},
        changing: { CR_DATA: deepClone(args.IS_DATA) },
      };
    }

    // /UI2/CL_JSON
    if (cls === "/UI2/CL_JSON") {
      if (m === "SERIALIZE") {
        const data = args.DATA !== undefined ? args.DATA : args.__POS_0;
        const pretty = String(args.PRETTY_NAME || "none").toLowerCase();
        const compress = args.COMPRESS === "X" || args.COMPRESS === true;
        return {
          returning: serializeAbapToJson(data, {
            camelCase: pretty.includes("camel"),
            compress,
          }),
          exporting: {},
          changing: {},
        };
      }
      if (m === "DESERIALIZE") {
        const raw = args.JSON || "";
        let parsed = {};
        try {
          parsed = JSON.parse(raw);
        } catch {
          parsed = {};
        }
        const updated = deserializeJsonToAbap(parsed, args.DATA);
        return {
          returning: undefined,
          exporting: {},
          changing: { DATA: updated },
        };
      }
    }

    // CL_ABAP_TYPEDESCR / CL_ABAP_STRUCTDESCR / CL_ABAP_TABLEDESCR (RTTI Reflection)
    if (
      cls === "CL_ABAP_TYPEDESCR" ||
      cls === "CL_ABAP_STRUCTDESCR" ||
      cls === "CL_ABAP_TABLEDESCR"
    ) {
      if (m === "DESCRIBE_BY_DATA") {
        const data = args.P_DATA !== undefined ? args.P_DATA : args.__POS_0;
        const comps =
          data && typeof data === "object" && !Array.isArray(data)
            ? Object.keys(data).map((k) => ({
                NAME: k.toUpperCase(),
                TYPE_KIND: typeof data[k] === "number" ? "I" : "C",
              }))
            : [];
        const relName = Array.isArray(data)
          ? "STANDARD_TABLE"
          : data && typeof data === "object"
            ? "STRUCTURE"
            : typeof data === "number"
              ? "I"
              : "STRING";
        return {
          returning: {
            __abapObj: true,
            className: "CL_ABAP_RTTI_DESCR",
            attrs: { RELATIVE_NAME: relName, COMPONENTS: comps },
          },
          exporting: {},
          changing: {},
        };
      }
      if (m === "DESCRIBE_BY_NAME") {
        const nm = String(
          args.P_NAME !== undefined ? args.P_NAME : args.__POS_0 || "",
        ).toUpperCase();
        const dd = this.model?.ddic?.[nm];
        const comps = (dd?.fields || []).map((f) => ({
          NAME: f.name.toUpperCase(),
          TYPE_KIND: f.datatype || "C",
        }));
        return {
          returning: {
            __abapObj: true,
            className: "CL_ABAP_RTTI_DESCR",
            attrs: { RELATIVE_NAME: nm, COMPONENTS: comps },
          },
          exporting: {},
          changing: {},
        };
      }
    }
    if (cls === "CL_ABAP_RTTI_DESCR" && instance) {
      if (m === "GET_RELATIVE_NAME")
        return {
          returning: instance.attrs.RELATIVE_NAME || "",
          exporting: {},
          changing: {},
        };
      if (m === "GET_COMPONENTS" || m === "COMPONENTS")
        return {
          returning: deepClone(instance.attrs.COMPONENTS || []),
          exporting: {},
          changing: {},
        };
    }

    // CL_SALV_TABLE (SAP ALV Grid Display)
    if (cls === "CL_SALV_TABLE") {
      if (m === "FACTORY") {
        const rows = Array.isArray(args.T_TABLE) ? deepClone(args.T_TABLE) : [];
        const salvObj = {
          __abapObj: true,
          className: "CL_SALV_TABLE",
          attrs: { _ROWS: rows, _TITLE: "ALV Grid Output" },
        };
        return {
          returning: undefined,
          exporting: { R_SALV_TABLE: salvObj },
          changing: { T_TABLE: rows },
        };
      }
      if (m === "DISPLAY" && instance) {
        const rows = Array.isArray(instance.attrs._ROWS)
          ? instance.attrs._ROWS
          : [];
        const cols =
          rows.length && typeof rows[0] === "object"
            ? Object.keys(rows[0])
            : ["VALUE"];
        this.alvOutputs.push({
          title: instance.attrs._TITLE || "ALV Grid Output",
          columns: cols,
          rows: deepClone(rows),
        });
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (
        m === "GET_FUNCTIONS" ||
        m === "GET_COLUMNS" ||
        m === "GET_DISPLAY_SETTINGS"
      ) {
        return {
          returning: {
            __abapObj: true,
            className: "CL_SALV_HELPER",
            attrs: { _PARENT: instance },
          },
          exporting: {},
          changing: {},
        };
      }
    }
    if (cls === "CL_SALV_HELPER" && instance) {
      if (m === "SET_LIST_HEADER" && instance.attrs._PARENT) {
        instance.attrs._PARENT.attrs._TITLE = String(
          args.VALUE ?? args.__POS_0 ?? "ALV Grid Output",
        );
      }
      return { returning: undefined, exporting: {}, changing: {} };
    }

    // CL_ABAP_UNIT_ASSERT
    if (cls === "CL_ABAP_UNIT_ASSERT") {
      const failAssert = (msg) => {
        throw new FlowSignal("EXCEPTION", {
          __abapObj: true,
          className: "CX_AUNIT_ASSERT",
          attrs: { MV_MESSAGE: msg },
        });
      };
      const act = args.ACT !== undefined ? args.ACT : args.__POS_0;
      const exp = args.EXP;
      const customMsg = args.MSG ? ` (${args.MSG})` : "";
      this._unitAssertions = (this._unitAssertions || 0) + 1;
      if (m === "ASSERT_EQUALS") {
        if (!this._eq(act, exp))
          failAssert(
            `ASSERT_EQUALS failed: expected ${JSON.stringify(exp)}, got ${JSON.stringify(act)}${customMsg}`,
          );
      } else if (m === "ASSERT_DIFFERS") {
        if (this._eq(act, exp))
          failAssert(
            `ASSERT_DIFFERS failed: both values equal ${JSON.stringify(act)}${customMsg}`,
          );
      } else if (m === "ASSERT_TRUE") {
        if (!(act === "X" || act === true))
          failAssert(
            `ASSERT_TRUE failed: got ${JSON.stringify(act)}${customMsg}`,
          );
      } else if (m === "ASSERT_FALSE") {
        if (act === "X" || act === true)
          failAssert(
            `ASSERT_FALSE failed: got ${JSON.stringify(act)}${customMsg}`,
          );
      } else if (m === "ASSERT_INITIAL") {
        if (!isInitial(act))
          failAssert(
            `ASSERT_INITIAL failed: got ${JSON.stringify(act)}${customMsg}`,
          );
      } else if (m === "ASSERT_NOT_INITIAL") {
        if (isInitial(act))
          failAssert(`ASSERT_NOT_INITIAL failed: value is initial${customMsg}`);
      } else if (m === "ASSERT_BOUND") {
        if (!act || !act.__abapObj)
          failAssert(`ASSERT_BOUND failed: reference is not bound${customMsg}`);
      } else if (m === "ASSERT_NOT_BOUND") {
        if (act && act.__abapObj)
          failAssert(`ASSERT_NOT_BOUND failed: reference is bound${customMsg}`);
      } else if (m === "ASSERT_SUBRC") {
        const expectedSubrc = exp !== undefined ? Number(exp) : 0;
        const actualSubrc =
          args.ACT !== undefined
            ? Number(args.ACT)
            : Number(this.sy.SUBRC || 0);
        if (actualSubrc !== expectedSubrc)
          failAssert(
            `ASSERT_SUBRC failed: expected ${expectedSubrc}, got ${actualSubrc}${customMsg}`,
          );
      } else if (m === "FAIL") {
        failAssert(args.MSG || "CL_ABAP_UNIT_ASSERT=>FAIL called");
      }
      return { returning: undefined, exporting: {}, changing: {} };
    }

    // CL_OSQL_TEST_ENVIRONMENT
    if (cls === "CL_OSQL_TEST_ENVIRONMENT") {
      if (m === "CREATE") {
        const snapshot = deepClone(this.db.tables);
        const depList = Array.isArray(args.I_DEPENDENCY_LIST)
          ? args.I_DEPENDENCY_LIST
          : [];
        return {
          returning: {
            __abapObj: true,
            className: "IF_OSQL_TEST_ENVIRONMENT",
            attrs: { _SNAPSHOT: snapshot, _DEPS: depList },
          },
          exporting: {},
          changing: {},
        };
      }
    }
    if (cls === "IF_OSQL_TEST_ENVIRONMENT" && instance) {
      if (m === "INSERT_TEST_DATA") {
        const rows = Array.isArray(args.I_DATA) ? args.I_DATA : [];
        const dep = (instance.attrs._DEPS || [])[0];
        if (dep && rows.length) {
          for (const r of rows) this.db.modify(String(dep).toUpperCase(), r);
        }
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (m === "CLEAR_DOUBLES") {
        for (const dep of instance.attrs._DEPS || []) {
          const t = this.db.tables[String(dep).toUpperCase()];
          if (t) t.rows = [];
        }
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (m === "DESTROY") {
        if (instance.attrs._SNAPSHOT)
          this.db.tables = deepClone(instance.attrs._SNAPSHOT);
        return { returning: undefined, exporting: {}, changing: {} };
      }
    }

    // CL_OO_CLASSNAME_SERVICE
    if (cls === "CL_OO_CLASSNAME_SERVICE") {
      const name = String(args.CLSNAME || args.__POS_0 || "")
        .toUpperCase()
        .trim();
      if (m === "GET_CLASSPOOL_NAME") {
        return {
          returning: name.padEnd(30, "=") + "CP",
          exporting: {},
          changing: {},
        };
      }
      if (m === "GET_ALL_CLASS_INCLUDES") {
        return {
          returning: [name.padEnd(30, "=") + "CP"],
          exporting: {},
          changing: {},
        };
      }
      if (m === "GET_METHOD_INCLUDE") {
        const key = args.MTDKEY || args.__POS_0 || {};
        const c = String(key.CLSNAME || "")
          .toUpperCase()
          .trim();
        return {
          returning: c ? c.padEnd(30, "=") + "CP" : "",
          exporting: {},
          changing: {},
        };
      }
    }

    // CL_HTTP_UTILITY
    if (cls === "CL_HTTP_UTILITY") {
      if (m === "ESCAPE_URL") {
        const s = String(
          args.UNESCAPED !== undefined ? args.UNESCAPED : (args.__POS_0 ?? ""),
        );
        return {
          returning: encodeURIComponent(s),
          exporting: {},
          changing: {},
        };
      }
      if (m === "SET_REQUEST_URI") {
        const req = args.REQUEST;
        if (req?.attrs) req.attrs.URI = String(args.URI || "");
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (m === "ENCODE_BASE64" || m === "ENCODE_X_BASE64") {
        const s = String(
          args.UNESCAPED || args.UNENCODED || args.__POS_0 || "",
        );
        const b64 =
          typeof btoa === "function"
            ? btoa(unescape(encodeURIComponent(s)))
            : s;
        return { returning: b64, exporting: {}, changing: {} };
      }
    }

    // CL_HTTP_CLIENT & Mock Request/Response objects
    if (
      cls === "CL_HTTP_CLIENT" &&
      (m === "CREATE_BY_DESTINATION" || m === "CREATE_BY_URL")
    ) {
      const dest = String(args.DESTINATION || args.URL || "");
      const reqObj = {
        __abapObj: true,
        className: "__HTTP_REQUEST",
        attrs: { METHOD: "GET", URI: args.URL || "", BODY: "", HEADERS: {} },
      };
      const respObj = {
        __abapObj: true,
        className: "__HTTP_RESPONSE",
        attrs: { CODE: 0, REASON: "", BODY: "" },
      };
      const clientObj = {
        __abapObj: true,
        className: "__HTTP_CLIENT",
        attrs: {
          DESTINATION: dest,
          REQUEST: reqObj,
          RESPONSE: respObj,
          PROPERTYTYPE_LOGON_POPUP: 0,
          LAST_ERROR: "",
        },
      };
      this.sy.SUBRC = 0;
      return {
        returning: undefined,
        exporting: { CLIENT: clientObj },
        changing: {},
      };
    }

    if (cls === "__HTTP_REQUEST") {
      const val =
        args.__POS_0 !== undefined
          ? args.__POS_0
          : (args.DATA ?? args.VALUE ?? args.CONTENT_TYPE ?? args.METHOD ?? "");
      if (m === "SET_METHOD") instance.attrs.METHOD = String(val).toUpperCase();
      else if (m === "SET_CONTENT_TYPE")
        instance.attrs.HEADERS["Content-Type"] = String(val);
      else if (m === "SET_HEADER_FIELD")
        instance.attrs.HEADERS[String(args.NAME || "")] = String(
          args.VALUE || "",
        );
      else if (m === "SET_CDATA") instance.attrs.BODY = String(val);
      return { returning: undefined, exporting: {}, changing: {} };
    }

    if (cls === "__HTTP_CLIENT") {
      if (m === "SEND") {
        const req = instance.attrs.REQUEST.attrs;
        const res = this.db.handleMockHttp({
          destination: instance.attrs.DESTINATION,
          method: req.METHOD,
          uri: req.URI,
          body: req.BODY,
        });
        instance.attrs.RESPONSE.attrs = {
          CODE: res.status,
          REASON: res.reason,
          BODY: res.body,
        };
        this.sy.SUBRC = 0;
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (m === "RECEIVE" || m === "CLOSE") {
        this.sy.SUBRC = 0;
        return { returning: undefined, exporting: {}, changing: {} };
      }
      if (m === "GET_LAST_ERROR") {
        return {
          returning: undefined,
          exporting: { CODE: 0, MESSAGE: instance.attrs.LAST_ERROR || "" },
          changing: {},
        };
      }
    }

    if (cls === "__HTTP_RESPONSE") {
      if (m === "GET_STATUS") {
        return {
          returning: undefined,
          exporting: {
            CODE: instance.attrs.CODE,
            REASON: instance.attrs.REASON,
          },
          changing: {},
        };
      }
      if (m === "GET_CDATA") {
        return {
          returning: instance.attrs.BODY || "",
          exporting: {},
          changing: {},
        };
      }
    }

    // Exception superclass constructor / GET_TEXT fallback
    if (cls === "CX_STATIC_CHECK" || cls === "CX_ROOT") {
      if (m === "CONSTRUCTOR" && instance) {
        if (args.PREVIOUS) instance.attrs.PREVIOUS = args.PREVIOUS;
        return { returning: undefined, exporting: {}, changing: {} };
      }
    }

    return undefined;
  }

  /* =====================================================================
     STATEMENT EXECUTION
     ===================================================================== */
  _execBlock(nodes, ctx) {
    for (const node of nodes) {
      if (++this.steps > MAX_STEPS) {
        throw new Error(
          `ABAP execution aborted after ${MAX_STEPS} steps (loop safety guard).`,
        );
      }
      if (this._debugHook) this._debugHook(node, ctx);

      if (node.kind === "IF") {
        let ran = false;
        for (const br of node.branches) {
          if (this.evalCondition(br.cond, ctx)) {
            this._execBlock(br.body, ctx);
            ran = true;
            break;
          }
        }
        if (!ran && node.elseBody.length) this._execBlock(node.elseBody, ctx);
      } else if (node.kind === "CASE") {
        const val = this.evalExpr(node.expr, ctx);
        let matched = false;
        for (const c of node.cases) {
          const alts = splitByKeywordTopLevel(c.whenExpr, /\bOR\b/i);
          const pieces = [];
          let last = 0;
          for (const a of alts) {
            pieces.push(c.whenExpr.slice(last, a.index).trim());
            last = a.index + a.length;
          }
          pieces.push(c.whenExpr.slice(last).trim());
          if (pieces.some((p) => this._eq(val, this.evalExpr(p, ctx)))) {
            this._execBlock(c.body, ctx);
            matched = true;
            break;
          }
        }
        if (!matched && node.others.length) this._execBlock(node.others, ctx);
      } else if (node.kind === "LOOP") {
        this._execLoop(node, ctx);
      } else if (node.kind === "WHILE") {
        while (this.evalCondition(node.cond, ctx)) {
          if (++this.steps > MAX_STEPS)
            throw new Error("WHILE loop exceeded maximum step limit.");
          try {
            this._execBlock(node.body, ctx);
          } catch (sig) {
            if (sig instanceof FlowSignal && sig.kind === "CONTINUE") continue;
            if (sig instanceof FlowSignal && sig.kind === "EXIT") break;
            throw sig;
          }
        }
      } else if (node.kind === "DO") {
        const mTimes = node.header.match(/^DO\s+(.+?)\s+TIMES$/i);
        const maxIter = mTimes ? Number(this.evalExpr(mTimes[1], ctx)) : 1000;
        for (let i = 1; i <= maxIter; i++) {
          this.sy.INDEX = i;
          try {
            this._execBlock(node.body, ctx);
          } catch (sig) {
            if (sig instanceof FlowSignal && sig.kind === "CONTINUE") continue;
            if (sig instanceof FlowSignal && sig.kind === "EXIT") break;
            throw sig;
          }
        }
      } else if (node.kind === "TRY") {
        try {
          this._execBlock(node.tryBody, ctx);
        } catch (sig) {
          if (sig instanceof FlowSignal && sig.kind === "EXCEPTION") {
            let caught = false;
            for (const c of node.catches) {
              const mC = c.header.match(
                /^CATCH\s+([\s\S]+?)(?:\s+INTO\s+(?:DATA\(\s*([a-zA-Z0-9_]+)\s*\)|([a-zA-Z0-9_]+)))?$/i,
              );
              if (!mC) continue;
              const excTypes = mC[1].trim().toUpperCase().split(/\s+/);
              const thrownCls = sig.payload?.className || "CX_ROOT";
              if (
                excTypes.includes("CX_ROOT") ||
                excTypes.includes("CX_STATIC_CHECK") ||
                excTypes.includes(thrownCls)
              ) {
                const intoVar = (mC[2] || mC[3] || "").toUpperCase();
                if (intoVar) ctx.locals[intoVar] = sig.payload;
                this._execBlock(c.body, ctx);
                caught = true;
                break;
              }
            }
            if (!caught) {
              if (node.cleanupBody.length)
                this._execBlock(node.cleanupBody, ctx);
              throw sig;
            }
          } else {
            throw sig;
          }
        }
      } else {
        this._execStmt(node.stmt, ctx);
      }
    }
  }

  _execLoop(node, ctx) {
    // Support LOOP AT itab INTO [DATA(wa)] | ASSIGNING <fs> [FROM n] [TO m] [WHERE cond]
    const m = node.header.match(
      /^LOOP\s+AT\s+([\s\S]+?)\s+(INTO\s+(?:DATA\(\s*([a-zA-Z0-9_]+)\s*\)|([a-zA-Z0-9_]+))|ASSIGNING\s+(?:FIELD-SYMBOL\(\s*(<[a-zA-Z0-9_]+>)\s*\)|(<[a-zA-Z0-9_]+>)))([\s\S]*)$/i,
    );
    if (!m) return;
    const tbl = this.evalExpr(m[1].trim(), ctx);
    if (!Array.isArray(tbl)) return;

    const intoVar = (m[3] || m[4] || "").toUpperCase();
    const assignFs = (m[5] || m[6] || "").toUpperCase();
    const tail = (m[7] || "").trim();

    const mFrom = tail.match(/\bFROM\s+([^\s]+)/i);
    const mTo = tail.match(/\bTO\s+([^\s]+)/i);
    const mWhere = tail.match(/\bWHERE\s+([\s\S]+)$/i);
    const startIdx = mFrom
      ? Math.max(1, Number(this.evalExpr(mFrom[1], ctx)))
      : 1;
    const endIdx = mTo
      ? Math.min(tbl.length, Number(this.evalExpr(mTo[1], ctx)))
      : tbl.length;
    const whereExpr = mWhere ? mWhere[1].trim() : "";

    for (let i = startIdx - 1; i < endIdx; i++) {
      if (whereExpr) {
        const rowCtx = {
          ...ctx,
          locals: {
            ...ctx.locals,
            ...(typeof tbl[i] === "object" && tbl[i]
              ? tbl[i]
              : { TABLE_LINE: tbl[i] }),
          },
        };
        if (!this.evalCondition(whereExpr, rowCtx)) continue;
      }
      this.sy.TABIX = i + 1;
      if (assignFs) {
        const idx = i;
        ctx.fieldSymbols[assignFs] = {
          get: () => tbl[idx],
          set: (v) => {
            tbl[idx] = v;
          },
        };
      } else if (intoVar) {
        ctx.locals[intoVar] = deepClone(tbl[i]);
      }
      try {
        this._execBlock(node.body, ctx);
      } catch (sig) {
        if (sig instanceof FlowSignal && sig.kind === "CONTINUE") continue;
        if (sig instanceof FlowSignal && sig.kind === "EXIT") break;
        throw sig;
      }
    }
  }

  _execStmt(rawStmt, ctx) {
    const s = rawStmt.trim();
    const up = s.toUpperCase();
    if (!s) return;

    if (up === "RETURN") throw new FlowSignal("RETURN");
    if (up === "EXIT") throw new FlowSignal("EXIT");
    if (up === "CONTINUE") throw new FlowSignal("CONTINUE");

    // CLEAR var
    if (/^CLEAR\s+/i.test(s)) {
      const target = s.replace(/^CLEAR\s+/i, "").trim();
      const curVal = this._readLValue(target, ctx);
      const cleared = Array.isArray(curVal)
        ? []
        : typeof curVal === "number"
          ? 0
          : curVal && typeof curVal === "object" && !curVal.__abapObj
            ? this._clearStruct(curVal)
            : "";
      this._writeLValue(target, cleared, ctx);
      return;
    }

    // FIELD-SYMBOLS <fs> ... (declaration — no-op until ASSIGN)
    if (/^FIELD-SYMBOLS\b/i.test(s)) return;

    // UNASSIGN <fs>
    const mUnassign = s.match(/^UNASSIGN\s+(<[a-zA-Z0-9_]+>)$/i);
    if (mUnassign) {
      delete ctx.fieldSymbols[mUnassign[1].toUpperCase()];
      return;
    }

    // ASSIGN COMPONENT comp OF STRUCTURE struct TO <fs>
    const mAssignComp = s.match(
      /^ASSIGN\s+COMPONENT\s+([\s\S]+?)\s+OF\s+STRUCTURE\s+([\s\S]+?)\s+TO\s+(?:FIELD-SYMBOL\(\s*(<[a-zA-Z0-9_]+>)\s*\)|(<[a-zA-Z0-9_]+>))$/i,
    );
    if (mAssignComp) {
      const comp = String(
        this.evalExpr(mAssignComp[1].trim(), ctx),
      ).toUpperCase();
      const struct = this.evalExpr(mAssignComp[2].trim(), ctx);
      const fsName = (mAssignComp[3] || mAssignComp[4]).toUpperCase();
      if (struct && typeof struct === "object" && comp in struct) {
        ctx.fieldSymbols[fsName] = {
          get: () => struct[comp],
          set: (v) => {
            struct[comp] = v;
          },
        };
        this.sy.SUBRC = 0;
      } else {
        delete ctx.fieldSymbols[fsName];
        this.sy.SUBRC = 4;
      }
      return;
    }

    // ASSIGN expr TO <fs> (supports dref->* and variables)
    const mAssign = s.match(
      /^ASSIGN\s+([\s\S]+?)\s+TO\s+(?:FIELD-SYMBOL\(\s*(<[a-zA-Z0-9_]+>)\s*\)|(<[a-zA-Z0-9_]+>))$/i,
    );
    if (mAssign) {
      const srcExpr = mAssign[1].trim();
      const fsName = (mAssign[2] || mAssign[3]).toUpperCase();
      if (srcExpr.endsWith("->*")) {
        const refVal = this.evalExpr(srcExpr.slice(0, -3).trim(), ctx);
        if (refVal && refVal.__abapRef) {
          ctx.fieldSymbols[fsName] = {
            get: () => refVal.value,
            set: (v) => {
              refVal.value = v;
            },
          };
          this.sy.SUBRC = 0;
        } else {
          delete ctx.fieldSymbols[fsName];
          this.sy.SUBRC = 4;
        }
      } else {
        ctx.fieldSymbols[fsName] = {
          get: () => this._readLValue(srcExpr, ctx),
          set: (v) => this._writeLValue(srcExpr, v, ctx),
        };
        this.sy.SUBRC = 0;
      }
      return;
    }

    // CREATE DATA dref TYPE t
    const mCreateData = s.match(
      /^CREATE\s+DATA\s+([a-zA-Z0-9_-]+)\s+TYPE\s+([^\s]+)$/i,
    );
    if (mCreateData) {
      const refObj = {
        __abapRef: true,
        value: this.defaultValueForType(mCreateData[2].trim()),
      };
      this._writeLValue(mCreateData[1].trim(), refObj, ctx);
      return;
    }

    // GET REFERENCE OF var INTO dref
    const mGetRef = s.match(
      /^GET\s+REFERENCE\s+OF\s+([\s\S]+?)\s+INTO\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mGetRef) {
      const refObj = {
        __abapRef: true,
        value: this._readLValue(mGetRef[1].trim(), ctx),
      };
      this._writeLValue(mGetRef[2].trim(), refObj, ctx);
      return;
    }

    // MOVE-CORRESPONDING src TO dst
    const mMoveCorr = s.match(
      /^MOVE-CORRESPONDING\s+([\s\S]+?)\s+TO\s+([a-zA-Z0-9_<>-]+)$/i,
    );
    if (mMoveCorr) {
      const src = this.evalExpr(mMoveCorr[1].trim(), ctx);
      const dst = this._readLValue(mMoveCorr[2].trim(), ctx);
      if (src && typeof src === "object" && dst && typeof dst === "object") {
        for (const k of Object.keys(dst))
          if (src[k] !== undefined) dst[k] = deepClone(src[k]);
        this._writeLValue(mMoveCorr[2].trim(), dst, ctx);
      }
      return;
    }

    // READ TABLE itab [INDEX i | WITH KEY ...] [INTO wa | ASSIGNING <fs> | TRANSPORTING NO FIELDS]
    const mReadTab = s.match(
      /^READ\s+TABLE\s+([\s\S]+?)\s+(INDEX\s+[^\s]+|WITH\s+(?:TABLE\s+)?KEY\s+[\s\S]+?)\s+(INTO\s+(?:DATA\(\s*[a-zA-Z0-9_]+\s*\)|[a-zA-Z0-9_-]+)|ASSIGNING\s+(?:FIELD-SYMBOL\(\s*<[a-zA-Z0-9_]+>\s*\)|<[a-zA-Z0-9_]+>)|TRANSPORTING\s+NO\s+FIELDS)$/i,
    );
    if (mReadTab) {
      const itab = this.evalExpr(mReadTab[1].trim(), ctx);
      const spec = mReadTab[2].trim();
      const target = mReadTab[3].trim();
      let foundIdx = -1;
      if (Array.isArray(itab)) {
        if (/^INDEX\s+/i.test(spec)) {
          const idx =
            Number(this.evalExpr(spec.replace(/^INDEX\s+/i, "").trim(), ctx)) -
            1;
          if (idx >= 0 && idx < itab.length) foundIdx = idx;
        } else {
          const pairs = this._parseNamedAssignments(
            spec.replace(/^WITH\s+(?:TABLE\s+)?KEY\s+/i, "").trim(),
          );
          const criteria = pairs.map(([k, v]) => [k, this.evalExpr(v, ctx)]);
          foundIdx = itab.findIndex((row) =>
            criteria.every(([k, v]) =>
              this._eq(k === "TABLE_LINE" ? row : row?.[k], v),
            ),
          );
        }
      }
      if (foundIdx >= 0) {
        this.sy.SUBRC = 0;
        this.sy.TABIX = foundIdx + 1;
        if (/^INTO\s+/i.test(target)) {
          this._assignIntoTarget(
            target.replace(/^INTO\s+/i, "").trim(),
            itab[foundIdx],
            ctx,
          );
        } else if (/^ASSIGNING\s+/i.test(target)) {
          const fsM = target.match(/(<[a-zA-Z0-9_]+>)/i);
          if (fsM) {
            const idx = foundIdx;
            ctx.fieldSymbols[fsM[1].toUpperCase()] = {
              get: () => itab[idx],
              set: (v) => {
                itab[idx] = v;
              },
            };
          }
        }
      } else {
        this.sy.SUBRC = 4;
      }
      return;
    }

    // DESCRIBE TABLE itab LINES lv_n
    const mDescTab = s.match(
      /^DESCRIBE\s+TABLE\s+([\s\S]+?)\s+LINES\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mDescTab) {
      const itab = this.evalExpr(mDescTab[1].trim(), ctx);
      this._writeLValue(
        mDescTab[2].trim(),
        Array.isArray(itab) ? itab.length : 0,
        ctx,
      );
      return;
    }

    // DELETE ADJACENT DUPLICATES FROM itab [COMPARING ...]
    const mDelDup = s.match(
      /^DELETE\s+ADJACENT\s+DUPLICATES\s+FROM\s+([a-zA-Z0-9_-]+)(?:\s+COMPARING\s+([\s\S]+))?$/i,
    );
    if (mDelDup) {
      const itab = this._readLValue(mDelDup[1].trim(), ctx);
      const cols =
        mDelDup[2] && !/^ALL\s+FIELDS$/i.test(mDelDup[2].trim())
          ? mDelDup[2].trim().toUpperCase().split(/\s+/)
          : null;
      if (Array.isArray(itab)) {
        const keyOf = (r) =>
          cols ? JSON.stringify(cols.map((c) => r?.[c])) : JSON.stringify(r);
        for (let i = itab.length - 1; i > 0; i--) {
          if (keyOf(itab[i]) === keyOf(itab[i - 1])) itab.splice(i, 1);
        }
      }
      return;
    }

    // DELETE itab [INDEX i | WHERE cond] (internal table, not SQL DELETE FROM)
    const mDelTab = s.match(
      /^DELETE\s+([a-zA-Z0-9_-]+)\s+(INDEX\s+[^\s]+|WHERE\s+[\s\S]+)$/i,
    );
    if (mDelTab && mDelTab[1].toUpperCase() !== "FROM") {
      const itab = this._readLValue(mDelTab[1].trim(), ctx);
      if (Array.isArray(itab)) {
        const spec = mDelTab[2].trim();
        if (/^INDEX\s+/i.test(spec)) {
          const idx =
            Number(this.evalExpr(spec.replace(/^INDEX\s+/i, "").trim(), ctx)) -
            1;
          if (idx >= 0 && idx < itab.length) itab.splice(idx, 1);
        } else {
          const w = spec.replace(/^WHERE\s+/i, "").trim();
          for (let i = itab.length - 1; i >= 0; i--) {
            const rCtx = {
              ...ctx,
              locals: {
                ...ctx.locals,
                ...(typeof itab[i] === "object" && itab[i]
                  ? itab[i]
                  : { TABLE_LINE: itab[i] }),
              },
            };
            if (this.evalCondition(w, rCtx)) itab.splice(i, 1);
          }
        }
      }
      return;
    }

    // CONCATENATE a b ... INTO dst [SEPARATED BY sep]
    const mConcat = s.match(
      /^CONCATENATE\s+([\s\S]+?)\s+INTO\s+([a-zA-Z0-9_-]+)(?:\s+SEPARATED\s+BY\s+([\s\S]+))?$/i,
    );
    if (mConcat) {
      const sep = mConcat[3]
        ? String(this.evalExpr(mConcat[3].trim(), ctx))
        : "";
      const toks =
        mConcat[1].trim().match(/'[^']*'|`[^`]*`|\|[^|]*\||[^\s]+/g) || [];
      this._writeLValue(
        mConcat[2].trim(),
        toks.map((t) => String(this.evalExpr(t, ctx) ?? "")).join(sep),
        ctx,
      );
      return;
    }

    // TRANSLATE var TO UPPER/LOWER CASE
    const mTrans = s.match(
      /^TRANSLATE\s+([a-zA-Z0-9_-]+)\s+TO\s+(UPPER|LOWER)\s+CASE$/i,
    );
    if (mTrans) {
      const cur = String(this._readLValue(mTrans[1].trim(), ctx) ?? "");
      this._writeLValue(
        mTrans[1].trim(),
        mTrans[2].toUpperCase() === "UPPER"
          ? cur.toUpperCase()
          : cur.toLowerCase(),
        ctx,
      );
      return;
    }

    // CONDENSE var [NO-GAPS]
    const mCondense = s.match(/^CONDENSE\s+([a-zA-Z0-9_-]+)(\s+NO-GAPS)?$/i);
    if (mCondense) {
      const cur = String(
        this._readLValue(mCondense[1].trim(), ctx) ?? "",
      ).trim();
      this._writeLValue(
        mCondense[1].trim(),
        mCondense[2] ? cur.replace(/\s+/g, "") : cur.replace(/\s+/g, " "),
        ctx,
      );
      return;
    }

    // ASSIGN COMPONENT <comp> OF STRUCTURE <struc> TO <fs>
    const mAssignCompDyn = s.match(
      /^ASSIGN\s+COMPONENT\s+([\s\S]+?)\s+OF\s+STRUCTURE\s+([a-zA-Z0-9_-]+)\s+TO\s+(<[a-zA-Z0-9_]+>)$/i,
    );
    if (mAssignCompDyn) {
      const compRaw = this.evalExpr(mAssignCompDyn[1].trim(), ctx);
      const strucVar = mAssignCompDyn[2].trim();
      const fsName = mAssignCompDyn[3].toUpperCase();
      const struc = this._readLValue(strucVar, ctx);
      if (struc && typeof struc === "object" && !Array.isArray(struc)) {
        const keys = Object.keys(struc);
        const targetKey =
          typeof compRaw === "number"
            ? keys[compRaw - 1]
            : String(compRaw || "").toUpperCase();
        if (targetKey && targetKey in struc) {
          ctx.fieldSymbols[fsName] = {
            get: () => struc[targetKey],
            set: (v) => {
              struc[targetKey] = v;
            },
          };
          this.sy.SUBRC = 0;
          return;
        }
      }
      delete ctx.fieldSymbols[fsName];
      this.sy.SUBRC = 4;
      return;
    }

    // COLLECT <wa> INTO <itab>
    const mCollect = s.match(
      /^COLLECT\s+([\s\S]+?)\s+INTO\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mCollect) {
      const wa = deepClone(this.evalExpr(mCollect[1].trim(), ctx));
      const itabVar = mCollect[2].trim();
      let arr = this._readLValue(itabVar, ctx);
      if (!Array.isArray(arr)) {
        arr = [];
        this._writeLValue(itabVar, arr, ctx);
      }
      if (wa && typeof wa === "object") {
        const strKeys = Object.keys(wa).filter(
          (k) => typeof wa[k] !== "number",
        );
        const numKeys = Object.keys(wa).filter(
          (k) => typeof wa[k] === "number",
        );
        const existing = arr.find((r) =>
          strKeys.every((k) => String(r[k] ?? "") === String(wa[k] ?? "")),
        );
        if (existing) {
          for (const nk of numKeys)
            existing[nk] = Number(existing[nk] || 0) + Number(wa[nk] || 0);
        } else {
          arr.push(wa);
        }
      }
      this.sy.SUBRC = 0;
      return;
    }

    // FIND [ALL OCCURRENCES OF] [REGEX|PCRE] <pat> IN <str> [MATCH COUNT <cnt>]
    const mFindRx = s.match(
      /^FIND\s+(?:(ALL\s+OCCURRENCES\s+OF|FIRST\s+OCCURRENCE\s+OF)\s+)?(?:(REGEX|PCRE)\s+)?([\s\S]+?)\s+IN\s+([a-zA-Z0-9_-]+)(?:\s+MATCH\s+COUNT\s+(?:DATA\(\s*([a-zA-Z0-9_]+)\s*\)|([a-zA-Z0-9_-]+)))?/i,
    );
    if (mFindRx) {
      const isAll = /ALL/i.test(mFindRx[1] || "");
      const isRx = Boolean(mFindRx[2]);
      const pat = String(this.evalExpr(mFindRx[3].trim(), ctx) ?? "");
      const hay = String(this._readLValue(mFindRx[4].trim(), ctx) ?? "");
      const rx = new RegExp(
        isRx ? pat : pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        isAll ? "g" : "",
      );
      const matches = hay.match(rx) || [];
      const cntTarget = mFindRx[5] || mFindRx[6];
      if (cntTarget) this._writeLValue(cntTarget, matches.length, ctx);
      this.sy.SUBRC = matches.length > 0 ? 0 : 4;
      return;
    }

    // REPLACE [ALL OCCURRENCES OF] [REGEX|PCRE] <pat> IN <str> WITH <rep>
    const mRepRx = s.match(
      /^REPLACE\s+(?:(ALL\s+OCCURRENCES\s+OF|FIRST\s+OCCURRENCE\s+OF)\s+)?(?:(REGEX|PCRE)\s+)?([\s\S]+?)\s+IN\s+([a-zA-Z0-9_-]+)\s+WITH\s+([\s\S]+)$/i,
    );
    if (mRepRx) {
      const isAll = /ALL/i.test(mRepRx[1] || "");
      const isRx = Boolean(mRepRx[2]);
      const pat = String(this.evalExpr(mRepRx[3].trim(), ctx) ?? "");
      const targetVar = mRepRx[4].trim();
      const rep = String(this.evalExpr(mRepRx[5].trim(), ctx) ?? "");
      const curStr = String(this._readLValue(targetVar, ctx) ?? "");
      const rx = new RegExp(
        isRx ? pat : pat.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        isAll ? "g" : "",
      );
      const nextStr = curStr.replace(rx, rep);
      this._writeLValue(targetVar, nextStr, ctx);
      this.sy.SUBRC = nextStr !== curStr ? 0 : 4;
      return;
    }

    // RAP EML: READ ENTITIES OF <bdef> ENTITY <ent> ... WITH <keys> RESULT [DATA(lt_res) | lt_res]
    const mEmlRead = s.match(
      /^READ\s+ENTITIES\s+OF\s+([a-zA-Z0-9_]+)(?:\s+IN\s+LOCAL\s+MODE)?\s+ENTITY\s+([a-zA-Z0-9_]+)[\s\S]*?\bWITH\s+([\s\S]+?)\s+RESULT\s+(?:DATA\(\s*([a-zA-Z0-9_]+)\s*\)|([a-zA-Z0-9_]+))/i,
    );
    if (mEmlRead) {
      const bdefName = mEmlRead[1].toUpperCase();
      const targetVar = (mEmlRead[4] || mEmlRead[5]).toUpperCase();
      const keys = this.evalExpr(mEmlRead[3].trim(), ctx);
      const bdef = this.model?.ddic?.[bdefName];
      const table = bdef?.persistentTable || bdef?.baseTable || bdefName;
      const tab = this.db.getTable(table);
      const keyArr = Array.isArray(keys) ? keys : keys ? [keys] : [];
      const matched = (tab?.rows || []).filter(
        (r) =>
          !keyArr.length ||
          keyArr.some((k) =>
            Object.entries(k).every(
              ([kf, kv]) =>
                String(r[kf.toUpperCase()] ?? "") === String(kv ?? ""),
            ),
          ),
      );
      this._writeLValue(targetVar, deepClone(matched), ctx);
      this.sy.SUBRC = matched.length ? 0 : 4;
      this.sy.DBCNT = matched.length;
      return;
    }

    // RAP EML: MODIFY ENTITIES OF <bdef> ENTITY <ent> CREATE|UPDATE|DELETE ... FROM <itab>
    const mEmlMod = s.match(
      /^MODIFY\s+ENTITIES\s+OF\s+([a-zA-Z0-9_]+)(?:\s+IN\s+LOCAL\s+MODE)?\s+ENTITY\s+([a-zA-Z0-9_]+)\s+(CREATE|UPDATE|DELETE)[\s\S]*?\bFROM\s+([\s\S]+?)(?:\s+(?:MAPPED|FAILED|REPORTED)\b|$)/i,
    );
    if (mEmlMod) {
      const bdefName = mEmlMod[1].toUpperCase();
      const op = mEmlMod[3].toUpperCase();
      const rows = this.evalExpr(mEmlMod[4].trim(), ctx);
      const bdef = this.model?.ddic?.[bdefName];
      const table = bdef?.persistentTable || bdef?.baseTable || bdefName;
      const arr = Array.isArray(rows) ? rows : rows ? [rows] : [];
      for (const r of arr) {
        if (op === "DELETE") {
          this.db.deleteRows(
            table,
            (row) =>
              Object.entries(r).every(
                ([k, v]) =>
                  String(row[k.toUpperCase()] ?? "") === String(v ?? ""),
              ),
            `EML DELETE ${table}`,
          );
        } else {
          this.db.modify(table, r, `EML ${op} ${table}`);
        }
      }
      this.sy.SUBRC = 0;
      return;
    }

    // AUTHORITY-CHECK OBJECT 'obj' ID 'f1' FIELD val1 [ID 'f2' DUMMY ...]
    if (/^AUTHORITY-CHECK\s+OBJECT\b/i.test(s)) {
      const mObj = s.match(
        /^AUTHORITY-CHECK\s+OBJECT\s+('[^']*'|\S+)([\s\S]*)$/i,
      );
      if (mObj) {
        const authObj = String(this.evalExpr(mObj[1], ctx))
          .toUpperCase()
          .trim();
        const rest = mObj[2] || "";
        const fields = {};
        const rxId = /\bID\s+('[^']*'|\S+)\s+(?:FIELD\s+('[^']*'|\S+)|DUMMY)/gi;
        let im;
        while ((im = rxId.exec(rest)) !== null) {
          const fname = String(this.evalExpr(im[1], ctx)).toUpperCase().trim();
          fields[fname] =
            im[2] !== undefined
              ? String(this.evalExpr(im[2], ctx)).toUpperCase().trim()
              : "*DUMMY*";
        }
        const prof = this.db.authProfile || { sapAll: true, objects: {} };
        let subrc = 0;
        if (!prof.sapAll || (prof.objects && authObj in prof.objects)) {
          const granted = prof.objects?.[authObj];
          if (!granted) {
            subrc = 12;
          } else {
            for (const [fn, reqVal] of Object.entries(fields)) {
              if (reqVal === "*DUMMY*") continue;
              const allowed = granted[fn] || [];
              if (!allowed.includes("*") && !allowed.includes(reqVal)) {
                subrc = 4;
                break;
              }
            }
          }
        }
        this.sy.SUBRC = subrc;
        if (subrc !== 0) {
          if (!this.db.su53Log) this.db.su53Log = [];
          this.db.su53Log.unshift({
            object: authObj,
            fields,
            subrc,
            user: this.sy.UNAME,
            source: `${ctx.className}=>${ctx.methodName}`,
            timestamp: new Date().toLocaleTimeString(),
          });
          if (this.db.su53Log.length > 50) this.db.su53Log.length = 50;
        }
      }
      return;
    }

    // ULINE / SKIP / NEW-LINE / FORMAT (ABAP List Formatting)
    if (/^ULINE\b/i.test(s)) {
      this.writeOutput.push("─".repeat(72));
      return;
    }
    if (/^NEW-LINE\b/i.test(s)) {
      this.writeOutput.push("");
      return;
    }
    if (/^SKIP\b/i.test(s)) {
      const cnt = Math.min(
        20,
        Math.max(1, Number(s.replace(/^SKIP\s*/i, "").trim()) || 1),
      );
      for (let i = 0; i < cnt; i++) this.writeOutput.push("");
      return;
    }
    if (/^FORMAT\b/i.test(s)) return;

    // WRITE [: /] expr ... (supports /, /pos(len), chained commas, and basic format suffixes)
    if (/^WRITE\b/i.test(s)) {
      const body = s.replace(/^WRITE\s*:?\s*/i, "").trim();
      const items = splitTopLevel(body, ",");
      let lineBuf = [];
      for (const rawItem of items) {
        const startsNewLine = /^\//.test(rawItem.trim());
        if (startsNewLine && lineBuf.length) {
          this.writeOutput.push(lineBuf.join(" "));
          lineBuf = [];
        }
        const cleaned = rawItem
          .replace(/^\/(?:\d+)?(?:\(\d+\))?\s*/, "")
          .replace(
            /\s+(?:COLOR\s+\S+|INTENSIFIED(?:\s+(?:ON|OFF))?|INVERSE(?:\s+(?:ON|OFF))?|NO-ZERO|NO-SIGN|LEFT-JUSTIFIED|RIGHT-JUSTIFIED|CENTERED)\b.*$/i,
            "",
          )
          .trim();
        if (cleaned) {
          const val = this.evalExpr(cleaned, ctx);
          lineBuf.push(
            typeof val === "object" && val !== null
              ? JSON.stringify(val)
              : String(val ?? ""),
          );
        }
      }
      if (lineBuf.length) this.writeOutput.push(lineBuf.join(" "));
      return;
    }

    // DATA / FINAL declaration without assignment
    const mDecl = s.match(
      /^(?:DATA|FINAL)\s+([a-zA-Z0-9_]+)\s+(TYPE\s+REF\s+TO|TYPE\s+(?:STANDARD|SORTED|HASHED)\s+TABLE\s+OF|TYPE\s+RANGE\s+OF|TYPE|LIKE)\s+([^\s]+)(.*)$/i,
    );
    if (mDecl) {
      const vname = mDecl[1].toUpperCase();
      const typing = mDecl[2].toUpperCase();
      const tname = mDecl[3].toUpperCase();
      const valM = (mDecl[4] || "").match(/\bVALUE\s+(.+)$/i);
      if (valM) ctx.locals[vname] = this.evalExpr(valM[1].trim(), ctx);
      else if (typing.includes("TABLE OF") || typing.includes("RANGE OF"))
        ctx.locals[vname] = [];
      else if (typing.includes("REF TO")) ctx.locals[vname] = null;
      else ctx.locals[vname] = this.defaultValueForType(tname);
      return;
    }

    // RAISE EXCEPTION NEW zcx_...( ... )
    const mRaise = s.match(/^RAISE\s+EXCEPTION\s+([\s\S]+)$/i);
    if (mRaise) {
      const excObj = this.evalExpr(mRaise[1].trim(), ctx);
      throw new FlowSignal("EXCEPTION", excObj);
    }

    // MESSAGE e001(zmsg) [WITH v1 v2 v3 v4] [RAISING cancel]
    const mMsgCls = s.match(
      /^MESSAGE\s+([EISWA])(\d{3})\(\s*([a-zA-Z0-9_\/]+)\s*\)(?:\s+WITH\s+([\s\S]+?))?(?:\s+RAISING\s+(\S+))?$/i,
    );
    if (mMsgCls) {
      const msgType = mMsgCls[1].toUpperCase();
      const msgNum = mMsgCls[2];
      const msgClass = mMsgCls[3].toUpperCase();
      const raising = (mMsgCls[5] || "").toUpperCase();
      const entry = this.model?.msag?.[msgClass]?.messages?.find(
        (m) => m.num === msgNum,
      );
      let msgText = entry ? entry.text : `${msgClass} ${msgNum}`;
      if (mMsgCls[4]) {
        const vals = mMsgCls[4]
          .trim()
          .split(/\s+/)
          .map((tok) => String(this.evalExpr(tok, ctx)));
        vals.forEach((v, idx) => {
          msgText = msgText.replace(new RegExp(`&${idx + 1}`, "g"), v);
        });
        let vi = 0;
        msgText = msgText.replace(/&(?!\d)/g, () => vals[vi++] ?? "");
      }
      this.logs.push({
        msgty: msgType,
        message: msgText,
        source: `${ctx.className}=>${ctx.methodName}`,
      });
      if (raising)
        throw new FlowSignal("MESSAGE_CANCEL", {
          message: msgText,
          msgType,
          raising,
        });
      return;
    }

    // MESSAGE expr TYPE 'E' RAISING cancel
    const mMsg = s.match(
      /^MESSAGE\s+([\s\S]+?)\s+TYPE\s+'([EISWA])'(?:\s+RAISING\s+(\S+))?$/i,
    );
    if (mMsg) {
      const msgText = String(this.evalExpr(mMsg[1].trim(), ctx));
      const msgType = mMsg[2].toUpperCase();
      const raising = (mMsg[3] || "").toUpperCase();
      this.logs.push({
        msgty: msgType,
        message: msgText,
        source: `${ctx.className}=>${ctx.methodName}`,
      });
      if (raising) {
        throw new FlowSignal("MESSAGE_CANCEL", {
          message: msgText,
          msgType,
          raising,
        });
      }
      return;
    }

    // GET TIME STAMP FIELD DATA(lv_ts) / lv_ts
    const mTs = s.match(
      /^GET\s+TIME\s+STAMP\s+FIELD\s+(?:DATA\(\s*([a-zA-Z0-9_]+)\s*\)|([a-zA-Z0-9_-]+))$/i,
    );
    if (mTs) {
      const target = (mTs[1] || mTs[2]).toUpperCase();
      const ts = `${this.sy.DATUM}${this.sy.UZEIT}`;
      this._writeLValue(target, ts, ctx);
      return;
    }

    // READ REPORT prog INTO itab
    const mReadRep = s.match(
      /^READ\s+REPORT\s+(.+?)\s+INTO\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mReadRep) {
      const prog = String(this.evalExpr(mReadRep[1].trim(), ctx))
        .toUpperCase()
        .trim();
      const lines = this._readReportLines(prog);
      this._writeLValue(mReadRep[2].trim(), lines, ctx);
      this.sy.SUBRC = lines.length > 0 ? 0 : 4;
      return;
    }

    // SPLIT expr AT sep INTO TABLE itab
    const mSplit = s.match(
      /^SPLIT\s+(.+?)\s+AT\s+(.+?)\s+INTO\s+TABLE\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mSplit) {
      const str = String(this.evalExpr(mSplit[1].trim(), ctx));
      const sep = String(this.evalExpr(mSplit[2].trim(), ctx));
      this._writeLValue(mSplit[3].trim(), str.split(sep), ctx);
      return;
    }

    // INSERT expr INTO TABLE itab
    const mInsTab = s.match(
      /^INSERT\s+(.+?)\s+INTO\s+TABLE\s+([a-zA-Z0-9_-]+)$/i,
    );
    if (mInsTab) {
      const val = deepClone(this.evalExpr(mInsTab[1].trim(), ctx));
      const itab = this._readLValue(mInsTab[2].trim(), ctx);
      if (Array.isArray(itab)) {
        const keyJson = JSON.stringify(val);
        if (!itab.some((x) => JSON.stringify(x) === keyJson)) itab.push(val);
      }
      this.sy.SUBRC = 0;
      return;
    }

    // APPEND expr TO itab
    const mApp = s.match(/^APPEND\s+(.+?)\s+TO\s+([a-zA-Z0-9_-]+)$/i);
    if (mApp) {
      const val = deepClone(this.evalExpr(mApp[1].trim(), ctx));
      const itab = this._readLValue(mApp[2].trim(), ctx);
      if (Array.isArray(itab)) itab.push(val);
      return;
    }

    // SORT itab BY col [DESCENDING|ASCENDING]
    const mSort = s.match(
      /^SORT\s+([a-zA-Z0-9_-]+)(?:\s+BY\s+([a-zA-Z0-9_]+)(?:\s+(DESCENDING|ASCENDING))?)?$/i,
    );
    if (mSort) {
      const itab = this._readLValue(mSort[1].trim(), ctx);
      const col = mSort[2]?.toUpperCase();
      const desc = /^DESC/i.test(mSort[3] || "");
      if (Array.isArray(itab)) {
        itab.sort((a, b) => {
          const av = col ? a?.[col] : a;
          const bv = col ? b?.[col] : b;
          const cmp = String(av ?? "").localeCompare(String(bv ?? ""));
          return desc ? -cmp : cmp;
        });
      }
      return;
    }

    // Open SQL: SELECT / MODIFY / DELETE
    if (/^SELECT\s+/i.test(s)) {
      this._execSelect(s, ctx);
      return;
    }
    if (/^MODIFY\s+([a-zA-Z0-9_]+)\s+FROM\s+@?(.+)$/i.test(s)) {
      const mMod = s.match(/^MODIFY\s+([a-zA-Z0-9_]+)\s+FROM\s+@?(.+)$/i);
      const row = this.evalExpr(mMod[2].trim(), ctx);
      const res = this.db.modify(mMod[1].toUpperCase(), row, s);
      this.sy.SUBRC = res.subrc;
      this.sy.DBCNT = res.dbcnt;
      return;
    }

    // CALL FUNCTION 'FM_NAME' ...
    if (/^CALL\s+FUNCTION\s+/i.test(s)) {
      this._execCallFunction(s, ctx);
      return;
    }

    // Compound assignment: lv_x += 1 / lv_x -= 1
    const mComp = s.match(/^([a-zA-Z0-9_\-\[\]\s]+?)\s*(\+=|-=)\s*([\s\S]+)$/);
    if (mComp) {
      const lhs = mComp[1].trim();
      const cur = Number(this._readLValue(lhs, ctx) || 0);
      const rhs = Number(this.evalExpr(mComp[3].trim(), ctx) || 0);
      this._writeLValue(lhs, mComp[2] === "+=" ? cur + rhs : cur - rhs, ctx);
      return;
    }

    // Assignment: DATA(lv_x) = expr  OR  lhs = expr
    const eqIdx = this._findTopLevelAssignEq(s);
    if (eqIdx > 0) {
      const rawLhs = s.slice(0, eqIdx).trim();
      const rhsExpr = s.slice(eqIdx + 1).trim();
      const val = this.evalExpr(rhsExpr, ctx);
      const mInl = rawLhs.match(/^(?:DATA|FINAL)\(\s*([a-zA-Z0-9_]+)\s*\)$/i);
      if (mInl) {
        ctx.locals[mInl[1].toUpperCase()] = deepClone(val);
      } else {
        this._writeLValue(rawLhs, deepClone(val), ctx);
      }
      return;
    }

    // Standalone method call (with or without CALL METHOD)
    const callStr = s.replace(/^CALL\s+METHOD\s+/i, "").trim();
    this._execCallExpression(callStr, ctx);
  }

  _clearStruct(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = Array.isArray(v)
        ? []
        : typeof v === "number"
          ? 0
          : v && typeof v === "object"
            ? this._clearStruct(v)
            : "";
    }
    return out;
  }

  _findTopLevelAssignEq(str) {
    // Only match `=` when it's an assignment (not inside parens/brackets/quotes and not `=`, `<=`, `>=`, `<>`, `=>`)
    let depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        continue;
      }
      if (!sq) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        else if (
          depth === 0 &&
          ch === "=" &&
          str[i + 1] !== ">" &&
          str[i - 1] !== "<" &&
          str[i - 1] !== ">" &&
          str[i - 1] !== "+" &&
          str[i - 1] !== "-"
        ) {
          // Ensure left side isn't a standalone method call with named params like `foo( a = 1 )`
          const lhs = str.slice(0, i).trim();
          if (
            /^(?:DATA|FINAL)\(\s*[a-zA-Z0-9_]+\s*\)$/i.test(lhs) ||
            /^[<]?[a-zA-Z0-9_>*-]+(?:\[[^\]]+\])?(?:-[a-zA-Z0-9_]+)*$/.test(lhs)
          ) {
            return i;
          }
          return -1;
        }
      }
    }
    return -1;
  }

  /* =====================================================================
     OPEN SQL STATEMENT EXECUTOR
     ===================================================================== */
  _execSelect(stmt, ctx) {
    const single = /^SELECT\s+SINGLE\s+/i.test(stmt);
    const body = stmt.replace(/^SELECT\s+(?:SINGLE\s+)?/i, "");

    const fromIdx = body.search(/\bFROM\s+/i);
    if (fromIdx < 0) return;
    const fieldsPart = body.slice(0, fromIdx).trim();
    const afterFrom = body.slice(fromIdx).replace(/^FROM\s+/i, "");

    // Extract table name
    const mTbl = afterFrom.match(/^([a-zA-Z0-9_]+)\s*([\s\S]*)$/);
    if (!mTbl) return;
    const table = mTbl[1].toUpperCase();
    let rest = mTbl[2].trim();

    // Extract INTO / APPENDING TABLE target
    let intoMode = "SCALAR_OR_STRUCT";
    let intoTarget = "";
    const mInto = rest.match(
      /\b(APPENDING\s+TABLE|INTO\s+TABLE|INTO)\s+([\s\S]+)$/i,
    );
    if (mInto) {
      const kw = mInto[1].toUpperCase().replace(/\s+/g, " ");
      intoMode = kw;
      intoTarget = mInto[2].trim();
      rest = rest.slice(0, mInto.index).trim();
    }

    // Extract ORDER BY
    let orderBy = [];
    const mOrder = rest.match(/\bORDER\s+BY\s+([\s\S]+)$/i);
    if (mOrder) {
      orderBy = mOrder[1].split(",").map((p) => {
        const toks = p.trim().split(/\s+/);
        return { field: toks[0], desc: /^DESC/i.test(toks[1] || "") };
      });
      rest = rest.slice(0, mOrder.index).trim();
    }

    // Extract FOR ALL ENTRIES IN @lt
    let faeRows = null;
    let faeVarName = "";
    const mFae = rest.match(
      /\bFOR\s+ALL\s+ENTRIES\s+IN\s+@?([a-zA-Z0-9_]+)\b/i,
    );
    if (mFae) {
      faeVarName = mFae[1].toUpperCase();
      faeRows = this._readLValue(faeVarName, ctx);
      rest = rest.replace(mFae[0], "").trim();
    }

    // Extract WHERE clause
    const whereClause = rest.replace(/^WHERE\s+/i, "").trim();

    // Aggregate check: MAX( col ) / COUNT( * )
    const aggM = fieldsPart.match(
      /^(MAX|MIN|SUM|COUNT)\s*\(\s*([a-zA-Z0-9_*]+)\s*\)$/i,
    );
    if (aggM) {
      const pred = whereClause
        ? this._compileOpenSqlWhere(whereClause, ctx)
        : null;
      const res = this.db.selectAggregate({
        table,
        fn: aggM[1],
        field: aggM[2],
        predicate: pred,
        sqlText: stmt,
      });
      this.sy.SUBRC = res.subrc;
      this.sy.DBCNT = res.dbcnt;
      this._assignIntoTarget(intoTarget, res.value, ctx);
      return;
    }

    const fields =
      fieldsPart === "*"
        ? ["*"]
        : fieldsPart
            .split(",")
            .map((f) => f.trim().toUpperCase())
            .filter(Boolean);

    let allRows = [];
    if (faeRows !== null) {
      if (!Array.isArray(faeRows) || faeRows.length === 0) {
        this.sy.SUBRC = 4;
        this.sy.DBCNT = 0;
        if (intoMode === "INTO TABLE")
          this._assignIntoTarget(intoTarget, [], ctx);
        return;
      }
      const seen = new Set();
      for (const faeRow of faeRows) {
        const faeCtx = {
          ...ctx,
          locals: { ...ctx.locals, [faeVarName]: faeRow },
        };
        const pred = whereClause
          ? this._compileOpenSqlWhere(whereClause, faeCtx, faeVarName, faeRow)
          : null;
        const r = this.db.select({
          table,
          fields,
          single: false,
          predicate: pred,
          orderBy,
          sqlText: stmt,
        });
        for (const row of r.rows) {
          const k = JSON.stringify(row);
          if (!seen.has(k)) {
            seen.add(k);
            allRows.push(row);
          }
        }
      }
      this.sy.SUBRC = allRows.length > 0 ? 0 : 4;
      this.sy.DBCNT = allRows.length;
    } else {
      const pred = whereClause
        ? this._compileOpenSqlWhere(whereClause, ctx)
        : null;
      const res = this.db.select({
        table,
        fields,
        single,
        predicate: pred,
        orderBy,
        sqlText: stmt,
      });
      allRows = res.rows;
      this.sy.SUBRC = res.subrc;
      this.sy.DBCNT = res.dbcnt;
    }

    // Assign result to target
    if (intoMode === "INTO TABLE") {
      const values =
        fields.length === 1 &&
        fields[0] !== "*" &&
        !this._isTableOfStructTarget(intoTarget)
          ? allRows.map((r) => r[fields[0]])
          : allRows;
      this._assignIntoTarget(intoTarget, values, ctx);
    } else if (intoMode === "APPENDING TABLE") {
      const cleanName = intoTarget.replace(/^@/, "").trim();
      const existing = this._readLValue(cleanName, ctx);
      const values =
        fields.length === 1 && fields[0] !== "*"
          ? allRows.map((r) => r[fields[0]])
          : allRows;
      if (Array.isArray(existing)) existing.push(...values);
    } else {
      // INTO @DATA(ls) / INTO (@DATA(a), @DATA(b)) / INTO @lv
      const row = allRows[0];
      if (!row) {
        // Ensure inline DATA(...) variables still exist with initial values on sy-subrc = 4
        this._initInlineTargetsIfMissing(intoTarget, fields, ctx);
        return;
      }
      if (intoTarget.startsWith("(") && intoTarget.endsWith(")")) {
        const targets = splitTopLevel(intoTarget.slice(1, -1), ",");
        targets.forEach((t, idx) => {
          const col = fields[idx];
          this._assignIntoTarget(t.trim(), col ? row[col] : "", ctx);
        });
      } else if (fields.length === 1 && fields[0] !== "*") {
        this._assignIntoTarget(intoTarget, row[fields[0]], ctx);
      } else {
        this._assignIntoTarget(intoTarget, row, ctx);
      }
    }
  }

  _isTableOfStructTarget(intoTarget) {
    // Inline @DATA(lt_raw) with multiple fields is always struct; single field like `SELECT trkorr` into `lt_trkorrs` is scalar
    return false;
  }

  _initInlineTargetsIfMissing(intoTarget, fields, ctx) {
    const clean = intoTarget.replace(/^\(|\)$/g, "");
    for (const part of splitTopLevel(clean, ",")) {
      const m = part.trim().match(/^@?DATA\(\s*([a-zA-Z0-9_]+)\s*\)$/i);
      if (m) {
        const v = m[1].toUpperCase();
        if (ctx.locals[v] === undefined) {
          ctx.locals[v] = fields.length === 1 && fields[0] !== "*" ? "" : {};
        }
      }
    }
  }

  _assignIntoTarget(targetExpr, value, ctx) {
    const t = targetExpr.trim().replace(/^@/, "");
    const mInl = t.match(/^DATA\(\s*([a-zA-Z0-9_]+)\s*\)$/i);
    if (mInl) {
      ctx.locals[mInl[1].toUpperCase()] = deepClone(value);
    } else {
      this._writeLValue(t, deepClone(value), ctx);
    }
  }

  _compileOpenSqlWhere(whereStr, ctx, faeVar = "", faeRow = null) {
    const resolveHost = (expr) => {
      const e = expr.trim().replace(/^@/, "");
      if (faeVar && e.toUpperCase() === `${faeVar}-TABLE_LINE`) return faeRow;
      if (faeVar && e.toUpperCase().startsWith(`${faeVar}-`)) {
        const field = e.slice(faeVar.length + 1).toUpperCase();
        return faeRow?.[field] ?? "";
      }
      return this.evalExpr(e, ctx);
    };

    const orMatches = splitByKeywordTopLevel(whereStr, /\bOR\b/i);
    const orParts = [];
    let last = 0;
    for (const m of orMatches) {
      orParts.push(whereStr.slice(last, m.index).trim());
      last = m.index + m.length;
    }
    orParts.push(whereStr.slice(last).trim());

    const orFns = orParts.map((orPart) => {
      const andMatches = splitByKeywordTopLevel(orPart, /\bAND\b/i);
      const andParts = [];
      let aLast = 0;
      for (const m of andMatches) {
        andParts.push(orPart.slice(aLast, m.index).trim());
        aLast = m.index + m.length;
      }
      andParts.push(orPart.slice(aLast).trim());

      const andFns = andParts.map((cond) => {
        const c = cond.trim();
        // col IN ( 'A', 'B' )
        const mInList = c.match(/^([a-zA-Z0-9_]+)\s+IN\s*\(([\s\S]+)\)$/i);
        if (mInList) {
          const col = mInList[1].toUpperCase();
          const vals = splitTopLevel(mInList[2], ",").map((v) =>
            String(resolveHost(v)),
          );
          return (row) => vals.includes(String(row[col] ?? ""));
        }
        // col IN @lt_range
        const mInRng = c.match(/^([a-zA-Z0-9_]+)\s+IN\s+(@?[a-zA-Z0-9_-]+)$/i);
        if (mInRng) {
          const col = mInRng[1].toUpperCase();
          const rng = resolveHost(mInRng[2]);
          return (row) => matchRange(row[col], rng);
        }
        // col = @var / <> / < / <= / > / >=
        const mOp = c.match(/^([a-zA-Z0-9_]+)\s*(=|<>|<=|>=|<|>)\s*([\s\S]+)$/);
        if (mOp) {
          const col = mOp[1].toUpperCase();
          const op = mOp[2];
          const rhsVal = resolveHost(mOp[3]);
          return (row) => this._compare(row[col] ?? "", op, rhsVal);
        }
        return () => true;
      });
      return (row) => andFns.every((fn) => fn(row));
    });
    return (row) => orFns.some((fn) => fn(row));
  }

  /* =====================================================================
     STANDARD SAP FUNCTION MODULES & READ REPORT
     ===================================================================== */
  _readReportLines(progName) {
    const up = String(progName || "")
      .toUpperCase()
      .trim();
    const res = this.db.select({
      table: "REPOSRC",
      fields: ["SOURCE"],
      single: true,
      predicate: (r) =>
        String(r.PROGNAME || "").toUpperCase() === up &&
        String(r.VERSNO || "").toUpperCase() === "ACTIVE",
      sqlText: `READ REPORT ${up} (REPOSRC ACTIVE)`,
    });
    if (res.rows.length && res.rows[0].SOURCE !== undefined) {
      return String(res.rows[0].SOURCE).split(/\r?\n/);
    }
    // Fallback: check live MODEL.oo in the loaded repository!
    const stripped = up.replace(/=+CP$/, "");
    const oo = this.model?.oo?.[stripped] || this.model?.oo?.[up];
    if (oo?.fullSource) return oo.fullSource.split(/\r?\n/);
    return [];
  }

  _execCallFunction(stmt, ctx) {
    const mFm = stmt.match(/^CALL\s+FUNCTION\s+'([^']+)'([\s\S]*)$/i);
    if (!mFm) return;
    const fmName = mFm[1].toUpperCase();
    const rest = mFm[2] || "";
    const clauses = this._parseCallClauses(rest, ctx);

    // 1. If the Function Module is defined inside the connected repository, execute its real ABAP body!
    const repoFm = this.model?.functionModules?.[fmName];
    if (repoFm && repoFm.code) {
      this.callTrace.push({
        depth: this.callDepth,
        target: `FM:${fmName} (repo)`,
        status: "OK",
        durationMs: 0,
      });
      const locals = {};
      for (const [k, v] of Object.entries(clauses.EXPORTING))
        locals[k] = deepClone(v);
      for (const [k, v] of Object.entries(clauses.CHANGING))
        locals[k] = deepClone(v);
      for (const [k, tVar] of Object.entries(clauses.TABLES_TARGET))
        locals[k] = deepClone(this._readLValue(tVar, ctx) || []);
      const fmCtx = {
        className: repoFm.fugr || fmName,
        methodName: fmName,
        instance: null,
        locals,
        fieldSymbols: {},
        forms: {},
        params: repoFm.parameters || [],
        supplied: new Set(Object.keys(locals)),
      };
      try {
        this._execBlock(parseMethodBlocks(repoFm.code), fmCtx);
      } catch (sig) {
        if (!(sig instanceof FlowSignal && sig.kind === "RETURN")) throw sig;
      }
      for (const [k, tVar] of Object.entries(clauses.IMPORTING_TARGET)) {
        if (locals[k] !== undefined)
          this._assignIntoTarget(tVar, locals[k], ctx);
      }
      for (const [k, tVar] of Object.entries(clauses.CHANGING_TARGET)) {
        if (locals[k] !== undefined)
          this._assignIntoTarget(tVar, locals[k], ctx);
      }
      for (const [k, tVar] of Object.entries(clauses.TABLES_TARGET)) {
        if (locals[k] !== undefined) this._writeLValue(tVar, locals[k], ctx);
      }
      this.sy.SUBRC = 0;
      return;
    }

    // 1b. Generic SAP Lock Object handler (ENQUEUE_* / DEQUEUE_*) -> SM12 Lock Table
    if (/^ENQUEUE_/i.test(fmName) || /^DEQUEUE_/i.test(fmName)) {
      if (!this.db.locks) this.db.locks = [];
      const lockObj = fmName.replace(/^(ENQUEUE_|DEQUEUE_)/i, "");
      const keyStr =
        Object.entries(clauses.EXPORTING)
          .filter(([k]) => !k.startsWith("_") && k !== "MODE")
          .map(([k, v]) => `${k}=${v}`)
          .join(" ") || "*";
      const mode = String(clauses.EXPORTING.MODE || "E").toUpperCase();
      if (/^ENQUEUE_/i.test(fmName)) {
        const conflict = this.db.locks.find(
          (l) =>
            l.lockObject === lockObj &&
            l.key === keyStr &&
            l.user !== this.sy.UNAME,
        );
        if (conflict) {
          this.sy.SUBRC = 1;
        } else {
          this.db.locks.push({
            lockObject: lockObj,
            key: keyStr,
            mode,
            user: this.sy.UNAME,
            client: this.sy.MANDT,
            time: new Date().toLocaleTimeString(),
          });
          this.sy.SUBRC = 0;
        }
      } else {
        this.db.locks = this.db.locks.filter(
          (l) =>
            !(l.lockObject === lockObj && (keyStr === "*" || l.key === keyStr)),
        );
        this.sy.SUBRC = 0;
      }
      this.callTrace.push({
        depth: this.callDepth,
        target: `LOCK:${fmName}`,
        status: this.sy.SUBRC === 0 ? "OK" : "FOREIGN_LOCK",
        durationMs: 0.1,
      });
      return;
    }

    // 2. Otherwise check declarative `mockFunctionModules` in the repo's `sandbox/hana-seed.json`
    const mockRes = this.db.executeMockFunctionModule(fmName, {
      ...clauses.EXPORTING,
      ...clauses.CHANGING,
    });
    if (mockRes) {
      this.callTrace.push({
        depth: this.callDepth,
        target: `FM:${fmName} (seed mock)`,
        status: "OK",
        durationMs: 0.1,
      });
      this.externalCalls.push({
        fm: fmName,
        mode: "seed-mock",
        args: deepClone(clauses.EXPORTING),
        subrc: mockRes.subrc,
      });
      for (const [k, tVar] of Object.entries(clauses.IMPORTING_TARGET)) {
        if (mockRes.importing[k] !== undefined)
          this._assignIntoTarget(tVar, mockRes.importing[k], ctx);
      }
      for (const [k, tVar] of Object.entries(clauses.CHANGING_TARGET)) {
        if (mockRes.changing[k] !== undefined)
          this._assignIntoTarget(tVar, mockRes.changing[k], ctx);
      }
      for (const [k, tVar] of Object.entries(clauses.TABLES_TARGET)) {
        if (mockRes.tables[k] !== undefined)
          this._writeLValue(tVar, mockRes.tables[k], ctx);
      }
      if (mockRes.log) this.logs.push(mockRes.log);
      this.sy.SUBRC = mockRes.subrc;
      return;
    }

    // 3. Generic fallback: no hardcoded SAP BAPI behavior — log external call & return sy-subrc = 0
    this.callTrace.push({
      depth: this.callDepth,
      target: `FM:${fmName} (external)`,
      status: "EXTERNAL",
      durationMs: 0,
    });
    this.externalCalls.push({
      fm: fmName,
      mode: "generic-noop",
      args: deepClone(clauses.EXPORTING),
      subrc: 0,
    });
    this.sy.SUBRC = 0;
  }

  _parseCallClauses(str, ctx) {
    const out = {
      EXPORTING: {},
      IMPORTING_TARGET: {},
      CHANGING: {},
      CHANGING_TARGET: {},
      TABLES_TARGET: {},
      RECEIVING_TARGET: "",
    };
    const kws = splitByKeywordTopLevel(
      str,
      /\b(EXPORTING|IMPORTING|CHANGING|TABLES|RECEIVING|EXCEPTIONS)\b/i,
    );
    if (!kws.length) return out;

    for (let i = 0; i < kws.length; i++) {
      const sec = kws[i].text.toUpperCase();
      const chunk = str
        .slice(
          kws[i].index + kws[i].length,
          i + 1 < kws.length ? kws[i + 1].index : str.length,
        )
        .trim();
      if (sec === "EXCEPTIONS") continue;
      const pairs = this._parseNamedAssignments(chunk);
      for (const [k, v] of pairs) {
        if (sec === "EXPORTING") out.EXPORTING[k] = this.evalExpr(v, ctx);
        else if (sec === "IMPORTING") out.IMPORTING_TARGET[k] = v;
        else if (sec === "CHANGING") {
          out.CHANGING[k] = this.evalExpr(v, ctx);
          out.CHANGING_TARGET[k] = v;
        } else if (sec === "TABLES") out.TABLES_TARGET[k] = v;
        else if (sec === "RECEIVING") out.RECEIVING_TARGET = v;
      }
    }
    return out;
  }

  _parseNamedAssignments(str) {
    // Splits `k1 = expr1 k2 = expr2` where expr may contain spaces, parens, strings, nested calls
    const res = [];
    const rx = /(?:^|[\s\n])([a-zA-Z_][a-zA-Z0-9_]*)\s*=(?![>=])/g;
    const matches = [];
    let depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        continue;
      }
      if (!sq) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        else if (depth === 0) {
          rx.lastIndex = i;
          const m = rx.exec(str);
          if (m && m.index === i) {
            matches.push({
              key: m[1].toUpperCase(),
              start: i,
              valStart: i + m[0].length,
            });
          }
        }
      }
    }
    for (let i = 0; i < matches.length; i++) {
      const end = i + 1 < matches.length ? matches[i + 1].start : str.length;
      res.push([matches[i].key, str.slice(matches[i].valStart, end).trim()]);
    }
    return res;
  }

  /* =====================================================================
     EXPRESSION & CONDITION EVALUATOR
     ===================================================================== */
  evalCondition(raw, ctx) {
    const s = this._stripOuterParens(raw.trim());
    if (!s) return false;

    // OR
    const orM = splitByKeywordTopLevel(s, /\bOR\b/i);
    if (orM.length) {
      let last = 0;
      for (const m of orM) {
        if (this.evalCondition(s.slice(last, m.index), ctx)) return true;
        last = m.index + m.length;
      }
      return this.evalCondition(s.slice(last), ctx);
    }

    // AND
    const andM = splitByKeywordTopLevel(s, /\bAND\b/i);
    if (andM.length) {
      let last = 0;
      for (const m of andM) {
        if (!this.evalCondition(s.slice(last, m.index), ctx)) return false;
        last = m.index + m.length;
      }
      return this.evalCondition(s.slice(last), ctx);
    }

    // NOT
    if (/^NOT\s+/i.test(s)) {
      return !this.evalCondition(s.replace(/^NOT\s+/i, ""), ctx);
    }

    // IS [NOT] INITIAL / BOUND / SUPPLIED / ASSIGNED
    const mIs = s.match(
      /^([\s\S]+?)\s+IS\s+(NOT\s+)?(INITIAL|BOUND|SUPPLIED|ASSIGNED)$/i,
    );
    if (mIs) {
      const neg = Boolean(mIs[2]);
      const pred = mIs[3].toUpperCase();
      const lhsExpr = mIs[1].trim();
      let res = false;
      if (pred === "SUPPLIED") {
        res = ctx.supplied?.has(lhsExpr.toUpperCase()) || false;
      } else if (pred === "ASSIGNED") {
        res = Boolean(ctx.fieldSymbols?.[lhsExpr.toUpperCase()]);
      } else {
        const val = this.evalExpr(lhsExpr, ctx);
        if (pred === "INITIAL") res = isInitial(val);
        else if (pred === "BOUND")
          res = val !== null && val !== undefined && val !== "";
      }
      return neg ? !res : res;
    }

    // Comparison operators: =, <>, <=, >=, <, >, CS, NS, CP, NP
    const cmpM = this._findTopLevelComparison(s);
    if (cmpM) {
      const lhs = this.evalExpr(s.slice(0, cmpM.index).trim(), ctx);
      const rhs = this.evalExpr(
        s.slice(cmpM.index + cmpM.op.length).trim(),
        ctx,
      );
      return this._compare(lhs, cmpM.op.toUpperCase(), rhs);
    }

    // Truthy fallback (e.g. `line_exists(...)`)
    const val = this.evalExpr(s, ctx);
    return (
      val === true || val === "X" || (typeof val === "number" && val !== 0)
    );
  }

  _findTopLevelComparison(str) {
    let depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0;
    const ops = ["<=", ">=", "<>", "=", "<", ">"];
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        continue;
      }
      if (!sq) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        else if (depth === 0) {
          // Skip `->` and `=>`
          if ((ch === "-" || ch === "=") && str[i + 1] === ">") {
            i++;
            continue;
          }
          for (const op of ops) {
            if (str.startsWith(op, i)) return { index: i, op };
          }
          const kw = str.slice(i).match(/^(CS|NS|CP|NP)\b/i);
          if (
            kw &&
            (i === 0 || /\s/.test(str[i - 1])) &&
            /\s/.test(str[i + kw[0].length] || " ")
          ) {
            return { index: i, op: kw[1] };
          }
        }
      }
    }
    return null;
  }

  _eq(a, b) {
    if (typeof a === "number" || typeof b === "number") {
      const na = Number(a),
        nb = Number(b);
      if (
        !Number.isNaN(na) &&
        !Number.isNaN(nb) &&
        String(a).trim() !== "" &&
        String(b).trim() !== ""
      ) {
        return na === nb;
      }
    }
    return String(a ?? "").trimEnd() === String(b ?? "").trimEnd();
  }

  _compare(a, op, b) {
    if (op === "=") return this._eq(a, b);
    if (op === "<>") return !this._eq(a, b);
    if (op === "CS")
      return String(a ?? "")
        .toLowerCase()
        .includes(String(b ?? "").toLowerCase());
    if (op === "NS")
      return !String(a ?? "")
        .toLowerCase()
        .includes(String(b ?? "").toLowerCase());
    if (op === "CP")
      return matchRange(a, [{ SIGN: "I", OPTION: "CP", LOW: b }]);
    if (op === "NP")
      return !matchRange(a, [{ SIGN: "I", OPTION: "CP", LOW: b }]);

    const na = Number(a),
      nb = Number(b);
    const useNum =
      typeof a === "number" ||
      typeof b === "number" ||
      (!Number.isNaN(na) &&
        !Number.isNaN(nb) &&
        String(a).trim() !== "" &&
        String(b).trim() !== "");
    const lv = useNum ? na : String(a ?? "");
    const rv = useNum ? nb : String(b ?? "");
    if (op === "<") return lv < rv;
    if (op === "<=") return lv <= rv;
    if (op === ">") return lv > rv;
    if (op === ">=") return lv >= rv;
    return false;
  }

  _stripOuterParens(s) {
    while (s.startsWith("(") && findMatchingParen(s, 0) === s.length - 1) {
      s = s.slice(1, -1).trim();
    }
    return s;
  }

  evalExpr(raw, ctx) {
    const s = this._stripOuterParens(String(raw || "").trim());
    if (!s) return "";

    // 1. String concatenation `&&` (lowest precedence)
    const concatParts = this._splitTopLevelOp(s, "&&");
    if (concatParts.length > 1) {
      return concatParts
        .map((p) => String(this.evalExpr(p, ctx) ?? ""))
        .join("");
    }

    // 2. Addition / Subtraction (+ / -) outside quotes/templates/parens (avoid splitting `a-b` struct fields!)
    const addSplit = this._splitTopLevelArith(s, ["+", "-"]);
    if (addSplit) {
      const lv = Number(this.evalExpr(addSplit.left, ctx) || 0);
      const rv = Number(this.evalExpr(addSplit.right, ctx) || 0);
      return addSplit.op === "+" ? lv + rv : lv - rv;
    }

    // 3. Multiplication / Division (* / /)
    const mulSplit = this._splitTopLevelArith(s, ["*", "/"]);
    if (mulSplit) {
      const lv = Number(this.evalExpr(mulSplit.left, ctx) || 0);
      const rv = Number(this.evalExpr(mulSplit.right, ctx) || 0);
      return mulSplit.op === "*" ? lv * rv : rv !== 0 ? lv / rv : 0;
    }

    // 4. String template `|...|`
    if (s.startsWith("|") && s.endsWith("|")) {
      return this._evalStringTemplate(s.slice(1, -1), ctx);
    }

    // 5. Quoted string literal `'...'` or `` `...` ``
    if (
      (s.startsWith("'") && s.endsWith("'")) ||
      (s.startsWith("`") && s.endsWith("`"))
    ) {
      return s.slice(1, -1).replace(/''/g, "'");
    }

    // 6. Number literal
    if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);

    // 7. ABAP boolean constants
    if (/^ABAP_TRUE$/i.test(s)) return "X";
    if (/^ABAP_FALSE$/i.test(s)) return "";

    // 8. Constructor expressions: VALUE / COND / SWITCH / CONV / CORRESPONDING / REDUCE / NEW / FILTER
    const mCtor = s.match(
      /^(VALUE|COND|SWITCH|CONV|CORRESPONDING|REDUCE|NEW|FILTER)\s+([a-zA-Z0-9_\/#=>-]+)\s*\(([\s\S]*)\)$/i,
    );
    if (mCtor) {
      const kw = mCtor[1].toUpperCase();
      const type = mCtor[2].toUpperCase();
      const inner = mCtor[3].trim();
      if (kw === "CONV") return this._evalConv(type, inner, ctx);
      if (kw === "COND") return this._evalCond(inner, ctx);
      if (kw === "SWITCH") return this._evalSwitch(inner, ctx);
      if (kw === "CORRESPONDING")
        return this._evalCorresponding(type, inner, ctx);
      if (kw === "REDUCE") return this._evalReduce(inner, ctx);
      if (kw === "NEW") return this._evalNew(type, inner, ctx);
      if (kw === "VALUE") return this._evalValue(type, inner, ctx);
      if (kw === "FILTER") return this._evalFilter(inner, ctx);
    }

    // 9. Built-in functional calls & method calls: `foo( ... )`, `obj->meth( ... )`, `cls=>meth( ... )`
    const openIdx = this._findTopLevelCallOpen(s);
    if (openIdx > 0 && findMatchingParen(s, openIdx) === s.length - 1) {
      const fnName = s.slice(0, openIdx).trim();
      const argStr = s.slice(openIdx + 1, -1).trim();
      const builtin = this._tryBuiltinFunc(fnName, argStr, ctx);
      if (builtin !== undefined) return builtin;
      return this._execCallExpression(s, ctx);
    }

    // 10. Static constant `CLS=>CONST`
    const mConst = s.match(/^([a-zA-Z0-9_\/]+)=>([a-zA-Z0-9_-]+)$/);
    if (mConst) {
      const cls = mConst[1].toUpperCase();
      const cname = mConst[2].toUpperCase();
      if (
        this.constantsCache[cls] &&
        this.constantsCache[cls][cname] !== undefined
      ) {
        return this.constantsCache[cls][cname];
      }
      return "";
    }

    // 11. Variable, structure field, object attribute, or table expression `itab[ ... ]`
    return this._readLValue(s, ctx);
  }

  _splitTopLevelOp(str, op) {
    const parts = [];
    let cur = "",
      depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        cur += ch;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        cur += ch;
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        cur += ch;
        continue;
      }
      if (!sq) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        else if (depth === 0 && str.startsWith(op, i)) {
          parts.push(cur.trim());
          cur = "";
          i += op.length - 1;
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  _splitTopLevelArith(str, ops) {
    // Scan right-to-left for left-associative arithmetic; require whitespace around +/- so `ls_a-field` isn't split!
    let depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0;
    let lastMatch = null;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        continue;
      }
      if (!sq) {
        if (ch === "(" || ch === "[") depth++;
        else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
        else if (depth === 0 && ops.includes(ch)) {
          const prev = str[i - 1] || "";
          const next = str[i + 1] || "";
          if (/\s/.test(prev) && /\s/.test(next)) {
            lastMatch = {
              op: ch,
              left: str.slice(0, i).trim(),
              right: str.slice(i + 1).trim(),
            };
          }
        }
      }
    }
    return lastMatch;
  }

  _findTopLevelCallOpen(str) {
    let sq = false,
      pipe = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq) {
        pipe = !pipe;
        continue;
      }
      if (!sq && !pipe && ch === "(") {
        const prefix = str.slice(0, i).trim();
        if (/^[a-zA-Z_\/][a-zA-Z0-9_\/~>=-]*$/.test(prefix)) return i;
        return -1;
      }
    }
    return -1;
  }

  _evalStringTemplate(tpl, ctx) {
    let out = "";
    for (let i = 0; i < tpl.length; i++) {
      const ch = tpl[i];
      if (ch === "\\" && i + 1 < tpl.length) {
        const nxt = tpl[i + 1];
        if (nxt === "n") {
          out += "\n";
          i++;
          continue;
        }
        if (nxt === "t") {
          out += "\t";
          i++;
          continue;
        }
        if (nxt === "r") {
          out += "\r";
          i++;
          continue;
        }
        out += nxt;
        i++;
        continue;
      }
      if (ch === "{") {
        const close = findMatchingParen(tpl, i, "{", "}");
        if (close > i) {
          let inner = tpl.slice(i + 1, close).trim();
          let fmt = "";
          const mFmt = inner.match(
            /^([\s\S]+?)\s+(DATE\s*=\s*ISO|TIME\s*=\s*ISO|CASE\s*=\s*LOWER|CASE\s*=\s*UPPER)$/i,
          );
          if (mFmt) {
            inner = mFmt[1].trim();
            fmt = mFmt[2].toUpperCase().replace(/\s+/g, "");
          }
          let val = String(this.evalExpr(inner, ctx) ?? "");
          if (fmt === "DATE=ISO" && /^\d{8}$/.test(val))
            val = `${val.slice(0, 4)}-${val.slice(4, 6)}-${val.slice(6, 8)}`;
          else if (fmt === "TIME=ISO" && /^\d{6}$/.test(val))
            val = `${val.slice(0, 2)}:${val.slice(2, 4)}:${val.slice(4, 6)}`;
          else if (fmt === "CASE=LOWER") val = val.toLowerCase();
          else if (fmt === "CASE=UPPER") val = val.toUpperCase();
          out += val;
          i = close;
          continue;
        }
      }
      out += ch;
    }
    return out;
  }

  _evalConv(type, inner, ctx) {
    const val = this.evalExpr(inner, ctx);
    const def = this.defaultValueForType(type);
    if (typeof def === "number") return Number(val || 0);
    if (typeof def === "string") return String(val ?? "");
    return val;
  }

  _evalCond(inner, ctx) {
    const kws = splitByKeywordTopLevel(inner, /\b(WHEN|THEN|ELSE)\b/i);
    for (let i = 0; i < kws.length; i++) {
      const kw = kws[i].text.toUpperCase();
      if (kw === "WHEN") {
        const thenKw = kws[i + 1];
        if (!thenKw || thenKw.text.toUpperCase() !== "THEN") break;
        const condStr = inner
          .slice(kws[i].index + kws[i].length, thenKw.index)
          .trim();
        const valEnd = i + 2 < kws.length ? kws[i + 2].index : inner.length;
        const valStr = inner.slice(thenKw.index + thenKw.length, valEnd).trim();
        if (this.evalCondition(condStr, ctx)) return this.evalExpr(valStr, ctx);
        i++; // skip THEN
      } else if (kw === "ELSE") {
        const valStr = inner.slice(kws[i].index + kws[i].length).trim();
        return this.evalExpr(valStr, ctx);
      }
    }
    return "";
  }

  _evalSwitch(inner, ctx) {
    const kws = splitByKeywordTopLevel(inner, /\b(WHEN|THEN|ELSE)\b/i);
    if (!kws.length) return "";
    const targetVal = this.evalExpr(inner.slice(0, kws[0].index).trim(), ctx);
    for (let i = 0; i < kws.length; i++) {
      const kw = kws[i].text.toUpperCase();
      if (kw === "WHEN") {
        const thenKw = kws[i + 1];
        if (!thenKw) break;
        const whenStr = inner
          .slice(kws[i].index + kws[i].length, thenKw.index)
          .trim();
        const valEnd = i + 2 < kws.length ? kws[i + 2].index : inner.length;
        const valStr = inner.slice(thenKw.index + thenKw.length, valEnd).trim();
        const orMatches = splitByKeywordTopLevel(whenStr, /\bOR\b/i);
        const alts = [];
        let last = 0;
        for (const m of orMatches) {
          alts.push(whenStr.slice(last, m.index).trim());
          last = m.index + m.length;
        }
        alts.push(whenStr.slice(last).trim());
        if (alts.some((a) => this._eq(targetVal, this.evalExpr(a, ctx)))) {
          return this.evalExpr(valStr, ctx);
        }
        i++;
      } else if (kw === "ELSE") {
        return this.evalExpr(
          inner.slice(kws[i].index + kws[i].length).trim(),
          ctx,
        );
      }
    }
    return "";
  }

  _evalFilter(inner, ctx) {
    // FILTER #( itab [EXCEPT] WHERE cond )
    const m = inner.match(/^([\s\S]+?)\s+(EXCEPT\s+)?WHERE\s+([\s\S]+)$/i);
    if (!m) return [];
    const tbl = this.evalExpr(m[1].trim(), ctx);
    const except = Boolean(m[2]);
    const cond = m[3].trim();
    if (!Array.isArray(tbl)) return [];
    return tbl
      .filter((row) => {
        const rCtx = {
          ...ctx,
          locals: {
            ...ctx.locals,
            ...(typeof row === "object" && row ? row : { TABLE_LINE: row }),
          },
        };
        const ok = this.evalCondition(cond, rCtx);
        return except ? !ok : ok;
      })
      .map(deepClone);
  }

  _evalCorresponding(type, inner, ctx) {
    const src = this.evalExpr(inner, ctx);
    const target = this.defaultValueForType(type);
    if (
      src &&
      typeof src === "object" &&
      target &&
      typeof target === "object"
    ) {
      const keys = Object.keys(target);
      if (keys.length) {
        for (const k of keys)
          if (src[k] !== undefined) target[k] = deepClone(src[k]);
        return target;
      }
      return deepClone(src);
    }
    return deepClone(src);
  }

  _evalReduce(inner, ctx) {
    // REDUCE i( INIT lv_sum = 0 FOR ls_d IN rs_diff-objects NEXT lv_sum = lv_sum + ls_d-added_count )
    const m = inner.match(
      /^INIT\s+([a-zA-Z0-9_]+)\s*=\s*([\s\S]+?)\s+FOR\s+([a-zA-Z0-9_]+)\s+IN\s+([\s\S]+?)\s+NEXT\s+([a-zA-Z0-9_]+)\s*=\s*([\s\S]+)$/i,
    );
    if (!m) return 0;
    const accVar = m[1].toUpperCase();
    const loopVar = m[3].toUpperCase();
    const itab = this.evalExpr(m[4].trim(), ctx);
    const nextExpr = m[6].trim();
    const subCtx = { ...ctx, locals: { ...ctx.locals } };
    subCtx.locals[accVar] = this.evalExpr(m[2].trim(), subCtx);
    if (Array.isArray(itab)) {
      for (const row of itab) {
        subCtx.locals[loopVar] = row;
        subCtx.locals[accVar] = this.evalExpr(nextExpr, subCtx);
      }
    }
    return subCtx.locals[accVar];
  }

  _evalNew(className, inner, ctx) {
    const args = this._parseCallArgs(inner, ctx);
    return this.instantiateClass(className, args.values);
  }

  _evalValue(type, inner, ctx) {
    if (!inner) return this.defaultValueForType(type);

    // 1. Optional table expression: `VALUE #( itab[ 1 ]-field OPTIONAL )`
    const mOpt = inner.match(/^([\s\S]+?)\s+OPTIONAL$/i);
    if (mOpt) {
      try {
        const val = this.evalExpr(mOpt[1].trim(), ctx);
        return val === undefined ? "" : val;
      } catch {
        return "";
      }
    }

    // 2. FOR comprehension: `FOR ls IN itab [INDEX INTO idx] ( ... )` or `FOR lv = 1 UNTIL cond ( ... )`
    if (/^FOR\s+/i.test(inner)) {
      return this._evalForComprehension(inner, ctx);
    }

    // 3. Table construction: starts with `BASE ...` or `( ... )`
    if (/^BASE\s+/i.test(inner) || inner.startsWith("(")) {
      const result = [];
      let rest = inner;
      if (/^BASE\s+/i.test(rest)) {
        const firstParen = rest.indexOf("(");
        const baseExpr =
          firstParen >= 0
            ? rest.slice(4, firstParen).trim()
            : rest.slice(4).trim();
        const baseVal = this.evalExpr(baseExpr, ctx);
        if (Array.isArray(baseVal)) result.push(...deepClone(baseVal));
        rest = firstParen >= 0 ? rest.slice(firstParen).trim() : "";
      }
      // Extract sequential top-level `( ... )` row groups
      let i = 0;
      while (i < rest.length) {
        while (i < rest.length && /\s/.test(rest[i])) i++;
        if (rest[i] !== "(") break;
        const close = findMatchingParen(rest, i);
        if (close < 0) break;
        const rowInner = rest.slice(i + 1, close).trim();
        if (/^LINES\s+OF\s+/i.test(rowInner)) {
          const sub = this.evalExpr(
            rowInner.replace(/^LINES\s+OF\s+/i, "").trim(),
            ctx,
          );
          if (Array.isArray(sub)) result.push(...deepClone(sub));
        } else {
          const pairs = this._parseNamedAssignments(rowInner);
          if (
            pairs.length > 0 &&
            !rowInner.startsWith("|") &&
            !rowInner.startsWith("'")
          ) {
            const obj = {};
            for (const [k, v] of pairs) obj[k] = this.evalExpr(v, ctx);
            result.push(obj);
          } else {
            result.push(this.evalExpr(rowInner, ctx));
          }
        }
        i = close + 1;
      }
      return result;
    }

    // 4. Structure construction: `VALUE zts_foo( a = 1 b = 'X' )`
    const def = this.defaultValueForType(type);
    const obj =
      def && typeof def === "object" && !Array.isArray(def) ? { ...def } : {};
    for (const [k, v] of this._parseNamedAssignments(inner)) {
      obj[k] = this.evalExpr(v, ctx);
    }
    return obj;
  }

  _evalForComprehension(inner, ctx) {
    const lastOpen = this._findLastTopLevelOpenParen(inner);
    if (lastOpen < 0) return [];
    const header = inner.slice(0, lastOpen).trim();
    const rowExpr = inner.slice(lastOpen + 1, inner.lastIndexOf(")")).trim();

    // Numeric FOR: `FOR lv_k = 1 UNTIL lv_k > expr ( body )`
    const mNum = header.match(
      /^FOR\s+([a-zA-Z0-9_]+)\s*=\s*([\s\S]+?)\s+UNTIL\s+([\s\S]+)$/i,
    );
    if (mNum) {
      const v = mNum[1].toUpperCase();
      const subCtx = { ...ctx, locals: { ...ctx.locals } };
      subCtx.locals[v] = Number(this.evalExpr(mNum[2].trim(), subCtx));
      const out = [];
      while (!this.evalCondition(mNum[3].trim(), subCtx)) {
        if (++this.steps > MAX_STEPS)
          throw new Error("FOR UNTIL comprehension exceeded step limit.");
        out.push(this._evalRowExpr(rowExpr, subCtx));
        subCtx.locals[v]++;
      }
      return out;
    }

    // Table FOR: `FOR ls_x IN itab [INDEX INTO lv_i] ( body )`
    const mIn = header.match(
      /^FOR\s+([a-zA-Z0-9_]+)\s+IN\s+([\s\S]+?)(?:\s+INDEX\s+INTO\s+([a-zA-Z0-9_]+))?$/i,
    );
    if (!mIn) return [];
    const loopVar = mIn[1].toUpperCase();
    const itab = this.evalExpr(mIn[2].trim(), ctx);
    const idxVar = mIn[3]?.toUpperCase();
    const subCtx = { ...ctx, locals: { ...ctx.locals } };
    const out = [];
    if (Array.isArray(itab)) {
      for (let i = 0; i < itab.length; i++) {
        subCtx.locals[loopVar] = itab[i];
        if (idxVar) subCtx.locals[idxVar] = i + 1;
        out.push(this._evalRowExpr(rowExpr, subCtx));
      }
    }
    return out;
  }

  _evalRowExpr(rowInner, ctx) {
    const pairs = this._parseNamedAssignments(rowInner);
    if (
      pairs.length > 0 &&
      !rowInner.startsWith("|") &&
      !rowInner.startsWith("'") &&
      !/^[a-zA-Z_][a-zA-Z0-9_]*\s*\(/.test(rowInner)
    ) {
      const obj = {};
      for (const [k, v] of pairs) obj[k] = this.evalExpr(v, ctx);
      return obj;
    }
    return this.evalExpr(rowInner, ctx);
  }

  _findLastTopLevelOpenParen(str) {
    let depth = 0,
      sq = false,
      pipe = false,
      pipeBrace = 0,
      lastOpen = -1;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || str[i - 1] !== "\\")) {
        if (!pipe) {
          pipe = true;
          pipeBrace = 0;
        } else if (pipeBrace === 0) {
          pipe = false;
        }
        continue;
      }
      if (pipe) {
        if (ch === "{" && str[i - 1] !== "\\") pipeBrace++;
        else if (ch === "}" && str[i - 1] !== "\\" && pipeBrace > 0)
          pipeBrace--;
        continue;
      }
      if (!sq) {
        if (ch === "(") {
          if (depth === 0) lastOpen = i;
          depth++;
        } else if (ch === ")") depth = Math.max(0, depth - 1);
      }
    }
    return lastOpen;
  }

  /* =====================================================================
     BUILT-IN ABAP FUNCTIONS
     ===================================================================== */
  _tryBuiltinFunc(fnName, argStr, ctx) {
    const fn = fnName.toUpperCase();
    if (fn === "XSDBOOL") return toAbapBool(this.evalCondition(argStr, ctx));
    if (fn === "LINES") {
      const v = this.evalExpr(argStr, ctx);
      return Array.isArray(v) ? v.length : 0;
    }
    if (fn === "STRLEN") return String(this.evalExpr(argStr, ctx) ?? "").length;
    if (fn === "TO_LOWER")
      return String(this.evalExpr(argStr, ctx) ?? "").toLowerCase();
    if (fn === "TO_UPPER")
      return String(this.evalExpr(argStr, ctx) ?? "").toUpperCase();
    if (fn === "CONDENSE")
      return String(this.evalExpr(argStr, ctx) ?? "")
        .trim()
        .replace(/\s+/g, " ");
    if (fn === "LINE_EXISTS") {
      try {
        const val = this.evalExpr(argStr, ctx);
        return val !== undefined;
      } catch {
        return false;
      }
    }
    if (fn === "NMIN" || fn === "NMAX") {
      const args = this._parseCallArgs(argStr, ctx).values;
      const vals = Object.values(args).map(Number);
      return fn === "NMIN" ? Math.min(...vals) : Math.max(...vals);
    }
    if (fn === "ROUND") {
      const args = this._parseCallArgs(argStr, ctx).values;
      const val = Number(args.VAL || 0);
      const dec = Number(args.DEC || 0);
      const f = Math.pow(10, dec);
      return Math.round(val * f) / f;
    }
    if (fn === "SUBSTRING") {
      const args = this._parseCallArgs(argStr, ctx).values;
      const s = String(args.VAL ?? "");
      const off = Number(args.OFF || 0);
      return args.LEN !== undefined
        ? s.slice(off, off + Number(args.LEN))
        : s.slice(off);
    }
    if (fn === "REPLACE") {
      const args = this._parseCallArgs(argStr, ctx).values;
      const s = String(args.VAL ?? "");
      const rep = String(args.WITH ?? "");
      const occ = args.OCC !== undefined ? Number(args.OCC) : 1;
      if (args.REGEX !== undefined) {
        const rx = new RegExp(String(args.REGEX), occ === 0 ? "g" : "");
        return s.replace(rx, rep);
      }
      if (args.SUB !== undefined) {
        return occ === 0
          ? s.split(String(args.SUB)).join(rep)
          : s.replace(String(args.SUB), rep);
      }
      return s;
    }
    if (fn === "CONCAT_LINES_OF") {
      const args = this._parseCallArgs(argStr, ctx).values;
      const tbl = args.TABLE || [];
      const sep = args.SEP !== undefined ? String(args.SEP) : "";
      return Array.isArray(tbl) ? tbl.join(sep) : "";
    }
    return undefined;
  }

  /* =====================================================================
     METHOD CALL DISPATCH
     ===================================================================== */
  _parseCallArgs(argStr, ctx) {
    const trimmed = argStr.trim();
    if (!trimmed)
      return {
        values: {},
        supplied: new Set(),
        importingTargets: {},
        changingTargets: {},
      };

    // Explicit EXPORTING / IMPORTING / CHANGING clauses
    if (
      /^(EXPORTING|IMPORTING|CHANGING|RECEIVING|EXCEPTIONS)\b/i.test(trimmed)
    ) {
      const c = this._parseCallClauses(trimmed, ctx);
      const values = { ...c.EXPORTING, ...c.CHANGING };
      return {
        values,
        supplied: new Set(Object.keys(values)),
        importingTargets: c.IMPORTING_TARGET,
        changingTargets: c.CHANGING_TARGET,
      };
    }

    // Named parameters (`iv_a = 1 iv_b = 'X'`)
    const pairs = this._parseNamedAssignments(trimmed);
    if (
      pairs.length > 0 &&
      !trimmed.startsWith("'") &&
      !trimmed.startsWith("|")
    ) {
      const values = {};
      for (const [k, v] of pairs) values[k] = this.evalExpr(v, ctx);
      return {
        values,
        supplied: new Set(Object.keys(values)),
        importingTargets: {},
        changingTargets: {},
      };
    }

    // Single unnamed positional argument
    return {
      values: { __POS_0: this.evalExpr(trimmed, ctx) },
      supplied: new Set(["__POS_0"]),
      importingTargets: {},
      changingTargets: {},
    };
  }

  _execCallExpression(expr, ctx) {
    const openIdx = this._findTopLevelCallOpen(expr);
    if (openIdx < 0) return undefined;
    const closeIdx = findMatchingParen(expr, openIdx);
    if (closeIdx < 0) return undefined;

    const target = expr.slice(0, openIdx).trim();
    const argStr = expr.slice(openIdx + 1, closeIdx).trim();
    const parsedArgs = this._parseCallArgs(argStr, ctx);

    let callCls = ctx.className;
    let callMeth = target.toUpperCase();
    let callInst = ctx.instance;

    if (target.includes("=>")) {
      const [c, m] = target.split("=>");
      callCls = c.trim().toUpperCase();
      callMeth = m.trim().toUpperCase();
      callInst = null;
    } else if (target.includes("->")) {
      const parts = target.split("->");
      const m = parts.pop().trim().toUpperCase();
      const objExpr = parts.join("->").trim();
      if (objExpr.toUpperCase() === "SUPER") {
        callCls =
          this.model?.oo?.[ctx.className]?.superclass || "CX_STATIC_CHECK";
        callMeth = m;
        callInst = ctx.instance;
      } else if (objExpr.toUpperCase() === "ME") {
        callCls = ctx.className;
        callMeth = m;
        callInst = ctx.instance;
      } else {
        const obj = this._readLValue(objExpr, ctx);
        if (!obj || !obj.__abapObj) {
          throw new Error(`Null object reference on ${objExpr}->${m}`);
        }
        callCls = obj.className;
        callMeth = m;
        callInst = obj;
      }
    }

    const res = this._invokeMethod({
      className: callCls,
      methodName: callMeth,
      instance: callInst,
      args: parsedArgs.values,
      suppliedSet: parsedArgs.supplied,
    });

    for (const [k, targetVar] of Object.entries(parsedArgs.importingTargets)) {
      if (res.exporting[k] !== undefined)
        this._assignIntoTarget(targetVar, res.exporting[k], ctx);
    }
    for (const [k, targetVar] of Object.entries(parsedArgs.changingTargets)) {
      if (res.changing[k] !== undefined)
        this._assignIntoTarget(targetVar, res.changing[k], ctx);
    }

    return res.returning;
  }

  /* =====================================================================
     L-VALUE READ / WRITE (LOCALS, ATTRIBUTES, SY, STRUCTS, TABLE EXPRS)
     ===================================================================== */
  _readLValue(raw, ctx) {
    const s = raw.trim();
    if (!s) return "";

    // Table expression: `itab[ idx ]` or `itab[ key = val ]-field`
    const brOpen = s.indexOf("[");
    if (brOpen > 0) {
      const brClose = findMatchingParen(s, brOpen, "[", "]");
      if (brClose > brOpen) {
        const tbl = this._readLValue(s.slice(0, brOpen).trim(), ctx);
        const keySpec = s.slice(brOpen + 1, brClose).trim();
        const tail = s.slice(brClose + 1).trim();
        if (!Array.isArray(tbl)) return undefined;

        let item;
        const pairs = this._parseNamedAssignments(keySpec);
        if (pairs.length > 0) {
          const criteria = pairs.map(([k, v]) => [k, this.evalExpr(v, ctx)]);
          item = tbl.find((row) =>
            criteria.every(([k, v]) => {
              const rv = k === "TABLE_LINE" ? row : row?.[k];
              return this._eq(rv, v);
            }),
          );
        } else {
          const idx = Number(this.evalExpr(keySpec, ctx)) - 1; // 1-based ABAP index
          item = tbl[idx];
        }
        if (item === undefined)
          throw new Error(`CX_SY_ITAB_LINE_NOT_FOUND on ${s}`);
        if (tail.startsWith("-")) {
          return this._walkFields(item, tail.slice(1).split("-"));
        }
        return item;
      }
    }

    // Field-symbol access: `<fs>` or `<fs>-field`
    if (s.startsWith("<")) {
      const mFs = s.match(/^(<[a-zA-Z0-9_]+>)(?:-(.+))?$/);
      if (mFs) {
        const fs = ctx.fieldSymbols?.[mFs[1].toUpperCase()];
        if (!fs) return undefined;
        const v = fs.get();
        return mFs[2] ? this._walkFields(v, mFs[2].split("-")) : v;
      }
    }

    // Data reference dereference: `dref->*`
    if (s.endsWith("->*")) {
      const r = this._readLValue(s.slice(0, -3).trim(), ctx);
      return r?.__abapRef ? r.value : undefined;
    }

    // Object attribute chain: `lo_client->request`
    if (s.includes("->")) {
      const parts = s.split("->").map((p) => p.trim());
      let cur =
        parts[0].toUpperCase() === "ME"
          ? ctx.instance
          : this._readLValue(parts[0], ctx);
      for (let i = 1; i < parts.length; i++) {
        if (!cur?.__abapObj) return undefined;
        cur = cur.attrs[parts[i].toUpperCase()];
      }
      return cur;
    }

    // SY-* system fields
    if (/^SY-/i.test(s)) {
      return this.sy[s.slice(3).toUpperCase()];
    }

    // Local / Instance variable with optional `-field-sub`
    const segs = s.split("-").map((p) => p.trim().toUpperCase());
    const rootName = segs[0];
    let val;
    if (rootName in ctx.locals) val = ctx.locals[rootName];
    else if (ctx.instance && rootName in ctx.instance.attrs)
      val = ctx.instance.attrs[rootName];
    else if (
      this.constantsCache[ctx.className] &&
      rootName in this.constantsCache[ctx.className]
    )
      val = this.constantsCache[ctx.className][rootName];
    else return undefined;

    return segs.length > 1 ? this._walkFields(val, segs.slice(1)) : val;
  }

  _walkFields(obj, fields) {
    let cur = obj;
    for (const f of fields) {
      if (cur === null || cur === undefined) return "";
      cur = cur[f.toUpperCase()];
    }
    return cur;
  }

  _writeLValue(raw, value, ctx) {
    const s = raw.trim();

    // Table element write: `lt_dp[ lv_idx ] = val`
    const brOpen = s.indexOf("[");
    if (brOpen > 0) {
      const brClose = findMatchingParen(s, brOpen, "[", "]");
      if (brClose > brOpen) {
        const tbl = this._readLValue(s.slice(0, brOpen).trim(), ctx);
        const idx =
          Number(this.evalExpr(s.slice(brOpen + 1, brClose).trim(), ctx)) - 1;
        const tail = s.slice(brClose + 1).trim();
        if (Array.isArray(tbl) && idx >= 0) {
          if (tail.startsWith("-")) {
            if (!tbl[idx] || typeof tbl[idx] !== "object") tbl[idx] = {};
            this._setNestedField(
              tbl[idx],
              tail
                .slice(1)
                .split("-")
                .map((x) => x.toUpperCase()),
              value,
            );
          } else {
            tbl[idx] = value;
          }
        }
        return;
      }
    }

    // Field-symbol write: `<fs> = val` or `<fs>-field = val`
    if (s.startsWith("<")) {
      const mFs = s.match(/^(<[a-zA-Z0-9_]+>)(?:-(.+))?$/);
      if (mFs) {
        const fs = ctx.fieldSymbols?.[mFs[1].toUpperCase()];
        if (fs) {
          if (mFs[2]) {
            const cur = fs.get();
            if (cur && typeof cur === "object")
              this._setNestedField(
                cur,
                mFs[2].split("-").map((x) => x.toUpperCase()),
                value,
              );
          } else {
            fs.set(value);
          }
        }
        return;
      }
    }

    // Data reference write: `dref->* = val`
    if (s.endsWith("->*")) {
      const r = this._readLValue(s.slice(0, -3).trim(), ctx);
      if (r?.__abapRef) r.value = value;
      return;
    }

    // Object attribute write: `lo_client->propertytype_logon_popup = 0`
    if (s.includes("->")) {
      const parts = s.split("->").map((p) => p.trim());
      const attr = parts.pop().toUpperCase();
      const obj =
        parts[0].toUpperCase() === "ME"
          ? ctx.instance
          : this._readLValue(parts.join("->"), ctx);
      if (obj?.__abapObj) obj.attrs[attr] = value;
      return;
    }

    const segs = s.split("-").map((p) => p.trim().toUpperCase());
    const rootName = segs[0];
    if (segs.length === 1) {
      if (
        ctx.instance &&
        rootName in ctx.instance.attrs &&
        !(rootName in ctx.locals)
      ) {
        ctx.instance.attrs[rootName] = value;
      } else {
        ctx.locals[rootName] = value;
      }
      return;
    }

    let container =
      rootName in ctx.locals
        ? ctx.locals[rootName]
        : ctx.instance && rootName in ctx.instance.attrs
          ? ctx.instance.attrs[rootName]
          : null;
    if (!container || typeof container !== "object") {
      container = {};
      ctx.locals[rootName] = container;
    }
    this._setNestedField(container, segs.slice(1), value);
  }

  _setNestedField(obj, segs, value) {
    let cur = obj;
    for (let i = 0; i < segs.length - 1; i++) {
      if (!cur[segs[i]] || typeof cur[segs[i]] !== "object") cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    cur[segs[segs.length - 1]] = value;
  }
}

/**
 * Interactive Step Debugger Session for AbapRuntime (F5 / F6 / F7 / F8 + Breakpoints + Live Variable Edit).
 */
export class DebugSession {
  constructor(
    runtime,
    {
      className,
      methodName,
      inputs = {},
      breakpoints = new Set(),
      breakOnEntry = true,
    },
  ) {
    this.runtime = runtime;
    this.className = String(className || "").toUpperCase();
    this.methodName = String(methodName || "").toUpperCase();
    this.inputs = deepClone(inputs);
    this.breakpoints = breakpoints;
    this.watchpoints = new Set();
    this.overrides = new Map(); // stepIndex -> { varName: val }
    this.frames = [];
    this.cursor = 0;
    this.result = null;
    this.varTab = "locals";
    this._recordTrace();
    if (!breakOnEntry && this.frames.length) {
      this.cursor = -1;
      this.continueRun();
    }
  }

  _recordTrace() {
    this.frames = [];
    const stack = [];
    let stepIdx = 0;
    this.runtime._debugHook = (node, ctx) => {
      const idx = stepIdx++;
      // Apply any live variable overrides injected at this step
      const ov = this.overrides.get(idx);
      if (ov) {
        for (const [k, v] of Object.entries(ov)) ctx.locals[k] = deepClone(v);
      }
      const line = node.line || node.branches?.[0]?.line || 1;
      const depth = this.runtime.callDepth || 0;
      while (stack.length > depth) stack.pop();
      stack[depth] = {
        depth,
        className: ctx.className,
        methodName: ctx.methodName,
        line,
      };
      if (this.frames.length < 3000) {
        this.frames.push({
          stepIdx: idx,
          className: ctx.className,
          methodName: ctx.methodName,
          line,
          depth,
          locals: deepClone(ctx.locals),
          attrs: ctx.instance?.attrs ? deepClone(ctx.instance.attrs) : {},
          sy: { ...this.runtime.sy },
          stack: stack.filter(Boolean).map((s) => ({ ...s })),
        });
      }
    };
    try {
      this.result = this.runtime.executeMethod({
        className: this.className,
        methodName: this.methodName,
        inputs: deepClone(this.inputs),
      });
    } finally {
      this.runtime._debugHook = null;
    }
  }

  currentFrame() {
    return this.frames[this.cursor] || null;
  }

  isFinished() {
    return this.cursor >= this.frames.length;
  }

  stepInto() {
    // F5
    if (this.cursor < this.frames.length) this.cursor++;
    return this.currentFrame();
  }

  stepOver() {
    // F6
    const cur = this.currentFrame();
    if (!cur) return null;
    const targetDepth = cur.depth;
    let i = this.cursor + 1;
    while (i < this.frames.length && this.frames[i].depth > targetDepth) {
      const f = this.frames[i];
      if (this.breakpoints?.has(`${f.className}|${f.methodName}|${f.line}`))
        break;
      i++;
    }
    this.cursor = i;
    return this.currentFrame();
  }

  stepReturn() {
    // F7
    const cur = this.currentFrame();
    if (!cur) return null;
    const targetDepth = cur.depth - 1;
    let i = this.cursor + 1;
    while (i < this.frames.length && this.frames[i].depth > targetDepth) {
      const f = this.frames[i];
      if (this.breakpoints?.has(`${f.className}|${f.methodName}|${f.line}`))
        break;
      i++;
    }
    this.cursor = i;
    return this.currentFrame();
  }

  addWatchpoint(varName) {
    const up = String(varName || "")
      .trim()
      .toUpperCase();
    if (up) this.watchpoints.add(up);
  }

  continueRun() {
    // F8 (stops at breakpoints OR watchpoint value changes)
    const prevFrame = this.currentFrame();
    let prevVals = {};
    if (prevFrame && this.watchpoints.size) {
      for (const wp of this.watchpoints)
        prevVals[wp] = JSON.stringify(prevFrame.locals?.[wp]);
    }
    let i = this.cursor + 1;
    while (i < this.frames.length) {
      const f = this.frames[i];
      if (this.breakpoints?.has(`${f.className}|${f.methodName}|${f.line}`)) {
        this.cursor = i;
        return f;
      }
      if (this.watchpoints.size) {
        for (const wp of this.watchpoints) {
          const curVal = JSON.stringify(f.locals?.[wp]);
          if (prevVals[wp] !== undefined && curVal !== prevVals[wp]) {
            this.cursor = i;
            this.lastWatchHit = `${wp} changed: ${prevVals[wp]} -> ${curVal}`;
            return f;
          }
          prevVals[wp] = curVal;
        }
      }
      i++;
    }
    this.cursor = this.frames.length;
    return null;
  }

  setLocalValue(varName, newVal) {
    const cur = this.currentFrame();
    if (!cur) return;
    const up = String(varName).toUpperCase();
    const existing = this.overrides.get(cur.stepIdx) || {};
    existing[up] = newVal;
    this.overrides.set(cur.stepIdx, existing);
    const savedCursor = this.cursor;
    this._recordTrace();
    this.cursor = Math.min(savedCursor, this.frames.length);
  }
}
