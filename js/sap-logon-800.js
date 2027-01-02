/**
 * Phase 15 — SAP Logon 800 Launchpad & Native Local Engine (Rust + SQLite 3) Bridge.
 * Connects the SAP GUI 800 workbench to the non-JavaScript local native engine
 * (http://127.0.0.1:8000) for real SQLite 3 SQL, local filesystem abapGit I/O, and native ABAP execution.
 */
import { esc } from "./editor.js";

export const DEFAULT_SYSTEMS = [
  {
    id: "DEV",
    name: "DEV — Local Native S/4HANA Engine (Rust / SQLite 3)",
    endpoint: "http://127.0.0.1:8000",
    client: "100",
    user: "DEVELOPER",
    mode: "native",
  },
  {
    id: "QAS",
    name: "QAS — Local Quality Sandbox (SQLite 3)",
    endpoint: "http://127.0.0.1:8001",
    client: "200",
    user: "TESTER",
    mode: "native",
  },
  {
    id: "WEB",
    name: "WEB — Browser In-Memory Fallback (Zero-Install)",
    endpoint: "",
    client: "100",
    user: "DEVELOPER",
    mode: "browser",
  },
];

export class NativeEngineClient {
  constructor(endpoint = "http://127.0.0.1:8000") {
    this.endpoint = endpoint.replace(/\/+$/, "");
    this.connected = false;
    this.info = null;
  }

  async checkHealth() {
    if (!this.endpoint) {
      this.connected = false;
      this.info = null;
      return null;
    }
    try {
      const r = await fetch(`${this.endpoint}/api/health`, {
        cache: "no-store",
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      this.info = await r.json();
      this.connected = Boolean(this.info?.ok);
      return this.info;
    } catch {
      this.connected = false;
      this.info = null;
      return null;
    }
  }

  async loadRepoFiles() {
    const r = await fetch(`${this.endpoint}/api/repo/files`, {
      cache: "no-store",
    });
    if (!r.ok)
      throw new Error(`Local engine /api/repo/files failed (HTTP ${r.status})`);
    const d = await r.json();
    return d.files || {};
  }

  async saveRepoFile(path, content) {
    const r = await fetch(`${this.endpoint}/api/repo/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path, content }),
    });
    const d = await r.json();
    if (!r.ok || !d.ok)
      throw new Error(d.error || `Save failed (HTTP ${r.status})`);
    return d;
  }

  async executeSql(sql) {
    const r = await fetch(`${this.endpoint}/api/sql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql }),
    });
    const d = await r.json();
    if (!r.ok || d.ok === false)
      throw new Error(d.error || `SQL error (HTTP ${r.status})`);
    return d;
  }

  async executeAbap(code, inputs = {}) {
    const r = await fetch(`${this.endpoint}/api/abap/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, inputs }),
    });
    return await r.json();
  }
}

export function renderSapLogon800({ logonState, nativeClient }) {
  const systems = logonState.systems || DEFAULT_SYSTEMS;
  const selectedId = logonState.selectedId || systems[0].id;
  const statusBadge = nativeClient?.connected
    ? `<span class="badge badge-active">&#9679; Native Engine Connected (${esc(nativeClient.info?.engine || "rust-sqlite")} · SQLite ${esc(nativeClient.info?.sqliteVersion || "3")})</span>`
    : `<span class="badge" style="color:var(--warning)">&#9679; Native Engine Offline — start local binary or use Browser mode</span>`;

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack" style="border-top:3px solid var(--primary)">
      <div class="row-between">
        <div>
          <strong style="font-size:16px">SAP Logon 800 — Local System Launchpad</strong>
          <div class="muted">Double-click a system or click <strong>Log On</strong> (instant local logon — no password required).</div>
        </div>
        ${statusBadge}
      </div>
      <div class="row-between">
        <div class="row">
          <button id="btn-logon-connect" class="sap-btn-primary">&#9654; Log On (${esc(selectedId)})</button>
          <button id="btn-logon-probe" class="sap-btn">&#8635; Probe Local Engine (127.0.0.1:8000)</button>
        </div>
        <div class="row">
          <span class="muted">SAP GUI 800 Theme:</span>
          <select id="sap-theme-select" class="sap-input">
            <option value="quartz" ${logonState.theme === "quartz" ? "selected" : ""}>SAP Quartz Light (GUI 800 Default)</option>
            <option value="quartz-dark" ${logonState.theme === "quartz-dark" ? "selected" : ""}>SAP Quartz Dark</option>
            <option value="belize" ${logonState.theme === "belize" ? "selected" : ""}>SAP Belize</option>
            <option value="blue-crystal" ${logonState.theme === "blue-crystal" ? "selected" : ""}>SAP Blue Crystal</option>
          </select>
        </div>
      </div>
    </div>

    <div class="sap-panel sap-panel-pad">
      <table class="alv"><thead><tr><th style="width:70px">SID</th><th>Description</th><th>Local Endpoint</th><th style="width:70px">Client</th><th>Default User</th><th>Runtime Engine</th></tr></thead><tbody>
        ${systems
          .map(
            (
              sys,
            ) => `<tr class="clickable ${sys.id === selectedId ? "row-highlight" : ""}" data-logon-row="${esc(sys.id)}">
          <td class="mono"><strong>${esc(sys.id)}</strong></td>
          <td>${esc(sys.name)}</td>
          <td class="mono muted">${esc(sys.endpoint || "(in-browser)")}</td>
          <td class="mono text-center">${esc(sys.client)}</td>
          <td class="mono">${esc(sys.user)}</td>
          <td><span class="badge">${sys.mode === "native" ? "Native Rust / SQLite 3 (Non-JS)" : "Browser Fallback"}</span></td>
        </tr>`,
          )
          .join("")}
      </tbody></table>
    </div>

    <div class="sap-panel sap-panel-pad stack" style="background:var(--gutter-bg)">
      <strong>Start Local Native Engine (Zero JavaScript Execution)</strong>
      <div class="muted">Run either the compiled Rust binary or the zero-install C-SQLite launcher against any local <code>abapGit</code> folder:</div>
      <pre class="mono" style="padding:8px;background:var(--card);border:1px solid var(--border);border-radius:3px"># Option 1 — Compiled Rust + SQLite 3 native binary (cargo build --release in native-engine/)
./native-engine/target/release/sap-local-engine --repo /path/to/your-abap-repo --port 8000

# Option 2 — Instant zero-install C-SQLite 3 local server (macOS / Linux / Windows)
python3 native-engine/sap_local_server.py --repo /path/to/your-abap-repo --port 8000</pre>
    </div>
  </div>`;
}
