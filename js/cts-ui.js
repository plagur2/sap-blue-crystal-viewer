/**
 * SE09 / SE10 Transport Organizer & STMS Import Queue Simulator.
 * Reads E070 / E07T / E071 / E070A from local HanaDB and dynamically invokes
 * any CTS BAdI implementations (IF_EX_CTS_REQUEST_CHECK, import guards) in MODEL.oo.
 */
import { esc } from "./editor.js";

export function findReleaseBadiImplementations(model) {
  return Object.values(model?.oo || {}).filter(
    (o) =>
      o.kind === "CLAS" &&
      (o.interfaces || []).some(
        (i) => i.name.toUpperCase() === "IF_EX_CTS_REQUEST_CHECK",
      ) &&
      (o.methods || []).some(
        (m) => m.name.toUpperCase().includes("CHECK_BEFORE_RELEASE") && m.code,
      ),
  );
}

export function findImportGuardImplementations(model) {
  return Object.values(model?.oo || {}).filter(
    (o) =>
      o.kind === "CLAS" &&
      (o.interfaces || []).some(
        (i) =>
          i.name.toUpperCase().includes("IMPORT_GUARD") ||
          i.name.toUpperCase().includes("TMS"),
      ),
  );
}

export function executeSe09Release({ model, db, runtime, trkorr }) {
  const e070 = db.getTable("E070");
  const e071 = db.getTable("E071");
  const row = (e070?.rows || []).find(
    (r) => String(r.TRKORR || "").toUpperCase() === trkorr.toUpperCase(),
  );
  if (!row)
    return { ok: false, error: `Transport ${trkorr} not found in E070.` };
  if (row.TRSTATUS === "R")
    return {
      ok: false,
      error: `Transport ${trkorr} is already released (TRSTATUS = R).`,
    };

  const objects = (e071?.rows || []).filter(
    (o) => String(o.TRKORR || "").toUpperCase() === trkorr.toUpperCase(),
  );
  const badis = findReleaseBadiImplementations(model);
  const badiResults = [];

  for (const badi of badis) {
    const meth = badi.methods.find(
      (m) => m.name.toUpperCase().includes("CHECK_BEFORE_RELEASE") && m.code,
    );
    if (!meth) continue;
    const res = runtime.executeMethod({
      className: badi.name,
      methodName: meth.name,
      inputs: {
        REQUEST: row.TRKORR,
        TYPE: row.TRFUNCTION || "K",
        OWNER: row.AS4USER || "DEVUSER",
        OBJECTS: objects,
      },
    });
    badiResults.push({ className: badi.name, methodName: meth.name, ...res });
    if (!res.ok) {
      return {
        ok: false,
        blockedBy: `${badi.name}=>${meth.name}`,
        error: res.error,
        badiResults,
      };
    }
  }

  row.TRSTATUS = "R";
  db.persist();
  return {
    ok: true,
    trkorr: row.TRKORR,
    message: `Transport ${row.TRKORR} released (TRSTATUS = R). ${badis.length} CTS BAdI check(s) passed.`,
    badiResults,
  };
}

export function executeStmsImport({
  model,
  db,
  runtime,
  trkorr,
  targetSys = "QAS",
}) {
  const guards = findImportGuardImplementations(model);
  const guardResults = [];
  for (const g of guards) {
    const meth = g.methods.find(
      (m) =>
        m.code &&
        (m.name.includes("CHECK") ||
          m.name.includes("GUARD") ||
          m.name.includes("IMPORT")),
    );
    if (!meth) continue;
    const res = runtime.executeMethod({
      className: g.name,
      methodName: meth.name,
      inputs: {
        IV_TRKORR: trkorr,
        IV_TARGET_SYS: targetSys,
        IV_SYSTEM: targetSys,
      },
    });
    guardResults.push({ className: g.name, methodName: meth.name, ...res });
    if (!res.ok) {
      return {
        ok: false,
        blockedBy: `${g.name}=>${meth.name}`,
        error: res.error,
        guardResults,
      };
    }
  }
  if (!db.stmsImported) db.stmsImported = {};
  db.stmsImported[trkorr] = {
    targetSys,
    importedAt: new Date().toLocaleTimeString(),
    rc: 0,
  };
  return {
    ok: true,
    trkorr,
    targetSys,
    message: `Imported ${trkorr} into ${targetSys} (RC = 0).`,
    guardResults,
  };
}

export function renderSe09({ model, db, se09State }) {
  const e070Rows = db.getTable("E070")?.rows || [];
  const e07tRows = db.getTable("E07T")?.rows || [];
  const e071Rows = db.getTable("E071")?.rows || [];
  const textByTr = Object.fromEntries(
    e07tRows.map((r) => [r.TRKORR, r.AS4TEXT || ""]),
  );
  const parents = e070Rows.filter((r) => !r.STRKORR);
  const badis = findReleaseBadiImplementations(model);
  const last = se09State?.lastResult;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div>
        <strong>SE09 / SE10 — Transport Organizer (Local HANA CTS)</strong>
        <div class="muted">${e070Rows.length} request(s)/task(s) in <code>E070</code> · ${badis.length} active <code>IF_EX_CTS_REQUEST_CHECK</code> BAdI implementation(s) discovered.</div>
      </div>
      <div class="row">
        <button data-exec-cmd="/nSTMS" class="sap-btn">Open STMS Queue</button>
        <button data-open-se16-table="E070" class="sap-btn">Inspect E070 (SE16N)</button>
      </div>
    </div>

    ${
      last
        ? `<div class="sap-panel sap-panel-pad ${last.ok ? "status-success" : "status-error"}">
      <strong>${last.ok ? "&#10004; Release Succeeded" : `&#10006; Release Blocked${last.blockedBy ? " by " + esc(last.blockedBy) : ""}`}</strong>: ${esc(last.ok ? last.message : last.error)}
    </div>`
        : ""
    }

    ${
      !parents.length
        ? `<div class="sap-panel sap-panel-pad muted text-center">No transport requests found in local HANA table <code>E070</code>.</div>`
        : parents
            .map((p) => {
              const tasks = e070Rows.filter((t) => t.STRKORR === p.TRKORR);
              const objs = e071Rows.filter(
                (o) =>
                  o.TRKORR === p.TRKORR ||
                  tasks.some((t) => t.TRKORR === o.TRKORR),
              );
              return `<div class="sap-panel sap-panel-pad stack">
        <div class="row-between">
          <div class="row">
            <strong class="mono" style="font-size:14px">${esc(p.TRKORR)}</strong>
            <span class="badge ${p.TRSTATUS === "R" ? "badge-active" : ""}">${p.TRSTATUS === "R" ? "Released (R)" : "Modifiable (D)"}</span>
            <span class="muted">Type: ${esc(p.TRFUNCTION || "K")} · Owner: ${esc(p.AS4USER || "—")}</span>
            <span>${esc(textByTr[p.TRKORR] || "")}</span>
          </div>
          ${p.TRSTATUS !== "R" ? `<button class="sap-btn-primary" data-se09-release="${esc(p.TRKORR)}">&#128666; Release Directly</button>` : '<span class="muted">Released</span>'}
        </div>
        ${
          tasks.length
            ? `<div style="padding-left:18px" class="stack">
          ${tasks
            .map(
              (
                t,
              ) => `<div class="row-between" style="padding:4px 8px;background:var(--gutter-bg);border-radius:3px">
            <div class="row">
              <span class="mono"><strong>&#8627; ${esc(t.TRKORR)}</strong></span>
              <span class="badge ${t.TRSTATUS === "R" ? "badge-active" : ""}">${t.TRSTATUS === "R" ? "Released" : "Modifiable"}</span>
              <span class="muted">Task (${esc(t.TRFUNCTION || "S")}) · ${esc(t.AS4USER || "")}</span>
              <span>${esc(textByTr[t.TRKORR] || "")}</span>
            </div>
            ${t.TRSTATUS !== "R" ? `<button class="sap-btn" data-se09-release="${esc(t.TRKORR)}">&#128666; Release Task</button>` : ""}
          </div>`,
            )
            .join("")}
        </div>`
            : ""
        }
        ${
          objs.length
            ? `<details><summary class="muted" style="cursor:pointer">Object List (${objs.length} E071 entries)</summary>
          <table class="alv" style="margin-top:6px"><thead><tr><th>TR</th><th>PGMID</th><th>OBJECT</th><th>OBJ_NAME</th></tr></thead><tbody>
            ${objs.map((o) => `<tr><td class="mono">${esc(o.TRKORR)}</td><td class="mono">${esc(o.PGMID)}</td><td class="mono">${esc(o.OBJECT)}</td><td class="mono"><strong>${esc(o.OBJ_NAME)}</strong></td></tr>`).join("")}
          </tbody></table>
        </details>`
            : ""
        }
      </div>`;
            })
            .join("")
    }
  </div>`;
}

export function renderStms({ model, db, stmsState }) {
  const e070Rows = db.getTable("E070")?.rows || [];
  const e07tRows = db.getTable("E07T")?.rows || [];
  const textByTr = Object.fromEntries(
    e07tRows.map((r) => [r.TRKORR, r.AS4TEXT || ""]),
  );
  const queue = e070Rows.filter((r) => !r.STRKORR && r.TRSTATUS === "R");
  const imported = db.stmsImported || {};
  const last = stmsState?.lastResult;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div>
        <strong>STMS — Transport Management System (DEV &#8594; QAS Import Queue)</strong>
        <div class="muted">${queue.length} released transport(s) ready in QAS import buffer.</div>
      </div>
      <button data-exec-cmd="/nSE09" class="sap-btn">Back to SE09</button>
    </div>

    ${
      last
        ? `<div class="sap-panel sap-panel-pad ${last.ok ? "status-success" : "status-error"}">
      <strong>${last.ok ? "&#10004; Import Succeeded" : `&#10006; Import Blocked${last.blockedBy ? " by " + esc(last.blockedBy) : ""}`}</strong>: ${esc(last.ok ? last.message : last.error)}
    </div>`
        : ""
    }

    <div class="sap-panel sap-panel-pad">
      ${
        !queue.length
          ? `<div class="muted text-center">No released workbench requests in QAS queue. Release a transport in <code>/nSE09</code> first.</div>`
          : `<table class="alv"><thead><tr><th>Request</th><th>Owner</th><th>Short Text</th><th>QAS Status</th><th>Action</th></tr></thead><tbody>
        ${queue
          .map((r) => {
            const imp = imported[r.TRKORR];
            return `<tr>
            <td class="mono"><strong>${esc(r.TRKORR)}</strong></td>
            <td class="mono">${esc(r.AS4USER || "—")}</td>
            <td>${esc(textByTr[r.TRKORR] || "—")}</td>
            <td>${imp ? `<span class="badge badge-active">Imported (${esc(imp.importedAt)}, RC=${imp.rc})</span>` : `<span class="badge">Waiting for Import</span>`}</td>
            <td><button class="sap-btn-primary" data-stms-import="${esc(r.TRKORR)}">&#128666; Import to QAS</button></td>
          </tr>`;
          })
          .join("")}
      </tbody></table>`
      }
    </div>
  </div>`;
}
