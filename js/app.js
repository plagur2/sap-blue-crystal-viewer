/**
 * SAP Blue Crystal ABAP Viewer — Main Application Controller
 * Connects live to any compatible ABAP/ADT/abapGit GitHub repository.
 */
import { loadGitHubRepo, fetchUserGitHubRepos } from "./github-loader.js";
import { buildModelFromFileMap } from "./abap-parser.js";
import { buildStarterTemplateFileMap } from "./template-scaffold.js";
import {
  generateNewSe80Object,
  addMethodToClassSource,
} from "./object-creator.js";
import {
  loadDrafts,
  saveDrafts,
  spliceMethodIntoClassSource,
  buildSimpleUnifiedDiff,
  syncDirtyFilesToGitHub,
} from "./github-sync.js";
import {
  findLocalWhereUsed,
  findGlobalWhereUsed,
  resolveDoubleClick,
  buildTypeHierarchy,
  scanRepository,
} from "./where-used.js";
import {
  esc,
  renderAbapEditor,
  computeFoldRanges,
  highlightAbapCodeBlock,
} from "./editor.js";
import { HanaDB } from "./hana-db.js";
import { renderSe24TestRunner, renderSe16n } from "./runner-ui.js";
import { renderDebuggerView } from "./debugger-ui.js";
import {
  renderSe09,
  renderStms,
  executeSe09Release,
  executeStmsImport,
} from "./cts-ui.js";
import { renderGwClient, executeGatewayRequest } from "./gw-client.js";
import {
  runAtcChecks,
  renderCallGraphView,
  renderDiffView,
  fetchGitHubBranchDiff,
  validateHanaSeed,
} from "./atc-callgraph.js";
import {
  getCompletionItems,
  getLiveDiagnostics,
  getElementInfo,
} from "./editor-intel.js";
import {
  renderSt05Sat,
  renderSm30,
  renderSm37Sp01,
  runBackgroundJob,
} from "./basis-tools.js";
import { renderFioriPreview } from "./rap-fiori.js";
import {
  DEFAULT_SYSTEMS,
  NativeEngineClient,
  renderSapLogon800,
} from "./sap-logon-800.js";
import { sapIcon } from "./sap-icons.js";
import {
  renderSe38,
  renderSe37,
  renderSe91,
  renderSe18Se19,
  renderSt22,
  renderSlg1,
  renderSm59,
  renderSm12,
  renderSu53,
  renderPfcgSu01,
  prettyPrintAbap,
  checkAbapSyntax,
  generateAbapPattern,
} from "./workbench-tx.js";

let _runtimeMod = null;
async function ensureRuntimeLoaded() {
  if (!_runtimeMod) _runtimeMod = await import("./abap-runtime.js");
  if (!RUNTIME || RUNTIME.model !== MODEL || RUNTIME.db !== DB) {
    RUNTIME = new _runtimeMod.AbapRuntime(MODEL, DB);
  }
  return RUNTIME;
}

const VALID_TCODES = new Set([
  "LOGON",
  "SE24",
  "SE11",
  "SEGW",
  "SE16N",
  "SE38",
  "SE37",
  "SE91",
  "SE18",
  "SE19",
  "ST22",
  "SLG1",
  "SM59",
  "SM12",
  "SU53",
  "PFCG",
  "SU01",
  "ST05",
  "SAT",
  "SM30",
  "SM37",
  "SP01",
  "SE09",
  "SE10",
  "STMS",
  "GW_CLIENT",
  "/IWFND/GW_CLIENT",
  "FIORI",
  "ATC",
  "CALLGRAPH",
  "DIFF",
]);
const MAX_SESSIONS = 6;
const RECENT_KEY = "sap_bc_recent_repos_v1";
const TOKEN_KEY = "sap_bc_gh_token_v1";

let MODEL = { oo: {}, ddic: {}, segw: [], fileMap: {}, sandboxSeed: null };
let ORIGINAL_FILES = {};
let DIRTY_FILES = {};
let INACTIVE_FILES = new Set();
let DB = new HanaDB();
let RUNTIME = null;
let NATIVE_CLIENT = new NativeEngineClient("http://127.0.0.1:8000");
let LOGON_STATE = {
  systems: DEFAULT_SYSTEMS,
  selectedId: "DEV",
  theme: "quartz",
};
let USER_GITHUB_REPOS = [
  {
    fullName: "plagur2/abap-ado-transport-sync",
    owner: "plagur2",
    repo: "abap-ado-transport-sync",
    defaultBranch: "main",
    description: "CTS Transport Sync (Default)",
  },
];
let REPO_META = {
  owner: "plagur2",
  repo: "abap-ado-transport-sync",
  branch: "main",
  commitSha: "",
  fileCount: 0,
};

function createSession(tcode = "SE24") {
  return {
    id: Math.random().toString(36).slice(2, 8),
    tcode,
    objectName: "",
    tab: "Methods",
    viewMode: "form", // form | source | section | localsDef | localsImp | testClasses | hierarchy
    sectionName: "PUBLIC",
    activeMethod: null,
    showSignature: true,
    highlightParam: "",
    highlightAttr: "",
    selectedToken: "",
    jumpLine: 0,
    foldedStarts: new Set(),
    wordWrap: false,
    editMode: false,
    findOpen: false,
    findQuery: "",
    methodFilter: "",
    selectedMethodRow: "",
    attrFilter: "",
    ddicName: "",
    ddicTab: "Fields",
    ddicHighlightField: "",
    ddicInitMode: false,
    ddicRadio: "TABL",
    segwIdx: 0,
    sidebarFilter: "",
    se80Scope: "ALL",
    expandedTree: new Set(),
    runner: {
      methodName: "",
      inputs: {},
      activeScenarioId: "",
      lastResult: null,
      resultTab: "output",
    },
    se16: {
      tableName: "",
      subTab: "criteria",
      maxHits: 500,
      sapEdit: true,
      criteria: {},
      hiddenCols: new Set(),
      filter: "",
      sqlQuery: "",
      sqlResult: null,
      sqlError: "",
    },
    se38: { progName: "", params: {}, lastResult: null },
    se37: { fmName: "", inputs: {}, lastResult: null },
    se91: { className: "" },
    se09: { lastResult: null },
    stms: { lastResult: null },
    gw: { serviceIdx: 0, method: "GET", uri: "", body: "", lastResponse: null },
    diff: { base: "", head: "", result: null, error: "" },
    sm30: { tableName: "" },
    fiori: { ddlsName: "", search: "" },
    history: [],
  };
}

const app = {
  sessions: [createSession("SE24")],
  activeIdx: 0,
  status: { type: "info", text: "Connecting to GitHub..." },
  dock: { open: false, title: "", subtitle: "", hits: [] },
  breakpoints: new Set(),
  debugArmed: false,
  debugSession: null,
};

const cur = () => app.sessions[app.activeIdx];
const setStatus = (type, text) => {
  app.status = { type, text };
};

function getInitialRepoConfig() {
  const p = new URLSearchParams(location.search);
  const rawRepo = p.get("repo") || "plagur2/abap-ado-transport-sync";
  const [owner, repo] = rawRepo.split("/");
  return {
    owner: owner || "plagur2",
    repo: repo || "abap-ado-transport-sync",
    branch: p.get("branch") || "main",
    token: sessionStorage.getItem(TOKEN_KEY) || "",
    tcode: (p.get("tcode") || "").toUpperCase(),
    obj: (p.get("obj") || "").toUpperCase(),
    method: (p.get("method") || "").toUpperCase(),
  };
}

function getRecentRepos() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
}

function saveRecentRepo(owner, repo, branch) {
  const entry = `${owner}/${repo}@${branch}`;
  const list = [entry, ...getRecentRepos().filter((x) => x !== entry)].slice(
    0,
    6,
  );
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {}
}

function pushHistory() {
  const s = cur();
  s.history.push({
    tcode: s.tcode,
    objectName: s.objectName,
    tab: s.tab,
    viewMode: s.viewMode,
    sectionName: s.sectionName,
    activeMethod: s.activeMethod,
    jumpLine: s.jumpLine,
    ddicName: s.ddicName,
    ddicTab: s.ddicTab,
  });
  if (s.history.length > 50) s.history.shift();
}

function goBack() {
  const s = cur();
  if (!s.history.length) return;
  const prev = s.history.pop();
  Object.assign(s, prev);
  s.highlightParam = "";
  s.highlightAttr = "";
  s.foldedStarts = new Set();
  setStatus(
    "info",
    `Returned to ${s.tcode}${s.activeMethod ? " (" + s.objectName + "=>" + s.activeMethod + ")" : ""}.`,
  );
  render();
  scrollToJumpLine();
}

function scrollToJumpLine() {
  const s = cur();
  if (s.jumpLine > 0) {
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-code-line="${s.jumpLine}"]`);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }
}

/* =====================================================================
   AUTHENTIC SAP GUI OK-CODE HANDLER (/n, /o, /i)
   ===================================================================== */
function executeCommand(rawInput) {
  const cmd = String(rawInput || "")
    .trim()
    .toUpperCase();
  if (!cmd) return;

  const s = cur();
  const isInsideTx = s.tcode !== "SESSION_MANAGER";

  if (cmd === "&SAP_EDIT") {
    s.se16.sapEdit = !s.se16.sapEdit;
    setStatus(
      "success",
      s.se16.sapEdit
        ? "SAP editing function is activated (&SAP_EDIT)."
        : "SAP editing function is deactivated.",
    );
    render();
    return;
  }

  if (cmd === "/H") {
    app.debugArmed = !app.debugArmed;
    setStatus(
      "success",
      app.debugArmed
        ? "Debugging switched on (/h) — next F8 run will open the ABAP Debugger."
        : "Debugging switched off.",
    );
    renderStatusBar();
    return;
  }

  if (cmd === "/I") {
    if (app.sessions.length > 1) {
      app.sessions.splice(app.activeIdx, 1);
      app.activeIdx = Math.max(0, app.activeIdx - 1);
      setStatus(
        "success",
        `Closed session. Active session: ${app.activeIdx + 1} (${cur().tcode}).`,
      );
    } else {
      s.tcode = "SESSION_MANAGER";
      s.activeMethod = null;
      s.history = [];
      setStatus(
        "info",
        "Last session returned to SAP Easy Access (SESSION_MANAGER).",
      );
    }
    render();
    return;
  }

  if (cmd === "/N") {
    s.tcode = "SESSION_MANAGER";
    s.activeMethod = null;
    s.history = [];
    setStatus(
      "success",
      "Exited to SAP Easy Access. You may now enter SE11, SE24, or SEGW directly without /n.",
    );
    render();
    return;
  }

  if (cmd === "/O") {
    if (app.sessions.length >= MAX_SESSIONS) {
      setStatus(
        "error",
        `Maximum number of SAP GUI sessions (${MAX_SESSIONS}) reached.`,
      );
      render();
      return;
    }
    const ns = createSession("SESSION_MANAGER");
    initSessionDefaults(ns);
    app.sessions.push(ns);
    app.activeIdx = app.sessions.length - 1;
    setStatus(
      "success",
      `Opened Session ${app.activeIdx + 1} (SAP Easy Access).`,
    );
    render();
    return;
  }

  let prefix = "",
    target = cmd;
  if (cmd.startsWith("/N")) {
    prefix = "/N";
    target = cmd.slice(2).trim();
  } else if (cmd.startsWith("/O")) {
    prefix = "/O";
    target = cmd.slice(2).trim();
  } else if (cmd.startsWith("/") && !VALID_TCODES.has(cmd)) {
    setStatus(
      "error",
      `Invalid command "${cmd}". Supported prefixes: /n, /o, /i, /h.`,
    );
    render();
    return;
  }

  if (!VALID_TCODES.has(target)) {
    setStatus(
      "error",
      `Transaction ${target || cmd} does not exist. Available: ${[...VALID_TCODES].join(", ")}.`,
    );
    render();
    return;
  }

  if (isInsideTx && !prefix) {
    setStatus(
      "error",
      `Already inside transaction ${s.tcode}. Prefix with /n${target} (replace current session) or /o${target} (open in new session).`,
    );
    render();
    return;
  }

  if (prefix === "/O") {
    if (app.sessions.length >= MAX_SESSIONS) {
      setStatus(
        "error",
        `Maximum number of SAP GUI sessions (${MAX_SESSIONS}) reached. Close a session with /i first.`,
      );
      render();
      return;
    }
    const ns = createSession(target);
    initSessionDefaults(ns);
    app.sessions.push(ns);
    app.activeIdx = app.sessions.length - 1;
    setStatus(
      "success",
      `Opened transaction ${target} in new Session ${app.activeIdx + 1}.`,
    );
    render();
    return;
  }

  s.tcode = target;
  s.activeMethod = null;
  s.viewMode = "form";
  s.jumpLine = 0;
  s.history = [];
  initSessionDefaults(s);
  setStatus(
    "success",
    `Switched to transaction ${target}${prefix ? " via " + prefix + target : ""}.`,
  );
  render();
}

function initSessionDefaults(s) {
  const ooNames = Object.keys(MODEL.oo).sort();
  const ddicNames = Object.keys(MODEL.ddic).sort();
  if (!s.objectName || !MODEL.oo[s.objectName]) {
    s.objectName =
      ooNames.find((n) => MODEL.oo[n].kind === "CLAS") || ooNames[0] || "";
  }
  if (!s.ddicName || !MODEL.ddic[s.ddicName]) {
    s.ddicName =
      ddicNames.find((n) => MODEL.ddic[n].kind === "TABL") ||
      ddicNames[0] ||
      "";
  }
}

/* =====================================================================
   NAVIGATION, WHERE-USED & DOUBLE-CLICK EXECUTION
   ===================================================================== */
function openDock(title, hits) {
  app.dock = { open: true, title, hits };
  renderDock();
}

function applyNavigationResult(res) {
  if (!res) {
    setStatus(
      "info",
      "No definition or where-used references found for selected token.",
    );
    renderStatusBar();
    return;
  }

  if (res.action === "where_used") {
    openDock(`Where-Used List: ${res.symbol} (${res.scope})`, res.hits);
    setStatus(
      "success",
      `Where-Used for ${res.symbol}: ${res.hits.length} hit(s) found.`,
    );
    renderStatusBar();
    return;
  }

  // Go to target
  const s = cur();
  pushHistory();
  s.highlightParam = "";
  s.highlightAttr = "";
  s.ddicHighlightField = "";
  s.jumpLine = 0;
  s.foldedStarts = new Set();

  if (res.targetKind === "METHOD_LINE") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = "Methods";
    s.viewMode = "form";
    s.activeMethod = res.methodName;
    s.jumpLine = res.line || 1;
    setStatus(
      "success",
      res.info ||
        `Navigated to ${res.objectName}=>${res.methodName} (line ${s.jumpLine}).`,
    );
  } else if (res.targetKind === "PARAM") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = "Methods";
    s.viewMode = "form";
    s.activeMethod = res.methodName;
    s.showSignature = true;
    s.highlightParam = res.paramName || "";
    setStatus(
      "success",
      res.info || `Highlighted parameter ${res.paramName} in Signature.`,
    );
  } else if (res.targetKind === "OO_ATTR") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = "Attributes";
    s.viewMode = "form";
    s.activeMethod = null;
    s.highlightAttr = res.attrName || "";
    setStatus(
      "success",
      res.info ||
        `Navigated to attribute ${res.attrName} in ${res.objectName}.`,
    );
  } else if (res.targetKind === "OO_PROP") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = "Properties";
    s.viewMode = "form";
    s.activeMethod = null;
  } else if (res.targetKind === "OO_INTF") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = "Interfaces";
    s.viewMode = "form";
    s.activeMethod = null;
  } else if (res.targetKind === "OO_INCLUDE") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.viewMode = res.includeKey;
    s.activeMethod = null;
    s.jumpLine = res.line || 1;
  } else if (res.targetKind === "OO_OBJ") {
    s.tcode = "SE24";
    s.objectName = res.objectName;
    s.tab = MODEL.oo[res.objectName]?.methods?.length
      ? "Methods"
      : "Attributes";
    s.viewMode = "form";
    s.activeMethod = null;
    setStatus("info", `Opened ${res.objectName} in SE24.`);
  } else if (res.targetKind === "DDIC" || res.targetKind === "DDIC_DDL") {
    s.tcode = "SE11";
    s.ddicName = res.ddicName;
    s.ddicTab = res.targetKind === "DDIC_DDL" ? "DDL" : "Fields";
    s.ddicHighlightField = res.fieldName || "";
    s.jumpLine = res.line || 0;
    setStatus("info", `Opened ${res.ddicName} in SE11.`);
  }

  render();
  scrollToJumpLine();
}

function getActiveEditorCode() {
  const s = cur();
  if (s.tcode === "SE11") return MODEL.ddic[s.ddicName]?.ddl || "";
  const obj = MODEL.oo[s.objectName];
  if (!obj) return "";
  if (s.activeMethod)
    return obj.methods.find((m) => m.name === s.activeMethod)?.code || "";
  if (s.viewMode === "source") return obj.fullSource || "";
  if (s.viewMode === "section") return obj.sections?.[s.sectionName] || "";
  if (s.viewMode === "localsDef") return obj.localsDef || "";
  if (s.viewMode === "localsImp") return obj.localsImp || "";
  if (s.viewMode === "testClasses") return obj.testClasses || "";
  return "";
}

function triggerToolbarWhereUsed() {
  const s = cur();
  const obj = MODEL.oo[s.objectName];
  const meth =
    obj && s.activeMethod
      ? obj.methods.find((m) => m.name === s.activeMethod)
      : null;

  // 1. If a token is selected inside the editor, run Where-Used on it
  if (s.selectedToken) {
    const sym = s.selectedToken.toUpperCase();
    if (
      obj &&
      meth &&
      (meth.localDecls?.[sym] ||
        (meth.parameters || []).some((p) => p.name === sym))
    ) {
      const hits = findLocalWhereUsed(obj, meth, sym);
      openDock(`Where-Used List: ${sym} (${obj.name}=>${meth.name})`, hits);
      setStatus(
        "success",
        `Where-Used for local symbol ${sym}: ${hits.length} hit(s).`,
      );
      renderStatusBar();
      return;
    }
    const hits = findGlobalWhereUsed(MODEL, sym);
    openDock(`Where-Used List: ${sym} (Repository)`, hits);
    setStatus(
      "success",
      `Where-Used for ${sym}: ${hits.length} hit(s) across repository.`,
    );
    renderStatusBar();
    return;
  }

  // 2. Otherwise run Where-Used for the currently open Method / Class / DDIC object
  if (s.tcode === "SE11" && s.ddicName) {
    const hits = findGlobalWhereUsed(MODEL, s.ddicName);
    openDock(
      `Where-Used List: ${s.ddicName} (SE11 ${MODEL.ddic[s.ddicName]?.kind || ""})`,
      hits,
    );
    setStatus(
      "success",
      `Where-Used for ${s.ddicName}: ${hits.length} hit(s).`,
    );
  } else if (s.tcode === "SE24" && obj) {
    const sym = meth ? meth.name : obj.name;
    const hits = findGlobalWhereUsed(MODEL, sym, meth ? obj.name : "");
    openDock(`Where-Used List: ${sym} (Repository)`, hits);
    setStatus("success", `Where-Used for ${sym}: ${hits.length} hit(s).`);
  }
  renderStatusBar();
}

function describeSelectedToken(tok) {
  const u = tok.toUpperCase();
  const s = cur();
  const obj = MODEL.oo[s.objectName];
  const meth =
    obj && s.activeMethod
      ? obj.methods.find((m) => m.name === s.activeMethod)
      : null;

  if (meth?.localDecls?.[u]) {
    const d = meth.localDecls[u];
    return `Local variable ${u} (${d.kind}${d.type ? " " + d.type : ""}, defined at line ${d.line}) — Double-click usage to jump to line ${d.line}, or double-click line ${d.line} for Where-Used.`;
  }
  const param = meth?.parameters?.find((p) => p.name === u);
  if (param) {
    return `Method parameter ${param.name} (${param.kind} ${param.typing} ${param.type}) — Double-click to jump to Signature.`;
  }
  const attr = obj?.attributes?.find((a) => a.name === u);
  if (attr) {
    return `${attr.visibility} ${attr.level} ${attr.name} (${attr.typing} ${attr.type}) — Double-click to navigate.`;
  }
  const ownM = obj?.methods?.find(
    (m) => m.name === u || m.name.endsWith("~" + u),
  );
  if (ownM) {
    return `Method ${obj.name}=>${ownM.name} (${ownM.visibility} ${ownM.level}) — Double-click to jump to its code.`;
  }
  if (MODEL.oo[u])
    return `${MODEL.oo[u].kind} ${u}: ${MODEL.oo[u].description || "Repository object"} — Double-click to open in SE24.`;
  if (MODEL.ddic[u])
    return `SE11 ${MODEL.ddic[u].kind} ${u}: ${MODEL.ddic[u].description || "DDIC object"} — Double-click to open in SE11.`;
  return `Selected symbol: ${u} — Double-click to jump to code/definition or press Ctrl+Shift+F3 for Where-Used.`;
}

/**
 * Updates token occurrence highlighting & status bar IN-PLACE without rebuilding DOM,
 * so the browser's native `dblclick` event always fires reliably on the clicked token!
 */
function selectTokenInPlace(tok) {
  const up = tok.toUpperCase();
  cur().selectedToken = up;
  document.querySelectorAll("#abap-editor-body [data-tok]").forEach((el) => {
    el.classList.toggle("abap-occ", el.dataset.tok === up);
  });
  const badge = document.getElementById("ed-selected-badge");
  if (badge) {
    badge.classList.remove("hidden");
    badge.innerHTML = `Selected: <strong>${esc(up)}</strong>`;
  }
  setStatus("info", describeSelectedToken(up));
  renderStatusBar();
}

/* =====================================================================
   RENDERERS (SAP BLUE CRYSTAL SE24 / SE11 / SEGW / SE80 / WHERE-USED)
   ===================================================================== */
function typeLink(t) {
  if (!t) return "";
  const u = t.toUpperCase();
  if (MODEL.oo[u] || MODEL.ddic[u]) {
    return `<button class="link-btn mono" data-nav-sym="${u}">${esc(u)}</button>`;
  }
  return `<span class="mono">${esc(u)}</span>`;
}

function renderSessionBar() {
  document.getElementById("session-bar").innerHTML =
    app.sessions
      .map((sess, idx) => {
        const act = idx === app.activeIdx;
        const lbl =
          sess.tcode === "SESSION_MANAGER"
            ? "SAP Easy Access"
            : sess.tcode === "LOGON"
              ? "SAP Logon 800"
              : sess.tcode === "SE24"
                ? `SE24 ${sess.objectName || ""}${sess.viewMode === "runner" ? " (F8)" : sess.activeMethod ? "=>" + sess.activeMethod : ""}`
                : sess.tcode === "SE11"
                  ? `SE11 ${sess.ddicName || ""}`
                  : sess.tcode === "SE16N"
                    ? `SE16N ${sess.se16?.tableName || "HANA"}`
                    : sess.tcode === "SE38"
                      ? `SE38 ${sess.se38?.progName || ""}`
                      : sess.tcode === "SE37"
                        ? `SE37 ${sess.se37?.fmName || ""}`
                        : sess.tcode === "SEGW"
                          ? `SEGW ${MODEL.segw[sess.segwIdx]?.project || ""}`
                          : sess.tcode;
        return `<div class="sap800-wintab ${act ? "active" : ""}" data-switch-sess="${idx}">
        <span class="mono">${esc(lbl.trim())}</span>
        ${app.sessions.length > 1 ? `<button data-close-sess="${idx}" class="sap800-wintab-close" title="Close Session (/i)">&times;</button>` : ""}
      </div>`;
      })
      .join("") +
    `<button data-exec-cmd="/o" class="sap800-addtab" title="Create New SAP GUI Session (/o)">+</button>`;
}

function renderSidebar() {
  const s = cur();
  const q = s.sidebarFilter.trim().toUpperCase();
  const scope = s.se80Scope || "ALL";
  const ooAll = Object.values(MODEL.oo).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const folders = [...new Set(ooAll.map((o) => o.folder))].sort();

  let html = "";
  if (scope !== "DDIC") {
    for (const folder of folders) {
      const items = ooAll.filter(
        (o) =>
          o.folder === folder &&
          (scope === "ALL" ||
            (scope === "CLAS" && (o.kind === "CLAS" || o.kind === "INTF")) ||
            (scope === "PROG" && o.kind === "PROG")) &&
          (!q ||
            o.name.includes(q) ||
            (o.description || "").toUpperCase().includes(q) ||
            o.methods.some((m) => m.name.includes(q))),
      );
      if (!items.length) continue;
      html += `<div><div class="tree-group-title">${sapIcon("folder")} ${esc(folder)} (${items.length})</div>`;
      for (const o of items) {
        const isAct =
          s.tcode === "SE24" && s.objectName === o.name && !s.activeMethod;
        const isExp =
          s.expandedTree.has(o.name) ||
          (q && o.methods.some((m) => m.name.includes(q)));
        const iconKey =
          o.kind === "INTF" ? "intf" : o.kind === "PROG" ? "prog" : "clas";
        html += `<div class="row" style="gap:2px;flex-wrap:nowrap">
          ${o.methods.length ? `<button data-toggle-tree="${o.name}" class="fold-btn" title="Expand methods">${isExp ? "−" : "+"}</button>` : '<span style="width:13px"></span>'}
          <button data-open-oo="${o.name}" class="tree-item mono ${isAct ? "active" : ""}">
            <span style="display:flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${sapIcon(iconKey)}${o.files?.some((f) => f in DIRTY_FILES) ? '<span style="color:var(--warning)" title="Modified locally">&#9679;</span>' : ""}${esc(o.name)}</span>
            <span style="opacity:0.65;font-size:10px">${o.kind}</span>
          </button>
        </div>`;
        if (isExp && o.methods.length) {
          const meths = o.methods.filter(
            (m) => !q || m.name.includes(q) || o.name.includes(q),
          );
          html +=
            `<div class="tree-children">` +
            meths
              .map(
                (m) =>
                  `<button data-tree-method="${o.name}|${esc(m.name)}" class="tree-subitem mono ${s.tcode === "SE24" && s.objectName === o.name && s.activeMethod === m.name ? "active" : ""}">${sapIcon("method")} ${esc(m.name)}</button>`,
              )
              .join("") +
            `</div>`;
        }
      }
      html += `</div>`;
    }
  }

  if (scope === "ALL" || scope === "DDIC") {
    const ddicAll = Object.values(MODEL.ddic)
      .filter(
        (d) =>
          !q ||
          d.name.includes(q) ||
          (d.description || "").toUpperCase().includes(q),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    if (ddicAll.length) {
      const shown =
        q || scope === "DDIC"
          ? ddicAll.slice(0, 40)
          : [
              ...ddicAll.filter((d) => d.kind === "TABL"),
              ...ddicAll.filter((d) => d.kind === "STRU").slice(0, 6),
            ];
      html += `<div><div class="tree-group-title">${sapIcon("table")} Dictionary Objects (${Object.keys(MODEL.ddic).length})</div>`;
      for (const d of shown) {
        const isAct = s.tcode === "SE11" && s.ddicName === d.name;
        html += `<button data-nav-sym="${d.name}" class="tree-item mono ${isAct ? "active" : ""}">
          <span style="display:flex;align-items:center;gap:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${sapIcon("table")}${esc(d.name)}</span>
          <span style="opacity:0.65;font-size:10px">${d.kind}</span>
        </button>`;
      }
      html += `</div>`;
    }
  }

  document.getElementById("sidebar-tree").innerHTML =
    html || `<div class="muted">No matching repository objects.</div>`;
}

function renderQuickJump() {
  const s = cur();
  const sel = document.getElementById("quick-jump");
  sel.innerHTML =
    `<optgroup label="SE24 Classes & Interfaces">${Object.keys(MODEL.oo)
      .sort()
      .map(
        (n) =>
          `<option value="${n}" ${s.tcode === "SE24" && s.objectName === n ? "selected" : ""}>${n}</option>`,
      )
      .join("")}</optgroup>` +
    `<optgroup label="SE11 Dictionary">${Object.keys(MODEL.ddic)
      .sort()
      .map(
        (n) =>
          `<option value="${n}" ${s.tcode === "SE11" && s.ddicName === n ? "selected" : ""}>${n} (${MODEL.ddic[n].kind})</option>`,
      )
      .join("")}</optgroup>`;
}

function computeSapScreenTitle(s) {
  const mode = s.editMode ? "Change" : "Display";
  if (s.tcode === "SESSION_MANAGER") return "SAP Easy Access";
  if (s.tcode === "LOGON") return "SAP Logon 800 — System Launchpad";
  if (s.tcode === "SE24") {
    if (s.viewMode === "debugger") return "ABAP Debugger — Desktop 3";
    if (s.viewMode === "runner")
      return `Test Class ${s.objectName || ""} — Execution Environment`;
    const kindLbl =
      MODEL.oo[s.objectName]?.kind === "INTF"
        ? "Interface"
        : MODEL.oo[s.objectName]?.kind === "PROG"
          ? "Program"
          : "Class";
    return `Class Builder: ${mode} ${kindLbl} ${s.objectName || ""}${s.activeMethod ? ` (${s.activeMethod})` : ""}`;
  }
  if (s.tcode === "SE11")
    return `ABAP Dictionary: ${mode} ${MODEL.ddic[s.ddicName]?.kind || "Object"} ${s.ddicName || ""}`;
  if (s.tcode === "SE16N")
    return `General Table Display: ${s.se16?.tableName || "Local HANA DB"}`;
  if (s.tcode === "SE38")
    return `ABAP Editor: ${s.se38?.progName || "Initial Screen"}`;
  if (s.tcode === "SE37")
    return `Function Builder: ${s.se37?.fmName || "Initial Screen"}`;
  if (s.tcode === "SE09" || s.tcode === "SE10") return "Transport Organizer";
  if (s.tcode === "STMS") return "Transport Management System — Import Queue";
  if (s.tcode === "SEGW")
    return `SAP Gateway Service Builder: ${MODEL.segw[s.segwIdx]?.project || ""}`;
  if (s.tcode === "GW_CLIENT" || s.tcode === "/IWFND/GW_CLIENT")
    return "SAP Gateway Client (/IWFND/GW_CLIENT)";
  if (s.tcode === "SE91")
    return `Message Maintenance: ${s.se91?.className || ""}`;
  if (s.tcode === "SE18" || s.tcode === "SE19")
    return `BAdI Builder (${s.tcode})`;
  if (s.tcode === "ST22") return "ABAP Runtime Errors (ST22)";
  if (s.tcode === "SLG1") return "Analyze Application Log (SLG1)";
  if (s.tcode === "SM59") return "Configuration of RFC Connections (SM59)";
  if (s.tcode === "SM12") return "Select Lock Entries (SM12)";
  if (s.tcode === "SU53") return "Evaluate Authorization Check (SU53)";
  if (s.tcode === "PFCG" || s.tcode === "SU01")
    return "Role & User Maintenance (PFCG / SU01)";
  if (s.tcode === "ST05") return "Performance Trace (ST05)";
  if (s.tcode === "SAT") return "ABAP Runtime Analysis (SAT)";
  if (s.tcode === "SM30") return "Maintain Table Views (SM30)";
  if (s.tcode === "SM37") return "Simple Job Selection (SM37)";
  if (s.tcode === "SP01") return "Output Controller: Spool Requests (SP01)";
  if (s.tcode === "FIORI") return "SAP Fiori Elements Preview (RAP / CDS)";
  if (s.tcode === "ATC") return "ABAP Test Cockpit — Findings";
  if (s.tcode === "CALLGRAPH") return "ABAP Call & Dependency Hierarchy";
  if (s.tcode === "DIFF") return "Version Management — Branch Comparison";
  return s.tcode;
}

function renderBreadcrumbs() {
  const s = cur();
  const titleEl = document.getElementById("sap-screen-title");
  if (titleEl) titleEl.textContent = computeSapScreenTitle(s);
  const parts = [`<strong class="mono">${s.tcode}</strong>`];
  if (s.tcode === "SE24" && s.objectName) {
    parts.push(
      `<button class="link-btn mono" data-open-oo="${s.objectName}">${s.objectName}</button>`,
    );
    if (s.activeMethod) {
      parts.push(
        `<button class="link-btn" data-se24-tab="Methods">Methods</button>`,
      );
      parts.push(`<strong class="mono">${esc(s.activeMethod)}</strong>`);
    } else {
      parts.push(`<span>${s.viewMode === "form" ? s.tab : s.viewMode}</span>`);
    }
  } else if (s.tcode === "SE11" && s.ddicName) {
    parts.push(`<strong class="mono">${s.ddicName}</strong>`);
    parts.push(
      `<span class="muted">(${MODEL.ddic[s.ddicName]?.kind || ""})</span>`,
    );
  } else if (s.tcode === "SE16N") {
    parts.push(
      `<strong class="mono">${esc(s.se16?.tableName || "HANA DB")}</strong>`,
    );
    parts.push(`<span class="muted">(Local HANA)</span>`);
  } else if (s.tcode === "SEGW") {
    parts.push(
      `<strong class="mono">${MODEL.segw[s.segwIdx]?.project || "Gateway Services"}</strong>`,
    );
  } else {
    parts.push(`<span>SAP Easy Access</span>`);
  }
  document.getElementById("breadcrumbs").innerHTML = parts.join(
    '<span class="muted"> &#8250; </span>',
  );
}

function renderStatusBar() {
  const s = cur();
  const bar = document.getElementById("status-bar");
  const icon =
    app.status.type === "error"
      ? "&#10006; "
      : app.status.type === "success"
        ? "&#10004; "
        : "&#9432; ";
  bar.className = `sap-status status-${app.status.type}`;
  document.getElementById("status-msg").innerHTML = icon + esc(app.status.text);
  const sys = DB.system || { sysid: "DEV", mandt: "100", uname: "DEVELOPER" };
  const engineLbl = NATIVE_CLIENT?.connected
    ? `SQLite ${NATIVE_CLIENT.info?.sqliteVersion || "3"}`
    : "Web HANA";
  document.getElementById("status-meta").innerHTML =
    `<span class="sap800-statcell"><strong>${esc(sys.sysid)}</strong> (${esc(sys.mandt)})</span>` +
    `<span class="sap800-statcell">${esc(sys.uname)}</span>` +
    `<span class="sap800-statcell"><strong>${esc(s.tcode)}</strong></span>` +
    `<span class="sap800-statcell">${esc(engineLbl)}</span>` +
    `<span class="sap800-statcell">INS</span>` +
    `<span class="sap800-statcell">${esc(REPO_META.owner)}/${esc(REPO_META.repo)}@${esc(REPO_META.branch)}</span>`;
}

function renderDock() {
  const dock = document.getElementById("bottom-dock");
  if (!app.dock.open) {
    dock.classList.add("hidden");
    return;
  }
  dock.classList.remove("hidden");
  document.getElementById("dock-title").textContent = app.dock.title;
  document.getElementById("dock-count").textContent =
    `${app.dock.hits.length} hit(s)`;

  const body = document.getElementById("dock-body");
  if (!app.dock.hits.length) {
    body.innerHTML = `<div class="sap-panel-pad muted text-center">No references found in this repository.</div>`;
    return;
  }
  body.innerHTML =
    `<table class="alv"><thead><tr><th>Object</th><th>Location</th><th>Line</th><th>Usage</th><th>Code / Reference</th></tr></thead><tbody>` +
    app.dock.hits
      .map(
        (h, i) => `<tr class="clickable" data-dock-hit="${i}">
      <td class="mono"><strong>${esc(h.objectName)}</strong></td>
      <td class="mono">${esc(h.subObject)}</td>
      <td class="mono text-right">${h.line || "—"}</td>
      <td><span class="badge">${esc(h.usage || "Match")}</span></td>
      <td class="mono">${esc(h.snippet)}</td>
    </tr>`,
      )
      .join("") +
    `</tbody></table>`;
}

function renderSignatureTable(obj, method) {
  const s = cur();
  if (!method.parameters.length && !method.exceptions.length) {
    return `<div class="sap-panel sap-panel-pad muted">${method.redefinition ? "Redefined method — signature inherited from superclass/interface." : "No explicit parameters or exceptions declared."}</div>`;
  }
  let html = `<div class="sap-panel">
    <div class="editor-bar"><strong>Method Signature — ${esc(method.name)}</strong><span class="muted">Double-click a parameter row to show its Where-Used inside this method</span></div>`;
  if (method.parameters.length) {
    html += `<div class="table-wrap"><table class="alv"><thead><tr><th>Parameter</th><th>Kind</th><th>Pass By</th><th>Typing</th><th>Associated Type</th><th>Opt.</th><th>Default</th></tr></thead><tbody>`;
    for (const p of method.parameters) {
      const hi = s.highlightParam === p.name ? "row-highlight" : "";
      html += `<tr class="clickable ${hi}" data-param-wu="${esc(p.name)}" title="Double-click to show Where-Used of ${esc(p.name)}">
        <td class="mono"><strong>${esc(p.name)}</strong></td>
        <td class="mono">${esc(p.kind)}</td>
        <td class="mono">${esc(p.passBy)}</td>
        <td class="mono">${esc(p.typing)}</td>
        <td>${typeLink(p.type)}</td>
        <td class="text-center">${p.optional ? "&#10003;" : ""}</td>
        <td class="mono muted">${esc(p.default)}</td>
      </tr>`;
    }
    html += `</tbody></table></div>`;
  }
  if (method.exceptions.length) {
    html += `<div class="sap-panel-pad" style="border-top:1px solid var(--grid-line)"><strong>Raising:</strong> ${method.exceptions.map(typeLink).join(", ")}</div>`;
  }
  return html + `</div>`;
}

function renderHierarchyView(obj) {
  const h = buildTypeHierarchy(MODEL, obj.name);
  return `<div class="sap-panel sap-panel-pad stack">
    <div class="row-between">
      <strong>Type Hierarchy for <span class="mono">${esc(h.name)}</span> (${h.kind})</strong>
      <button data-view-mode="form" class="sap-btn">Back to Form View</button>
    </div>
    <div class="grid-2">
      <div class="sap-panel sap-panel-pad stack">
        <div><strong>Superclass:</strong> ${h.superclass ? typeLink(h.superclass) : '<span class="muted">None (Root class)</span>'}</div>
        <div><strong>Implemented Interfaces:</strong> ${h.interfaces.length ? h.interfaces.map(typeLink).join(", ") : '<span class="muted">None</span>'}</div>
      </div>
      <div class="sap-panel sap-panel-pad stack">
        <div><strong>Direct Subclasses:</strong> ${h.subclasses.length ? h.subclasses.map(typeLink).join(", ") : '<span class="muted">None in repository</span>'}</div>
        <div><strong>Implementing Classes:</strong> ${h.implementers.length ? h.implementers.map(typeLink).join(", ") : '<span class="muted">None in repository</span>'}</div>
      </div>
    </div>
  </div>`;
}

function renderSe24() {
  const s = cur();
  const obj = MODEL.oo[s.objectName];
  if (!obj)
    return `<div class="sap-panel sap-panel-pad muted">Connect a compatible ABAP GitHub repository to browse classes in SE24.</div>`;

  // Inside SE24 Interactive Debugger (Desktop 3)
  if (s.viewMode === "debugger") {
    return renderDebuggerView({
      model: MODEL,
      debugSession: app.debugSession,
      breakpoints: app.breakpoints,
    });
  }

  // Inside SE24 F8 Test Runner
  if (s.viewMode === "runner") {
    return renderSe24TestRunner({
      model: MODEL,
      db: DB,
      runtime: RUNTIME,
      session: s,
      runnerState: s.runner,
    });
  }

  // Inside Method Editor
  if (s.activeMethod) {
    const idx = obj.methods.findIndex((m) => m.name === s.activeMethod);
    const m = obj.methods[idx];
    if (!m) {
      s.activeMethod = null;
      return renderSe24();
    }
    const prevM = idx > 0 ? obj.methods[idx - 1].name : null;
    const nextM =
      idx < obj.methods.length - 1 ? obj.methods[idx + 1].name : null;
    const findCnt = s.findQuery
      ? (
          m.code.match(
            new RegExp(
              s.findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
              "gi",
            ),
          ) || []
        ).length
      : 0;

    return `<div class="stack">
      <div class="sap-panel sap-panel-pad stack">
        <div class="row-between">
          <div class="row">
            <button data-close-method="1" class="sap-btn-back">&#8592; Methods (F3)</button>
            <strong class="mono" style="font-size:14px">${esc(obj.name)} &#8658; ${esc(m.name)}</strong>
            <span class="badge">${esc(m.visibility)} · ${esc(m.level)}</span>
          </div>
          <div class="row">
            ${m.code ? `<button data-run-method="${esc(m.name)}" class="sap-btn-back">&#9654; Test / Run (F8)</button>` : ""}
            <button id="btn-toggle-sig" class="${s.showSignature ? "sap-btn-primary" : "sap-btn"}">Signature</button>
            <button data-method-wu="${esc(m.name)}" class="sap-btn">Where-Used</button>
            <button ${prevM ? `data-open-method="${esc(prevM)}"` : "disabled"} class="sap-btn">&lsaquo; Prev</button>
            <button ${nextM ? `data-open-method="${esc(nextM)}"` : "disabled"} class="sap-btn">Next &rsaquo;</button>
          </div>
        </div>
        ${m.description ? `<div class="muted">${esc(m.description)}</div>` : ""}
      </div>
      ${s.showSignature ? renderSignatureTable(obj, m) : ""}
      ${
        s.editMode
          ? renderEditableAbapPanel(
              `Change Mode: ${obj.name}=>${m.name}`,
              m.code || "",
            )
          : renderAbapEditor({
              code:
                m.code ||
                "* Interface method declaration — no implementation body.",
              model: MODEL,
              title: `ABAP Editor: ${obj.name}=>${m.name}`,
              selectedToken: s.selectedToken,
              jumpLine: s.jumpLine,
              foldedStarts: s.foldedStarts,
              wordWrap: s.wordWrap,
              findOpen: s.findOpen,
              findQuery: s.findQuery,
              findCount: findCnt,
              breakpoints: new Set(
                [...app.breakpoints]
                  .filter((k) => k.startsWith(`${obj.name}|${m.name}|`))
                  .map((k) => Number(k.split("|")[2])),
              ),
            })
      }
    </div>`;
  }

  // Class / Interface Header & View Switcher
  let html = `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <span class="muted" style="text-transform:uppercase;font-weight:700">${obj.kind}</span>
          <strong class="mono" style="font-size:15px">${esc(obj.name)}</strong>
          <span class="badge ${obj.files?.some((f) => INACTIVE_FILES.has(f)) ? "" : "badge-active"}" style="${obj.files?.some((f) => INACTIVE_FILES.has(f)) ? "color:var(--warning);font-weight:700" : ""}">${obj.files?.some((f) => INACTIVE_FILES.has(f)) ? "&#9679; Inactive" : "&#9679; Active"}</span>
          <span class="badge">${esc(obj.classType)}</span>
        </div>
        <div class="row">
          <button data-view-mode="form" class="${s.viewMode === "form" ? "sap-btn-primary" : "sap-btn"}">Form-Based</button>
          <button data-view-mode="source" class="${s.viewMode === "source" ? "sap-btn-primary" : "sap-btn"}">Source Code-Based</button>
          ${
            obj.kind === "CLAS"
              ? `
            <button data-section="PUBLIC" class="${s.viewMode === "section" && s.sectionName === "PUBLIC" ? "sap-btn-primary" : "sap-btn"}">Public</button>
            <button data-section="PROTECTED" class="${s.viewMode === "section" && s.sectionName === "PROTECTED" ? "sap-btn-primary" : "sap-btn"}">Protected</button>
            <button data-section="PRIVATE" class="${s.viewMode === "section" && s.sectionName === "PRIVATE" ? "sap-btn-primary" : "sap-btn"}">Private</button>
          `
              : ""
          }
          ${obj.localsDef ? `<button data-view-mode="localsDef" class="${s.viewMode === "localsDef" ? "sap-btn-primary" : "sap-btn"}">Local Defs</button>` : ""}
          ${obj.localsImp ? `<button data-view-mode="localsImp" class="${s.viewMode === "localsImp" ? "sap-btn-primary" : "sap-btn"}">Local Imps</button>` : ""}
          ${obj.testClasses ? `<button data-view-mode="testClasses" class="${s.viewMode === "testClasses" ? "sap-btn-primary" : "sap-btn"}">Unit Tests</button>` : ""}
          <button data-view-mode="hierarchy" class="${s.viewMode === "hierarchy" ? "sap-btn-primary" : "sap-btn"}">Hierarchy</button>
          ${obj.kind === "CLAS" ? `<button data-run-method="" class="sap-btn-back">&#9654; Test (F8)</button>` : ""}
        </div>
      </div>
      <div class="row muted" style="gap:14px">
        <span><strong>Description:</strong> ${esc(obj.description || "—")}</span>
        ${obj.superclass ? `<span><strong>Superclass:</strong> ${typeLink(obj.superclass)}</span>` : ""}
        <span><strong>Package:</strong> <span class="mono">src/${esc(obj.folder)}/</span></span>
      </div>
    </div>`;

  if (s.viewMode === "hierarchy")
    return html + renderHierarchyView(obj) + `</div>`;

  if (s.viewMode !== "form" || obj.kind === "PROG") {
    const code = getActiveEditorCode();
    const findCnt = s.findQuery
      ? (
          code.match(
            new RegExp(
              s.findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
              "gi",
            ),
          ) || []
        ).length
      : 0;
    const edTitle = `${obj.name} — ${s.viewMode === "section" ? s.sectionName + " SECTION" : s.viewMode}`;
    return (
      html +
      (s.editMode
        ? renderEditableAbapPanel(`Change Mode: ${edTitle}`, code)
        : renderAbapEditor({
            code,
            model: MODEL,
            title: edTitle,
            selectedToken: s.selectedToken,
            jumpLine: s.jumpLine,
            foldedStarts: s.foldedStarts,
            wordWrap: s.wordWrap,
            findOpen: s.findOpen,
            findQuery: s.findQuery,
            findCount: findCnt,
          })) +
      `</div>`
    );
  }

  // SE24 Tabs
  const tabs = [
    "Properties",
    "Interfaces",
    "Friends",
    "Attributes",
    "Methods",
    "Events",
    "Types",
    "Aliases",
  ];
  html +=
    `<div class="sap-panel">
    <div class="sap-tabbar">` +
    tabs
      .map((t) => {
        const cnt =
          t === "Methods"
            ? obj.methods.length
            : t === "Attributes"
              ? obj.attributes.length
              : t === "Interfaces"
                ? obj.interfaces.length
                : null;
        return `<button data-se24-tab="${t}" class="sap-tab ${s.tab === t ? "sap-tab-active" : "sap-tab-idle"}">${t}${cnt !== null ? ` (${cnt})` : ""}</button>`;
      })
      .join("") +
    `</div><div class="sap-panel-pad">`;

  if (s.tab === "Properties") {
    html += `<div class="grid-2">
      <div class="sap-panel sap-panel-pad stack">
        <strong>General Data</strong>
        <div>Object: <strong class="mono">${esc(obj.name)}</strong> (${esc(obj.classType)})</div>
        <div>Description: ${esc(obj.description || "—")}</div>
        <div>Superclass: ${obj.superclass ? typeLink(obj.superclass) : "—"}</div>
        <div>Instantiation: ${esc(obj.instantiation)}</div>
        <div class="row"><label><input type="checkbox" disabled ${obj.final ? "checked" : ""} /> Final</label><label><input type="checkbox" disabled checked /> Unicode Checks Active</label></div>
      </div>
      <div class="sap-panel sap-panel-pad stack">
        <strong>Repository Source Files</strong>
        ${obj.files.map((f) => `<div class="mono" style="padding:3px 6px;background:var(--gutter-bg);border:1px solid var(--grid-line);border-radius:2px">${esc(f)}</div>`).join("")}
      </div>
    </div>`;
  } else if (s.tab === "Interfaces") {
    html += !obj.interfaces.length
      ? `<div class="muted text-center" style="padding:18px">No interfaces implemented by ${esc(obj.name)}.</div>`
      : `<div class="table-wrap"><table class="alv"><thead><tr><th>Interface</th><th>Description</th></tr></thead><tbody>` +
        obj.interfaces
          .map(
            (i) =>
              `<tr class="clickable"><td>${typeLink(i.name)}</td><td class="muted">${esc(MODEL.oo[i.name]?.description || i.description || "SAP Standard Interface")}</td></tr>`,
          )
          .join("") +
        `</tbody></table></div>`;
  } else if (s.tab === "Attributes") {
    const q = s.attrFilter.trim().toUpperCase();
    const list = obj.attributes.filter(
      (a) => !q || a.name.includes(q) || a.type.includes(q),
    );
    html += `<div class="row-between" style="margin-bottom:8px">
      <input id="attr-filter" type="text" class="sap-input" style="width:240px" value="${esc(s.attrFilter)}" placeholder="Filter attributes..." />
      <span class="muted">Double-click an attribute row to show its Where-Used List</span>
    </div>`;
    html += !list.length
      ? `<div class="muted text-center" style="padding:18px">No attributes defined.</div>`
      : `<div class="table-wrap"><table class="alv"><thead><tr><th>Attribute</th><th>Level</th><th>Visibility</th><th>RO</th><th>Typing</th><th>Associated Type</th><th>Initial Value</th></tr></thead><tbody>` +
        list
          .map(
            (
              a,
            ) => `<tr class="clickable ${s.highlightAttr === a.name ? "row-highlight" : ""}" data-attr-wu="${esc(a.name)}" title="Double-click for Where-Used of ${esc(a.name)}">
          <td class="mono"><strong>${esc(a.name)}</strong></td><td>${esc(a.level)}</td><td>${esc(a.visibility)}</td>
          <td class="text-center">${a.readOnly ? "&#10003;" : ""}</td><td class="mono">${esc(a.typing)}</td>
          <td>${typeLink(a.type)}</td><td class="mono muted">${esc(a.initialValue)}</td>
        </tr>`,
          )
          .join("") +
        `</tbody></table></div>`;
  } else if (s.tab === "Methods") {
    const q = s.methodFilter.trim().toUpperCase();
    const list = obj.methods.filter(
      (m) =>
        !q ||
        m.name.includes(q) ||
        (m.description || "").toUpperCase().includes(q),
    );
    html += `<div class="row-between" style="margin-bottom:8px">
      <div class="row">
        <input id="method-filter" type="text" class="sap-input" style="width:220px" value="${esc(s.methodFilter)}" placeholder="Filter methods..." />
        ${obj.kind === "CLAS" ? `<button id="btn-open-add-method" class="sap-btn-primary">+ Add Method</button>` : ""}
      </div>
      <span class="muted">Double-click a method row to jump to its code · Click WU for Where-Used</span>
    </div>`;
    html += !list.length
      ? `<div class="muted text-center" style="padding:18px">No methods declared.</div>`
      : `<div class="table-wrap"><table class="alv"><thead><tr><th>Method</th><th>Level</th><th>Visibility</th><th>Signature</th><th>Lines</th><th>Actions</th><th>Description</th></tr></thead><tbody>` +
        list
          .map((m) => {
            const lc = m.code ? m.code.split("\n").length : 0;
            const b = [
              m.redefinition ? "Redef" : "",
              m.forTesting ? "Test" : "",
              m.parameters.length ? `${m.parameters.length}p` : "",
              m.exceptions.length ? `${m.exceptions.length}e` : "",
            ]
              .filter(Boolean)
              .join(" · ");
            const selCls =
              s.selectedMethodRow === m.name ? "row-highlight" : "";
            return `<tr class="clickable ${selCls}" data-method-row="${esc(m.name)}" title="Double-click to open ABAP code of ${esc(m.name)}">
            <td class="mono"><strong style="color:var(--link)">${esc(m.name)}</strong></td>
            <td>${esc(m.level)}</td><td>${esc(m.visibility)}</td>
            <td class="muted">${esc(b || "—")}</td><td class="mono text-right">${lc || "—"}</td>
            <td><div class="row" style="gap:4px">
              <button class="sap-btn" style="padding:1px 6px;font-size:11px" data-open-method="${esc(m.name)}">Code</button>
              ${m.code ? `<button class="sap-btn-back" style="padding:1px 6px;font-size:11px" data-run-method="${esc(m.name)}" title="Execute ${esc(m.name)} (F8)">&#9654; Run</button>` : ""}
              <button class="sap-btn" style="padding:1px 6px;font-size:11px" data-method-wu="${esc(m.name)}">WU</button>
            </div></td>
            <td class="muted">${esc(m.description || "—")}</td>
          </tr>`;
          })
          .join("") +
        `</tbody></table></div>`;
  } else if (s.tab === "Types") {
    html += `<div class="sap-panel sap-panel-pad"><strong>0 Local Types</strong> — All ${Object.keys(MODEL.ddic).length} dictionary types live in SE11. Use <code>/nSE11</code> or <code>/oSE11</code> in the top-left command field.</div>`;
  } else {
    html += `<div class="muted text-center" style="padding:18px">No ${esc(s.tab)} defined in ${esc(obj.name)}.</div>`;
  }

  return html + `</div></div></div>`;
}

function renderSe11() {
  const s = cur();
  const allDdic = Object.values(MODEL.ddic);
  if (s.ddicInitMode || !allDdic.length) {
    const radio = s.ddicRadio || "TABL";
    const byKind = (k) =>
      allDdic
        .filter(
          (x) =>
            x.kind === k ||
            (k === "DATA_TYPE" &&
              (x.kind === "STRU" || x.kind === "DTEL" || x.kind === "TTYP")),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
    const curVal = s.ddicName || byKind("TABL")[0]?.name || "";
    const rows = [
      ["TABL", "Database table", byKind("TABL")],
      ["DDLS", "View / CDS View", byKind("DDLS")],
      ["DATA_TYPE", "Data type (STRU/DTEL/TTYP)", byKind("DATA_TYPE")],
      ["DOMA", "Domain", byKind("DOMA")],
      ["BDEF", "RAP Behavior Def. (BDEF)", byKind("BDEF")],
    ];
    return `<div class="se11-init-box stack">
      <strong style="font-size:14px">ABAP Dictionary: Initial Screen</strong>
      <form id="se11-init-form" class="stack" style="gap:4px">
        ${rows
          .map(
            ([k, lbl, items]) => `<div class="se11-radio-row">
          <label><input type="radio" name="se11-radio" value="${k}" ${radio === k ? "checked" : ""} /> ${esc(lbl)}</label>
          <input type="text" class="sap-input mono" data-se11-input="${k}" list="se11-dl-${k}" value="${radio === k ? esc(curVal) : ""}" ${radio === k ? "" : "disabled"} placeholder="${items[0]?.name || ""}" />
          <datalist id="se11-dl-${k}">${items.map((x) => `<option value="${esc(x.name)}">${esc(x.description || "")}</option>`).join("")}</datalist>
          <span class="muted" style="font-size:11px">${items.length} in repo</span>
        </div>`,
          )
          .join("")}
        <div class="row" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--grid-line)">
          <button type="submit" class="sap-btn-primary">${sapIcon("display")} Display</button>
          <button type="button" id="btn-se11-init-create" class="sap-btn">Create...</button>
          <button type="button" id="btn-se11-init-contents" class="sap-btn">${sapIcon("table")} Contents (SE16N)</button>
        </div>
      </form>
    </div>`;
  }

  const d = MODEL.ddic[s.ddicName] || allDdic[0];
  s.ddicName = d.name;

  const kinds = [
    ["TABL", "Tables"],
    ["STRU", "Structures"],
    ["TTYP", "Table Types"],
    ["DTEL", "Data Elements"],
    ["DOMA", "Domains"],
    ["DDLS", "CDS Views"],
    ["BDEF", "RAP BDEFs"],
  ];
  let html =
    `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <div class="row">
          <span class="muted" style="font-weight:700">${d.kind}</span>
          <strong class="mono" style="font-size:14px">${esc(d.name)}</strong>
          <span class="badge ${INACTIVE_FILES.has(d.file) ? "" : "badge-active"}">${INACTIVE_FILES.has(d.file) ? "Inactive" : "Active"}</span>
          <span class="muted">— ${esc(d.description)}</span>
        </div>
        <div class="row">
          <button id="btn-se11-initial" class="sap-btn">Initial Screen</button>
          ${d.kind === "TABL" ? `<button data-open-se16-table="${esc(d.name)}" class="sap-btn">${sapIcon("table")} Contents (Ctrl+Shift+F10)</button>` : ""}
          <button data-ddic-wu="${esc(d.name)}" class="sap-btn">${sapIcon("whereUsed")} Where-Used</button>
        </div>
      </div>
      <div class="row">` +
    kinds
      .map(([k, lbl]) => {
        const items = Object.values(MODEL.ddic)
          .filter((x) => x.kind === k)
          .sort((a, b) => a.name.localeCompare(b.name));
        if (!items.length) return "";
        return `<select data-ddic-pick="${k}" class="sap-input mono"><option value="">${lbl} (${items.length})</option>${items.map((x) => `<option value="${x.name}" ${x.name === d.name ? "selected" : ""}>${x.name}</option>`).join("")}</select>`;
      })
      .join("") +
    `</div></div>`;

  html += `<div class="sap-panel">`;
  if (d.kind === "TABL" || d.kind === "STRU") {
    html += `<div class="sap-tabbar">
      <button data-ddic-tab="Attributes" class="sap-tab ${s.ddicTab === "Attributes" ? "sap-tab-active" : "sap-tab-idle"}">Attributes</button>
      <button data-ddic-tab="Fields" class="sap-tab ${s.ddicTab === "Fields" ? "sap-tab-active" : "sap-tab-idle"}">Fields (${d.fields.length})</button>
      <button data-ddic-tab="DDL" class="sap-tab ${s.ddicTab === "DDL" ? "sap-tab-active" : "sap-tab-idle"}">ADT DDL Source</button>
    </div><div class="sap-panel-pad stack">`;
    if (s.ddicTab === "Attributes") {
      html += `<div class="grid-2">
        <div class="stack">
          <div><strong>Short Description:</strong> ${esc(d.description || "—")}</div>
          <div><strong>Delivery Class:</strong> <span class="mono">${esc(d.deliveryClass || "A (Application table)")}</span></div>
          <div><strong>Data Browser/Table View Maint.:</strong> Display/Maintenance Allowed</div>
        </div>
        <div class="stack">
          <div><strong>Source File:</strong> <span class="mono">${esc(d.file)}</span></div>
          <div><strong>Field Count:</strong> ${d.fields.length} (${d.fields.filter((f) => f.key).length} Key fields)</div>
        </div>
      </div>`;
    } else if (s.ddicTab === "DDL") {
      html += renderAbapEditor({
        code: d.ddl || "// DDL unavailable",
        model: MODEL,
        title: `${d.name} ADT DDL`,
        selectedToken: s.selectedToken,
        jumpLine: s.jumpLine,
      });
    } else {
      html +=
        `<div class="table-wrap"><table class="alv"><thead><tr><th>Field</th><th class="text-center" style="width:45px">Key</th><th class="text-center" style="width:45px">Init.</th><th>Data Element</th><th>Data Type</th><th class="text-right">Length</th></tr></thead><tbody>` +
        d.fields
          .map(
            (
              f,
            ) => `<tr class="clickable ${s.ddicHighlightField === f.name ? "row-highlight" : ""}">
          <td class="mono"><strong>${esc(f.name)}</strong></td>
          <td class="text-center"><input type="checkbox" disabled ${f.key ? "checked" : ""} /></td>
          <td class="text-center"><input type="checkbox" disabled ${f.key ? "checked" : ""} /></td>
          <td>${f.rollname ? typeLink(f.rollname) : "—"}</td>
          <td class="mono">${esc(f.datatype || (f.comptype === "E" ? "DTEL" : f.comptype))}</td>
          <td class="mono text-right">${f.length || "—"}</td>
        </tr>`,
          )
          .join("") +
        `</tbody></table></div>`;
    }
    html += `</div>`;
  } else {
    html += `<div class="sap-panel-pad stack">`;
    if (d.kind === "DTEL") {
      html += `<div class="grid-2">
        <div class="stack"><div><strong>Domain:</strong> ${typeLink(d.domain)}</div><div><strong>Description:</strong> ${esc(d.description)}</div></div>
        <div class="stack"><div><strong>Short:</strong> ${esc(d.shortLabel)}</div><div><strong>Medium:</strong> ${esc(d.mediumLabel)}</div><div><strong>Long:</strong> ${esc(d.longLabel)}</div></div>
      </div>`;
    } else if (d.kind === "DOMA") {
      html += `<div class="row" style="gap:16px"><span><strong>Type:</strong> <span class="mono">${esc(d.datatype)}</span></span><span><strong>Length:</strong> <span class="mono">${d.length}</span></span><span><strong>Lowercase:</strong> ${d.lowercase ? "Yes" : "No"}</span></div>`;
      if (d.fixedValues?.length) {
        html += `<table class="alv"><thead><tr><th>Fixed Value</th><th>Description</th></tr></thead><tbody>${d.fixedValues.map((v) => `<tr><td class="mono"><strong>${esc(v.value || "(blank)")}</strong></td><td>${esc(v.description)}</td></tr>`).join("")}</tbody></table>`;
      }
    } else if (d.kind === "TTYP") {
      html += `<div><strong>Line Type:</strong> ${typeLink(d.rowType)} · <strong>Access:</strong> ${esc(d.accessMode)} · <strong>Keys:</strong> <span class="mono">${d.keys?.length ? d.keys.join(", ") : "(Empty Key)"}</span></div>`;
    } else {
      const cdsRes = s.cdsPreview?.[d.name];
      html += `<div class="row-between"><strong>CDS Data Definition: <span class="mono">${esc(d.name)}</span></strong>
        <div class="row">
          <button id="btn-cds-preview" data-cds-name="${esc(d.name)}" class="sap-btn-primary">Data Preview (F8)</button>
          <button data-open-fiori="${esc(d.name)}" class="sap-btn">Fiori Elements Preview</button>
        </div></div>`;
      if (cdsRes) {
        if (cdsRes.error) {
          html += `<div class="status-error" style="padding:8px;border-radius:2px">${esc(cdsRes.error)}</div>`;
        } else {
          html += `<div class="sap-panel sap-panel-pad stack" style="background:var(--gutter-bg)">
            <div class="row-between"><strong>Live CDS Data Preview</strong><span class="muted mono">${esc(cdsRes.message)}</span></div>
            <div class="table-wrap"><table class="alv"><thead><tr>${(cdsRes.columns || []).map((c) => `<th class="mono">${esc(c)}</th>`).join("")}</tr></thead><tbody>
              ${(cdsRes.rows || []).map((r) => `<tr>${(cdsRes.columns || []).map((c) => `<td class="mono">${esc(r[c] ?? "")}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${Math.max(1, (cdsRes.columns || []).length)}" class="muted text-center">0 rows</td></tr>`}
            </tbody></table></div>
          </div>`;
        }
      }
      html += renderAbapEditor({
        code: d.ddl || "",
        model: MODEL,
        title: `${d.name} CDS Source`,
        selectedToken: s.selectedToken,
        jumpLine: s.jumpLine,
      });
    }
    html += `</div>`;
  }
  return html + `</div></div>`;
}

function renderSegw() {
  const s = cur();
  if (!MODEL.segw.length) {
    return `<div class="sap-panel sap-panel-pad muted">No SAP Gateway OData (MPC_EXT / DPC_EXT) services discovered in this repository.</div>`;
  }
  const g = MODEL.segw[s.segwIdx] || MODEL.segw[0];
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><span class="muted" style="font-weight:700">SEGW PROJECT </span><strong class="mono" style="font-size:15px">${esc(g.project)}</strong><div class="muted">${esc(g.description)}</div></div>
      <div class="row"><span>MPC_EXT: ${typeLink(g.mpcExt)}</span><span>DPC_EXT: ${typeLink(g.dpcExt)}</span><button data-exec-cmd="/nGW_CLIENT" class="sap-btn-primary">SAP Gateway Client</button></div>
    </div>
    <div class="grid-2">
      <div class="sap-panel sap-panel-pad stack">
        <div class="row-between"><strong>Entity: <span class="mono">${esc(g.entityType.name)}</span></strong><span>ABAP: ${typeLink(g.entityType.abapStructure)}</span></div>
        <div class="table-wrap"><table class="alv"><thead><tr><th>Property</th><th>Key</th><th>EDM</th><th>Filter</th><th>ABAP</th></tr></thead><tbody>
          ${g.entityType.properties.map((p) => `<tr><td class="mono"><strong>${esc(p.name)}</strong></td><td class="text-center">${p.key ? "&#128273;" : ""}</td><td class="mono">${esc(p.edm)}</td><td class="text-center">${p.filterable ? "&#10003;" : ""}</td><td class="mono muted">${esc(p.abap)}</td></tr>`).join("")}
        </tbody></table></div>
      </div>
      <div class="stack">
        ${
          g.functionImport
            ? `<div class="sap-panel sap-panel-pad stack">
          <div class="row-between"><strong>Function Import: <span class="mono">${esc(g.functionImport.name)}</span></strong><span class="badge mono">${esc(g.functionImport.httpMethod)}</span></div>
          <table class="alv"><thead><tr><th>Parameter</th><th>EDM</th><th>Required</th></tr></thead><tbody>
            ${g.functionImport.parameters.map((p) => `<tr><td class="mono"><strong>${esc(p.name)}</strong></td><td class="mono">${esc(p.edm)}</td><td>${p.required ? "Required" : "Optional"}</td></tr>`).join("")}
          </tbody></table>
        </div>`
            : ""
        }
        <div class="sap-panel sap-panel-pad stack">
          <strong>Service Implementation (click to open ABAP code)</strong>
          ${g.operations
            .map(
              (
                o,
              ) => `<button data-segw-jump="${o.dpc}|${o.method}" class="sap-btn" style="text-align:left;padding:7px 10px">
            <div><strong>${esc(o.op)}</strong></div><div class="mono" style="color:var(--link)">${esc(o.dpc)} &#8658; ${esc(o.method)}</div>
          </button>`,
            )
            .join("")}
        </div>
      </div>
    </div>
  </div>`;
}

function renderEasyAccess() {
  const leaf = (tcode, label) =>
    `<button class="sap-tree-node" data-exec-cmd="${esc(tcode)}">${sapIcon("tcode")} <span class="mono" style="font-weight:600;min-width:130px">${esc(tcode)}</span> <span>${esc(label)}</span></button>`;
  return `<div class="sap-menu-tree">
    <div class="sap-tree-node sap-tree-folder">${sapIcon("star")} Favorites</div>
    <div class="sap-tree-branch">
      ${leaf("SE24", `Class Builder (${Object.keys(MODEL.oo).length} Objects)`)}
      ${leaf("SE11", `ABAP Dictionary (${Object.keys(MODEL.ddic).length} Objects)`)}
      ${leaf("SE16N", `General Table Display (${DB.listTables().length} Local Tables)`)}
      ${leaf("SE09", "Transport Organizer (CTS)")}
      ${leaf("/IWFND/GW_CLIENT", "SAP Gateway Client (OData V2)")}
      ${leaf("LOGON", "SAP Logon 800 — Local Native Engine")}
    </div>
    <div class="sap-tree-node sap-tree-folder" style="margin-top:8px">${sapIcon("folderOpen")} SAP Menu</div>
    <div class="sap-tree-branch">
      <div class="sap-tree-node sap-tree-folder">${sapIcon("folderOpen")} Tools</div>
      <div class="sap-tree-branch">
        <div class="sap-tree-node sap-tree-folder">${sapIcon("folderOpen")} ABAP Workbench</div>
        <div class="sap-tree-branch">
          <div class="sap-tree-node sap-tree-folder">${sapIcon("folderOpen")} Development</div>
          <div class="sap-tree-branch">
            ${leaf("SE11", "ABAP Dictionary")}
            ${leaf("SE24", "Class Builder")}
            ${leaf("SE37", `Function Builder (${Object.keys(MODEL.functionModules || {}).length} Repo / ${Object.keys(DB.mockFunctionModules || {}).length} Mock)`)}
            ${leaf("SE38", "ABAP Editor (Programs & Reports)")}
            ${leaf("SE91", "Message Maintenance")}
            ${leaf("SE18", "BAdI Builder — Definitions")}
            ${leaf("SEGW", "SAP Gateway Service Builder")}
            ${leaf("FIORI", "Fiori Elements Preview (RAP / CDS)")}
          </div>
          <div class="sap-tree-node sap-tree-folder">${sapIcon("folderOpen")} Test &amp; Analysis</div>
          <div class="sap-tree-branch">
            ${leaf("ATC", "ABAP Test Cockpit — Static Checks")}
            ${leaf("CALLGRAPH", "Call & Dependency Graph")}
            ${leaf("DIFF", "Branch / PR Version Comparison")}
            ${leaf("ST05", `Performance Trace — SQL (${(DB.st05Trace || []).length})`)}
            ${leaf("SAT", "ABAP Runtime Analysis (Profiler)")}
            ${leaf("ST22", `ABAP Runtime Errors (${(DB.runtimeDumps || []).length})`)}
            ${leaf("SLG1", `Analyze Application Log (${(DB.appLogs || []).length})`)}
          </div>
          <div class="sap-tree-node sap-tree-folder">${sapIcon("folderOpen")} Administration &amp; Transport</div>
          <div class="sap-tree-branch">
            ${leaf("SE09", "Transport Organizer")}
            ${leaf("STMS", "Transport Management System")}
            ${leaf("SM12", `Select Lock Entries (${(DB.locks || []).length})`)}
            ${leaf("SM30", "Call View Maintenance")}
            ${leaf("SM37", "Simple Job Selection")}
            ${leaf("SP01", "Output Controller (Spool)")}
            ${leaf("SM59", "RFC / HTTP Connections")}
            ${leaf("SU01", "User & Role Context (PFCG / SU01)")}
            ${leaf("SU53", `Evaluate Authorization Check (${(DB.su53Log || []).length})`)}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function renderEditableAbapPanel(title, code) {
  const lineCount = String(code || "").split(/\r?\n/).length;
  const gutterNums = Array.from({ length: lineCount }, (_, i) => i + 1).join(
    "\n",
  );
  return `<div class="editor-shell">
    <div class="editor-bar">
      <strong>&#9998; ${esc(title)}</strong>
      <div class="row">
        <span id="ed-diag-badge" class="badge mono" title="Live ABAP diagnostics">OK</span>
        <button id="btn-quick-fix" class="sap-btn hidden" title="Apply Quick-Fix (Ctrl+1)">&#9889; Quick-Fix (Ctrl+1)</button>
        <button id="btn-pretty-print" class="sap-btn" title="Pretty Printer (Shift+F1)">Pretty Printer</button>
        <button id="btn-syntax-check" class="sap-btn" title="Check Syntax (Ctrl+F2)">Check (Ctrl+F2)</button>
        <button id="btn-insert-pattern" class="sap-btn" title="Insert ABAP Pattern (Ctrl+F6)">Pattern</button>
        <button id="btn-save-edit" class="sap-btn">&#128190; Save Inactive</button>
        <button id="btn-activate-obj" class="sap-btn-primary" title="Syntax Check &amp; Activate (Ctrl+F3)">&#9889; Activate (Ctrl+F3)</button>
        <button id="btn-cancel-edit" class="sap-btn">Switch to Display</button>
      </div>
    </div>
    <div class="abap-edit-wrap">
      <div id="abap-change-gutter" class="abap-edit-gutter" aria-hidden="true">${gutterNums}</div>
      <div class="abap-edit-stage">
        <pre id="abap-change-highlight" class="abap-edit-pre" aria-hidden="true">${highlightAbapCodeBlock(code, MODEL)}</pre>
        <textarea id="abap-change-textarea" class="abap-edit-ta" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off">${esc(code)}</textarea>
        <div id="abap-ac-popup" class="ac-popup hidden"></div>
      </div>
    </div>
  </div>`;
}

function getActiveEditableFilePath() {
  const s = cur();
  if (s.tcode === "SE11") {
    const d = MODEL.ddic[s.ddicName];
    return d?.ddlFile || d?.file || "";
  }
  const obj = MODEL.oo[s.objectName];
  if (!obj) return "";
  if (s.viewMode === "localsDef")
    return obj.files.find((f) => f.endsWith(".locals_def.abap")) || "";
  if (s.viewMode === "localsImp")
    return obj.files.find((f) => f.endsWith(".locals_imp.abap")) || "";
  if (s.viewMode === "testClasses")
    return obj.files.find((f) => f.endsWith(".testclasses.abap")) || "";
  return obj.files[0] || "";
}

function rebuildModelWithDirtyFiles() {
  const merged = { ...ORIGINAL_FILES };
  for (const [p, content] of Object.entries(DIRTY_FILES)) {
    if (content === null) delete merged[p];
    else merged[p] = content;
  }
  MODEL = buildModelFromFileMap(merged);
  RUNTIME = _runtimeMod ? new _runtimeMod.AbapRuntime(MODEL, DB) : null;
  saveDrafts(REPO_META.owner, REPO_META.repo, REPO_META.branch, DIRTY_FILES);
  updateSyncToolbarButton();
}

function updateSyncToolbarButton() {
  const cnt = Object.keys(DIRTY_FILES).length;
  const btn = document.getElementById("btn-push-gh");
  if (!btn) return;
  btn.classList.toggle("hidden", cnt === 0);
  btn.textContent = `\u21E7 Sync to GitHub (${cnt})`;
  btn.className = cnt > 0 ? "sap-btn-primary" : "sap-btn hidden";

  const edBtn = document.getElementById("btn-edit-mode");
  if (edBtn) {
    edBtn.className = cur().editMode ? "sap-btn-primary" : "sap-btn";
    edBtn.textContent = cur().editMode
      ? "\u270E Editing (Ctrl+F1)"
      : "\u270E Change (Ctrl+F1)";
  }
}

function render() {
  const s = cur();
  document.getElementById("tcode-input").placeholder =
    s.tcode === "SESSION_MANAGER"
      ? "SE11, SE24, SEGW, SE16N"
      : "/nSE11 or /oSE11";
  document.getElementById("btn-back").disabled = !s.history.length;
  updateSyncToolbarButton();

  renderSessionBar();
  renderSidebar();
  renderQuickJump();
  renderBreadcrumbs();
  renderStatusBar();
  renderDock();

  const main = document.getElementById("main-pane");
  if (s.tcode === "LOGON")
    main.innerHTML = renderSapLogon800({
      logonState: LOGON_STATE,
      nativeClient: NATIVE_CLIENT,
    });
  else if (s.tcode === "SESSION_MANAGER") main.innerHTML = renderEasyAccess();
  else if (s.tcode === "SE24") main.innerHTML = renderSe24();
  else if (s.tcode === "SE11") main.innerHTML = renderSe11();
  else if (s.tcode === "SE16N")
    main.innerHTML = renderSe16n({ db: DB, session: s, se16State: s.se16 });
  else if (s.tcode === "SE38")
    main.innerHTML = renderSe38({
      model: MODEL,
      session: s,
      se38State: s.se38,
    });
  else if (s.tcode === "SE37")
    main.innerHTML = renderSe37({
      model: MODEL,
      db: DB,
      session: s,
      se37State: s.se37,
    });
  else if (s.tcode === "SE91")
    main.innerHTML = renderSe91({ model: MODEL, se91State: s.se91 });
  else if (s.tcode === "SE18" || s.tcode === "SE19")
    main.innerHTML = renderSe18Se19({ model: MODEL, tcode: s.tcode });
  else if (s.tcode === "ST22") main.innerHTML = renderSt22({ db: DB });
  else if (s.tcode === "SLG1") main.innerHTML = renderSlg1({ db: DB });
  else if (s.tcode === "SM59") main.innerHTML = renderSm59({ db: DB });
  else if (s.tcode === "SM12") main.innerHTML = renderSm12({ db: DB });
  else if (s.tcode === "SU53") main.innerHTML = renderSu53({ db: DB });
  else if (s.tcode === "PFCG" || s.tcode === "SU01")
    main.innerHTML = renderPfcgSu01({ db: DB });
  else if (s.tcode === "ST05" || s.tcode === "SAT")
    main.innerHTML = renderSt05Sat({ db: DB, tcode: s.tcode });
  else if (s.tcode === "SM30")
    main.innerHTML = renderSm30({ db: DB, sm30State: s.sm30 });
  else if (s.tcode === "SM37" || s.tcode === "SP01")
    main.innerHTML = renderSm37Sp01({ model: MODEL, db: DB, tcode: s.tcode });
  else if (s.tcode === "SE09" || s.tcode === "SE10")
    main.innerHTML = renderSe09({ model: MODEL, db: DB, se09State: s.se09 });
  else if (s.tcode === "STMS")
    main.innerHTML = renderStms({ model: MODEL, db: DB, stmsState: s.stms });
  else if (s.tcode === "GW_CLIENT" || s.tcode === "/IWFND/GW_CLIENT")
    main.innerHTML = renderGwClient({ model: MODEL, gwState: s.gw });
  else if (s.tcode === "FIORI")
    main.innerHTML = renderFioriPreview({
      model: MODEL,
      db: DB,
      fioriState: s.fiori,
    });
  else if (s.tcode === "CALLGRAPH") main.innerHTML = renderCallGraphView(MODEL);
  else if (s.tcode === "DIFF")
    main.innerHTML = renderDiffView({ repoMeta: REPO_META, diffState: s.diff });
  else if (s.tcode === "ATC") {
    const findings = runAtcChecks(MODEL);
    openDock(`ATC / Code Inspector: ${findings.length} finding(s)`, findings);
    main.innerHTML = `<div class="sap-panel sap-panel-pad stack"><strong>ATC — ABAP Test Cockpit</strong><div class="muted">Scanned ${Object.keys(MODEL.oo).length} object(s) and found ${findings.length} finding(s) (see bottom dock — click any row to jump to the line).</div></div>`;
  } else main.innerHTML = renderSegw();

  bindDynamicControls();
}

function bindDynamicControls() {
  const s = cur();
  const mf = document.getElementById("method-filter");
  if (mf)
    mf.oninput = (e) => {
      s.methodFilter = e.target.value;
      render();
      document.getElementById("method-filter")?.focus();
    };
  const af = document.getElementById("attr-filter");
  if (af)
    af.oninput = (e) => {
      s.attrFilter = e.target.value;
      render();
      document.getElementById("attr-filter")?.focus();
    };
  const btnAddM = document.getElementById("btn-open-add-method");
  if (btnAddM)
    btnAddM.onclick = () => {
      document.getElementById("add-method-modal").classList.remove("hidden");
      document.getElementById("inp-meth-name").focus();
    };
  const sig = document.getElementById("btn-toggle-sig");
  if (sig)
    sig.onclick = () => {
      s.showSignature = !s.showSignature;
      render();
    };

  document.querySelectorAll("[data-ddic-pick]").forEach((sel) => {
    sel.onchange = (e) => {
      if (e.target.value)
        applyNavigationResult({
          action: "goto",
          targetKind: "DDIC",
          ddicName: e.target.value,
        });
    };
  });

  // Editor toolbar bindings
  const btnFind = document.getElementById("btn-ed-find");
  if (btnFind)
    btnFind.onclick = () => {
      s.findOpen = !s.findOpen;
      render();
      document.getElementById("inp-editor-find")?.focus();
    };
  const inpFind = document.getElementById("inp-editor-find");
  if (inpFind)
    inpFind.oninput = (e) => {
      s.findQuery = e.target.value;
      render();
      const el = document.getElementById("inp-editor-find");
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };
  const btnFindClose = document.getElementById("btn-find-close");
  if (btnFindClose)
    btnFindClose.onclick = () => {
      s.findOpen = false;
      s.findQuery = "";
      render();
    };
  const btnFindNext = document.getElementById("btn-find-next");
  if (btnFindNext)
    btnFindNext.onclick = () => {
      const marks = [
        ...document.querySelectorAll("#abap-editor-body mark.find-hit"),
      ];
      if (!marks.length) return;
      const curIdx = marks.findIndex((m) =>
        m.classList.contains("find-hit-cur"),
      );
      marks.forEach((m) => m.classList.remove("find-hit-cur"));
      const next = marks[(curIdx + 1) % marks.length];
      next.classList.add("find-hit-cur");
      next.scrollIntoView({ behavior: "smooth", block: "center" });
    };

  const btnGoto = document.getElementById("btn-ed-goto");
  if (btnGoto)
    btnGoto.onclick = () => {
      const ln = Number(prompt("Go to Line number:"));
      if (ln > 0) {
        s.jumpLine = ln;
        render();
        scrollToJumpLine();
      }
    };

  const btnFoldAll = document.getElementById("btn-ed-fold-all");
  if (btnFoldAll)
    btnFoldAll.onclick = () => {
      const ranges = computeFoldRanges(getActiveEditorCode().split(/\r?\n/));
      if (s.foldedStarts.size > 0) s.foldedStarts = new Set();
      else
        s.foldedStarts = new Set(
          Object.keys(ranges)
            .map(Number)
            .filter((n) => n > 1),
        );
      render();
    };

  const btnWrap = document.getElementById("btn-ed-wrap");
  if (btnWrap)
    btnWrap.onclick = () => {
      s.wordWrap = !s.wordWrap;
      render();
    };

  const btnCopy = document.getElementById("btn-ed-copy");
  if (btnCopy)
    btnCopy.onclick = () => {
      const code = getActiveEditorCode();
      if (code && navigator.clipboard) {
        navigator.clipboard.writeText(code);
        btnCopy.textContent = "Copied!";
        setTimeout(() => (btnCopy.textContent = "Copy ABAP"), 1300);
      }
    };

  const editTa = document.getElementById("abap-change-textarea");
  const editPre = document.getElementById("abap-change-highlight");
  const editGutter = document.getElementById("abap-change-gutter");
  const acPopup = document.getElementById("abap-ac-popup");
  const diagBadge = document.getElementById("ed-diag-badge");
  const btnQuickFix = document.getElementById("btn-quick-fix");
  let acState = { open: false, items: [], replaceLen: 0, idx: 0 };
  let activeQuickFix = null;

  const closeAc = () => {
    acState.open = false;
    acPopup?.classList.add("hidden");
  };
  const renderAc = () => {
    if (!acPopup || !acState.open || !acState.items.length) {
      closeAc();
      return;
    }
    acPopup.innerHTML = acState.items
      .map(
        (it, i) =>
          `<div class="ac-item ${i === acState.idx ? "ac-sel" : ""}" data-ac-idx="${i}">
        <span class="mono"><strong>${esc(it.label)}</strong></span>
        <span class="muted">${esc(it.kind)}${it.detail ? " · " + esc(it.detail) : ""}</span>
      </div>`,
      )
      .join("");
    acPopup.classList.remove("hidden");
    acPopup.querySelectorAll("[data-ac-idx]").forEach((el) => {
      el.onmousedown = (ev) => {
        ev.preventDefault();
        applyAcItem(Number(el.dataset.acIdx));
      };
    });
  };
  const applyAcItem = (idx) => {
    const it = acState.items[idx];
    if (!it || !editTa) return;
    const pos = editTa.selectionStart;
    const start = Math.max(0, pos - acState.replaceLen);
    editTa.value =
      editTa.value.slice(0, start) + it.insertText + editTa.value.slice(pos);
    const newPos = start + it.insertText.length;
    editTa.selectionStart = editTa.selectionEnd = newPos;
    closeAc();
    syncLiveHighlight();
    editTa.focus();
  };
  const triggerAc = () => {
    if (!editTa) return;
    const res = getCompletionItems({
      code: editTa.value,
      cursorOffset: editTa.selectionStart,
      model: MODEL,
      db: DB,
      currentObjectName: s.objectName,
      currentMethodName: s.activeMethod || "",
    });
    if (!res.items.length) {
      closeAc();
      return;
    }
    acState = {
      open: true,
      items: res.items,
      replaceLen: res.replaceLen,
      idx: 0,
    };
    renderAc();
  };

  const updateLiveDiagnostics = () => {
    if (!editTa || !diagBadge) return;
    const diags = getLiveDiagnostics(editTa.value, s.objectName || "ABAP");
    const errs = diags.filter((d) => d.severity === "error").length;
    const warns = diags.filter((d) => d.severity === "warning").length;
    diagBadge.textContent = errs
      ? `${errs} err${warns ? `, ${warns} warn` : ""}`
      : warns
        ? `${warns} warn`
        : "Syntax OK";
    diagBadge.style.color = errs
      ? "var(--error)"
      : warns
        ? "var(--warning)"
        : "var(--success)";
    activeQuickFix = diags.find((d) => d.quickFix)?.quickFix || null;
    if (btnQuickFix) {
      btnQuickFix.classList.toggle("hidden", !activeQuickFix);
      if (activeQuickFix)
        btnQuickFix.title = `Quick-Fix (Ctrl+1): ${activeQuickFix.label}`;
    }
  };
  if (btnQuickFix)
    btnQuickFix.onclick = () => {
      if (activeQuickFix && editTa) {
        editTa.value = activeQuickFix.apply(editTa.value);
        syncLiveHighlight();
        setStatus("success", `Applied Quick-Fix: ${activeQuickFix.label}`);
        renderStatusBar();
      }
    };

  const syncLiveHighlight = () => {
    if (!editTa || !editPre) return;
    editPre.innerHTML = highlightAbapCodeBlock(editTa.value, MODEL);
    if (editGutter) {
      const cnt = editTa.value.split(/\r?\n/).length;
      editGutter.textContent = Array.from(
        { length: cnt },
        (_, i) => i + 1,
      ).join("\n");
    }
    editPre.scrollTop = editTa.scrollTop;
    editPre.scrollLeft = editTa.scrollLeft;
    if (editGutter) editGutter.scrollTop = editTa.scrollTop;
    updateLiveDiagnostics();
  };
  if (editTa) {
    updateLiveDiagnostics();
    editTa.oninput = () => {
      syncLiveHighlight();
      const before = editTa.value.slice(0, editTa.selectionStart);
      if (/(?:->|=>)$/.test(before)) triggerAc();
      else if (acState.open) triggerAc();
    };
    editTa.onscroll = () => {
      if (editPre) {
        editPre.scrollTop = editTa.scrollTop;
        editPre.scrollLeft = editTa.scrollLeft;
      }
      if (editGutter) editGutter.scrollTop = editTa.scrollTop;
    };
    editTa.onkeydown = (e) => {
      if (e.ctrlKey && e.code === "Space") {
        e.preventDefault();
        triggerAc();
        return;
      }
      if (e.ctrlKey && e.key === "1" && activeQuickFix) {
        e.preventDefault();
        editTa.value = activeQuickFix.apply(editTa.value);
        syncLiveHighlight();
        setStatus("success", `Applied Quick-Fix: ${activeQuickFix.label}`);
        renderStatusBar();
        return;
      }
      if (acState.open) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          acState.idx = (acState.idx + 1) % acState.items.length;
          renderAc();
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          acState.idx =
            (acState.idx - 1 + acState.items.length) % acState.items.length;
          renderAc();
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          applyAcItem(acState.idx);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          closeAc();
          return;
        }
      }
      if (e.key === "Tab") {
        e.preventDefault();
        const st = editTa.selectionStart,
          en = editTa.selectionEnd;
        editTa.value =
          editTa.value.slice(0, st) + "  " + editTa.value.slice(en);
        editTa.selectionStart = editTa.selectionEnd = st + 2;
        syncLiveHighlight();
      }
    };
  }

  const btnPretty = document.getElementById("btn-pretty-print");
  if (btnPretty)
    btnPretty.onclick = () => {
      const ta = document.getElementById("abap-change-textarea");
      if (ta) {
        ta.value = prettyPrintAbap(ta.value);
        syncLiveHighlight();
        setStatus(
          "success",
          "Pretty Printer applied (keywords uppercased & indentation normalized).",
        );
        renderStatusBar();
      }
    };
  const btnSyntax = document.getElementById("btn-syntax-check");
  if (btnSyntax)
    btnSyntax.onclick = () => {
      const ta = document.getElementById("abap-change-textarea");
      const code = ta ? ta.value : getActiveEditorCode();
      const issues = checkAbapSyntax(
        code,
        s.objectName || s.se38?.progName || "ABAP",
      );
      if (!issues.length) {
        setStatus("success", "Syntax Check (Ctrl+F2): No syntax errors found.");
        renderStatusBar();
      } else {
        openDock(`Syntax Check: ${issues.length} issue(s)`, issues);
        setStatus("error", `Syntax Check found ${issues.length} issue(s).`);
        renderStatusBar();
      }
    };
  const btnPattern = document.getElementById("btn-insert-pattern");
  if (btnPattern)
    btnPattern.onclick = () => {
      const ta = document.getElementById("abap-change-textarea");
      if (!ta) return;
      const raw = prompt(
        'Insert Pattern — enter "CALL_METHOD ZCL_X=>METH", "CALL_FUNCTION Z_FM", or "SELECT ZTAB":',
        "CALL_METHOD ",
      );
      if (!raw) return;
      const [kind, ...rest] = raw.trim().split(/\s+/);
      const snippet = generateAbapPattern(
        kind.toUpperCase(),
        rest.join(" "),
        MODEL,
      );
      const pos = ta.selectionStart || ta.value.length;
      ta.value =
        ta.value.slice(0, pos) + "\n" + snippet + "\n" + ta.value.slice(pos);
      syncLiveHighlight();
      setStatus("success", `Inserted ${kind.toUpperCase()} pattern.`);
      renderStatusBar();
    };

  // SE38 / SE37 / SE91 / ST22 / SLG1 / SM59 controls
  const se38Sel = document.getElementById("se38-prog-select");
  if (se38Sel)
    se38Sel.onchange = (e) => {
      s.se38.progName = e.target.value;
      s.se38.params = {};
      s.se38.lastResult = null;
      render();
    };
  const btnSe38Exec = document.getElementById("btn-se38-exec");
  if (btnSe38Exec)
    btnSe38Exec.onclick = async () => {
      const rt = await ensureRuntimeLoaded();
      const params = {};
      document.querySelectorAll("[data-se38-param]").forEach((el) => {
        params[el.dataset.se38Param] =
          el.dataset.se38Kind === "flag" ? (el.checked ? "X" : "") : el.value;
      });
      s.se38.params = params;
      s.se38.lastResult = rt.executeProgram({
        progName: s.se38.progName,
        params,
      });
      setStatus(
        s.se38.lastResult.ok ? "success" : "error",
        s.se38.lastResult.ok
          ? `Executed SE38 program ${s.se38.progName} in ${s.se38.lastResult.durationMs} ms.`
          : s.se38.lastResult.error,
      );
      render();
    };

  const btnSe38SaveVar = document.getElementById("btn-se38-save-var");
  if (btnSe38SaveVar)
    btnSe38SaveVar.onclick = () => {
      const vname = (
        prompt("Save Selection Screen Variant Name:", "ZDEFAULT") || ""
      )
        .trim()
        .toUpperCase();
      if (!vname) return;
      const params = {};
      document.querySelectorAll("[data-se38-param]").forEach((el) => {
        params[el.dataset.se38Param] =
          el.dataset.se38Kind === "flag" ? (el.checked ? "X" : "") : el.value;
      });
      const key = `sap_bc_se38_variants_v1::${s.se38.progName}`;
      const all = JSON.parse(localStorage.getItem(key) || "{}");
      all[vname] = params;
      localStorage.setItem(key, JSON.stringify(all));
      setStatus("success", `Saved variant ${vname} for ${s.se38.progName}.`);
      renderStatusBar();
    };
  const btnSe38LoadVar = document.getElementById("btn-se38-load-var");
  if (btnSe38LoadVar)
    btnSe38LoadVar.onclick = () => {
      const key = `sap_bc_se38_variants_v1::${s.se38.progName}`;
      const all = JSON.parse(localStorage.getItem(key) || "{}");
      const names = Object.keys(all);
      if (!names.length) {
        setStatus("info", `No saved variants for ${s.se38.progName}.`);
        renderStatusBar();
        return;
      }
      const pick = (
        prompt(
          `Available variants: ${names.join(", ")}\nEnter variant name:`,
          names[0],
        ) || ""
      )
        .trim()
        .toUpperCase();
      if (all[pick]) {
        s.se38.params = { ...all[pick] };
        setStatus("success", `Loaded variant ${pick}.`);
        render();
      }
    };

  const se37Sel = document.getElementById("se37-fm-select");
  if (se37Sel)
    se37Sel.onchange = (e) => {
      s.se37.fmName = e.target.value;
      s.se37.inputs = {};
      s.se37.lastResult = null;
      render();
    };
  const btnSe37Exec = document.getElementById("btn-se37-exec");
  if (btnSe37Exec)
    btnSe37Exec.onclick = async () => {
      const rt = await ensureRuntimeLoaded();
      let inputs = {};
      const rawJsonEl = document.getElementById("se37-raw-json");
      if (rawJsonEl) {
        try {
          inputs = JSON.parse(rawJsonEl.value || "{}");
        } catch (err) {
          setStatus("error", `Invalid JSON: ${err.message}`);
          renderStatusBar();
          return;
        }
      } else {
        document.querySelectorAll("[data-se37-param]").forEach((el) => {
          inputs[el.dataset.se37Param] = el.value;
        });
      }
      s.se37.inputs = inputs;
      s.se37.lastResult = rt.executeFunctionModule({
        fmName: s.se37.fmName,
        inputs,
      });
      setStatus(
        s.se37.lastResult.ok ? "success" : "error",
        s.se37.lastResult.ok
          ? `Executed FM ${s.se37.fmName} in ${s.se37.lastResult.durationMs} ms (SY-SUBRC=${s.se37.lastResult.sy?.SUBRC ?? 0}).`
          : s.se37.lastResult.error,
      );
      render();
    };

  const se91Sel = document.getElementById("se91-select");
  if (se91Sel)
    se91Sel.onchange = (e) => {
      s.se91.className = e.target.value;
      render();
    };
  const btnSe91Add = document.getElementById("btn-se91-add");
  if (btnSe91Add)
    btnSe91Add.onclick = () => {
      const mc = MODEL.msag?.[s.se91.className];
      if (!mc) return;
      const num = (
        prompt(
          "Message Number (3 digits, e.g. 002):",
          String(mc.messages.length + 1).padStart(3, "0"),
        ) || ""
      ).trim();
      const text = (
        prompt(
          "Message Text (supports &1..&4):",
          "Operation &1 completed successfully.",
        ) || ""
      ).trim();
      if (!num || !text) return;
      const oldXml = MODEL.fileMap[mc.file] || "";
      const newEntry = `    <T100><SPRSL>E</SPRSL><ARBGB>${mc.name}</ARBGB><MSGNR>${num}</MSGNR><TEXT>${text}</TEXT></T100>\n   </T100>`;
      DIRTY_FILES[mc.file] = oldXml.includes("</T100>")
        ? oldXml.replace(/<\/T100>(?![\s\S]*<\/T100>)/, newEntry)
        : oldXml;
      rebuildModelWithDirtyFiles();
      setStatus(
        "success",
        `Added message ${num} to ${mc.name} — ready for GitHub Sync.`,
      );
      render();
    };

  const btnSt22Clear = document.getElementById("btn-st22-clear");
  if (btnSt22Clear)
    btnSt22Clear.onclick = () => {
      DB.runtimeDumps = [];
      setStatus("info", "Cleared ST22 short dumps.");
      render();
    };
  const btnSlg1Clear = document.getElementById("btn-slg1-clear");
  if (btnSlg1Clear)
    btnSlg1Clear.onclick = () => {
      DB.appLogs = [];
      setStatus("info", "Cleared SLG1 application logs.");
      render();
    };
  const btnSm59Add = document.getElementById("btn-sm59-add");
  if (btnSm59Add)
    btnSm59Add.onclick = () => {
      const name = (prompt("RFC Destination Name:", "ZMY_HTTP_DEST") || "")
        .trim()
        .toUpperCase();
      const host = (
        prompt("Target Host / Base URL:", "https://api.example.com") || ""
      ).trim();
      if (!name || !host) return;
      if (!DB.mockHttp.destinations) DB.mockHttp.destinations = [];
      DB.mockHttp.destinations.push({
        name,
        host,
        repo: "—",
        status: "Active (Mock)",
      });
      DB.persist();
      setStatus("success", `Added SM59 destination ${name}.`);
      render();
    };

  const btnDbgF5 = document.getElementById("btn-dbg-f5");
  if (btnDbgF5)
    btnDbgF5.onclick = () => {
      app.debugSession?.stepInto();
      render();
    };
  const btnDbgF6 = document.getElementById("btn-dbg-f6");
  if (btnDbgF6)
    btnDbgF6.onclick = () => {
      app.debugSession?.stepOver();
      render();
    };
  const btnDbgF7 = document.getElementById("btn-dbg-f7");
  if (btnDbgF7)
    btnDbgF7.onclick = () => {
      app.debugSession?.stepReturn();
      render();
    };
  const btnDbgF8 = document.getElementById("btn-dbg-f8");
  if (btnDbgF8)
    btnDbgF8.onclick = () => {
      app.debugSession?.continueRun();
      if (app.debugSession?.lastWatchHit) {
        setStatus(
          "success",
          `Watchpoint hit: ${app.debugSession.lastWatchHit}`,
        );
        app.debugSession.lastWatchHit = "";
      }
      render();
    };
  const btnDbgWp = document.getElementById("btn-dbg-wp");
  if (btnDbgWp)
    btnDbgWp.onclick = () => {
      const vn = (
        prompt("Watchpoint variable name (breaks when value changes):", "") ||
        ""
      )
        .trim()
        .toUpperCase();
      if (vn && app.debugSession) {
        app.debugSession.addWatchpoint(vn);
        setStatus(
          "success",
          `Watchpoint added on ${vn}. Press F8 to run until ${vn} changes.`,
        );
        render();
      }
    };
  const btnDbgStop = document.getElementById("btn-dbg-stop");
  if (btnDbgStop)
    btnDbgStop.onclick = () => {
      app.debugSession = null;
      s.viewMode = "runner";
      setStatus("info", "Exited ABAP Debugger.");
      render();
    };

  const btnCdsPrev = document.getElementById("btn-cds-preview");
  if (btnCdsPrev)
    btnCdsPrev.onclick = () => {
      const name = btnCdsPrev.dataset.cdsName;
      const d = MODEL.ddic[name];
      if (!d) return;
      if (!s.cdsPreview) s.cdsPreview = {};
      try {
        s.cdsPreview[name] = DB.previewCdsView(d.ddl || "");
        setStatus(
          "success",
          `CDS Preview ${name}: ${s.cdsPreview[name].message}`,
        );
      } catch (err) {
        s.cdsPreview[name] = { error: err.message };
        setStatus("error", err.message);
      }
      render();
    };

  const gwSvcSel = document.getElementById("gw-service-select");
  if (gwSvcSel)
    gwSvcSel.onchange = (e) => {
      s.gw.serviceIdx = Number(e.target.value);
      s.gw.uri = "";
      s.gw.lastResponse = null;
      render();
    };
  const gwMethodSel = document.getElementById("gw-method");
  if (gwMethodSel)
    gwMethodSel.onchange = (e) => {
      s.gw.method = e.target.value;
      render();
    };
  const gwForm = document.getElementById("gw-exec-form");
  if (gwForm)
    gwForm.onsubmit = async (e) => {
      e.preventDefault();
      const rt = await ensureRuntimeLoaded();
      s.gw.method = document.getElementById("gw-method")?.value || "GET";
      s.gw.uri = document.getElementById("gw-uri")?.value || "";
      s.gw.body = document.getElementById("gw-body")?.value || "";
      s.gw.lastResponse = executeGatewayRequest({
        model: MODEL,
        db: DB,
        runtime: rt,
        serviceIdx: s.gw.serviceIdx,
        method: s.gw.method,
        uri: s.gw.uri,
        bodyJson: s.gw.body,
      });
      setStatus(
        s.gw.lastResponse.status < 400 ? "success" : "error",
        `OData ${s.gw.method} ${s.gw.uri} -> HTTP ${s.gw.lastResponse.status} ${s.gw.lastResponse.reason} (${s.gw.lastResponse.durationMs} ms).`,
      );
      render();
    };

  const btnLogonProbe = document.getElementById("btn-logon-probe");
  if (btnLogonProbe)
    btnLogonProbe.onclick = async () => {
      const sys =
        LOGON_STATE.systems.find((x) => x.id === LOGON_STATE.selectedId) ||
        LOGON_STATE.systems[0];
      NATIVE_CLIENT = new NativeEngineClient(
        sys.endpoint || "http://127.0.0.1:8000",
      );
      const info = await NATIVE_CLIENT.checkHealth();
      setStatus(
        info ? "success" : "error",
        info
          ? `Connected to Native Engine (${info.engine}, SQLite ${info.sqliteVersion}, repo=${info.repoDir}).`
          : `Could not reach ${NATIVE_CLIENT.endpoint} — start sap-local-engine or sap_local_server.py first.`,
      );
      render();
    };
  const btnLogonConn = document.getElementById("btn-logon-connect");
  if (btnLogonConn)
    btnLogonConn.onclick = async () => {
      const sys =
        LOGON_STATE.systems.find((x) => x.id === LOGON_STATE.selectedId) ||
        LOGON_STATE.systems[0];
      if (sys.mode === "native") {
        NATIVE_CLIENT = new NativeEngineClient(sys.endpoint);
        const info = await NATIVE_CLIENT.checkHealth();
        if (!info) {
          setStatus(
            "error",
            `Local Native Engine at ${sys.endpoint} is offline. Start native-engine first or choose WEB.`,
          );
          renderStatusBar();
          return;
        }
        const files = await NATIVE_CLIENT.loadRepoFiles();
        if (Object.keys(files).length) {
          ORIGINAL_FILES = { ...files };
          DIRTY_FILES = {};
          MODEL = buildModelFromFileMap(files);
          DB = new HanaDB({
            model: MODEL,
            seed: MODEL.sandboxSeed,
            storageKey: `local_${sys.id}`,
          });
          RUNTIME = null;
          REPO_META = {
            owner: "local",
            repo: sys.id,
            branch: "filesystem",
            commitSha: "native",
            fileCount: Object.keys(files).length,
          };
          document.getElementById("repo-badge").textContent =
            `LOCAL:${sys.id} (SQLite ${info.sqliteVersion})`;
        }
        setStatus(
          "success",
          `Logged onto ${sys.id} (${sys.client}/${sys.user}) backed by Native ${info.engine} + SQLite ${info.sqliteVersion}.`,
        );
      } else {
        NATIVE_CLIENT.connected = false;
        setStatus("info", `Logged onto ${sys.id} (Browser Fallback mode).`);
      }
      cur().tcode = "SESSION_MANAGER";
      initSessionDefaults(cur());
      render();
    };
  const themeSel = document.getElementById("sap-theme-select");
  if (themeSel)
    themeSel.onchange = (e) => {
      LOGON_STATE.theme = e.target.value;
      document.documentElement.classList.remove(
        "dark",
        "theme-quartz",
        "theme-belize",
      );
      if (LOGON_STATE.theme === "quartz")
        document.documentElement.classList.add("theme-quartz");
      else if (LOGON_STATE.theme === "quartz-dark")
        document.documentElement.classList.add("dark");
      else if (LOGON_STATE.theme === "belize")
        document.documentElement.classList.add("theme-belize");
      setStatus(
        "success",
        `Switched SAP GUI 800 theme to ${LOGON_STATE.theme}.`,
      );
      renderStatusBar();
    };

  const fioriSel = document.getElementById("fiori-ddls-select");
  if (fioriSel)
    fioriSel.onchange = (e) => {
      s.fiori.ddlsName = e.target.value;
      render();
    };
  const fioriSearch = document.getElementById("fiori-search");
  if (fioriSearch)
    fioriSearch.oninput = (e) => {
      s.fiori.search = e.target.value;
      render();
      const el = document.getElementById("fiori-search");
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };

  const btnSt05Clear = document.getElementById("btn-st05-clear");
  if (btnSt05Clear)
    btnSt05Clear.onclick = () => {
      DB.st05Trace = [];
      setStatus("info", "Cleared ST05 SQL trace.");
      render();
    };
  const btnSatClear = document.getElementById("btn-sat-clear");
  if (btnSatClear)
    btnSatClear.onclick = () => {
      DB.satMap = {};
      setStatus("info", "Reset SAT profiler.");
      render();
    };
  const sm30Sel = document.getElementById("sm30-table-select");
  if (sm30Sel)
    sm30Sel.onchange = (e) => {
      s.sm30.tableName = e.target.value;
      render();
    };
  const btnSm30New = document.getElementById("btn-sm30-new-row");
  if (btnSm30New)
    btnSm30New.onclick = () => {
      const tab = DB.tables[s.sm30.tableName];
      if (!tab) return;
      const blank = {};
      (tab.columns || []).forEach((c) => {
        blank[c] = "";
      });
      tab.rows.push(blank);
      render();
    };
  const btnSm30Save = document.getElementById("btn-sm30-save");
  if (btnSm30Save)
    btnSm30Save.onclick = () => {
      const tab = DB.tables[s.sm30.tableName];
      if (!tab) return;
      const rows = [];
      document
        .querySelectorAll("#sm30-grid tbody tr[data-sm30-row]")
        .forEach((tr) => {
          const obj = {};
          tr.querySelectorAll("[data-sm30-col]").forEach((inp) => {
            obj[inp.dataset.sm30Col] = inp.value;
          });
          rows.push(obj);
        });
      tab.rows = rows;
      DB.persist();
      setStatus(
        "success",
        `Saved ${rows.length} row(s) to ${tab.name} via SM30.`,
      );
      render();
    };
  const sm37Form = document.getElementById("sm37-run-form");
  if (sm37Form)
    sm37Form.onsubmit = async (e) => {
      e.preventDefault();
      const progName = document.getElementById("sm37-prog-select")?.value;
      const jobName =
        document.getElementById("sm37-job-name")?.value.trim() || "Z_BG_JOB";
      if (!progName) return;
      const rt = await ensureRuntimeLoaded();
      const job = runBackgroundJob({ db: DB, runtime: rt, jobName, progName });
      setStatus(
        job.status === "Finished" ? "success" : "error",
        `Job ${job.jobName} (${job.progName}): ${job.status}${job.spoolId ? ` — Spool #${job.spoolId} created.` : "."}`,
      );
      render();
    };

  const btnSm12Clear = document.getElementById("btn-sm12-clear");
  if (btnSm12Clear)
    btnSm12Clear.onclick = () => {
      DB.locks = [];
      setStatus("info", "Deleted all SM12 lock entries.");
      render();
    };
  const btnSu53Clear = document.getElementById("btn-su53-clear");
  if (btnSu53Clear)
    btnSu53Clear.onclick = () => {
      DB.su53Log = [];
      setStatus("info", "Cleared SU53 authorization log.");
      render();
    };
  const su01Form = document.getElementById("su01-user-form");
  if (su01Form)
    su01Form.onsubmit = (e) => {
      e.preventDefault();
      DB.system.uname = (
        document.getElementById("inp-sy-uname")?.value || "DEVUSER"
      )
        .trim()
        .toUpperCase();
      DB.system.mandt = (
        document.getElementById("inp-sy-mandt")?.value || "100"
      ).trim();
      DB.system.sysid = (
        document.getElementById("inp-sy-sysid")?.value || "DEV"
      )
        .trim()
        .toUpperCase();
      if (!DB.authProfile) DB.authProfile = { sapAll: true, objects: {} };
      DB.authProfile.sapAll = Boolean(
        document.getElementById("chk-sap-all")?.checked,
      );
      DB.persist();
      setStatus(
        "success",
        `Saved user context: ${DB.system.uname} (${DB.system.sysid}/${DB.system.mandt}), SAP_ALL=${DB.authProfile.sapAll ? "ON" : "OFF"}.`,
      );
      render();
    };
  const btnPfcgAdd = document.getElementById("btn-pfcg-add");
  if (btnPfcgAdd)
    btnPfcgAdd.onclick = () => {
      const obj = (
        prompt("Authorization Object (e.g. S_TRANSPRT):", "S_TRANSPRT") || ""
      )
        .trim()
        .toUpperCase();
      const spec = (
        prompt(
          "Field values (e.g. ACTVT=01,02,03;TTYPE=*):",
          "ACTVT=01,02,03",
        ) || ""
      )
        .trim()
        .toUpperCase();
      if (!obj) return;
      if (!DB.authProfile) DB.authProfile = { sapAll: true, objects: {} };
      const fields = {};
      for (const part of spec.split(";")) {
        const [k, v] = part.split("=");
        if (k && v)
          fields[k.trim()] = v
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean);
      }
      DB.authProfile.objects[obj] = fields;
      setStatus("success", `Added authorization rule for ${obj}.`);
      render();
    };

  const saveCurrentEdit = (activate = false) => {
    const newCode =
      document.getElementById("abap-change-textarea")?.value ?? "";
    const filePath = getActiveEditableFilePath();
    if (!filePath) return;
    if (activate) {
      const errs = checkAbapSyntax(newCode, s.objectName || "ABAP");
      if (errs.length) {
        openDock(`Activation Failed — ${errs.length} syntax error(s)`, errs);
        setStatus(
          "error",
          `Cannot activate ${s.objectName || filePath}: ${errs.length} syntax error(s).`,
        );
        renderStatusBar();
        return;
      }
    }
    if (s.tcode === "SE24" && s.activeMethod) {
      const full = MODEL.fileMap[filePath] || "";
      DIRTY_FILES[filePath] = spliceMethodIntoClassSource(
        full,
        s.activeMethod,
        newCode,
      );
    } else {
      DIRTY_FILES[filePath] = newCode;
    }
    if (activate) {
      INACTIVE_FILES.delete(filePath);
      // Record E071 object entry if a modifiable workbench CR exists in local HANA E070
      const e070 = DB.getTable("E070");
      const openCr = (e070?.rows || []).find(
        (r) => r.TRSTATUS === "D" && !r.STRKORR,
      );
      if (openCr && s.objectName) {
        const e071 = DB.getTable("E071");
        const exists = (e071?.rows || []).some(
          (r) => r.TRKORR === openCr.TRKORR && r.OBJ_NAME === s.objectName,
        );
        if (!exists && e071) {
          e071.rows.push({
            TRKORR: openCr.TRKORR,
            PGMID: "R3TR",
            OBJECT: MODEL.oo[s.objectName]?.kind || "CLAS",
            OBJ_NAME: s.objectName,
          });
          DB.persist();
        }
      }
    } else {
      INACTIVE_FILES.add(filePath);
    }
    rebuildModelWithDirtyFiles();
    setStatus(
      "success",
      activate
        ? `Activated ${s.objectName || filePath} (Active — ready for F8 & GitHub Sync).`
        : `Saved ${filePath} as Inactive draft (press Ctrl+F3 to Activate).`,
    );
    render();
  };
  const btnSaveEdit = document.getElementById("btn-save-edit");
  if (btnSaveEdit) btnSaveEdit.onclick = () => saveCurrentEdit(false);
  const btnActivateObj = document.getElementById("btn-activate-obj");
  if (btnActivateObj) btnActivateObj.onclick = () => saveCurrentEdit(true);
  const btnCancelEdit = document.getElementById("btn-cancel-edit");
  if (btnCancelEdit)
    btnCancelEdit.onclick = () => {
      s.editMode = false;
      render();
    };

  // SE24 F8 Runner controls
  const rMethSel = document.getElementById("runner-method-select");
  if (rMethSel)
    rMethSel.onchange = (e) => {
      s.runner.methodName = e.target.value;
      s.runner.inputs = {};
      s.runner.activeScenarioId = "";
      s.runner.lastResult = null;
      render();
    };
  const btnRunExec = document.getElementById("btn-runner-exec");
  if (btnRunExec) btnRunExec.onclick = () => executeCurrentRunnerMethod();
  const rForm = document.getElementById("runner-input-form");
  if (rForm)
    rForm.onsubmit = (e) => {
      e.preventDefault();
      executeCurrentRunnerMethod();
    };
  const btnLoadSc = document.getElementById("btn-runner-load-scenario");
  if (btnLoadSc)
    btnLoadSc.onclick = () => {
      const scId = document.getElementById("runner-scenario-select")?.value;
      const sc = (DB.scenarios || []).find((x) => x.id === scId);
      if (!sc) return;
      s.tcode = "SE24";
      s.objectName = sc.className.toUpperCase();
      s.viewMode = "runner";
      s.activeMethod = null;
      s.runner.methodName = sc.methodName.toUpperCase();
      s.runner.inputs = JSON.parse(JSON.stringify(sc.inputs || {}));
      s.runner.activeScenarioId = sc.id;
      s.runner.resultTab = "output";
      executeCurrentRunnerMethod(true);
    };
  const btnRunnerReset = document.getElementById("btn-runner-reset-db");
  if (btnRunnerReset)
    btnRunnerReset.onclick = () => {
      DB.resetToSeed();
      RUNTIME = _runtimeMod ? new _runtimeMod.AbapRuntime(MODEL, DB) : null;
      s.runner.lastResult = null;
      setStatus(
        "success",
        "Reset local HANA DB & mock services back to repository seed.",
      );
      render();
    };

  // SE11 Initial Screen bindings
  document.querySelectorAll('input[name="se11-radio"]').forEach((r) => {
    r.onchange = () => {
      s.ddicRadio = r.value;
      render();
    };
  });
  const se11InitForm = document.getElementById("se11-init-form");
  if (se11InitForm)
    se11InitForm.onsubmit = (e) => {
      e.preventDefault();
      const inp = document.querySelector(
        `[data-se11-input="${s.ddicRadio || "TABL"}"]`,
      );
      const name = (inp?.value || "").trim().toUpperCase();
      if (name && MODEL.ddic[name]) {
        s.ddicName = name;
        s.ddicInitMode = false;
        s.ddicTab = "Fields";
        setStatus("success", `Displayed ${MODEL.ddic[name].kind} ${name}.`);
        render();
      } else {
        setStatus(
          "error",
          `Dictionary object "${name || "(blank)"}" not found in repository.`,
        );
        renderStatusBar();
      }
    };
  const btnSe11Initial = document.getElementById("btn-se11-initial");
  if (btnSe11Initial)
    btnSe11Initial.onclick = () => {
      s.ddicInitMode = true;
      render();
    };
  const btnSe11InitCreate = document.getElementById("btn-se11-init-create");
  if (btnSe11InitCreate)
    btnSe11InitCreate.onclick = () => {
      document.getElementById("inp-new-kind").value =
        s.ddicRadio === "DATA_TYPE" ? "STRU" : s.ddicRadio || "TABL";
      document.getElementById("create-obj-modal").classList.remove("hidden");
    };
  const btnSe11InitContents = document.getElementById("btn-se11-init-contents");
  if (btnSe11InitContents)
    btnSe11InitContents.onclick = () => {
      const inp = document.querySelector(
        `[data-se11-input="${s.ddicRadio || "TABL"}"]`,
      );
      const name = (inp?.value || "").trim().toUpperCase();
      if (name) {
        pushHistory();
        s.tcode = "SE16N";
        s.se16.tableName = name;
        s.se16.subTab = "criteria";
        render();
      }
    };

  // SE16N Selection Criteria Grid bindings
  const se16Sel = document.getElementById("se16-table-select");
  if (se16Sel)
    se16Sel.onchange = (e) => {
      s.se16.tableName = e.target.value;
      s.se16.filter = "";
      s.se16.criteria = {};
      s.se16.hiddenCols = new Set();
      render();
    };
  const se16Max = document.getElementById("se16-max-hits");
  if (se16Max)
    se16Max.onchange = (e) => {
      s.se16.maxHits = Number(e.target.value) || 500;
    };
  document.querySelectorAll("[data-se16-from]").forEach((el) => {
    el.oninput = () => {
      const c = el.dataset.se16From;
      if (!s.se16.criteria[c]) s.se16.criteria[c] = {};
      s.se16.criteria[c].from = el.value;
    };
  });
  document.querySelectorAll("[data-se16-to]").forEach((el) => {
    el.oninput = () => {
      const c = el.dataset.se16To;
      if (!s.se16.criteria[c]) s.se16.criteria[c] = {};
      s.se16.criteria[c].to = el.value;
    };
  });
  document.querySelectorAll("[data-se16-outcol]").forEach((el) => {
    el.onchange = () => {
      if (!s.se16.hiddenCols) s.se16.hiddenCols = new Set();
      if (el.checked) s.se16.hiddenCols.delete(el.dataset.se16Outcol);
      else s.se16.hiddenCols.add(el.dataset.se16Outcol);
    };
  });
  const btnSe16Exec = document.getElementById("btn-se16-exec");
  if (btnSe16Exec)
    btnSe16Exec.onclick = () => {
      s.se16.subTab = "data";
      setStatus("success", `Executed SE16N selection on ${s.se16.tableName}.`);
      render();
    };
  const btnSe16Count = document.getElementById("btn-se16-count");
  if (btnSe16Count)
    btnSe16Count.onclick = () => {
      const tab = DB.tables[s.se16.tableName];
      setStatus(
        "info",
        `Number of entries in ${s.se16.tableName}: ${tab?.rows?.length || 0}.`,
      );
      renderStatusBar();
    };
  const se16Flt = document.getElementById("se16-filter");
  if (se16Flt)
    se16Flt.oninput = (e) => {
      s.se16.filter = e.target.value;
      render();
      const el = document.getElementById("se16-filter");
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    };
  const diffForm = document.getElementById("diff-compare-form");
  if (diffForm)
    diffForm.onsubmit = async (e) => {
      e.preventDefault();
      s.diff.base =
        document.getElementById("diff-base")?.value.trim() || REPO_META.branch;
      s.diff.head = document.getElementById("diff-head")?.value.trim() || "";
      if (!s.diff.head) return;
      s.diff.error = "";
      try {
        s.diff.result = await fetchGitHubBranchDiff({
          owner: REPO_META.owner,
          repo: REPO_META.repo,
          base: s.diff.base,
          head: s.diff.head,
          token: sessionStorage.getItem(TOKEN_KEY) || "",
        });
        setStatus(
          "success",
          `Compared ${s.diff.base}...${s.diff.head}: ${s.diff.result.files.length} changed file(s).`,
        );
      } catch (err) {
        s.diff.result = null;
        s.diff.error = err.message;
        setStatus("error", err.message);
      }
      render();
    };

  const btnSe16Export = document.getElementById("btn-se16-export");
  if (btnSe16Export)
    btnSe16Export.onclick = () => {
      const snap = {
        schemaVersion: "2.0",
        system: DB.system,
        tables: DB.tables,
        mockHttp: DB.mockHttp,
        mockFunctionModules: DB.mockFunctionModules,
      };
      const json = JSON.stringify(snap, null, 2);
      if (navigator.clipboard) navigator.clipboard.writeText(json);
      const blob = new Blob([json], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `hana-snapshot-${REPO_META.repo || "workspace"}.json`;
      a.click();
      setStatus(
        "success",
        "Exported HANA DB snapshot JSON (downloaded & copied to clipboard).",
      );
      renderStatusBar();
    };
  const btnSe16Import = document.getElementById("btn-se16-import");
  if (btnSe16Import)
    btnSe16Import.onclick = () => {
      const raw = prompt("Paste HANA Snapshot / hana-seed.json content:");
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        const v = validateHanaSeed(parsed);
        if (!v.valid) throw new Error(v.errors.join(" "));
        DB = new HanaDB({
          model: MODEL,
          seed: parsed,
          storageKey: DB.storageKey,
        });
        RUNTIME = _runtimeMod ? new _runtimeMod.AbapRuntime(MODEL, DB) : null;
        setStatus(
          "success",
          `Imported HANA snapshot (${DB.listTables().length} table(s)).`,
        );
        render();
      } catch (err) {
        setStatus("error", `Import failed: ${err.message}`);
        renderStatusBar();
      }
    };

  const btnSe16Reset = document.getElementById("btn-se16-reset");
  if (btnSe16Reset)
    btnSe16Reset.onclick = () => {
      DB.resetToSeed();
      RUNTIME = _runtimeMod ? new _runtimeMod.AbapRuntime(MODEL, DB) : null;
      s.se16.sqlResult = null;
      s.se16.sqlError = "";
      setStatus(
        "success",
        "Reset local HANA DB & mock services back to repository seed.",
      );
      render();
    };
  const btnSe16Add = document.getElementById("btn-se16-add-row");
  if (btnSe16Add)
    btnSe16Add.onclick = () => {
      const tab = DB.getTable(s.se16.tableName);
      const skeleton = {};
      (tab.columns || []).forEach((c) => {
        skeleton[c] = "";
      });
      const raw = prompt(
        `Add new row JSON to ${tab.name}:`,
        JSON.stringify(skeleton, null, 2),
      );
      if (!raw) return;
      try {
        const row = JSON.parse(raw);
        DB.modify(tab.name, row);
        setStatus("success", `Saved row to local HANA table ${tab.name}.`);
        render();
      } catch (err) {
        setStatus("error", `Invalid JSON: ${err.message}`);
        renderStatusBar();
      }
    };
  const sqlForm = document.getElementById("se16-sql-form");
  if (sqlForm)
    sqlForm.onsubmit = async (e) => {
      e.preventDefault();
      const q = document.getElementById("se16-sql-input")?.value || "";
      s.se16.sqlQuery = q;
      s.se16.sqlError = "";
      try {
        s.se16.sqlResult = NATIVE_CLIENT?.connected
          ? await NATIVE_CLIENT.executeSql(q)
          : DB.executeSql(q);
        setStatus("success", s.se16.sqlResult.message);
      } catch (err) {
        s.se16.sqlResult = null;
        s.se16.sqlError = err.message;
        setStatus("error", err.message);
      }
      render();
    };
}

function collectRunnerInputsFromDom() {
  const inputs = {};
  document
    .querySelectorAll("#runner-input-form [data-param-input]")
    .forEach((el) => {
      const pname = el.dataset.paramInput;
      const kind = el.dataset.paramKind;
      if (kind === "flag") inputs[pname] = el.checked ? "X" : "";
      else if (kind === "number")
        inputs[pname] = el.value === "" ? 0 : Number(el.value);
      else if (kind === "json") {
        try {
          inputs[pname] = JSON.parse(el.value || "{}");
        } catch {
          throw new Error(`Invalid JSON for parameter ${pname}.`);
        }
      } else inputs[pname] = el.value;
    });
  return inputs;
}

async function openSe24Runner(methodName = "") {
  await ensureRuntimeLoaded();
  const s = cur();
  if (
    s.tcode !== "SE24" ||
    !MODEL.oo[s.objectName] ||
    MODEL.oo[s.objectName].kind !== "CLAS"
  ) {
    const firstClas = Object.keys(MODEL.oo)
      .sort()
      .find((n) => MODEL.oo[n].kind === "CLAS");
    if (!firstClas) {
      setStatus("error", "No runnable ABAP class found in repository.");
      render();
      return;
    }
    s.tcode = "SE24";
    s.objectName = firstClas;
  }
  pushHistory();
  s.viewMode = "runner";
  if (methodName) {
    s.runner.methodName = methodName;
    s.runner.inputs = {};
    s.runner.activeScenarioId = "";
  } else if (s.activeMethod) {
    s.runner.methodName = s.activeMethod;
  }
  s.activeMethod = null;
  s.runner.lastResult = null;
  setStatus(
    "info",
    `Opened SE24 Test Environment (F8) for ${s.objectName} connected to local HANA DB.`,
  );
  render();
}

async function executeCurrentRunnerMethod(useExistingInputs = false) {
  const s = cur();
  try {
    const rt = await ensureRuntimeLoaded();
    if (!useExistingInputs) {
      s.runner.inputs = collectRunnerInputsFromDom();
    }
    const hasActiveBps = app.breakpoints.size > 0;
    if (app.debugArmed || hasActiveBps) {
      app.debugSession = new _runtimeMod.DebugSession(rt, {
        className: s.objectName,
        methodName: s.runner.methodName,
        inputs: s.runner.inputs,
        breakpoints: app.breakpoints,
        breakOnEntry: app.debugArmed,
      });
      app.debugArmed = false;
      if (!app.debugSession.isFinished()) {
        s.viewMode = "debugger";
        setStatus(
          "info",
          `ABAP Debugger paused at ${app.debugSession.currentFrame()?.className}=>${app.debugSession.currentFrame()?.methodName} line ${app.debugSession.currentFrame()?.line} (F5/F6/F7/F8).`,
        );
        render();
        return;
      }
      s.runner.lastResult = app.debugSession.result;
      app.debugSession = null;
    } else {
      s.runner.lastResult = rt.executeMethod({
        className: s.objectName,
        methodName: s.runner.methodName,
        inputs: s.runner.inputs,
      });
    }
    const res = s.runner.lastResult;
    if (res.ok) {
      setStatus(
        "success",
        `Executed ${res.className}=>${res.methodName} in ${res.durationMs} ms (${res.sqlTrace.length} SQL, ${res.httpTrace.length} HTTP, ${res.mutations.length} DB write(s)).`,
      );
    } else {
      setStatus("error", `${res.exceptionType || "Error"}: ${res.error}`);
    }
  } catch (err) {
    setStatus("error", err.message);
  }
  render();
}

/* =====================================================================
   GLOBAL EVENT LISTENERS (SINGLE-CLICK, DOUBLE-CLICK, SHORTCUTS)
   ===================================================================== */
document.addEventListener("click", (e) => {
  // SAP GUI 8.00 Menu Bar dropdown open/close & menu actions
  const menuTrig = e.target.closest(".sap800-menu-trigger");
  if (menuTrig) {
    const parent = menuTrig.closest(".sap800-menu");
    const wasOpen = parent.classList.contains("open");
    document
      .querySelectorAll(".sap800-menu.open")
      .forEach((m) => m.classList.remove("open"));
    if (!wasOpen) parent.classList.add("open");
    return;
  }
  const menuAct = e.target.closest("[data-menu-act]");
  if (menuAct) {
    document
      .querySelectorAll(".sap800-menu.open")
      .forEach((m) => m.classList.remove("open"));
    const act = menuAct.dataset.menuAct;
    if (act === "new-obj") document.getElementById("btn-create-obj")?.click();
    else if (act === "save-inactive")
      document.getElementById("btn-save-edit")?.click();
    else if (act === "activate")
      document.getElementById("btn-activate-obj")?.click();
    else if (act === "syntax")
      document.getElementById("btn-syntax-check")?.click();
    else if (act === "run-f8") document.getElementById("btn-run-f8")?.click();
    else if (act === "debug-arm") executeCommand("/h");
    else if (act === "run-aunit") runAbapUnitTestsAction();
    else if (act === "toggle-edit")
      document.getElementById("btn-edit-mode")?.click();
    else if (act === "pretty-print")
      document.getElementById("btn-pretty-print")?.click();
    else if (act === "global-find")
      document.getElementById("btn-global-find")?.click();
    else if (act === "where-used") triggerToolbarWhereUsed();
    else if (act === "about") {
      setStatus(
        "info",
        "SAP GUI 8.00 Workbench — Shortcuts: Ctrl+F1 Change · Ctrl+F2 Check · Ctrl+F3 Activate · F8 Run · F2 Info · Ctrl+Space Complete · /h Debug.",
      );
      renderStatusBar();
    }
    return;
  }
  if (!e.target.closest(".sap800-menu")) {
    document
      .querySelectorAll(".sap800-menu.open")
      .forEach((m) => m.classList.remove("open"));
  }

  // Single click on token inside ABAP editor -> highlight occurrences IN-PLACE (keeps DOM alive for dblclick!)
  const tokEl = e.target.closest("[data-tok]");
  if (tokEl) {
    selectTokenInPlace(tokEl.dataset.tok);
    return;
  }

  // Single click on SE24 Methods row (outside action buttons) -> select/highlight row in-place (ready for dblclick!)
  const mRow = e.target.closest("[data-method-row]");
  if (mRow && !e.target.closest("button")) {
    const mname = mRow.dataset.methodRow;
    cur().selectedMethodRow = mname;
    document.querySelectorAll("[data-method-row]").forEach((tr) => {
      tr.classList.toggle("row-highlight", tr.dataset.methodRow === mname);
    });
    setStatus(
      "info",
      `Selected method ${mname} — Double-click to move to its ABAP code.`,
    );
    renderStatusBar();
    return;
  }

  const logonRow = e.target.closest("[data-logon-row]");
  if (logonRow) {
    LOGON_STATE.selectedId = logonRow.dataset.logonRow;
    render();
    return;
  }

  const openFiori = e.target.closest("[data-open-fiori]");
  if (openFiori) {
    pushHistory();
    cur().tcode = "FIORI";
    cur().fiori.ddlsName = openFiori.dataset.openFiori;
    render();
    return;
  }

  const su53Grant = e.target.closest("[data-su53-grant]");
  if (su53Grant) {
    const entry = DB.su53Log?.[Number(su53Grant.dataset.su53Grant)];
    if (entry) {
      if (!DB.authProfile) DB.authProfile = { sapAll: false, objects: {} };
      const curObj = DB.authProfile.objects[entry.object] || {};
      for (const [k, v] of Object.entries(entry.fields || {})) {
        if (v === "*DUMMY*") continue;
        curObj[k] = [...new Set([...(curObj[k] || []), v])];
      }
      DB.authProfile.objects[entry.object] = curObj;
      setStatus("success", `Granted ${entry.object} in PFCG.`);
      render();
    }
    return;
  }
  const pfcgDel = e.target.closest("[data-pfcg-del]");
  if (pfcgDel) {
    if (DB.authProfile?.objects)
      delete DB.authProfile.objects[pfcgDel.dataset.pfcgDel];
    setStatus("info", `Removed ${pfcgDel.dataset.pfcgDel} from PFCG.`);
    render();
    return;
  }

  const sm12Del = e.target.closest("[data-sm12-del]");
  if (sm12Del) {
    DB.locks?.splice(Number(sm12Del.dataset.sm12Del), 1);
    setStatus("info", "Removed SM12 lock entry.");
    render();
    return;
  }

  const f4Btn = e.target.closest("[data-f4-param]");
  if (f4Btn) {
    const pname = f4Btn.dataset.f4Param;
    const ptype = (f4Btn.dataset.f4Type || "").toUpperCase();
    const dtel = MODEL.ddic?.[ptype];
    const doma = dtel?.domain
      ? MODEL.ddic?.[dtel.domain]
      : MODEL.ddic?.[ptype]?.kind === "DOMA"
        ? MODEL.ddic[ptype]
        : null;
    let options = (doma?.fixedValues || []).map(
      (v) => `${v.value} (${v.description})`,
    );
    if (!options.length && ptype.includes("-")) {
      const [tname, fname] = ptype.split("-");
      const rows = DB.getTable(tname)?.rows || [];
      options = [
        ...new Set(rows.map((r) => String(r[fname] ?? "")).filter(Boolean)),
      ].slice(0, 15);
    }
    if (!options.length) {
      setStatus(
        "info",
        `F4 Help for ${pname} (${ptype}): no fixed domain values or table rows found.`,
      );
      renderStatusBar();
      return;
    }
    const picked = prompt(
      `F4 Value Help — ${pname} (${ptype}):\n${options.map((o, i) => `${i + 1}. ${o}`).join("\n")}\n\nEnter value:`,
      options[0].split(" ")[0],
    );
    if (picked !== null) {
      cur().se38.params[pname] = picked;
      render();
    }
    return;
  }

  const alvExp = e.target.closest("[data-alv-export]");
  if (alvExp) {
    const idx = Number(alvExp.dataset.alvExport);
    const alv =
      cur().runner?.lastResult?.alvOutputs?.[idx] ||
      cur().se38?.lastResult?.alvOutputs?.[idx];
    if (alv) {
      const cols = alv.columns || [];
      const csv = [
        cols.join(","),
        ...(alv.rows || []).map((r) =>
          cols.map((c) => JSON.stringify(r[c] ?? "")).join(","),
        ),
      ].join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `${(alv.title || "alv_export").replace(/\W+/g, "_").toLowerCase()}.csv`;
      a.click();
      setStatus(
        "success",
        `Exported ALV Grid (${alv.rows.length} rows) to CSV.`,
      );
      renderStatusBar();
    }
    return;
  }

  const gwPreset = e.target.closest("[data-gw-preset]");
  if (gwPreset) {
    const [m, u] = gwPreset.dataset.gwPreset.split("|");
    cur().gw.method = m;
    cur().gw.uri = u;
    render();
    return;
  }

  const se09Rel = e.target.closest("[data-se09-release]");
  if (se09Rel) {
    (async () => {
      const rt = await ensureRuntimeLoaded();
      const res = executeSe09Release({
        model: MODEL,
        db: DB,
        runtime: rt,
        trkorr: se09Rel.dataset.se09Release,
      });
      cur().se09.lastResult = res;
      setStatus(res.ok ? "success" : "error", res.ok ? res.message : res.error);
      render();
    })();
    return;
  }
  const stmsImp = e.target.closest("[data-stms-import]");
  if (stmsImp) {
    (async () => {
      const rt = await ensureRuntimeLoaded();
      const res = executeStmsImport({
        model: MODEL,
        db: DB,
        runtime: rt,
        trkorr: stmsImp.dataset.stmsImport,
        targetSys: "QAS",
      });
      cur().stms.lastResult = res;
      setStatus(res.ok ? "success" : "error", res.ok ? res.message : res.error);
      render();
    })();
    return;
  }

  const bpBtn = e.target.closest("[data-bp-line]");
  if (bpBtn) {
    const s = cur();
    const ln = Number(bpBtn.dataset.bpLine);
    const frame =
      s.viewMode === "debugger" ? app.debugSession?.currentFrame() : null;
    const cls = frame ? frame.className : s.objectName;
    const meth = frame ? frame.methodName : s.activeMethod;
    if (cls && meth) {
      const key = `${cls}|${meth}|${ln}`;
      if (app.breakpoints.has(key)) app.breakpoints.delete(key);
      else app.breakpoints.add(key);
      setStatus(
        "info",
        `${app.breakpoints.has(key) ? "Set" : "Removed"} breakpoint at ${cls}=>${meth} line ${ln}.`,
      );
      render();
    }
    return;
  }

  const dbgTab = e.target.closest("[data-dbg-vtab]");
  if (dbgTab && app.debugSession) {
    app.debugSession.varTab = dbgTab.dataset.dbgVtab;
    render();
    return;
  }
  const dbgEdit = e.target.closest("[data-dbg-edit-var]");
  if (dbgEdit && app.debugSession) {
    const vn = dbgEdit.dataset.dbgEditVar;
    const curVal = app.debugSession.currentFrame()?.locals?.[vn];
    const raw = prompt(
      `Edit local variable ${vn} (JSON or string):`,
      typeof curVal === "object"
        ? JSON.stringify(curVal)
        : String(curVal ?? ""),
    );
    if (raw !== null) {
      let parsed = raw;
      try {
        parsed = JSON.parse(raw);
      } catch {}
      app.debugSession.setLocalValue(vn, parsed);
      setStatus(
        "success",
        `Updated ${vn} in Debugger and re-evaluated forward.`,
      );
      render();
    }
    return;
  }

  const foldEl = e.target.closest("[data-fold-line]");
  if (foldEl) {
    const ln = Number(foldEl.dataset.foldLine);
    if (cur().foldedStarts.has(ln)) cur().foldedStarts.delete(ln);
    else cur().foldedStarts.add(ln);
    render();
    return;
  }

  const mWu = e.target.closest("[data-method-wu]");
  if (mWu) {
    e.stopPropagation();
    const mname = mWu.dataset.methodWu;
    const hits = findGlobalWhereUsed(MODEL, mname, cur().objectName);
    openDock(`Where-Used List: ${mname} (Repository)`, hits);
    setStatus(
      "success",
      `Where-Used for method ${mname}: ${hits.length} hit(s).`,
    );
    renderStatusBar();
    return;
  }

  const dWu = e.target.closest("[data-ddic-wu]");
  if (dWu) {
    const name = dWu.dataset.ddicWu;
    const hits = findGlobalWhereUsed(MODEL, name);
    openDock(`Where-Used List: ${name} (SE11)`, hits);
    setStatus("success", `Where-Used for ${name}: ${hits.length} hit(s).`);
    renderStatusBar();
    return;
  }

  const dockHit = e.target.closest("[data-dock-hit]");
  if (dockHit) {
    const hit = app.dock.hits[Number(dockHit.dataset.dockHit)];
    if (hit) applyNavigationResult({ action: "goto", ...hit });
    return;
  }

  const ex = e.target.closest("[data-exec-cmd]");
  if (ex) {
    executeCommand(ex.dataset.execCmd);
    return;
  }
  const cl = e.target.closest("[data-close-sess]");
  if (cl) {
    e.stopPropagation();
    app.sessions.splice(Number(cl.dataset.closeSess), 1);
    app.activeIdx = Math.min(app.activeIdx, app.sessions.length - 1);
    render();
    return;
  }
  const sw = e.target.closest("[data-switch-sess]");
  if (sw) {
    app.activeIdx = Number(sw.dataset.switchSess);
    render();
    return;
  }
  const tt = e.target.closest("[data-toggle-tree]");
  if (tt) {
    const n = tt.dataset.toggleTree;
    if (cur().expandedTree.has(n)) cur().expandedTree.delete(n);
    else cur().expandedTree.add(n);
    renderSidebar();
    return;
  }
  const tm = e.target.closest("[data-tree-method]");
  if (tm) {
    const [o, m] = tm.dataset.treeMethod.split("|");
    applyNavigationResult({
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: o,
      methodName: m,
      line: 1,
    });
    return;
  }
  const oo = e.target.closest("[data-open-oo]");
  if (oo) {
    applyNavigationResult({
      action: "goto",
      targetKind: "OO_OBJ",
      objectName: oo.dataset.openOo,
    });
    return;
  }
  const sy = e.target.closest("[data-nav-sym]");
  if (sy) {
    const u = sy.dataset.navSym.toUpperCase();
    applyNavigationResult({
      action: "goto",
      targetKind: MODEL.oo[u] ? "OO_OBJ" : "DDIC",
      objectName: u,
      ddicName: u,
    });
    return;
  }
  const om = e.target.closest("[data-open-method]");
  if (om && !om.disabled) {
    applyNavigationResult({
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: cur().objectName,
      methodName: om.dataset.openMethod,
      line: 1,
    });
    return;
  }
  const cm = e.target.closest("[data-close-method]");
  if (cm) {
    cur().activeMethod = null;
    cur().jumpLine = 0;
    cur().selectedToken = "";
    render();
    return;
  }
  const tb = e.target.closest("[data-se24-tab]");
  if (tb) {
    cur().tab = tb.dataset.se24Tab;
    cur().viewMode = "form";
    cur().activeMethod = null;
    render();
    return;
  }
  const vm = e.target.closest("[data-view-mode]");
  if (vm) {
    cur().viewMode = vm.dataset.viewMode;
    cur().activeMethod = null;
    cur().jumpLine = 0;
    render();
    return;
  }
  const sc = e.target.closest("[data-section]");
  if (sc) {
    cur().viewMode = "section";
    cur().sectionName = sc.dataset.section;
    cur().activeMethod = null;
    render();
    return;
  }
  const dt = e.target.closest("[data-ddic-tab]");
  if (dt) {
    cur().ddicTab = dt.dataset.ddicTab;
    render();
    return;
  }
  const sj = e.target.closest("[data-segw-jump]");
  if (sj) {
    const [c, m] = sj.dataset.segwJump.split("|");
    applyNavigationResult({
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: c,
      methodName: m,
      line: 1,
    });
    return;
  }

  // SE24 F8 Runner & SE16N delegates
  const rm = e.target.closest("[data-run-method]");
  if (rm) {
    e.stopPropagation();
    openSe24Runner(rm.dataset.runMethod);
    return;
  }
  const cr = e.target.closest("[data-close-runner]");
  if (cr) {
    cur().viewMode = "form";
    render();
    return;
  }
  const rt = e.target.closest("[data-runner-rtab]");
  if (rt) {
    cur().runner.resultTab = rt.dataset.runnerRtab;
    render();
    return;
  }
  const os16 = e.target.closest("[data-open-se16-table]");
  if (os16) {
    pushHistory();
    cur().tcode = "SE16N";
    cur().se16.tableName = os16.dataset.openSe16Table;
    cur().se16.subTab = "data";
    render();
    return;
  }
  const s16t = e.target.closest("[data-se16-tab]");
  if (s16t) {
    cur().se16.subTab = s16t.dataset.se16Tab;
    render();
    return;
  }
  const sqlSample = e.target.closest("[data-sql-sample]");
  if (sqlSample) {
    cur().se16.sqlQuery = sqlSample.dataset.sqlSample;
    try {
      cur().se16.sqlResult = DB.executeSql(cur().se16.sqlQuery);
      cur().se16.sqlError = "";
    } catch (err) {
      cur().se16.sqlError = err.message;
      cur().se16.sqlResult = null;
    }
    render();
    return;
  }
  const se16Edit = e.target.closest("[data-se16-edit]");
  if (se16Edit) {
    const tab = DB.getTable(cur().se16.tableName);
    const idx = Number(se16Edit.dataset.se16Edit);
    const existing = tab.rows[idx];
    if (!existing) return;
    const raw = prompt(
      `Edit row ${idx + 1} in ${tab.name}:`,
      JSON.stringify(existing, null, 2),
    );
    if (!raw) return;
    try {
      tab.rows[idx] = JSON.parse(raw);
      DB.persist();
      setStatus("success", `Updated row ${idx + 1} in ${tab.name}.`);
      render();
    } catch (err) {
      setStatus("error", `Invalid JSON: ${err.message}`);
      renderStatusBar();
    }
    return;
  }
  const se16Del = e.target.closest("[data-se16-del]");
  if (se16Del) {
    const tab = DB.getTable(cur().se16.tableName);
    const idx = Number(se16Del.dataset.se16Del);
    if (tab.rows[idx] && confirm(`Delete row ${idx + 1} from ${tab.name}?`)) {
      tab.rows.splice(idx, 1);
      DB.persist();
      setStatus("success", `Deleted row from ${tab.name}.`);
      render();
    }
    return;
  }
  const mockPrAct = e.target.closest("[data-mock-pr-action]");
  if (mockPrAct) {
    const [act, prIdStr] = mockPrAct.dataset.mockPrAction.split("|");
    const pr = (DB.mockHttp?.pullRequests || []).find(
      (p) => Number(p.pullRequestId) === Number(prIdStr),
    );
    if (pr) {
      if (act === "approve") {
        pr.reviewers = [
          {
            id: "rev-01",
            displayName: "Maya Cohen (Tech Lead)",
            vote: 10,
            isRequired: true,
          },
        ];
        setStatus(
          "success",
          `Simulated Approval (+10) on PR #${pr.pullRequestId}. Re-run PR Guard in SE24 (F8)!`,
        );
      } else if (act === "reject") {
        pr.reviewers = [
          {
            id: "rev-01",
            displayName: "Maya Cohen (Tech Lead)",
            vote: -10,
            isRequired: true,
          },
        ];
        setStatus(
          "info",
          `Simulated Rejection (-10) on PR #${pr.pullRequestId}.`,
        );
      } else if (act === "complete") {
        pr.status = "completed";
        if (!(pr.reviewers || []).some((r) => r.vote >= 10)) {
          pr.reviewers = [
            {
              id: "rev-01",
              displayName: "Maya Cohen (Tech Lead)",
              vote: 10,
              isRequired: true,
            },
          ];
        }
        setStatus(
          "success",
          `Marked PR #${pr.pullRequestId} as completed/merged. Ready for STMS promotion!`,
        );
      }
      DB.persist();
      render();
    }
    return;
  }
});

// DOUBLE-CLICK: Method -> Code | Usage -> Go to Definition | Definition -> Where-Used!
document.addEventListener("dblclick", (e) => {
  // 0. Double-click on a method row in SE24 Methods tab -> open its ABAP code!
  const mRow = e.target.closest("[data-method-row]");
  if (mRow && !e.target.closest("button")) {
    e.preventDefault();
    const mname = mRow.dataset.methodRow;
    const obj = MODEL.oo[cur().objectName];
    // If viewing an interface, jump to implementing class method code if one exists!
    if (obj?.kind === "INTF") {
      const res = resolveDoubleClick(
        MODEL,
        { objectName: obj.name, methodName: null },
        mname,
        1,
        `METHODS ${mname}.`,
        8,
      );
      if (res) {
        applyNavigationResult(res);
        return;
      }
    }
    applyNavigationResult({
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: cur().objectName,
      methodName: mname,
      line: 1,
      info: `Opened method ${cur().objectName}=>${mname}`,
    });
    return;
  }

  // 1. Double-click on a token inside ABAP Editor
  const tokEl = e.target.closest("[data-tok]");
  if (tokEl) {
    e.preventDefault();
    const s = cur();
    const tok = tokEl.dataset.tok;
    const lineNo = Number(tokEl.dataset.line);
    const col = Number(tokEl.dataset.col);
    const lines = getActiveEditorCode().split(/\r?\n/);
    const rawLine = lines[lineNo - 1] || "";
    const res = resolveDoubleClick(
      MODEL,
      {
        objectName: s.tcode === "SE24" ? s.objectName : "",
        methodName: s.activeMethod,
      },
      tok,
      lineNo,
      rawLine,
      col,
    );
    applyNavigationResult(res);
    return;
  }

  // 2. Double-click on a parameter definition in Signature table -> Where-Used!
  const pRow = e.target.closest("[data-param-wu]");
  if (pRow) {
    const s = cur();
    const obj = MODEL.oo[s.objectName];
    const meth = obj?.methods.find((m) => m.name === s.activeMethod);
    if (obj && meth) {
      const pname = pRow.dataset.paramWu;
      const hits = findLocalWhereUsed(obj, meth, pname);
      openDock(`Where-Used List: ${pname} (${obj.name}=>${meth.name})`, hits);
      setStatus(
        "success",
        `Where-Used for parameter ${pname}: ${hits.length} hit(s).`,
      );
      renderStatusBar();
    }
    return;
  }

  // 3. Double-click on an attribute definition in Attributes tab -> Where-Used!
  const aRow = e.target.closest("[data-attr-wu]");
  if (aRow) {
    const aname = aRow.dataset.attrWu;
    const hits = findGlobalWhereUsed(MODEL, aname, cur().objectName);
    openDock(`Where-Used List: ${aname} (Repository)`, hits);
    setStatus(
      "success",
      `Where-Used for attribute ${aname}: ${hits.length} hit(s).`,
    );
    renderStatusBar();
  }
});

// Keyboard shortcuts (F3 Back, F8 Run, Ctrl+F Find, Ctrl+Shift+F Repo Search, Ctrl+Shift+F3 Where-Used, Ctrl+G Go to Line)
document.addEventListener("keydown", (e) => {
  if (e.key === "F2" && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    const s = cur();
    let sym = s.selectedToken || "";
    const ta = document.getElementById("abap-change-textarea");
    if (ta && document.activeElement === ta) {
      const pos = ta.selectionStart;
      const left = ta.value.slice(0, pos).match(/[a-zA-Z0-9_\/~]*$/)?.[0] || "";
      const right = ta.value.slice(pos).match(/^[a-zA-Z0-9_\/~]*/)?.[0] || "";
      sym = left + right;
    }
    const info = getElementInfo({
      symbol: sym || s.objectName || s.ddicName,
      code: ta ? ta.value : getActiveEditorCode(),
      model: MODEL,
      currentObjectName: s.objectName,
      currentMethodName: s.activeMethod || "",
    });
    document.getElementById("f2-element-card")?.remove();
    if (info) {
      const card = document.createElement("div");
      card.id = "f2-element-card";
      card.className = "f2-card";
      card.innerHTML = `<div class="modal-head"><span>F2 Element Info — <span class="mono">${esc(info.title)}</span></span><button class="sap-btn" style="padding:1px 6px" onclick="this.closest('#f2-element-card').remove()">&times;</button></div>
        <div class="modal-body" style="gap:6px">
          <div><span class="badge">${esc(info.kind)}</span> <strong>${esc(info.description)}</strong></div>
          ${(info.details || []).map((d) => `<div class="mono muted">${esc(d)}</div>`).join("")}
        </div>`;
      document.body.appendChild(card);
    }
    return;
  }
  if (e.key === "F1" && e.ctrlKey) {
    e.preventDefault();
    cur().editMode = !cur().editMode;
    if (
      cur().editMode &&
      cur().tcode === "SE24" &&
      cur().viewMode === "form" &&
      !cur().activeMethod
    ) {
      cur().viewMode = "source";
    }
    render();
    return;
  }
  if (cur().viewMode === "debugger" && app.debugSession) {
    if (e.key === "F5") {
      e.preventDefault();
      app.debugSession.stepInto();
      render();
      return;
    }
    if (e.key === "F6") {
      e.preventDefault();
      app.debugSession.stepOver();
      render();
      return;
    }
    if (e.key === "F7") {
      e.preventDefault();
      app.debugSession.stepReturn();
      render();
      return;
    }
    if (e.key === "F8") {
      e.preventDefault();
      app.debugSession.continueRun();
      render();
      return;
    }
  }
  if (e.key === "F10" && e.ctrlKey && e.shiftKey) {
    e.preventDefault();
    runAbapUnitTestsAction();
    return;
  }
  if (e.key === "F8") {
    e.preventDefault();
    if (cur().tcode === "SE16N") {
      cur().se16.subTab = "data";
      render();
      return;
    }
    if (cur().tcode === "SE24" && cur().viewMode === "runner")
      executeCurrentRunnerMethod();
    else openSe24Runner();
    return;
  }
  if (e.key === "F3" && e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    document.getElementById("btn-activate-obj")?.click();
    return;
  }
  if (e.key === "F3" && e.ctrlKey && e.shiftKey) {
    e.preventDefault();
    triggerToolbarWhereUsed();
    return;
  }
  if (e.key === "F3" && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault();
    if (cur().activeMethod && !cur().history.length) {
      cur().activeMethod = null;
      render();
    } else goBack();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f") {
    e.preventDefault();
    document.getElementById("search-modal").classList.remove("hidden");
    document.getElementById("inp-global-search").focus();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "f") {
    if (getActiveEditorCode()) {
      e.preventDefault();
      cur().findOpen = true;
      render();
      document.getElementById("inp-editor-find")?.focus();
    }
    return;
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === "g" &&
    getActiveEditorCode()
  ) {
    e.preventDefault();
    const ln = Number(prompt("Go to Line number:"));
    if (ln > 0) {
      cur().jumpLine = ln;
      render();
      scrollToJumpLine();
    }
  }
});

// Static chrome controls
document.getElementById("tcode-form").onsubmit = (e) => {
  e.preventDefault();
  const inp = document.getElementById("tcode-input");
  executeCommand(inp.value);
  if (app.status.type !== "error") inp.value = "";
};
document.getElementById("btn-back").onclick = goBack;
document.getElementById("btn-exit-home").onclick = () => executeCommand("/n");
document.getElementById("btn-cancel-sess").onclick = () => executeCommand("/i");
document.getElementById("btn-where-used").onclick = triggerToolbarWhereUsed;
document.getElementById("btn-hierarchy").onclick = () => {
  if (cur().tcode === "SE24" && cur().objectName) {
    cur().viewMode = "hierarchy";
    cur().activeMethod = null;
    render();
  }
};
document.getElementById("btn-run-f8").onclick = () => {
  if (cur().tcode === "SE24" && cur().viewMode === "runner")
    executeCurrentRunnerMethod();
  else openSe24Runner();
};
async function runAbapUnitTestsAction(onlyClass = "") {
  const rt = await ensureRuntimeLoaded();
  const s = cur();
  const clsScope =
    onlyClass ||
    (s.tcode === "SE24" && MODEL.oo[s.objectName]?.forTesting
      ? s.objectName
      : "");
  const res = rt.runUnitTests({ className: clsScope });
  const hits = [];
  for (const suite of res.suites) {
    for (const m of suite.methods) {
      hits.push({
        targetKind: "METHOD_LINE",
        objectName: suite.className,
        methodName: m.methodName,
        subObject: m.methodName,
        line: 1,
        usage: m.passed ? `PASS (${m.assertions} assert)` : "FAIL",
        snippet: m.passed ? `Passed in ${m.durationMs} ms` : m.error,
      });
    }
  }
  openDock(
    `ABAP Unit Results: ${res.passed}/${res.total} passed (${res.failed} failed) — ${res.durationMs} ms`,
    hits,
  );
  setStatus(
    res.failed === 0 && res.total > 0
      ? "success"
      : res.total === 0
        ? "info"
        : "error",
    res.total === 0
      ? "No FOR TESTING unit test classes found in repository."
      : `ABAP Unit: ${res.passed}/${res.total} passed, ${res.failed} failed (${res.durationMs} ms).`,
  );
  renderStatusBar();
}
document.getElementById("btn-run-aunit").onclick = () =>
  runAbapUnitTestsAction();
document.getElementById("btn-se16n").onclick = () =>
  executeCommand(cur().tcode === "SESSION_MANAGER" ? "SE16N" : "/nSE16N");
document.getElementById("btn-edit-mode").onclick = () => {
  cur().editMode = !cur().editMode;
  if (
    cur().editMode &&
    cur().tcode === "SE24" &&
    cur().viewMode === "form" &&
    !cur().activeMethod
  ) {
    cur().viewMode = "source";
  }
  render();
};

// Sync to GitHub Modal
const syncModal = document.getElementById("sync-modal");
document.getElementById("btn-push-gh").onclick = () => {
  const entries = Object.entries(DIRTY_FILES);
  const sum = document.getElementById("sync-files-summary");
  sum.innerHTML = entries
    .map(([path, content]) => {
      const diff = buildSimpleUnifiedDiff(
        path,
        ORIGINAL_FILES[path] || "",
        content || "",
      );
      return `<details class="sap-panel sap-panel-pad" open><summary class="mono" style="cursor:pointer;font-weight:700">${esc(path)} (${content === null ? "DELETE" : ORIGINAL_FILES[path] ? "MODIFIED" : "NEW"})</summary><pre class="diff-view mono">${esc(diff)}</pre></details>`;
    })
    .join("");
  syncModal.classList.remove("hidden");
};
document.getElementById("btn-close-sync").onclick = () =>
  syncModal.classList.add("hidden");
document.getElementById("btn-cancel-sync").onclick = () =>
  syncModal.classList.add("hidden");
document.getElementById("btn-discard-all").onclick = () => {
  if (!confirm("Discard all unsaved local drafts?")) return;
  DIRTY_FILES = {};
  rebuildModelWithDirtyFiles();
  syncModal.classList.add("hidden");
  setStatus("info", "Discarded all local drafts and restored GitHub HEAD.");
  render();
};
document.getElementById("sync-form").onsubmit = async (e) => {
  e.preventDefault();
  const msg = document.getElementById("inp-sync-msg").value.trim();
  const newBr = document.getElementById("inp-sync-branch").value.trim();
  const openPr = document.getElementById("chk-sync-pr").checked;
  const token = sessionStorage.getItem(TOKEN_KEY) || "";
  try {
    setStatus(
      "info",
      `Syncing ${Object.keys(DIRTY_FILES).length} file(s) to GitHub...`,
    );
    renderStatusBar();
    const res = await syncDirtyFilesToGitHub({
      owner: REPO_META.owner,
      repo: REPO_META.repo,
      branch: REPO_META.branch,
      token,
      dirtyFiles: DIRTY_FILES,
      commitMessage: msg,
      newBranch: newBr,
      openPr,
    });
    for (const [p, c] of Object.entries(DIRTY_FILES)) {
      if (c === null) delete ORIGINAL_FILES[p];
      else ORIGINAL_FILES[p] = c;
    }
    DIRTY_FILES = {};
    rebuildModelWithDirtyFiles();
    syncModal.classList.add("hidden");
    setStatus(
      "success",
      res.prUrl
        ? `Synced ${res.fileCount} file(s) to ${res.branch} and opened PR: ${res.prUrl}`
        : `Committed ${res.fileCount} file(s) to ${res.branch} (${res.commitSha.slice(0, 7)}).`,
    );
    render();
  } catch (err) {
    setStatus("error", err.message);
    renderStatusBar();
  }
};
function applySapTheme(themeName) {
  LOGON_STATE.theme = themeName;
  document.documentElement.classList.remove(
    "dark",
    "theme-quartz",
    "theme-belize",
  );
  if (themeName === "quartz")
    document.documentElement.classList.add("theme-quartz");
  else if (themeName === "quartz-dark")
    document.documentElement.classList.add("dark");
  else if (themeName === "belize")
    document.documentElement.classList.add("theme-belize");
}

function renderGitHubRepoDropdown() {
  const sel = document.getElementById("github-repo-dropdown");
  if (!sel) return;
  const curVal = `${REPO_META.owner}/${REPO_META.repo}@${REPO_META.branch}`;
  const seen = new Set();
  const opts = [];
  if (NATIVE_CLIENT?.connected && REPO_META.owner === "local") {
    opts.push(
      `<option value="__local__" selected>LOCAL: ${esc(REPO_META.repo)} (SQLite 3)</option>`,
    );
  }
  // Always keep default CTS repo at top
  const sorted = [...USER_GITHUB_REPOS].sort((a, b) => {
    if (a.repo === "abap-ado-transport-sync") return -1;
    if (b.repo === "abap-ado-transport-sync") return 1;
    return a.fullName.localeCompare(b.fullName);
  });
  for (const r of sorted) {
    const val = `${r.owner}/${r.repo}@${r.defaultBranch}`;
    if (seen.has(val)) continue;
    seen.add(val);
    const label = `${r.fullName}${r.repo === "abap-ado-transport-sync" ? " ★ (CTS)" : ""}${r.isPrivate ? " 🔒" : ""}`;
    opts.push(
      `<option value="${esc(val)}" ${val === curVal ? "selected" : ""}>${esc(label)}</option>`,
    );
  }
  if (REPO_META.owner && REPO_META.owner !== "local" && !seen.has(curVal)) {
    opts.unshift(
      `<option value="${esc(curVal)}" selected>${esc(curVal)}</option>`,
    );
  }
  opts.push(
    `<option value="__connect__">+ Connect Other Repo / Token...</option>`,
  );
  sel.innerHTML = opts.join("");
}

async function refreshGitHubReposDropdown(username = "plagur2") {
  try {
    const token = sessionStorage.getItem(TOKEN_KEY) || "";
    const repos = await fetchUserGitHubRepos({ username, token });
    if (repos.length) {
      USER_GITHUB_REPOS = repos;
      renderGitHubRepoDropdown();
    }
  } catch {
    renderGitHubRepoDropdown();
  }
}

document.getElementById("btn-close-dock").onclick = () => {
  app.dock.open = false;
  renderDock();
};
document.getElementById("btn-sap-logon").onclick = () =>
  executeCommand(cur().tcode === "SESSION_MANAGER" ? "LOGON" : "/nLOGON");
document.getElementById("btn-theme").onclick = () => {
  const order = ["quartz", "quartz-dark", "belize", "blue-crystal"];
  const next = order[(order.indexOf(LOGON_STATE.theme) + 1) % order.length];
  applySapTheme(next);
  setStatus("info", `SAP GUI 8.00 Theme: ${next}`);
  renderStatusBar();
};
document.getElementById("github-repo-dropdown").onchange = async (e) => {
  const val = e.target.value;
  if (val === "__connect__") {
    openConnectModal();
    renderGitHubRepoDropdown();
    return;
  }
  if (val === "__local__") return;
  const [full, br] = val.split("@");
  const [owner, repo] = full.split("/");
  if (owner && repo) {
    await connectRepository({
      owner,
      repo,
      branch: br || "main",
      token: sessionStorage.getItem(TOKEN_KEY) || "",
    });
  }
};
document.getElementById("sidebar-filter").oninput = (e) => {
  cur().sidebarFilter = e.target.value;
  renderSidebar();
};
const se80ScopeEl = document.getElementById("se80-scope-select");
if (se80ScopeEl)
  se80ScopeEl.onchange = (e) => {
    cur().se80Scope = e.target.value;
    renderSidebar();
  };
document.getElementById("quick-jump").onchange = (e) => {
  const u = e.target.value;
  applyNavigationResult({
    action: "goto",
    targetKind: MODEL.oo[u] ? "OO_OBJ" : "DDIC",
    objectName: u,
    ddicName: u,
  });
};

// Create SE80 Object Modal & Add Method Modal
const createObjModal = document.getElementById("create-obj-modal");
document.getElementById("btn-create-obj").onclick = () => {
  createObjModal.classList.remove("hidden");
  document.getElementById("inp-new-name").focus();
};
document.getElementById("btn-close-create-obj").onclick = () =>
  createObjModal.classList.add("hidden");
document.getElementById("btn-cancel-create-obj").onclick = () =>
  createObjModal.classList.add("hidden");
document.getElementById("create-obj-form").onsubmit = (e) => {
  e.preventDefault();
  try {
    const kind = document.getElementById("inp-new-kind").value;
    const name = document
      .getElementById("inp-new-name")
      .value.trim()
      .toUpperCase();
    const pkg = document.getElementById("inp-new-pkg").value.trim();
    const description = document.getElementById("inp-new-desc").value.trim();
    const fieldsSpec = document.getElementById("inp-new-fields").value.trim();
    const newFiles = generateNewSe80Object({
      kind,
      name,
      pkg,
      description,
      fieldsSpec,
    });
    Object.assign(DIRTY_FILES, newFiles);
    rebuildModelWithDirtyFiles();
    // Auto-register newly created SE11 Transparent Table in local HanaDB!
    if (kind === "TABL" && MODEL.ddic[name]) {
      const d = MODEL.ddic[name];
      DB.tables[name] = {
        name,
        description: d.description || name,
        keys: (d.fields || [])
          .filter((f) => f.key)
          .map((f) => f.name.toUpperCase()),
        columns: (d.fields || []).map((f) => f.name.toUpperCase()),
        rows: [],
      };
      DB.persist();
    }
    createObjModal.classList.add("hidden");
    if (MODEL.oo[name]) {
      cur().tcode = "SE24";
      cur().objectName = name;
      cur().viewMode = "source";
      cur().activeMethod = null;
      cur().editMode = true;
    } else if (MODEL.ddic[name]) {
      cur().tcode = "SE11";
      cur().ddicName = name;
      cur().ddicTab = "Fields";
    }
    setStatus(
      "success",
      `Created ${kind} ${name} (${Object.keys(newFiles).length} file(s)) — edit, test with F8, or Sync to GitHub.`,
    );
    render();
  } catch (err) {
    setStatus("error", err.message);
    renderStatusBar();
  }
};

const addMethodModal = document.getElementById("add-method-modal");
document.getElementById("btn-close-add-method").onclick = () =>
  addMethodModal.classList.add("hidden");
document.getElementById("btn-cancel-add-method").onclick = () =>
  addMethodModal.classList.add("hidden");
document.getElementById("add-method-form").onsubmit = (e) => {
  e.preventDefault();
  try {
    const obj = MODEL.oo[cur().objectName];
    if (!obj || obj.kind !== "CLAS") return;
    const filePath = obj.files[0];
    const methodName = document.getElementById("inp-meth-name").value.trim();
    const updated = addMethodToClassSource(
      MODEL.fileMap[filePath] || obj.fullSource,
      {
        methodName,
        level: document.getElementById("inp-meth-level").value,
        visibility: document.getElementById("inp-meth-vis").value,
        paramsSpec: document.getElementById("inp-meth-params").value,
        raising: document.getElementById("inp-meth-raising").value,
      },
    );
    DIRTY_FILES[filePath] = updated;
    rebuildModelWithDirtyFiles();
    addMethodModal.classList.add("hidden");
    cur().activeMethod = methodName.toUpperCase();
    cur().viewMode = "form";
    cur().editMode = true;
    setStatus(
      "success",
      `Added method ${methodName.toUpperCase()} to ${obj.name} — ready to implement & run (F8).`,
    );
    render();
  } catch (err) {
    setStatus("error", err.message);
    renderStatusBar();
  }
};

// Connect Repo Modal
const connectModal = document.getElementById("connect-modal");
function openConnectModal() {
  document.getElementById("inp-repo").value =
    `${REPO_META.owner}/${REPO_META.repo}`;
  document.getElementById("inp-branch").value = REPO_META.branch;
  document.getElementById("inp-token").value =
    sessionStorage.getItem(TOKEN_KEY) || "";
  const recent = getRecentRepos();
  document.getElementById("recent-repos-wrap").innerHTML = recent.length
    ? `<div class="muted">Recent Repositories:</div><div class="row">${recent.map((r) => `<button type="button" data-pick-recent="${esc(r)}" class="sap-btn mono">${esc(r)}</button>`).join("")}</div>`
    : "";
  connectModal.classList.remove("hidden");
}
document.getElementById("btn-connect-modal").onclick = openConnectModal;
document.getElementById("btn-close-modal").onclick = () =>
  connectModal.classList.add("hidden");
document.getElementById("btn-cancel-modal").onclick = () =>
  connectModal.classList.add("hidden");
document.getElementById("btn-load-template").onclick = () => {
  const prefix = (
    prompt("Project prefix (e.g. zsample, zsales, zfin):", "zsample") || ""
  ).trim();
  if (!prefix) return;
  const tplFiles = buildStarterTemplateFileMap(prefix);
  ORIGINAL_FILES = {};
  DIRTY_FILES = { ...tplFiles };
  MODEL = buildModelFromFileMap(tplFiles);
  REPO_META = {
    owner: REPO_META.owner || "plagur2",
    repo: `${prefix.toLowerCase()}-abap-project`,
    branch: "main",
    commitSha: "template",
    fileCount: Object.keys(tplFiles).length,
  };
  DB = new HanaDB({
    model: MODEL,
    seed: MODEL.sandboxSeed,
    storageKey: `sap_bc_hana_db_v1::template::${prefix}`,
  });
  RUNTIME = null;
  app.sessions.forEach(initSessionDefaults);
  connectModal.classList.add("hidden");
  document.getElementById("repo-badge").innerHTML =
    `<span style="color:var(--warning)">&#9679;</span> Template: ${esc(prefix.toUpperCase())} (${Object.keys(tplFiles).length} files — Sync to push)`;
  setStatus(
    "success",
    `Loaded starter ABAP template "${prefix.toUpperCase()}" (${Object.keys(tplFiles).length} files). Run F8 or click Sync to GitHub!`,
  );
  render();
};
document.getElementById("recent-repos-wrap").onclick = (e) => {
  const b = e.target.closest("[data-pick-recent]");
  if (!b) return;
  const [rp, br] = b.dataset.pickRecent.split("@");
  document.getElementById("inp-repo").value = rp;
  document.getElementById("inp-branch").value = br || "main";
};
document.getElementById("connect-form").onsubmit = async (e) => {
  e.preventDefault();
  const [owner, repo] = document
    .getElementById("inp-repo")
    .value.trim()
    .split("/");
  const branch = document.getElementById("inp-branch").value.trim() || "main";
  const token = document.getElementById("inp-token").value.trim();
  if (!owner || !repo) return;
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
  connectModal.classList.add("hidden");
  refreshGitHubReposDropdown(owner);
  await connectRepository({ owner, repo, branch, token });
};
document.getElementById("btn-sync-gh").onclick = () =>
  connectRepository({
    owner: REPO_META.owner,
    repo: REPO_META.repo,
    branch: REPO_META.branch,
    token: sessionStorage.getItem(TOKEN_KEY) || "",
  });

// Global Code Scanner Modal
const searchModal = document.getElementById("search-modal");
document.getElementById("btn-global-find").onclick = () => {
  searchModal.classList.remove("hidden");
  document.getElementById("inp-global-search").focus();
};
document.getElementById("btn-close-search").onclick = () =>
  searchModal.classList.add("hidden");
document.getElementById("global-search-form").onsubmit = (e) => {
  e.preventDefault();
  const q = document.getElementById("inp-global-search").value;
  const mc = document.getElementById("chk-search-case").checked;
  const hits = scanRepository(MODEL, q, mc);
  const box = document.getElementById("global-search-results");
  if (!hits.length) {
    box.innerHTML = `<div class="muted text-center" style="padding:16px">No matches for "${esc(q)}".</div>`;
    return;
  }
  box.innerHTML =
    `<div class="muted" style="margin-bottom:6px">${hits.length} match(es)</div><table class="alv"><thead><tr><th>Object</th><th>Line</th><th>Snippet</th></tr></thead><tbody>` +
    hits
      .map(
        (h, idx) =>
          `<tr class="clickable" data-scan-hit="${idx}"><td class="mono"><strong>${esc(h.subObject)}</strong></td><td class="mono text-right">${h.line || "—"}</td><td class="mono">${esc(h.snippet)}</td></tr>`,
      )
      .join("") +
    `</tbody></table>`;
  box.onclick = (ev) => {
    const tr = ev.target.closest("[data-scan-hit]");
    if (!tr) return;
    searchModal.classList.add("hidden");
    applyNavigationResult({
      action: "goto",
      ...hits[Number(tr.dataset.scanHit)],
    });
  };
};

async function connectRepository({
  owner,
  repo,
  branch,
  token = "",
  initialNav = null,
}) {
  const badge = document.getElementById("repo-badge");
  badge.textContent = `Loading ${owner}/${repo}...`;
  setStatus("info", `Connecting live to GitHub ${owner}/${repo}@${branch}...`);
  renderStatusBar();

  try {
    const { model, meta } = await loadGitHubRepo({
      owner,
      repo,
      branch,
      token,
      onProgress: (msg) => {
        setStatus("info", msg);
        renderStatusBar();
      },
    });
    ORIGINAL_FILES = { ...model.fileMap };
    DIRTY_FILES = loadDrafts(owner, repo, branch);
    MODEL = Object.keys(DIRTY_FILES).length
      ? buildModelFromFileMap({ ...ORIGINAL_FILES, ...DIRTY_FILES })
      : model;
    REPO_META = meta;
    DB = new HanaDB({
      model: MODEL,
      seed: MODEL.sandboxSeed,
      storageKey: `sap_bc_hana_db_v1::${owner}/${repo}@${branch}`,
    });
    RUNTIME = _runtimeMod ? new _runtimeMod.AbapRuntime(MODEL, DB) : null;
    saveRecentRepo(owner, repo, branch);

    // Update shareable URL query params
    try {
      const url = new URL(location.href);
      url.searchParams.set("repo", `${owner}/${repo}`);
      url.searchParams.set("branch", branch);
      history.replaceState(null, "", url.toString());
    } catch {}

    badge.innerHTML = `<span style="color:var(--success)">&#9679;</span> ${esc(owner)}/${esc(repo)}@${esc(branch)} (${esc(meta.commitSha)})`;
    renderGitHubRepoDropdown();
    app.sessions.forEach(initSessionDefaults);

    if (initialNav?.tcode && VALID_TCODES.has(initialNav.tcode))
      cur().tcode = initialNav.tcode;
    if (initialNav?.obj && MODEL.oo[initialNav.obj])
      cur().objectName = initialNav.obj;
    if (initialNav?.method) cur().activeMethod = initialNav.method;

    const seedNote = MODEL.sandboxSeed
      ? `, HANA seed loaded (${DB.listTables().length} tables, ${DB.scenarios.length} scenarios)`
      : `, local HANA ready (${DB.listTables().length} DDIC tables)`;
    setStatus(
      "success",
      `Connected live: ${Object.keys(MODEL.oo).length} OO objects, ${Object.keys(MODEL.ddic).length} SE11 DDIC objects, ${MODEL.segw.length} SEGW service(s)${seedNote}.`,
    );
    render();
  } catch (err) {
    badge.innerHTML = `<span style="color:var(--error)">&#9679;</span> Disconnected`;
    setStatus("error", err.message);
    render();
  }
}

// Boot
const initCfg = getInitialRepoConfig();
if (initCfg.tcode && VALID_TCODES.has(initCfg.tcode)) {
  cur().tcode = initCfg.tcode;
}
renderGitHubRepoDropdown();
refreshGitHubReposDropdown(initCfg.owner || "plagur2");
render(); // Render UI immediately (never leave blank screen while connecting!)

(async () => {
  // If served from local native engine (SAP Logon 800 macOS app or localhost:8000), auto-connect to local CTS repo + SQLite!
  if (location.hostname === "127.0.0.1" || location.hostname === "localhost") {
    NATIVE_CLIENT = new NativeEngineClient(location.origin);
    const info = await NATIVE_CLIENT.checkHealth();
    if (info) {
      try {
        const files = await NATIVE_CLIENT.loadRepoFiles();
        if (Object.keys(files).length) {
          ORIGINAL_FILES = { ...files };
          DIRTY_FILES = {};
          MODEL = buildModelFromFileMap(files);
          DB = new HanaDB({
            model: MODEL,
            seed: MODEL.sandboxSeed,
            storageKey: `local_${info.sysid || "DEV"}`,
          });
          RUNTIME = null;
          const repoFolder =
            (info.repoDir || "").split("/").filter(Boolean).pop() ||
            "abap-ado-transport-sync";
          REPO_META = {
            owner: "local",
            repo: repoFolder,
            branch: "filesystem",
            commitSha: "native",
            fileCount: Object.keys(files).length,
          };
          document.getElementById("repo-badge").textContent =
            `LOCAL:${info.sysid || "DEV"} (SQLite ${info.sqliteVersion})`;
          renderGitHubRepoDropdown();
          app.sessions.forEach(initSessionDefaults);
          setStatus(
            "success",
            `Connected locally to ${repoFolder} (Native SQLite ${info.sqliteVersion}) — ${Object.keys(files).length} file(s) loaded.`,
          );
          render();
          return;
        }
      } catch {}
    }
  }
  await connectRepository({
    owner: initCfg.owner,
    repo: initCfg.repo,
    branch: initCfg.branch,
    token: initCfg.token,
    initialNav: initCfg,
  });
})();
