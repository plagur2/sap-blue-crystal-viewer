/**
 * Phase 13 — RAP / CDS UI Annotations & Fiori Elements List Report Preview.
 */
import { esc } from "./editor.js";

export function parseCdsUiMetadata(ddlsSource) {
  const src = String(ddlsSource || "");
  const titleM =
    src.match(
      /@UI\.headerInfo\s*:\s*\{[\s\S]*?typeNamePlural\s*:\s*'([^']+)'/i,
    ) || src.match(/@EndUserText\.label\s*:\s*'([^']+)'/i);
  const lineItems = [];
  const selectionFields = [];
  const lines = src.split(/\r?\n/);
  let pendingLineItem = false,
    pendingSel = false,
    pendingLabel = "";
  for (const raw of lines) {
    const t = raw.trim();
    if (/@UI\.lineItem/i.test(t)) pendingLineItem = true;
    if (/@UI\.selectionField/i.test(t)) pendingSel = true;
    const lm = t.match(/@EndUserText\.label\s*:\s*'([^']+)'/i);
    if (lm) pendingLabel = lm[1];
    if (
      !t.startsWith("@") &&
      !t.startsWith("//") &&
      (pendingLineItem || pendingSel)
    ) {
      const fm = t
        .replace(/^key\s+/i, "")
        .match(
          /^(?:[a-zA-Z0-9_]+\.)?([a-zA-Z0-9_]+)(?:\s+as\s+([a-zA-Z0-9_]+))?/i,
        );
      if (fm) {
        const col = (fm[2] || fm[1]).toUpperCase();
        if (pendingLineItem)
          lineItems.push({ col, label: pendingLabel || col });
        if (pendingSel)
          selectionFields.push({ col, label: pendingLabel || col });
        pendingLineItem = false;
        pendingSel = false;
        pendingLabel = "";
      }
    }
  }
  return {
    title: titleM ? titleM[1] : "Fiori Elements List Report",
    lineItems,
    selectionFields,
  };
}

export function renderFioriPreview({ model, db, fioriState }) {
  const cdsViews = Object.values(model?.ddic || {})
    .filter((d) => d.kind === "DDLS")
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!cdsViews.length) {
    return `<div class="sap-panel sap-panel-pad stack">
      <strong>Fiori Elements Preview (RAP / CDS)</strong>
      <div class="muted">No CDS Data Definitions (<code>*.ddls.asddls</code>) found. Create one via <strong>+ New → SE11 CDS View (DDLS)</strong>.</div>
    </div>`;
  }
  const active = cdsViews.some((c) => c.name === fioriState.ddlsName)
    ? fioriState.ddlsName
    : cdsViews[0].name;
  fioriState.ddlsName = active;
  const ddls = model.ddic[active];
  const ui = parseCdsUiMetadata(ddls.ddl);
  let data = { columns: [], rows: [], error: "" };
  try {
    data = db.previewCdsView(ddls.ddl);
  } catch (err) {
    data.error = err.message;
  }

  const q = (fioriState.search || "").trim().toUpperCase();
  const cols = ui.lineItems.length
    ? ui.lineItems
    : (data.columns || []).map((c) => ({ col: c, label: c }));
  const rows = (data.rows || []).filter(
    (r) =>
      !q ||
      Object.values(r).some((v) =>
        String(v ?? "")
          .toUpperCase()
          .includes(q),
      ),
  );

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack" style="border-top:3px solid var(--primary)">
      <div class="row-between">
        <div>
          <span class="badge" style="background:var(--primary);color:#fff">SAP Fiori Elements</span>
          <strong style="font-size:15px;margin-left:6px">${esc(ui.title)}</strong>
          <span class="muted mono" style="margin-left:8px">${esc(ddls.name)}</span>
        </div>
        <select id="fiori-ddls-select" class="sap-input mono">
          ${cdsViews.map((c) => `<option value="${esc(c.name)}" ${c.name === active ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
        </select>
      </div>
      <div class="row" style="gap:8px;padding-top:6px">
        <input id="fiori-search" type="text" class="sap-input" style="width:280px" value="${esc(fioriState.search || "")}" placeholder="Filter ${esc(ui.title)}..." />
        <span class="muted">${rows.length} item(s) · ${ui.selectionFields.length} @UI.selectionField · ${ui.lineItems.length} @UI.lineItem</span>
      </div>
    </div>
    ${
      data.error
        ? `<div class="sap-panel sap-panel-pad status-error">${esc(data.error)}</div>`
        : `<div class="sap-panel sap-panel-pad">
      <div class="table-wrap"><table class="alv"><thead><tr>${cols.map((c) => `<th>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>
        ${rows.map((r) => `<tr>${cols.map((c) => `<td class="mono">${esc(r[c.col] ?? "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${Math.max(1, cols.length)}" class="muted text-center">No matching items.</td></tr>`}
      </tbody></table></div>
    </div>`
    }
  </div>`;
}
