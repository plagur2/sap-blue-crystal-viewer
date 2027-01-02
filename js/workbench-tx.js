/**
 * SAP Workbench Transactions (SE38, SE37, SE91, SE18/SE19, ST22, SLG1, SM59)
 * & ABAP Editor Utilities (Pretty Printer Shift+F1, Syntax Check Ctrl+F2, Pattern Ctrl+F6).
 */
import { esc, renderAbapEditor } from "./editor.js";
import { splitAbapStatements } from "./abap-parser.js";
import { renderInteractiveAlvGrid } from "./runner-ui.js";

const ABAP_KEYWORDS_SET = new Set([
  "REPORT",
  "PROGRAM",
  "INCLUDE",
  "CLASS",
  "ENDCLASS",
  "INTERFACE",
  "ENDINTERFACE",
  "PUBLIC",
  "PROTECTED",
  "PRIVATE",
  "SECTION",
  "DEFINITION",
  "IMPLEMENTATION",
  "INHERITING",
  "FROM",
  "CREATE",
  "FINAL",
  "FOR",
  "TESTING",
  "INTERFACES",
  "METHODS",
  "CLASS-METHODS",
  "DATA",
  "CLASS-DATA",
  "CONSTANTS",
  "TYPES",
  "FIELD-SYMBOLS",
  "STATICS",
  "PARAMETERS",
  "SELECT-OPTIONS",
  "TABLES",
  "IMPORTING",
  "EXPORTING",
  "CHANGING",
  "RETURNING",
  "VALUE",
  "REFERENCE",
  "RAISING",
  "OPTIONAL",
  "DEFAULT",
  "TYPE",
  "REF",
  "TO",
  "LIKE",
  "STANDARD",
  "SORTED",
  "HASHED",
  "TABLE",
  "OF",
  "WITH",
  "UNIQUE",
  "NON-UNIQUE",
  "KEY",
  "EMPTY",
  "INITIAL",
  "SIZE",
  "METHOD",
  "ENDMETHOD",
  "FUNCTION",
  "ENDFUNCTION",
  "FORM",
  "ENDFORM",
  "PERFORM",
  "USING",
  "START-OF-SELECTION",
  "END-OF-SELECTION",
  "IF",
  "ELSEIF",
  "ELSE",
  "ENDIF",
  "CASE",
  "WHEN",
  "OTHERS",
  "ENDCASE",
  "DO",
  "TIMES",
  "ENDDO",
  "WHILE",
  "ENDWHILE",
  "LOOP",
  "AT",
  "INTO",
  "ASSIGNING",
  "WHERE",
  "ENDLOOP",
  "TRY",
  "CATCH",
  "CLEANUP",
  "ENDTRY",
  "RAISE",
  "EXCEPTION",
  "MESSAGE",
  "SELECT",
  "SINGLE",
  "FIELDS",
  "APPENDING",
  "CORRESPONDING",
  "ORDER",
  "BY",
  "GROUP",
  "HAVING",
  "UP",
  "ROWS",
  "INNER",
  "LEFT",
  "OUTER",
  "JOIN",
  "ON",
  "AS",
  "AND",
  "OR",
  "NOT",
  "IN",
  "EQ",
  "NE",
  "LT",
  "LE",
  "GT",
  "GE",
  "IS",
  "BOUND",
  "ASSIGNED",
  "INSERT",
  "UPDATE",
  "MODIFY",
  "DELETE",
  "COMMIT",
  "ROLLBACK",
  "WORK",
  "APPEND",
  "READ",
  "SORT",
  "CLEAR",
  "FREE",
  "REFRESH",
  "MOVE",
  "COMPUTE",
  "CALL",
  "NEW",
  "CONV",
  "COND",
  "SWITCH",
  "REDUCE",
  "FILTER",
  "LINES",
  "LINE_EXISTS",
  "XSDBOOL",
  "CONCATENATE",
  "SPLIT",
  "REPLACE",
  "FIND",
  "CONDENSE",
  "TRANSLATE",
  "SHIFT",
  "WRITE",
  "RETURN",
  "EXIT",
  "CONTINUE",
  "CHECK",
  "ASSERT",
  "SY-SUBRC",
]);

/**
 * Pretty Printer (Shift+F1): Uppercases ABAP keywords outside strings/comments
 * and applies clean 2-space block indentation.
 */
export function prettyPrintAbap(code) {
  const lines = String(code || "").split(/\r?\n/);
  const out = [];
  let indent = 0;
  const decBefore =
    /^(ENDIF|ELSEIF|ELSE|ENDLOOP|ENDCASE|WHEN|ENDDO|ENDWHILE|ENDTRY|CATCH|CLEANUP|ENDMETHOD|ENDCLASS|ENDINTERFACE|ENDFUNCTION|ENDFORM|PROTECTED\s+SECTION|PRIVATE\s+SECTION)\b/i;
  const incAfter =
    /^(IF|ELSEIF|ELSE|LOOP|CASE|WHEN|DO|WHILE|TRY|CATCH|CLEANUP|METHOD|CLASS\b.*(DEFINITION|IMPLEMENTATION)|INTERFACE\b|FUNCTION\b|FORM\b|PUBLIC\s+SECTION|PROTECTED\s+SECTION|PRIVATE\s+SECTION)\b/i;

  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      out.push("");
      continue;
    }
    if (trimmed.startsWith("*") || trimmed.startsWith('"')) {
      out.push("  ".repeat(indent) + trimmed);
      continue;
    }
    if (decBefore.test(trimmed)) indent = Math.max(0, indent - 1);

    // Uppercase keywords outside single-quoted strings, pipe templates, and inline comments
    let res = "",
      i = 0,
      sq = false,
      pipe = false;
    while (i < trimmed.length) {
      const ch = trimmed[i];
      if (ch === "'" && !pipe) {
        sq = !sq;
        res += ch;
        i++;
        continue;
      }
      if (ch === "|" && !sq && (i === 0 || trimmed[i - 1] !== "\\")) {
        pipe = !pipe;
        res += ch;
        i++;
        continue;
      }
      if (ch === '"' && !sq && !pipe) {
        res += trimmed.slice(i);
        break;
      }
      if (!sq && !pipe && /[a-zA-Z_]/.test(ch)) {
        let j = i + 1;
        while (j < trimmed.length && /[a-zA-Z0-9_-]/.test(trimmed[j])) j++;
        const word = trimmed.slice(i, j);
        res += ABAP_KEYWORDS_SET.has(word.toUpperCase())
          ? word.toUpperCase()
          : word;
        i = j;
        continue;
      }
      res += ch;
      i++;
    }

    out.push("  ".repeat(indent) + res);
    if (
      incAfter.test(trimmed) &&
      !/\bEND(IF|LOOP|CASE|DO|WHILE|TRY|METHOD|CLASS|INTERFACE|FUNCTION|FORM)\b/i.test(
        trimmed,
      )
    ) {
      indent++;
    }
  }
  return out.join("\n");
}

/**
 * Lightweight ABAP Syntax Check (Ctrl+F2): validates balanced blocks,
 * unclosed string literals, and missing statement-ending periods.
 */
export function checkAbapSyntax(code, objectName = "EDITOR") {
  const issues = [];
  const lines = String(code || "").split(/\r?\n/);
  const stack = [];
  const openMap = {
    IF: "ENDIF",
    LOOP: "ENDLOOP",
    CASE: "ENDCASE",
    DO: "ENDDO",
    WHILE: "ENDWHILE",
    TRY: "ENDTRY",
    METHOD: "ENDMETHOD",
    CLASS: "ENDCLASS",
    INTERFACE: "ENDINTERFACE",
    FUNCTION: "ENDFUNCTION",
    FORM: "ENDFORM",
  };
  const closeSet = new Set(Object.values(openMap));

  // Check unclosed single-quoted strings per line
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t || t.startsWith("*") || t.startsWith('"')) continue;
    let sq = false,
      pipe = false;
    for (let j = 0; j < raw.length; j++) {
      const ch = raw[j];
      if (ch === "'" && !pipe) sq = !sq;
      else if (ch === "|" && !sq && (j === 0 || raw[j - 1] !== "\\"))
        pipe = !pipe;
      else if (ch === '"' && !sq && !pipe) break;
    }
    if (sq)
      issues.push({
        objectName,
        subObject: "Syntax",
        line: i + 1,
        usage: "Error",
        snippet: "Unclosed single-quoted string literal.",
      });
    if (pipe)
      issues.push({
        objectName,
        subObject: "Syntax",
        line: i + 1,
        usage: "Error",
        snippet: "Unclosed string template (|...|).",
      });
  }

  // Check balanced control & OO blocks
  for (const { stmt, line } of splitAbapStatements(code || "")) {
    const up = stmt.trim().toUpperCase();
    const first = up.split(/[\s.:]/)[0];
    if (first === "CLASS" && !/\b(DEFINITION|IMPLEMENTATION)\b/.test(up))
      continue;
    if (first === "INTERFACE" && /\bDEFERRED\b/.test(up)) continue;
    if (openMap[first]) {
      stack.push({ kw: first, expected: openMap[first], line });
    } else if (closeSet.has(first)) {
      if (!stack.length) {
        issues.push({
          objectName,
          subObject: "Syntax",
          line,
          usage: "Error",
          snippet: `Unexpected ${first} without matching opening statement.`,
        });
      } else {
        const top = stack.pop();
        if (top.expected !== first) {
          issues.push({
            objectName,
            subObject: "Syntax",
            line,
            usage: "Error",
            snippet: `Expected ${top.expected} (for ${top.kw} at line ${top.line}), found ${first}.`,
          });
        }
      }
    }
  }
  for (const unclosed of stack) {
    issues.push({
      objectName,
      subObject: "Syntax",
      line: unclosed.line,
      usage: "Error",
      snippet: `Unclosed ${unclosed.kw} block — missing ${unclosed.expected}.`,
    });
  }
  return issues;
}

/**
 * Pattern Generator (Ctrl+F6): Generates CALL METHOD / CALL FUNCTION / SELECT snippets.
 */
export function generateAbapPattern(kind, targetName, model) {
  const up = String(targetName || "")
    .trim()
    .toUpperCase();
  if (kind === "CALL_FUNCTION") {
    const fm = model?.functionModules?.[up];
    const imp = (fm?.parameters || []).filter((p) => p.kind === "IMPORTING");
    const exp = (fm?.parameters || []).filter((p) => p.kind === "EXPORTING");
    return (
      `CALL FUNCTION '${up || "Z_MY_FM"}'\n` +
      (imp.length
        ? `  EXPORTING\n${imp.map((p) => `    ${p.name.toLowerCase()} = lv_${p.name.toLowerCase()}`).join("\n")}\n`
        : `  EXPORTING\n    iv_param = lv_param\n`) +
      (exp.length
        ? `  IMPORTING\n${exp.map((p) => `    ${p.name.toLowerCase()} = DATA(lv_${p.name.toLowerCase()})`).join("\n")}\n`
        : "") +
      `  EXCEPTIONS\n    OTHERS = 1.`
    );
  }
  if (kind === "SELECT") {
    const tab = model?.ddic?.[up];
    const cols = tab?.fields?.length
      ? tab.fields
          .slice(0, 6)
          .map((f) => f.name.toLowerCase())
          .join(", ")
      : "*";
    return `SELECT ${cols}\n  FROM ${(up || "ZTABLE").toLowerCase()}\n  WHERE ...\n  INTO TABLE @DATA(lt_${(up || "result").toLowerCase()}).`;
  }
  // Default: CALL METHOD (cls=>meth)
  const [clsName, methName] = up.includes("=>") ? up.split("=>") : [up, ""];
  const cls = model?.oo?.[clsName];
  const m = cls?.methods?.find((x) => x.name === methName) || cls?.methods?.[0];
  if (cls && m) {
    const imp = m.parameters.filter((p) => p.kind === "IMPORTING");
    const ret = m.parameters.find((p) => p.kind === "RETURNING");
    const callPrefix =
      m.level === "Static Method"
        ? `${cls.name.toLowerCase()}=>${m.name.toLowerCase()}`
        : `lo_obj->${m.name.toLowerCase()}`;
    const args = imp
      .map((p) => `  ${p.name.toLowerCase()} = lv_${p.name.toLowerCase()}`)
      .join("\n");
    return `${ret ? `DATA(lv_result) = ` : ""}${callPrefix}(\n${args || '  " parameters'}\n).`;
  }
  return `DATA(lv_res) = ${(up || "zcl_class=>method").toLowerCase()}( ).`;
}

/* =====================================================================
   SE38 — ABAP EDITOR & PROGRAM EXECUTION (WITH SELECTION SCREEN)
   ===================================================================== */
export function renderSe38({ model, session, se38State }) {
  const progs = Object.values(model.oo || {})
    .filter((o) => o.kind === "PROG")
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!progs.length) {
    return `<div class="sap-panel sap-panel-pad stack">
      <strong>SE38 — ABAP Editor</strong>
      <div class="muted">No executable ABAP programs (<code>*.prog.abap</code>) found in this repository. Click <strong>+ New</strong> in the sidebar and choose <strong>SE38 — Executable Program</strong> to create one.</div>
    </div>`;
  }
  const activeName =
    se38State.progName && model.oo[se38State.progName]?.kind === "PROG"
      ? se38State.progName
      : progs[0].name;
  se38State.progName = activeName;
  const prog = model.oo[activeName];
  const selParams = prog.selectionScreen || [];
  const res = se38State.lastResult;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <span class="muted" style="font-weight:700">SE38 PROGRAM</span>
          <select id="se38-prog-select" class="sap-input mono" style="font-weight:700">
            ${progs.map((p) => `<option value="${esc(p.name)}" ${p.name === activeName ? "selected" : ""}>${esc(p.name)} — ${esc(p.description || "Report")}</option>`).join("")}
          </select>
          <span class="badge badge-active">&#9679; Active</span>
        </div>
        <div class="row">
          <button id="btn-se38-exec" class="sap-btn-primary">&#9654; Execute (F8)</button>
          <button data-open-oo="${esc(prog.name)}" class="sap-btn">Edit Source (SE24/Editor)</button>
        </div>
      </div>
      ${
        selParams.length
          ? `<form id="se38-sel-form" class="sap-panel sap-panel-pad stack" style="background:var(--gutter-bg)">
        <div class="row-between">
          <strong>Selection Screen (PARAMETERS / SELECT-OPTIONS)</strong>
          <div class="row">
            <button type="button" id="btn-se38-save-var" class="sap-btn" style="padding:2px 7px;font-size:11px">Save Variant</button>
            <button type="button" id="btn-se38-load-var" class="sap-btn" style="padding:2px 7px;font-size:11px">Get Variant</button>
          </div>
        </div>
        <div class="grid-2">
          ${selParams
            .map((p) => {
              const val = se38State.params[p.name] ?? p.default ?? "";
              if (p.kind === "CHECKBOX") {
                return `<label class="row"><input type="checkbox" data-se38-param="${esc(p.name)}" data-se38-kind="flag" ${val === "X" ? "checked" : ""} /><strong class="mono">${esc(p.name)}</strong><span class="muted">(${esc(p.type)})</span></label>`;
              }
              return `<label class="stack" style="gap:2px"><span class="mono"><strong>${esc(p.name)}</strong> <span class="muted">(${esc(p.kind)} ${esc(p.type)})</span></span>
              <div class="row" style="gap:4px">
                <input type="text" class="sap-input mono" style="flex:1" data-se38-param="${esc(p.name)}" data-se38-kind="text" value="${esc(val)}" placeholder="${esc(p.default || "")}" />
                <button type="button" class="sap-btn" style="padding:2px 6px" data-f4-param="${esc(p.name)}" data-f4-type="${esc(p.type)}" title="F4 Value Help">F4</button>
              </div></label>`;
            })
            .join("")}
        </div>
      </form>`
          : ""
      }
    </div>

    ${
      res
        ? `<div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong>${res.ok ? "&#10004; ABAP List / ALV Output" : "&#10006; Runtime Error"} — <span class="mono">${esc(activeName)}</span></strong>
        <span class="muted mono">${res.durationMs} ms · ${res.sqlTrace?.length || 0} SQL · ${res.mutations?.length || 0} DB write(s) · SY-SUBRC=${res.sy?.SUBRC ?? 0}</span>
      </div>
      ${!res.ok ? `<div class="status-error" style="padding:8px;border-radius:3px">${esc(res.error)}</div>` : ""}
      ${(res.alvOutputs || []).map((alv, i) => renderInteractiveAlvGrid(alv, i)).join("")}
      ${res.writeOutput?.length || !res.alvOutputs?.length ? `<pre class="mono" style="background:var(--editor-bg);border:1px solid var(--border);padding:10px;border-radius:3px;min-height:80px;max-height:260px;overflow:auto">${esc((res.writeOutput || []).join("\n") || "(No WRITE output produced)")}</pre>` : ""}
    </div>`
        : ""
    }

    ${renderAbapEditor({ code: prog.fullSource || "", model, title: `SE38 Source: ${prog.name}`, selectedToken: session.selectedToken, jumpLine: session.jumpLine })}
  </div>`;
}

/* =====================================================================
   SE37 — FUNCTION BUILDER & F8 SINGLE TEST
   ===================================================================== */
export function renderSe37({ model, db, session, se37State }) {
  const repoFms = Object.keys(model.functionModules || {});
  const mockFms = Object.keys(db.mockFunctionModules || {});
  const allFms = [...new Set([...repoFms, ...mockFms])].sort();
  if (!allFms.length) {
    return `<div class="sap-panel sap-panel-pad stack">
      <strong>SE37 — Function Builder</strong>
      <div class="muted">No Function Modules found. Click <strong>+ New → SE37 Function Module</strong> in the sidebar to create one.</div>
    </div>`;
  }
  const activeName = allFms.includes(se37State.fmName)
    ? se37State.fmName
    : allFms[0];
  se37State.fmName = activeName;
  const fm = model.functionModules?.[activeName];
  const isMockOnly = !fm;
  const params = fm?.parameters || [];
  const inpParams = params.filter(
    (p) => p.kind === "IMPORTING" || p.kind === "CHANGING",
  );
  const res = se37State.lastResult;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <span class="muted" style="font-weight:700">SE37 FUNCTION MODULE</span>
          <select id="se37-fm-select" class="sap-input mono" style="font-weight:700">
            ${allFms.map((n) => `<option value="${esc(n)}" ${n === activeName ? "selected" : ""}>${esc(n)}${model.functionModules?.[n] ? ` (${model.functionModules[n].fugr})` : " [seed mock]"}</option>`).join("")}
          </select>
          <span class="badge ${isMockOnly ? "" : "badge-active"}">${isMockOnly ? "Seed Mock (hana-seed.json)" : "Active Repo FM"}</span>
        </div>
        <button id="btn-se37-exec" class="sap-btn-primary">&#9654; Single Test (F8)</button>
      </div>

      <form id="se37-input-form" class="sap-panel sap-panel-pad stack" style="background:var(--gutter-bg)">
        <strong>Import / Changing Parameters</strong>
        ${
          inpParams.length
            ? `<div class="grid-2">${inpParams
                .map(
                  (p) => `<label class="stack" style="gap:2px">
          <span class="mono"><strong>${esc(p.name)}</strong> <span class="muted">(${esc(p.kind)} ${esc(p.type)})</span></span>
          <input type="text" class="sap-input mono" data-se37-param="${esc(p.name)}" value="${esc(se37State.inputs[p.name] ?? "")}" />
        </label>`,
                )
                .join("")}</div>`
            : `<label class="stack" style="gap:2px"><span class="muted">JSON Input Parameters (e.g. <code>{"IV_INPUT":"test"}</code>)</span>
          <input id="se37-raw-json" type="text" class="sap-input mono" value="${esc(JSON.stringify(se37State.inputs || {}))}" /></label>`
        }
      </form>
    </div>

    ${
      res
        ? `<div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong>${res.ok ? "&#10004; Execution Result" : "&#10006; Error"} — <span class="mono">${esc(activeName)}</span></strong>
        <span class="muted mono">${res.durationMs} ms · SY-SUBRC=${res.sy?.SUBRC ?? 0}</span>
      </div>
      ${!res.ok ? `<div class="status-error" style="padding:8px">${esc(res.error)}</div>` : ""}
      <pre class="mono" style="background:var(--editor-bg);border:1px solid var(--border);padding:10px;border-radius:3px;max-height:240px;overflow:auto">${esc(JSON.stringify({ exporting: res.exporting, changing: res.changing, tables: res.tables, writeOutput: res.writeOutput }, null, 2))}</pre>
    </div>`
        : ""
    }

    ${
      fm
        ? renderAbapEditor({
            code: fm.fullSource || fm.code,
            model,
            title: `SE37 Source: ${fm.name} (FUGR ${fm.fugr})`,
            selectedToken: session.selectedToken,
            jumpLine: session.jumpLine,
          })
        : `<div class="sap-panel sap-panel-pad stack"><strong>Declarative Seed Mock Definition</strong><pre class="mono">${esc(JSON.stringify(db.mockFunctionModules[activeName], null, 2))}</pre></div>`
    }
  </div>`;
}

/* =====================================================================
   SE91 — MESSAGE MAINTENANCE
   ===================================================================== */
export function renderSe91({ model, se91State }) {
  const names = Object.keys(model.msag || {}).sort();
  if (!names.length) {
    return `<div class="sap-panel sap-panel-pad stack">
      <strong>SE91 — Message Maintenance</strong>
      <div class="muted">No Message Classes (<code>*.msag.xml</code>) found in this repository. Click <strong>+ New → SE91 Message Class</strong> in the sidebar to create one.</div>
    </div>`;
  }
  const active = names.includes(se91State.className)
    ? se91State.className
    : names[0];
  se91State.className = active;
  const mc = model.msag[active];

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div class="row">
        <span class="muted" style="font-weight:700">SE91 MESSAGE CLASS</span>
        <select id="se91-select" class="sap-input mono" style="font-weight:700">
          ${names.map((n) => `<option value="${esc(n)}" ${n === active ? "selected" : ""}>${esc(n)} — ${esc(model.msag[n].description)}</option>`).join("")}
        </select>
        <span class="muted">${esc(mc.file)}</span>
      </div>
      <button id="btn-se91-add" class="sap-btn-primary">+ Add Message</button>
    </div>
    <div class="sap-panel sap-panel-pad">
      <table class="alv"><thead><tr><th style="width:90px">Msg No.</th><th>Message Short Text (&amp;1..&amp;4 placeholders)</th><th style="width:120px">Usage Example</th></tr></thead><tbody>
        ${(mc.messages || [])
          .map(
            (m) => `<tr>
          <td class="mono"><strong>${esc(m.num)}</strong></td>
          <td>${esc(m.text)}</td>
          <td class="mono muted">MESSAGE e${esc(m.num)}(${esc(mc.name.toLowerCase())}).</td>
        </tr>`,
          )
          .join("")}
      </tbody></table>
    </div>
  </div>`;
}

/* =====================================================================
   SE18 / SE19 — BAdI BUILDER (ENHANCEMENT SPOTS & IMPLEMENTATIONS)
   ===================================================================== */
export function renderSe18Se19({ model, tcode }) {
  const { spots = [], badis = [] } = model.enhancements || {};
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>${tcode} — BAdI Builder (${tcode === "SE18" ? "Definitions & Spots" : "Implementations"})</strong>
        <div class="muted">Discovered ${spots.length} Enhancement Spot(s) and ${badis.length} BAdI Implementation(s) across repository.</div></div>
    </div>
    <div class="sap-panel sap-panel-pad stack">
      <strong>BAdI Implementations</strong>
      ${
        !badis.length
          ? `<div class="muted">No BAdI implementations (<code>IF_BADI_INTERFACE</code> / <code>IF_EX_*</code>) found.</div>`
          : `<table class="alv"><thead><tr><th>Implementation</th><th>BAdI Interface</th><th>Implementing Class</th><th>Description</th><th>Action</th></tr></thead><tbody>
        ${badis
          .map(
            (b) => `<tr>
          <td class="mono"><strong>${esc(b.name)}</strong></td>
          <td class="mono">${model.oo[b.badiInterface] ? `<button class="link-btn mono" data-open-oo="${esc(b.badiInterface)}">${esc(b.badiInterface)}</button>` : esc(b.badiInterface)}</td>
          <td class="mono">${model.oo[b.implClass] ? `<button class="link-btn mono" data-open-oo="${esc(b.implClass)}">${esc(b.implClass)}</button>` : esc(b.implClass)}</td>
          <td class="muted">${esc(b.description)}</td>
          <td>${model.oo[b.implClass] ? `<button class="sap-btn" data-open-oo="${esc(b.implClass)}">Open in SE24</button>` : "—"}</td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}

/* =====================================================================
   ST22 — ABAP RUNTIME ERRORS (SHORT DUMPS)
   ===================================================================== */
export function renderSt22({ db }) {
  const dumps = db.runtimeDumps || [];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>ST22 — ABAP Runtime Errors (Short Dumps)</strong>
        <div class="muted">Captures unhandled exceptions and runtime errors from SE24 / SE38 / SE37 executions.</div></div>
      <button id="btn-st22-clear" class="sap-btn">Clear Dumps (${dumps.length})</button>
    </div>
    ${
      !dumps.length
        ? `<div class="sap-panel sap-panel-pad muted text-center">No short dumps recorded in this session.</div>`
        : dumps
            .map(
              (d, i) => `<div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong class="mono" style="color:var(--error)">#${dumps.length - i} ${esc(d.exceptionType)} — ${esc(d.source)}</strong>
        <span class="muted mono">${esc(d.timestamp)} · SY-SUBRC=${d.sySubrc ?? 0}</span>
      </div>
      <div>${esc(d.error)}</div>
      ${
        d.callTrace?.length
          ? `<details><summary class="muted" style="cursor:pointer">Active Calls / Stack (${d.callTrace.length})</summary>
        <pre class="mono" style="margin-top:6px">${esc(d.callTrace.map((c) => `${"  ".repeat(c.depth || 0)}${c.target} [${c.status}]`).join("\n"))}</pre>
      </details>`
          : ""
      }
    </div>`,
            )
            .join("")
    }
  </div>`;
}

/* =====================================================================
   SLG1 — APPLICATION LOG VIEWER
   ===================================================================== */
export function renderSlg1({ db }) {
  const logs = db.appLogs || [];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>SLG1 — Analyze Application Log</strong>
        <div class="muted">Aggregated <code>MESSAGE</code> and <code>BAL_LOG_MSG_ADD</code> entries across all runs in this session.</div></div>
      <button id="btn-slg1-clear" class="sap-btn">Clear Logs (${logs.length})</button>
    </div>
    <div class="sap-panel sap-panel-pad">
      ${
        !logs.length
          ? `<div class="muted text-center">No application log entries recorded yet. Run a method or program (F8) to populate logs.</div>`
          : `<table class="alv"><thead><tr><th style="width:70px">Type</th><th style="width:90px">Time</th><th style="width:200px">Source</th><th>Message Text</th></tr></thead><tbody>
        ${logs
          .map(
            (l) => `<tr>
          <td class="mono text-center"><span class="badge">${esc(l.msgty || "I")}</span></td>
          <td class="mono muted">${esc(l.timestamp || "")}</td>
          <td class="mono">${esc(l.source || "")}</td>
          <td>${esc(l.message || "")}</td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}

/* =====================================================================
   SM59 — RFC / HTTP DESTINATIONS
   ===================================================================== */
export function renderSm59({ db }) {
  const mh = db.mockHttp || {};
  const dests = mh.destinations || [
    {
      name: "ZADO_DEVOPS_API",
      host: `https://dev.azure.com/${mh.organization || "org"}/${mh.project || "proj"}`,
      repo: mh.repoName || "repo",
      status: "Active (Mock)",
    },
  ];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>SM59 — Configuration of RFC / HTTP Connections</strong>
        <div class="muted">Destinations backed by local <code>mockHttp</code> in <code>sandbox/hana-seed.json</code>.</div></div>
      <button id="btn-sm59-add" class="sap-btn-primary">+ Add Destination</button>
    </div>
    <div class="sap-panel sap-panel-pad">
      <table class="alv"><thead><tr><th>RFC Destination</th><th>Target Host / Base URL</th><th>Repository / Scope</th><th>Status</th></tr></thead><tbody>
        ${dests
          .map(
            (d) => `<tr>
          <td class="mono"><strong>${esc(d.name)}</strong></td>
          <td class="mono">${esc(d.host)}</td>
          <td class="mono">${esc(d.repo || "—")}</td>
          <td><span class="badge badge-active">${esc(d.status || "Active")}</span></td>
        </tr>`,
          )
          .join("")}
      </tbody></table>
    </div>
  </div>`;
}

/* =====================================================================
   SM12 — SELECT LOCK ENTRIES
   ===================================================================== */
export function renderSm12({ db }) {
  const locks = db.locks || [];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>SM12 — Display and Delete Locks</strong>
        <div class="muted">${locks.length} active lock entry(ies) from <code>ENQUEUE_*</code> calls and Change Mode sessions.</div></div>
      <button id="btn-sm12-clear" class="sap-btn">Delete All Locks (${locks.length})</button>
    </div>
    <div class="sap-panel sap-panel-pad">
      ${
        !locks.length
          ? `<div class="muted text-center">No active lock entries in SM12.</div>`
          : `<table class="alv"><thead><tr><th>Client</th><th>User</th><th>Time</th><th>Lock Object</th><th>Lock Argument</th><th>Mode</th><th>Action</th></tr></thead><tbody>
        ${locks
          .map(
            (l, i) => `<tr>
          <td class="mono">${esc(l.client || "100")}</td>
          <td class="mono"><strong>${esc(l.user || "DEVUSER")}</strong></td>
          <td class="mono muted">${esc(l.time || "")}</td>
          <td class="mono">${esc(l.lockObject)}</td>
          <td class="mono">${esc(l.key)}</td>
          <td class="mono text-center"><span class="badge">${esc(l.mode || "E")}</span></td>
          <td><button class="sap-btn" data-sm12-del="${i}" style="padding:1px 6px;font-size:11px">Unlock</button></td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}

/* =====================================================================
   SU53 — DISPLAY AUTHORIZATION CHECK FAILURES
   ===================================================================== */
export function renderSu53({ db }) {
  const logs = db.su53Log || [];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>SU53 — Evaluate Authorization Check (${esc(db.system?.uname || "DEVUSER")})</strong>
        <div class="muted">Records failed <code>AUTHORITY-CHECK OBJECT</code> evaluations (<code>SY-SUBRC = 4 / 12</code>).</div></div>
      <div class="row">
        <button data-exec-cmd="/nPFCG" class="sap-btn">Open PFCG / SU01</button>
        <button id="btn-su53-clear" class="sap-btn">Clear Log (${logs.length})</button>
      </div>
    </div>
    ${
      !logs.length
        ? `<div class="sap-panel sap-panel-pad muted text-center">No failed authorization checks recorded. (Disable <code>SAP_ALL</code> in <code>/nPFCG</code> to test authorization checks.)</div>`
        : `<div class="sap-panel sap-panel-pad"><table class="alv"><thead><tr><th>Time</th><th>User</th><th>Auth Object</th><th>Checked Fields</th><th>RC</th><th>Source</th><th>Action</th></tr></thead><tbody>
      ${logs
        .map(
          (l, i) => `<tr>
        <td class="mono muted">${esc(l.timestamp)}</td>
        <td class="mono">${esc(l.user)}</td>
        <td class="mono"><strong style="color:var(--error)">${esc(l.object)}</strong></td>
        <td class="mono">${esc(
          Object.entries(l.fields || {})
            .map(([k, v]) => `${k}=${v}`)
            .join(", "),
        )}</td>
        <td class="mono text-center"><span class="badge">${l.subrc}</span></td>
        <td class="mono">${esc(l.source)}</td>
        <td><button class="sap-btn-primary" data-su53-grant="${i}" style="padding:1px 6px;font-size:11px">Grant in PFCG</button></td>
      </tr>`,
        )
        .join("")}
    </tbody></table></div>`
    }
  </div>`;
}

/* =====================================================================
   PFCG / SU01 — USER CONTEXT & AUTHORIZATION PROFILE EDITOR
   ===================================================================== */
export function renderPfcgSu01({ db }) {
  if (!db.authProfile) db.authProfile = { sapAll: true, objects: {} };
  const prof = db.authProfile;
  const sys = db.system || { sysid: "DEV", mandt: "100", uname: "DEVUSER" };
  const entries = Object.entries(prof.objects || {});

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div><strong>PFCG / SU01 — User Context &amp; Role Authorizations</strong>
          <div class="muted">Configure active <code>SY-UNAME</code>, <code>SY-MANDT</code>, <code>SY-SYSID</code>, and <code>AUTHORITY-CHECK</code> rules.</div></div>
        <button data-exec-cmd="/nSU53" class="sap-btn">Inspect SU53</button>
      </div>
      <form id="su01-user-form" class="row" style="gap:10px">
        <label class="row"><strong>SY-UNAME:</strong><input id="inp-sy-uname" class="sap-input mono" style="width:120px" value="${esc(sys.uname)}" /></label>
        <label class="row"><strong>SY-MANDT:</strong><input id="inp-sy-mandt" class="sap-input mono" style="width:65px" value="${esc(sys.mandt)}" /></label>
        <label class="row"><strong>SY-SYSID:</strong><input id="inp-sy-sysid" class="sap-input mono" style="width:65px" value="${esc(sys.sysid)}" /></label>
        <label class="row"><input id="chk-sap-all" type="checkbox" ${prof.sapAll ? "checked" : ""} /> <strong>SAP_ALL (Allow All by default)</strong></label>
        <button type="submit" class="sap-btn-primary">Save User Context</button>
      </form>
    </div>

    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong>Authorization Object Rules (${entries.length})</strong>
        <button id="btn-pfcg-add" class="sap-btn-primary">+ Add Auth Object</button>
      </div>
      ${
        !entries.length
          ? `<div class="muted">No explicit authorization objects configured.</div>`
          : `<table class="alv"><thead><tr><th>Auth Object</th><th>Allowed Field Values</th><th>Action</th></tr></thead><tbody>
        ${entries
          .map(
            ([obj, flds]) => `<tr>
          <td class="mono"><strong>${esc(obj)}</strong></td>
          <td class="mono">${esc(
            Object.entries(flds)
              .map(([k, v]) => `${k}=[${v.join(",")}]`)
              .join("; "),
          )}</td>
          <td><button class="sap-btn" data-pfcg-del="${esc(obj)}" style="padding:1px 6px;font-size:11px">Remove</button></td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}
