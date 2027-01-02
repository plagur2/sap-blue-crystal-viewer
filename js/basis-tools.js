/**
 * Phase 12 — SAP Basis & Performance Tools:
 *  - ST05 (Performance / SQL Trace with duplicate-query detection)
 *  - SAT  (ABAP Runtime Analysis / Hit-List Profiler)
 *  - SM30 (Table Maintenance Generator — inline editable grid)
 *  - SM37 (Background Job Overview & Runner) + SP01 (Spool Request Viewer)
 */
import { esc } from "./editor.js";

export function recordRunMetrics(db, { sqlTrace = [], callTrace = [] }) {
  if (!db) return;
  if (db.st05Active !== false && sqlTrace.length) {
    if (!db.st05Trace) db.st05Trace = [];
    const ts = new Date().toLocaleTimeString();
    for (const q of sqlTrace) db.st05Trace.unshift({ ...q, timestamp: ts });
    if (db.st05Trace.length > 300) db.st05Trace.length = 300;
  }
  if (callTrace.length) {
    if (!db.satMap) db.satMap = {};
    for (const c of callTrace) {
      const k = c.target || "UNKNOWN";
      if (!db.satMap[k]) db.satMap[k] = { target: k, calls: 0, totalMs: 0 };
      db.satMap[k].calls += 1;
      db.satMap[k].totalMs = +(
        db.satMap[k].totalMs + (Number(c.durationMs) || 0)
      ).toFixed(2);
    }
  }
}

export function runBackgroundJob({
  db,
  runtime,
  jobName,
  progName,
  params = {},
}) {
  if (!db.bgJobs) db.bgJobs = [];
  if (!db.spools) db.spools = [];
  const res = runtime.executeProgram({ progName, params });
  let spoolId = null;
  if (res.writeOutput?.length) {
    spoolId = 10001 + db.spools.length;
    db.spools.unshift({
      spoolId,
      title: `${jobName} (${progName})`,
      user: db.system?.uname || "DEVUSER",
      createdAt: new Date().toLocaleTimeString(),
      pages: Math.max(1, Math.ceil(res.writeOutput.length / 40)),
      lines: [...res.writeOutput],
    });
  }
  const job = {
    jobName: jobName.toUpperCase(),
    progName: progName.toUpperCase(),
    user: db.system?.uname || "DEVUSER",
    status: res.ok ? "Finished" : "Canceled",
    durationMs: res.durationMs || 0,
    spoolId,
    error: res.ok ? "" : res.error || "Job canceled",
    finishedAt: new Date().toLocaleTimeString(),
  };
  db.bgJobs.unshift(job);
  return job;
}

export function renderSt05Sat({ db, tcode }) {
  if (tcode === "SAT") {
    const entries = Object.values(db.satMap || {}).sort(
      (a, b) => b.totalMs - a.totalMs,
    );
    const maxMs = Math.max(0.01, ...entries.map((e) => e.totalMs));
    return `<div class="stack">
      <div class="sap-panel sap-panel-pad row-between">
        <div><strong>SAT — ABAP Runtime Analysis (Hit List Profiler)</strong>
          <div class="muted">Aggregated method execution profile across all runs in this session (${entries.length} unit(s)).</div></div>
        <div class="row">
          <button data-exec-cmd="/nST05" class="sap-btn">Open ST05 SQL Trace</button>
          <button id="btn-sat-clear" class="sap-btn">Reset Profile</button>
        </div>
      </div>
      <div class="sap-panel sap-panel-pad">
        ${
          !entries.length
            ? `<div class="muted text-center">No profiled calls yet. Run any method or program (F8) to populate SAT.</div>`
            : `<table class="alv"><thead><tr><th>ABAP Unit / Method</th><th style="width:70px">Calls</th><th style="width:90px">Total ms</th><th style="width:90px">Avg ms</th><th style="width:180px">Time Distribution</th></tr></thead><tbody>
          ${entries
            .map((e) => {
              const pct = Math.min(100, Math.round((e.totalMs / maxMs) * 100));
              return `<tr>
              <td class="mono"><strong>${esc(e.target)}</strong></td>
              <td class="mono text-right">${e.calls}</td>
              <td class="mono text-right">${e.totalMs.toFixed(2)}</td>
              <td class="mono text-right">${(e.totalMs / e.calls).toFixed(2)}</td>
              <td><div style="background:var(--gutter-bg);height:10px;border-radius:2px;overflow:hidden"><div style="background:var(--primary);height:100%;width:${pct}%"></div></div></td>
            </tr>`;
            })
            .join("")}
        </tbody></table>`
        }
      </div>
    </div>`;
  }

  // ST05 SQL Trace
  const trace = db.st05Trace || [];
  const counts = {};
  for (const q of trace) counts[q.sql] = (counts[q.sql] || 0) + 1;
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>ST05 — Performance Trace (SQL Trace)</strong>
        <div class="muted">${trace.length} SQL statement(s) recorded · Duplicate identical SELECTs are flagged automatically.</div></div>
      <div class="row">
        <button data-exec-cmd="/nSAT" class="sap-btn">Open SAT Profiler</button>
        <button id="btn-st05-clear" class="sap-btn">Clear Trace</button>
      </div>
    </div>
    <div class="sap-panel sap-panel-pad">
      ${
        !trace.length
          ? `<div class="muted text-center">No SQL trace entries yet. Execute a method or program (F8) to capture Open SQL.</div>`
          : `<table class="alv"><thead><tr><th>Time</th><th>Op</th><th>Table</th><th>Rows</th><th>RC</th><th>ms</th><th>Flags</th><th>SQL Statement</th></tr></thead><tbody>
        ${trace
          .map(
            (q) => `<tr>
          <td class="mono muted">${esc(q.timestamp || "")}</td>
          <td class="mono"><strong>${esc(q.op)}</strong></td>
          <td class="mono">${esc(q.table)}</td>
          <td class="mono text-right">${q.rows}</td>
          <td class="mono text-right">${q.subrc}</td>
          <td class="mono text-right">${q.durationMs}</td>
          <td>${counts[q.sql] > 1 ? `<span class="badge" style="color:var(--warning)">Identical x${counts[q.sql]}</span>` : ""}</td>
          <td class="mono">${esc(q.sql)}</td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}

export function renderSm30({ db, sm30State }) {
  const tables = db.listTables();
  const active =
    sm30State.tableName && db.tables[sm30State.tableName]
      ? sm30State.tableName
      : tables.find((t) => t.name.startsWith("Z"))?.name ||
        tables[0]?.name ||
        "";
  sm30State.tableName = active;
  const tab = db.tables[active];
  const cols = tab?.columns?.length
    ? tab.columns
    : Object.keys(tab?.rows?.[0] || {});

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div class="row">
        <strong>SM30 — Table Maintenance View</strong>
        <select id="sm30-table-select" class="sap-input mono">
          ${tables.map((t) => `<option value="${esc(t.name)}" ${t.name === active ? "selected" : ""}>${esc(t.name)} (${t.rows.length} rows)</option>`).join("")}
        </select>
      </div>
      <div class="row">
        <button id="btn-sm30-new-row" class="sap-btn">+ New Entry</button>
        <button id="btn-sm30-save" class="sap-btn-primary">&#128190; Save Table</button>
      </div>
    </div>
    <div class="sap-panel sap-panel-pad">
      ${
        !cols.length
          ? `<div class="muted text-center">No columns defined for ${esc(active)}.</div>`
          : `<div class="table-wrap"><table class="alv" id="sm30-grid"><thead><tr>${cols.map((c) => `<th class="mono">${esc(c)}${tab.keys?.includes(c) ? " &#128273;" : ""}</th>`).join("")}</tr></thead><tbody>
        ${(tab.rows || [])
          .map(
            (r, ri) =>
              `<tr data-sm30-row="${ri}">${cols
                .map(
                  (c) =>
                    `<td><input class="sap-input mono" style="width:100%;padding:2px 4px" data-sm30-col="${esc(c)}" value="${esc(r[c] ?? "")}" /></td>`,
                )
                .join("")}</tr>`,
          )
          .join("")}
      </tbody></table></div>`
      }
    </div>
  </div>`;
}

export function renderSm37Sp01({ model, db, tcode }) {
  if (tcode === "SP01") {
    const spools = db.spools || [];
    return `<div class="stack">
      <div class="sap-panel sap-panel-pad row-between">
        <div><strong>SP01 — Output Controller (Spool Requests)</strong>
          <div class="muted">${spools.length} spool request(s) generated by background jobs (<code>SM37</code>).</div></div>
        <button data-exec-cmd="/nSM37" class="sap-btn">Back to SM37 Jobs</button>
      </div>
      ${
        !spools.length
          ? `<div class="sap-panel sap-panel-pad muted text-center">No spool requests yet. Run a background job in <code>/nSM37</code>.</div>`
          : spools
              .map(
                (sp) => `<details class="sap-panel sap-panel-pad" open>
        <summary class="mono" style="cursor:pointer"><strong>Spool #${sp.spoolId}</strong> — ${esc(sp.title)} <span class="muted">(${esc(sp.user)} · ${esc(sp.createdAt)} · ${sp.lines.length} line(s))</span></summary>
        <pre class="mono" style="margin-top:6px;background:var(--editor-bg);padding:8px;border:1px solid var(--border)">${esc(sp.lines.join("\n"))}</pre>
      </details>`,
              )
              .join("")
      }
    </div>`;
  }

  const progs = Object.values(model?.oo || {})
    .filter((o) => o.kind === "PROG")
    .sort((a, b) => a.name.localeCompare(b.name));
  const jobs = db.bgJobs || [];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div><strong>SM37 — Simple Job Selection &amp; Background Runner</strong>
          <div class="muted">Schedule &amp; execute SE38 reports in background and inspect output in <code>SP01</code>.</div></div>
        <button data-exec-cmd="/nSP01" class="sap-btn">Open SP01 Spool (${(db.spools || []).length})</button>
      </div>
      <form id="sm37-run-form" class="row">
        <input id="sm37-job-name" class="sap-input mono" value="Z_NIGHTLY_BATCH" placeholder="Job Name" />
        <select id="sm37-prog-select" class="sap-input mono">
          ${progs.length ? progs.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("") : `<option value="">(Create a PROG via + New first)</option>`}
        </select>
        <button type="submit" class="sap-btn-primary" ${progs.length ? "" : "disabled"}>&#9654; Start Immediately</button>
      </form>
    </div>
    <div class="sap-panel sap-panel-pad">
      ${
        !jobs.length
          ? `<div class="muted text-center">No background jobs executed yet.</div>`
          : `<table class="alv"><thead><tr><th>Job Name</th><th>Program</th><th>User</th><th>Status</th><th>ms</th><th>Spool</th><th>Finished</th></tr></thead><tbody>
        ${jobs
          .map(
            (j) => `<tr>
          <td class="mono"><strong>${esc(j.jobName)}</strong></td>
          <td class="mono">${esc(j.progName)}</td>
          <td class="mono">${esc(j.user)}</td>
          <td><span class="badge ${j.status === "Finished" ? "badge-active" : ""}">${esc(j.status)}</span></td>
          <td class="mono text-right">${j.durationMs}</td>
          <td class="mono">${j.spoolId ? `<button class="link-btn mono" data-exec-cmd="/nSP01">#${j.spoolId}</button>` : "—"}</td>
          <td class="mono muted">${esc(j.finishedAt)}</td>
        </tr>`,
          )
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}
