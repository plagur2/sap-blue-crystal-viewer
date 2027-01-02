/**
 * SAP Blue Crystal SE24 F8 Test Environment & SE16N HANA Data Browser / SQL Console UI.
 * 100% generic: auto-builds forms from any method's SE11 DDIC signature and renders
 * any connected repository's local HANA tables & mock HTTP services.
 */
import { esc } from "./editor.js";

function isComplexType(model, typeName) {
  const u = String(typeName || "").toUpperCase();
  if (
    u === "STRING_TABLE" ||
    u === "INT4_TABLE" ||
    u === "TRKORRS" ||
    u.includes("TABLE OF")
  )
    return true;
  const d = model?.ddic?.[u];
  return Boolean(
    d && (d.kind === "TABL" || d.kind === "STRU" || d.kind === "TTYP"),
  );
}

function getFixedValues(model, typeName) {
  const u = String(typeName || "").toUpperCase();
  const d = model?.ddic?.[u];
  if (!d) return [];
  if (d.kind === "DOMA") return d.fixedValues || [];
  if (d.kind === "DTEL" && d.domain)
    return model?.ddic?.[d.domain]?.fixedValues || [];
  return [];
}

function isFlagType(model, typeName) {
  const u = String(typeName || "").toUpperCase();
  if (
    u === "ABAP_BOOL" ||
    u === "BOOLE_D" ||
    u === "XFELD" ||
    u.includes("FLAG")
  )
    return true;
  const fv = getFixedValues(model, u);
  return (
    fv.length === 2 &&
    fv.some((v) => v.value === "X") &&
    fv.some((v) => v.value === "")
  );
}

function isNumericType(model, typeName) {
  const u = String(typeName || "").toUpperCase();
  if (["I", "INT4", "INT8", "P", "F"].includes(u)) return true;
  const d = model?.ddic?.[u];
  const dom = d?.kind === "DTEL" ? model?.ddic?.[d.domain] : d;
  return Boolean(
    dom?.kind === "DOMA" &&
    ["INT1", "INT2", "INT4", "INT8", "DEC", "FLTP", "QUAN", "CURR"].includes(
      (dom.datatype || "").toUpperCase(),
    ),
  );
}

function renderUnifiedDiffHtml(diffText) {
  return `<pre class="diff-view mono">${String(diffText || "")
    .split(/\r?\n/)
    .map((line) => {
      const cls =
        line.startsWith("+++") ||
        line.startsWith("---") ||
        line.startsWith("@@")
          ? "diff-hdr"
          : line.startsWith("+")
            ? "diff-add"
            : line.startsWith("-")
              ? "diff-del"
              : "";
      return `<div class="${cls}">${esc(line)}</div>`;
    })
    .join("")}</pre>`;
}

function renderValueView(val, depth = 0) {
  if (val === null || val === undefined)
    return `<span class="muted">(initial)</span>`;
  if (typeof val === "boolean")
    return `<span class="mono">${val ? "'X'" : "''"}</span>`;
  if (typeof val === "number") return `<span class="mono">${val}</span>`;

  if (typeof val === "string") {
    if (!val) return `<span class="muted">'' (empty)</span>`;
    if (
      val.includes("\n") &&
      (val.startsWith("--- ") || val.includes("\n@@ "))
    ) {
      return renderUnifiedDiffHtml(val);
    }
    if (
      (val.startsWith("{") && val.endsWith("}")) ||
      (val.startsWith("[") && val.endsWith("]"))
    ) {
      try {
        const pretty = JSON.stringify(JSON.parse(val), null, 2);
        return `<pre class="json-view mono">${esc(pretty)}</pre>`;
      } catch {}
    }
    if (val.includes("\n")) {
      return `<pre class="json-view mono">${esc(val)}</pre>`;
    }
    return `<span class="mono">${esc(val)}</span>`;
  }

  if (Array.isArray(val)) {
    if (!val.length) return `<span class="muted">[] (0 rows)</span>`;
    if (
      typeof val[0] === "object" &&
      val[0] !== null &&
      !Array.isArray(val[0])
    ) {
      const cols = [...new Set(val.flatMap((r) => Object.keys(r)))];
      const simpleCols = cols.filter(
        (c) =>
          c !== "UNIFIED_DIFF" && c !== "CURRENT_SOURCE" && c !== "DIFF_LINES",
      );
      const hasDetails = cols.length !== simpleCols.length;
      return (
        `<div class="stack" style="gap:6px">
        <div class="table-wrap"><table class="alv"><thead><tr><th>#</th>${simpleCols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>` +
        val
          .map(
            (r, i) =>
              `<tr><td class="mono muted">${i + 1}</td>${simpleCols.map((c) => `<td class="mono">${typeof r[c] === "object" ? esc(JSON.stringify(r[c])) : esc(String(r[c] ?? ""))}</td>`).join("")}</tr>`,
          )
          .join("") +
        `</tbody></table></div>` +
        (hasDetails
          ? val
              .map(
                (r, i) =>
                  `<details class="sap-panel sap-panel-pad"><summary class="mono" style="cursor:pointer;font-weight:700">[${i + 1}] ${esc(r.OBJECT || "")} ${esc(r.OBJ_NAME || r.FILE_PATH || "Details")} (+${r.ADDED_COUNT ?? 0} / -${r.REMOVED_COUNT ?? 0})</summary><div class="stack" style="margin-top:8px">${r.UNIFIED_DIFF ? `<div><strong>Unified Diff:</strong>${renderUnifiedDiffHtml(r.UNIFIED_DIFF)}</div>` : ""}${r.CURRENT_SOURCE ? `<div><strong>Current Source:</strong><pre class="json-view mono">${esc(r.CURRENT_SOURCE)}</pre></div>` : ""}</div></details>`,
              )
              .join("")
          : "") +
        `</div>`
      );
    }
    return `<pre class="json-view mono">${esc(JSON.stringify(val, null, 2))}</pre>`;
  }

  if (typeof val === "object") {
    const entries = Object.entries(val);
    if (!entries.length)
      return `<span class="muted">{} (empty structure)</span>`;
    return (
      `<div class="table-wrap"><table class="alv"><thead><tr><th style="width:190px">Component</th><th>Value</th></tr></thead><tbody>` +
      entries
        .map(
          ([k, v]) =>
            `<tr><td class="mono"><strong>${esc(k)}</strong></td><td>${depth < 2 ? renderValueView(v, depth + 1) : `<span class="mono">${esc(JSON.stringify(v))}</span>`}</td></tr>`,
        )
        .join("") +
      `</tbody></table></div>`
    );
  }

  return `<span class="mono">${esc(String(val))}</span>`;
}

/* =====================================================================
   SE24 F8 — TEST / EXECUTE CLASS & METHOD VIEW
   ===================================================================== */
export function renderInteractiveAlvGrid(alv, idx = 0) {
  const cols = alv.columns || [];
  const rows = alv.rows || [];
  // Compute numeric column sums for ALV totals row
  const sums = {};
  let hasNumeric = false;
  for (const c of cols) {
    const nums = rows
      .map((r) => (typeof r === "object" ? r[c] : r))
      .filter((v) => typeof v === "number" && !Number.isNaN(v));
    if (nums.length && nums.length === rows.length) {
      sums[c] = +nums.reduce((a, b) => a + b, 0).toFixed(2);
      hasNumeric = true;
    }
  }
  return `<div class="sap-panel sap-panel-pad stack" style="background:var(--gutter-bg)">
    <div class="row-between">
      <strong>&#9638; ${esc(alv.title || "ALV Grid Output")} <span class="muted mono">(${rows.length} row(s))</span></strong>
      <button class="sap-btn" data-alv-export="${idx}" style="padding:2px 8px;font-size:11px">&#8681; Export CSV</button>
    </div>
    <div class="table-wrap" style="max-height:300px;overflow:auto"><table class="alv">
      <thead><tr>${cols.map((c) => `<th class="mono">${esc(c)}</th>`).join("")}</tr></thead>
      <tbody>
        ${rows.map((r) => `<tr>${cols.map((c) => `<td class="mono">${esc(typeof r === "object" ? (r[c] ?? "") : r)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${Math.max(1, cols.length)}" class="muted text-center">0 rows</td></tr>`}
        ${hasNumeric ? `<tr style="font-weight:700;background:var(--toolbar-bg)">${cols.map((c, ci) => `<td class="mono">${ci === 0 && sums[c] === undefined ? "&Sigma; Total" : sums[c] !== undefined ? sums[c] : ""}</td>`).join("")}</tr>` : ""}
      </tbody>
    </table></div>
  </div>`;
}

export function renderSe24TestRunner({
  model,
  db,
  runtime,
  session,
  runnerState,
}) {
  const obj = model.oo[session.objectName];
  if (!obj)
    return `<div class="sap-panel sap-panel-pad muted">Select a class in SE24 first.</div>`;

  const runnableMethods = obj.methods.filter(
    (m) => m.code && m.name !== "CONSTRUCTOR",
  );
  const activeMethodName =
    runnerState.methodName &&
    obj.methods.some((m) => m.name === runnerState.methodName)
      ? runnerState.methodName
      : session.activeMethod ||
        runnableMethods[0]?.name ||
        obj.methods[0]?.name ||
        "";
  runnerState.methodName = activeMethodName;

  const meth = obj.methods.find((m) => m.name === activeMethodName);
  const params = meth ? runtime._resolveSignatureParams(obj.name, meth) : [];
  const inputParams = params.filter(
    (p) => p.kind === "IMPORTING" || p.kind === "CHANGING",
  );

  const scenarios = db?.scenarios || [];
  const trkorrOptions = (db?.tables?.E070?.rows || [])
    .map((r) => r.TRKORR)
    .filter(Boolean);
  const projOptions = (db?.tables?.ZADO_PROJ_CFG?.rows || [])
    .map((r) => r.SAP_PROJECT)
    .filter(Boolean);

  let html = `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <button data-close-runner="1" class="sap-btn-back">&#8592; Back to SE24 (F3)</button>
          <strong class="mono" style="font-size:14px">&#9654; SE24 Test Environment (F8): ${esc(obj.name)}</strong>
          <span class="badge badge-active">Local HANA DB (${db.listTables().length} tables)</span>
        </div>
        <div class="row">
          <button data-exec-cmd="/oSE16N" class="sap-btn">&#128451; Open HANA DB (/oSE16N)</button>
          <button id="btn-runner-reset-db" class="sap-btn" title="Reset local HANA DB & mock HTTP state to repo seed">&#8634; Reset HANA Seed</button>
        </div>
      </div>

      <div class="row-between" style="padding-top:6px;border-top:1px solid var(--grid-line)">
        <div class="row">
          <label class="row"><strong>Method:</strong>
            <select id="runner-method-select" class="sap-input mono" style="min-width:260px">
              ${obj.methods.map((m) => `<option value="${esc(m.name)}" ${m.name === activeMethodName ? "selected" : ""}>${esc(m.name)} (${m.level === "Static Method" ? "Static" : "Instance"}${m.code ? "" : " — no body"})</option>`).join("")}
            </select>
          </label>
          <button id="btn-runner-exec" class="sap-btn-back" style="padding:5px 14px" ${meth?.code ? "" : "disabled"}>&#9654; Execute (F8)</button>
        </div>
        ${
          scenarios.length
            ? `<div class="row">
          <label class="row"><strong>Preset Scenario:</strong>
            <select id="runner-scenario-select" class="sap-input" style="max-width:340px">
              <option value="">-- Choose a preset scenario (${scenarios.length}) --</option>
              ${scenarios.map((sc) => `<option value="${esc(sc.id)}" ${runnerState.activeScenarioId === sc.id ? "selected" : ""}>${esc(sc.title)}</option>`).join("")}
            </select>
          </label>
          <button id="btn-runner-load-scenario" class="sap-btn-primary">Load &amp; Run</button>
        </div>`
            : ""
        }
      </div>
      ${meth?.description ? `<div class="muted">${esc(meth.description)}</div>` : ""}
    </div>

    <!-- Input Parameters Form -->
    <form id="runner-input-form" class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong>Import / Changing Parameters (${inputParams.length})</strong>
        <span class="muted">Auto-generated from SE11 DDIC signature · Press <code>F8</code> or click Execute</span>
      </div>`;

  if (!inputParams.length) {
    html += `<div class="muted">This method takes no input parameters — click <strong>Execute (F8)</strong> to run it directly.</div>`;
  } else {
    html += `<div class="table-wrap"><table class="alv"><thead><tr><th style="width:170px">Parameter</th><th style="width:90px">Kind</th><th style="width:160px">DDIC Type</th><th>Value</th></tr></thead><tbody>`;
    for (const p of inputParams) {
      const curVal =
        runnerState.inputs[p.name] !== undefined
          ? runnerState.inputs[p.name]
          : p.default
            ? runtime._parseSimpleLiteral(p.default)
            : runtime.defaultValueForType(p.type);
      const fv = getFixedValues(model, p.type);
      const complex = isComplexType(model, p.type);
      const isFlag = isFlagType(model, p.type);
      const isNum = isNumericType(model, p.type);

      let controlHtml = "";
      if (complex) {
        const jsonStr =
          typeof curVal === "string" ? curVal : JSON.stringify(curVal, null, 2);
        controlHtml = `<textarea class="sap-input mono" data-param-input="${esc(p.name)}" data-param-kind="json" rows="5" style="width:100%">${esc(jsonStr)}</textarea>`;
      } else if (isFlag) {
        const checked = curVal === "X" || curVal === true;
        controlHtml = `<label class="row"><input type="checkbox" data-param-input="${esc(p.name)}" data-param-kind="flag" ${checked ? "checked" : ""} /> <span class="mono">${checked ? "'X' (abap_true)" : "'' (abap_false)"}</span></label>`;
      } else if (fv.length > 0) {
        controlHtml = `<select class="sap-input mono" data-param-input="${esc(p.name)}" data-param-kind="${isNum ? "number" : "string"}" style="min-width:220px">
          ${fv.map((v) => `<option value="${esc(v.value)}" ${String(curVal) === String(v.value) ? "selected" : ""}>${esc(v.value || "(blank)")} — ${esc(v.description)}</option>`).join("")}
        </select>`;
      } else if (isNum) {
        controlHtml = `<input type="number" class="sap-input mono" style="width:160px" data-param-input="${esc(p.name)}" data-param-kind="number" value="${esc(String(curVal ?? 0))}" />`;
      } else {
        const listId =
          p.type === "TRKORR" && trkorrOptions.length
            ? "dl-trkorr"
            : p.type === "TRKORR_P" && projOptions.length
              ? "dl-proj"
              : "";
        controlHtml = `<input type="text" class="sap-input mono" style="width:100%;max-width:420px" data-param-input="${esc(p.name)}" data-param-kind="string" value="${esc(String(curVal ?? ""))}" ${listId ? `list="${listId}"` : ""} placeholder="${p.optional ? "(optional)" : ""}" />`;
      }

      html += `<tr>
        <td class="mono"><strong>${esc(p.name)}</strong>${p.optional ? ' <span class="muted">(opt)</span>' : ""}</td>
        <td class="mono muted">${esc(p.kind)}</td>
        <td class="mono">${esc(p.type)}</td>
        <td>${controlHtml}</td>
      </tr>`;
    }
    html += `</tbody></table></div>`;
    if (trkorrOptions.length) {
      html += `<datalist id="dl-trkorr">${trkorrOptions.map((v) => `<option value="${esc(v)}"></option>`).join("")}</datalist>`;
    }
    if (projOptions.length) {
      html += `<datalist id="dl-proj">${projOptions.map((v) => `<option value="${esc(v)}"></option>`).join("")}</datalist>`;
    }
  }
  html += `</form>`;

  // Execution Result Panel
  const res = runnerState.lastResult;
  if (res) {
    const rTab = runnerState.resultTab || "output";
    const bannerCls = res.ok ? "status-success" : "status-error";
    const bannerIcon = res.ok ? "&#10004;" : "&#10006;";
    html += `<div class="sap-panel">
      <div class="sap-panel-pad ${bannerCls} row-between" style="border-bottom:1px solid var(--border)">
        <div>
          <strong>${bannerIcon} ${res.ok ? `Executed ${esc(res.className)}=>${esc(res.methodName)} successfully` : `${esc(res.exceptionType || "Runtime Error")}`}</strong>
          ${!res.ok ? `<div class="mono" style="margin-top:4px">${esc(res.error)}</div>` : ""}
        </div>
        <div class="row mono" style="font-size:11px">
          <span>sy-subrc=${res.sy?.SUBRC ?? 0}</span>
          <span>${res.durationMs} ms</span>
          <span>${res.steps} ops</span>
        </div>
      </div>

      <div class="sap-tabbar">
        <button data-runner-rtab="output" class="sap-tab ${rTab === "output" ? "sap-tab-active" : "sap-tab-idle"}">Output Parameters</button>
        <button data-runner-rtab="write" class="sap-tab ${rTab === "write" ? "sap-tab-active" : "sap-tab-idle"}">List / ALV (${(res.writeOutput?.length || 0) + (res.alvOutputs?.length || 0)})</button>
        <button data-runner-rtab="sql" class="sap-tab ${rTab === "sql" ? "sap-tab-active" : "sap-tab-idle"}">HANA SQL Trace (${res.sqlTrace?.length || 0})</button>
        <button data-runner-rtab="http" class="sap-tab ${rTab === "http" ? "sap-tab-active" : "sap-tab-idle"}">Mock HTTP / API (${res.httpTrace?.length || 0})</button>
        <button data-runner-rtab="ext" class="sap-tab ${rTab === "ext" ? "sap-tab-active" : "sap-tab-idle"}">External Calls (${res.externalCalls?.length || 0})</button>
        <button data-runner-rtab="trace" class="sap-tab ${rTab === "trace" ? "sap-tab-active" : "sap-tab-idle"}">Call Stack &amp; Logs (${(res.callTrace?.length || 0) + (res.logs?.length || 0)})</button>
        <button data-runner-rtab="mut" class="sap-tab ${rTab === "mut" ? "sap-tab-active" : "sap-tab-idle"}">DB Changes (${res.mutations?.length || 0})</button>
      </div>

      <div class="sap-panel-pad stack">`;

    if (rTab === "output") {
      if (!res.ok) {
        html += `<div class="stack">
          <div><strong>Exception Class:</strong> <span class="mono">${esc(res.exceptionType || "Error")}</span></div>
          <div><strong>Message:</strong> <span class="mono">${esc(res.error)}</span></div>
          ${res.exceptionAttrs ? `<div><strong>Exception Attributes:</strong>${renderValueView(res.exceptionAttrs)}</div>` : ""}
        </div>`;
      } else {
        if (res.alvOutputs?.length) {
          html += res.alvOutputs
            .map((alv, i) => renderInteractiveAlvGrid(alv, i))
            .join("");
        }
        if (res.writeOutput?.length) {
          html += `<div><strong>ABAP List Output (WRITE):</strong><pre class="json-view mono" style="margin-top:4px;background:var(--editor-bg,#f8fafc)">${esc(res.writeOutput.join("\n"))}</pre></div>`;
        }
        if (res.returning !== undefined) {
          html += `<div><strong>RETURNING Value:</strong>${renderValueView(res.returning)}</div>`;
        }
        for (const [k, v] of Object.entries(res.exporting || {})) {
          html += `<div><strong>EXPORTING ${esc(k)}:</strong>${renderValueView(v)}</div>`;
        }
        for (const [k, v] of Object.entries(res.changing || {})) {
          html += `<div><strong>CHANGING ${esc(k)}:</strong>${renderValueView(v)}</div>`;
        }
        if (
          !res.alvOutputs?.length &&
          !res.writeOutput?.length &&
          res.returning === undefined &&
          !Object.keys(res.exporting || {}).length &&
          !Object.keys(res.changing || {}).length
        ) {
          html += `<div class="muted">Method completed with no returning/exporting parameters or List/ALV output (check Call Stack, Logs, and DB Changes tabs).</div>`;
        }
      }
    } else if (rTab === "write") {
      html +=
        !res.writeOutput?.length && !res.alvOutputs?.length
          ? `<div class="muted">No <code>WRITE</code> or <code>CL_SALV_TABLE</code> outputs were produced in this run.</div>`
          : `<div class="stack">
            ${(res.alvOutputs || []).map((alv, i) => renderInteractiveAlvGrid(alv, i)).join("")}
            ${res.writeOutput?.length ? `<strong>ABAP List Output (${res.writeOutput.length} line(s))</strong><pre class="json-view mono" style="background:var(--editor-bg,#f8fafc)">${esc(res.writeOutput.join("\n"))}</pre>` : ""}
          </div>`;
    } else if (rTab === "sql") {
      html += !res.sqlTrace?.length
        ? `<div class="muted">No HANA SQL statements executed in this run.</div>`
        : `<div class="table-wrap"><table class="alv"><thead><tr><th>#</th><th>Operation</th><th>Table</th><th>Rows</th><th>SUBRC</th><th>ms</th><th>Open SQL</th></tr></thead><tbody>` +
          res.sqlTrace
            .map(
              (q, i) =>
                `<tr><td class="mono muted">${i + 1}</td><td class="mono"><strong>${esc(q.op)}</strong></td><td class="mono">${esc(q.table)}</td><td class="mono text-right">${q.rows}</td><td class="mono text-right">${q.subrc}</td><td class="mono text-right">${q.durationMs}</td><td class="mono">${esc(q.sql)}</td></tr>`,
            )
            .join("") +
          `</tbody></table></div>`;
    } else if (rTab === "http") {
      html += !res.httpTrace?.length
        ? `<div class="muted">No HTTP / external service calls executed in this run.</div>`
        : `<div class="stack">` +
          res.httpTrace
            .map(
              (h, i) => `<div class="sap-panel sap-panel-pad stack">
            <div class="row-between">
              <div class="row"><span class="badge mono">${esc(h.method)}</span><strong class="mono">${esc(h.uri)}</strong></div>
              <span class="badge mono" style="color:${h.status >= 200 && h.status < 300 ? "var(--success)" : "var(--error)"}">HTTP ${h.status} ${esc(h.reason)} (${h.durationMs} ms)</span>
            </div>
            ${h.requestBody ? `<details><summary class="muted" style="cursor:pointer">Request Body</summary><pre class="json-view mono">${esc(h.requestBody)}</pre></details>` : ""}
            ${h.responseBody ? `<details open><summary class="muted" style="cursor:pointer">Response Body</summary><pre class="json-view mono">${esc(h.responseBody)}</pre></details>` : ""}
          </div>`,
            )
            .join("") +
          `</div>`;
    } else if (rTab === "ext") {
      html += !res.externalCalls?.length
        ? `<div class="muted">No external Function Module / BAPI calls executed in this run.</div>`
        : `<div class="table-wrap"><table class="alv"><thead><tr><th>#</th><th>Function Module</th><th>Resolution</th><th>SUBRC</th><th>Arguments</th></tr></thead><tbody>` +
          res.externalCalls
            .map(
              (ec, i) =>
                `<tr><td class="mono muted">${i + 1}</td><td class="mono"><strong>${esc(ec.fm)}</strong></td><td><span class="badge mono">${esc(ec.mode)}</span></td><td class="mono text-right">${ec.subrc}</td><td class="mono">${esc(JSON.stringify(ec.args))}</td></tr>`,
            )
            .join("") +
          `</tbody></table></div>`;
    } else if (rTab === "trace") {
      html +=
        `<div class="grid-2">
        <div class="stack"><strong>ABAP Call Stack (${res.callTrace?.length || 0})</strong>
          <div class="table-wrap"><table class="alv"><thead><tr><th>Call Target</th><th>Status</th><th>ms</th></tr></thead><tbody>` +
        (res.callTrace || [])
          .map(
            (c) =>
              `<tr><td class="mono" style="padding-left:${8 + c.depth * 14}px">${c.depth > 0 ? "&#8627; " : ""}${esc(c.target)}</td><td class="mono">${esc(c.status)}</td><td class="mono text-right">${c.durationMs}</td></tr>`,
          )
          .join("") +
        `</tbody></table></div>
        </div>
        <div class="stack"><strong>Application / STMS / BAL Logs (${res.logs?.length || 0})</strong>` +
        (!res.logs?.length
          ? `<div class="muted">No BAL / STMS log messages recorded.</div>`
          : `<table class="alv"><thead><tr><th>Type</th><th>Source</th><th>Message</th></tr></thead><tbody>` +
            res.logs
              .map(
                (l) =>
                  `<tr><td class="mono"><strong>${esc(l.msgty)}</strong></td><td class="mono">${esc(l.source)}</td><td>${esc(l.message)}</td></tr>`,
              )
              .join("") +
            `</tbody></table>`) +
        `</div></div>`;
    } else if (rTab === "mut") {
      html += !res.mutations?.length
        ? `<div class="muted">No HANA database rows were inserted, updated, or deleted.</div>`
        : `<div class="stack">` +
          res.mutations
            .map(
              (m, i) => `<div class="sap-panel sap-panel-pad stack">
            <div class="row-between">
              <div class="row"><span class="badge badge-active mono">${esc(m.action)}</span><strong class="mono">${esc(m.table)}</strong></div>
              <button data-open-se16-table="${esc(m.table)}" class="sap-btn">Inspect ${esc(m.table)} in SE16N</button>
            </div>
            ${renderValueView(m.row)}
          </div>`,
            )
            .join("") +
          `</div>`;
    }

    html += `</div></div>`;
  }

  return html + `</div>`;
}

/* =====================================================================
   SE16N — GENERAL TABLE DISPLAY (CRITERIA GRID, ALV OUTPUT, SQL CONSOLE)
   ===================================================================== */
export function renderSe16n({ db, session, se16State }) {
  const tables = db.listTables();
  const activeTab =
    se16State.tableName && db.tables[se16State.tableName]
      ? se16State.tableName
      : tables.find((t) => t.name.startsWith("Z"))?.name ||
        tables[0]?.name ||
        "";
  se16State.tableName = activeTab;
  const tab = db.tables[activeTab];
  const subTab = se16State.subTab || "criteria";
  const maxHits = Number(se16State.maxHits || 500);
  const sapEdit = Boolean(se16State.sapEdit);
  const cols = tab
    ? tab.columns.length
      ? tab.columns
      : [...new Set(tab.rows.flatMap((r) => Object.keys(r)))]
    : [];
  const criteria = se16State.criteria || {};
  const hiddenCols = se16State.hiddenCols || new Set();

  // Compute rows matching SE16N_SELFIELDS criteria + quick filter
  const applyCriteria = (rows) => {
    const q = (se16State.filter || "").trim().toLowerCase();
    return rows
      .map((r, origIdx) => ({ r, origIdx }))
      .filter(({ r }) => {
        if (
          q &&
          !Object.values(r).some((v) =>
            String(v ?? "")
              .toLowerCase()
              .includes(q),
          )
        )
          return false;
        for (const [col, rng] of Object.entries(criteria)) {
          const from = String(rng?.from ?? "").trim();
          const to = String(rng?.to ?? "").trim();
          if (!from && !to) continue;
          const val = String(r[col] ?? "");
          if (from && to) {
            if (
              val.toUpperCase() < from.toUpperCase() ||
              val.toUpperCase() > to.toUpperCase()
            )
              return false;
          } else if (from) {
            if (from.includes("*")) {
              const rx = new RegExp(
                "^" +
                  from
                    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
                    .replace(/\*/g, ".*") +
                  "$",
                "i",
              );
              if (!rx.test(val)) return false;
            } else if (val.toUpperCase() !== from.toUpperCase()) {
              return false;
            }
          }
        }
        return true;
      });
  };

  let html = `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row" style="gap:10px">
          <label class="row"><strong>Table:</strong>
            <select id="se16-table-select" class="sap-input mono" style="min-width:250px;font-weight:700">
              ${tables.map((t) => `<option value="${esc(t.name)}" ${t.name === activeTab ? "selected" : ""}>${esc(t.name)} — ${esc(t.description || "")}</option>`).join("")}
            </select>
          </label>
          <label class="row"><span class="muted">Max. No. of Hits:</span>
            <input id="se16-max-hits" type="number" class="sap-input mono" style="width:74px" value="${maxHits}" />
          </label>
          <button id="btn-se16-exec" class="sap-btn-primary" title="Execute Selection (F8)">Execute (F8)</button>
          <button id="btn-se16-count" class="sap-btn" title="Count matching entries">Number of Entries</button>
          ${sapEdit ? `<span class="badge" style="color:var(--warning);font-weight:700">&amp;SAP_EDIT Active</span>` : ""}
        </div>
        <div class="row">
          <button id="btn-se16-export" class="sap-btn" title="Export HANA snapshot JSON">Export JSON</button>
          <button id="btn-se16-import" class="sap-btn" title="Import HANA snapshot JSON">Import JSON</button>
          <button id="btn-se16-reset" class="sap-btn" title="Restore repository seed">Reset Seed</button>
        </div>
      </div>
    </div>

    <div class="sap-panel">
      <div class="sap-tabbar">
        <button data-se16-tab="criteria" class="sap-tab ${subTab === "criteria" ? "sap-tab-active" : "sap-tab-idle"}">Selection Criteria (${cols.length} Fields)</button>
        <button data-se16-tab="data" class="sap-tab ${subTab === "data" ? "sap-tab-active" : "sap-tab-idle"}">ALV Grid Output: ${esc(activeTab)} (${tab?.rows.length || 0})</button>
        <button data-se16-tab="sql" class="sap-tab ${subTab === "sql" ? "sap-tab-active" : "sap-tab-idle"}">HANA / SQLite SQL Console</button>
        <button data-se16-tab="mock" class="sap-tab ${subTab === "mock" ? "sap-tab-active" : "sap-tab-idle"}">Mock External Services (${db.mockHttp?.pullRequests?.length || 0} PRs)</button>
      </div>
      <div class="sap-panel-pad stack">`;

  if (subTab === "criteria" && tab) {
    html +=
      `<div class="row-between muted">
      <span>Enter single values, wildcards (<code>*</code>), or From/To ranges, then press <strong>Execute (F8)</strong>. Type <code>&amp;SAP_EDIT</code> in OK-Code to enable row editing.</span>
      <span class="mono">Key: <strong>${tab.keys.length ? tab.keys.join(", ") : "(none)"}</strong></span>
    </div>
    <div class="table-wrap"><table class="alv"><thead><tr>
      <th style="width:210px">Field Name</th><th style="width:65px" class="text-center">Output</th><th style="width:210px">From Value</th><th style="width:210px">To Value</th><th>Technical Name / Key</th>
    </tr></thead><tbody>` +
      cols
        .map((c) => {
          const isKey = tab.keys.includes(c);
          const rng = criteria[c] || {};
          const checked = !hiddenCols.has(c);
          return `<tr>
          <td class="mono"><strong>${esc(c)}</strong></td>
          <td class="text-center"><input type="checkbox" data-se16-outcol="${esc(c)}" ${checked ? "checked" : ""} /></td>
          <td><input type="text" class="sap-input mono" style="width:100%" data-se16-from="${esc(c)}" value="${esc(rng.from || "")}" placeholder="Exact or *wildcard*" /></td>
          <td><input type="text" class="sap-input mono" style="width:100%" data-se16-to="${esc(c)}" value="${esc(rng.to || "")}" placeholder="Upper range (optional)" /></td>
          <td class="mono muted">${esc(c)}${isKey ? " · Primary Key" : ""}</td>
        </tr>`;
        })
        .join("") +
      `</tbody></table></div>`;
  } else if (subTab === "data" && tab) {
    const allFiltered = applyCriteria(tab.rows);
    const filtered = maxHits > 0 ? allFiltered.slice(0, maxHits) : allFiltered;
    const shownCols = cols.filter((c) => !hiddenCols.has(c));
    html += `<div class="row-between">
      <div class="row">
        <input id="se16-filter" type="text" class="sap-input mono" style="width:220px" value="${esc(se16State.filter || "")}" placeholder="Quick filter displayed rows..." />
        <button id="btn-se16-add-row" class="sap-btn">+ Append Row</button>
        <button data-se16-tab="criteria" class="sap-btn">Change Selection Criteria</button>
      </div>
      <span class="muted mono">${filtered.length} of ${allFiltered.length} matching row(s) (${tab.rows.length} total in ${esc(tab.name)})</span>
    </div>`;
    if (!filtered.length) {
      html += `<div class="muted text-center" style="padding:18px">No entries found matching selection criteria in ${esc(tab.name)}.</div>`;
    } else {
      html +=
        `<div class="table-wrap"><table class="alv"><thead><tr>${sapEdit ? '<th style="width:86px">Edit</th>' : ""}${shownCols.map((c) => `<th class="mono">${esc(c)}${tab.keys.includes(c) ? " *" : ""}</th>`).join("")}</tr></thead><tbody>` +
        filtered
          .map(
            ({ r, origIdx }) => `<tr>
          ${
            sapEdit
              ? `<td><div class="row" style="gap:3px;flex-wrap:nowrap">
            <button data-se16-edit="${origIdx}" class="sap-btn" style="padding:1px 6px;font-size:11px">Edit</button>
            <button data-se16-del="${origIdx}" class="sap-btn" style="padding:1px 6px;font-size:11px;color:var(--error)">&times;</button>
          </div></td>`
              : ""
          }
          ${shownCols
            .map((c) => {
              const v = String(r[c] ?? "");
              return `<td class="mono" title="${esc(v)}">${esc(v.length > 90 ? v.slice(0, 90) + "…" : v)}</td>`;
            })
            .join("")}
        </tr>`,
          )
          .join("") +
        `</tbody></table></div>`;
    }
  } else if (subTab === "sql") {
    const sqlText =
      se16State.sqlQuery ||
      `SELECT * FROM ${activeTab || "ZADO_CR_PR_MAP"} ORDER BY TRKORR`;
    html += `<form id="se16-sql-form" class="stack">
      <textarea id="se16-sql-input" class="sap-input mono" rows="4" style="width:100%">${esc(sqlText)}</textarea>
      <div class="row-between">
        <div class="row">
          <button type="submit" class="sap-btn-back">&#9654; Execute HANA SQL</button>
          <button type="button" data-sql-sample="SHOW TABLES" class="sap-btn mono">SHOW TABLES</button>
          <button type="button" data-sql-sample="SELECT * FROM E070 WHERE TRFUNCTION = 'K'" class="sap-btn mono">Workbench CRs</button>
          <button type="button" data-sql-sample="SELECT * FROM ZADO_CR_PR_MAP" class="sap-btn mono">CR↔PR Map</button>
        </div>
        <span class="muted">Supports SELECT, WHERE, AND/OR, IN, LIKE, ORDER BY, COUNT/MAX/SUM, UPDATE, DELETE</span>
      </div>
    </form>`;
    if (se16State.sqlError) {
      html += `<div class="sap-panel-pad status-error mono">${esc(se16State.sqlError)}</div>`;
    } else if (se16State.sqlResult) {
      const sr = se16State.sqlResult;
      html += `<div class="muted">${esc(sr.message)}</div>`;
      if (sr.rows.length) {
        html +=
          `<div class="table-wrap"><table class="alv"><thead><tr>${sr.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>` +
          sr.rows
            .map(
              (r) =>
                `<tr>${sr.columns.map((c) => `<td class="mono">${esc(String(r[c] ?? ""))}</td>`).join("")}</tr>`,
            )
            .join("") +
          `</tbody></table></div>`;
      }
    }
  } else if (subTab === "mock") {
    const prs = db.mockHttp?.pullRequests || [];
    const repos = db.mockHttp?.repositories || [];
    html +=
      `<div class="stack">
      <strong>Simulated Pull Requests (${prs.length}) — Toggle votes/status here and re-run PR Guard or Promoter in SE24 (F8)!</strong>` +
      (!prs.length
        ? `<div class="muted">No mock Pull Requests in seed state.</div>`
        : `<div class="table-wrap"><table class="alv"><thead><tr><th>PR #</th><th>Status</th><th>Branch &#8594; Target</th><th>Votes</th><th>Title</th><th>Quick Simulate</th></tr></thead><tbody>` +
          prs
            .map((p) => {
              const votes =
                (p.reviewers || [])
                  .map((r) => `${r.displayName || r.id}: ${r.vote}`)
                  .join("; ") || "No reviewers";
              return `<tr>
          <td class="mono"><strong>#${p.pullRequestId}</strong></td>
          <td><span class="badge mono">${esc(p.status)}</span></td>
          <td class="mono">${esc(p.sourceRefName)} &#8594; ${esc(p.targetRefName)}</td>
          <td class="mono">${esc(votes)}</td>
          <td>${esc(p.title)}</td>
          <td><div class="row" style="gap:4px">
            <button data-mock-pr-action="approve|${p.pullRequestId}" class="sap-btn" style="padding:1px 6px;font-size:11px;color:var(--success)">Approve (+10)</button>
            <button data-mock-pr-action="reject|${p.pullRequestId}" class="sap-btn" style="padding:1px 6px;font-size:11px;color:var(--error)">Reject (-10)</button>
            <button data-mock-pr-action="complete|${p.pullRequestId}" class="sap-btn" style="padding:1px 6px;font-size:11px;color:var(--primary)">Complete/Merge</button>
          </div></td>
        </tr>`;
            })
            .join("") +
          `</tbody></table></div>`) +
      `<strong>Simulated Git Repositories (${repos.length})</strong>` +
      (!repos.length
        ? `<div class="muted">No mock Git repositories.</div>`
        : `<div class="table-wrap"><table class="alv"><thead><tr><th>Repo ID</th><th>Name</th><th>Branches / Refs</th><th>Files</th></tr></thead><tbody>` +
          repos
            .map(
              (r) => `<tr>
        <td class="mono">${esc(r.id)}</td>
        <td class="mono"><strong>${esc(r.name)}</strong></td>
        <td class="mono">${Object.entries(r.refs || {})
          .map(([k, v]) => `${esc(k)} (${esc(String(v).slice(0, 7))})`)
          .join("<br/>")}</td>
        <td class="mono">${(r.paths || []).length} files</td>
      </tr>`,
            )
            .join("") +
          `</tbody></table></div>`) +
      `</div>`;
  }

  return html + `</div></div></div>`;
}
