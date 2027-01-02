/**
 * Phases 6 & 7:
 *  - ATC / Code Inspector static checks (SELECT in LOOP, SELECT *, FAE without IS NOT INITIAL, empty CATCH)
 *  - Interactive SVG Call Graph & Package Dependency Diagram
 *  - Branch / PR Diff Mode (?repo=...&base=...&head=...)
 *  - HANA Seed v2 validator
 */
import { esc } from "./editor.js";

export function runAtcChecks(model) {
  const findings = [];
  const objs = Object.values(model?.oo || {});
  for (const obj of objs) {
    const targets = obj.methods?.length
      ? obj.methods
          .filter((m) => m.code)
          .map((m) => ({ sub: m.name, code: m.code, isMeth: true }))
      : obj.fullSource
        ? [{ sub: obj.name, code: obj.fullSource, isMeth: false }]
        : [];

    for (const t of targets) {
      const lines = t.code.split(/\r?\n/);
      let loopDepth = 0;
      for (let i = 0; i < lines.length; i++) {
        const raw = lines[i];
        const up = raw.trim().toUpperCase();
        if (!up || up.startsWith("*") || up.startsWith('"')) continue;
        const lineNo = i + 1;
        const hit = (usage, snippet) =>
          findings.push({
            targetKind: t.isMeth ? "METHOD_LINE" : "OO_OBJ",
            objectName: obj.name,
            methodName: t.isMeth ? t.sub : undefined,
            subObject: t.sub,
            line: lineNo,
            usage,
            snippet,
          });

        if (/^LOOP\s+AT\b/.test(up)) loopDepth++;
        else if (/^ENDLOOP\b/.test(up)) loopDepth = Math.max(0, loopDepth - 1);

        if (loopDepth > 0 && /^SELECT\b/.test(up)) {
          hit(
            "P1 Perf",
            "SELECT inside LOOP AT — consider FOR ALL ENTRIES or JOIN.",
          );
        }
        if (/\bSELECT\s+(?:SINGLE\s+)?\*\b/.test(up)) {
          hit(
            "P2 Perf",
            "SELECT * fetches all columns — specify an explicit field list.",
          );
        }
        if (/\bFOR\s+ALL\s+ENTRIES\s+IN\s+@?([A-Z0-9_-]+)/.test(up)) {
          const tbl = up.match(
            /\bFOR\s+ALL\s+ENTRIES\s+IN\s+@?([A-Z0-9_-]+)/,
          )[1];
          const prevCtx = lines
            .slice(Math.max(0, i - 6), i)
            .join("\n")
            .toUpperCase();
          if (
            !prevCtx.includes(`${tbl} IS NOT INITIAL`) &&
            !prevCtx.includes(`${tbl} IS INITIAL`)
          ) {
            hit(
              "P1 Security",
              `FOR ALL ENTRIES IN ${tbl} without nearby IS NOT INITIAL guard.`,
            );
          }
        }
        if (/^CATCH\b/.test(up)) {
          const next = (lines[i + 1] || "").trim().toUpperCase();
          if (/^ENDTRY\b|^CATCH\b/.test(next)) {
            hit("P2 Quality", "Empty CATCH block silently swallows exception.");
          }
        }
      }
    }
  }
  return findings;
}

export function buildCallGraph(model) {
  const names = Object.keys(model?.oo || {}).sort();
  const nameSet = new Set(names);
  const nodes = names.map((n) => ({
    id: n,
    kind: model.oo[n].kind,
    folder: model.oo[n].folder || "src",
  }));
  const edges = [];
  const seen = new Set();

  for (const n of names) {
    const obj = model.oo[n];
    const addEdge = (to, label) => {
      if (!nameSet.has(to) || to === n) return;
      const k = `${n}->${to}:${label}`;
      if (!seen.has(k)) {
        seen.add(k);
        edges.push({ from: n, to, label });
      }
    };
    if (obj.superclass) addEdge(obj.superclass, "inherits");
    for (const intf of obj.interfaces || []) addEdge(intf.name, "implements");
    const src = (obj.fullSource || "").toUpperCase();
    for (const other of names) {
      if (other !== n && new RegExp(`\\b${other}\\b`).test(src)) {
        addEdge(other, "uses");
      }
    }
  }
  return { nodes, edges };
}

export function renderCallGraphView(model) {
  const { nodes, edges } = buildCallGraph(model);
  if (!nodes.length) {
    return `<div class="sap-panel sap-panel-pad muted">No OO objects available to build Call Graph.</div>`;
  }
  const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(nodes.length))));
  const boxW = 210,
    boxH = 44,
    gapX = 50,
    gapY = 48,
    pad = 24;
  const pos = {};
  nodes.forEach((n, i) => {
    const c = i % cols,
      r = Math.floor(i / cols);
    pos[n.id] = { x: pad + c * (boxW + gapX), y: pad + r * (boxH + gapY) };
  });
  const totalW = pad * 2 + cols * boxW + (cols - 1) * gapX;
  const rows = Math.ceil(nodes.length / cols);
  const totalH = pad * 2 + rows * boxH + (rows - 1) * gapY;

  const edgeSvg = edges
    .map((e) => {
      const a = pos[e.from],
        b = pos[e.to];
      const x1 = a.x + boxW / 2,
        y1 = a.y + boxH / 2;
      const x2 = b.x + boxW / 2,
        y2 = b.y + boxH / 2;
      const stroke =
        e.label === "implements"
          ? "#0070f2"
          : e.label === "inherits"
            ? "#e9730c"
            : "#888";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="1.4" stroke-opacity="0.65" marker-end="url(#cg-arrow)" />`;
    })
    .join("");

  const nodeSvg = nodes
    .map((n) => {
      const p = pos[n.id];
      const fill =
        n.kind === "INTF"
          ? "#e8f4fd"
          : n.kind === "PROG"
            ? "#fef3e2"
            : "#ffffff";
      const border =
        n.kind === "INTF"
          ? "#0070f2"
          : n.kind === "PROG"
            ? "#e9730c"
            : "#354a5f";
      return `<g data-open-oo="${esc(n.id)}" style="cursor:pointer">
      <rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="4" fill="${fill}" stroke="${border}" stroke-width="1.6" />
      <text x="${p.x + 10}" y="${p.y + 18}" font-family="monospace" font-size="11" font-weight="700" fill="#1d2d3e">${esc(n.id.slice(0, 26))}</text>
      <text x="${p.x + 10}" y="${p.y + 34}" font-family="sans-serif" font-size="10" fill="#556b82">${esc(n.kind)} · ${esc(n.folder)}</text>
    </g>`;
    })
    .join("");

  return `<div class="stack">
    <div class="sap-panel sap-panel-pad row-between">
      <div><strong>CALLGRAPH — Interactive ABAP Call &amp; Dependency Diagram</strong>
        <div class="muted">${nodes.length} object(s) · ${edges.length} dependency edge(s). Click any node to open in SE24.</div></div>
      <div class="row muted" style="font-size:11px">
        <span style="color:#0070f2">&#9644; implements</span>
        <span style="color:#e9730c">&#9644; inherits</span>
        <span>&#9644; calls/uses</span>
      </div>
    </div>
    <div class="sap-panel sap-panel-pad" style="overflow:auto">
      <svg width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" style="max-width:100%;height:auto">
        <defs><marker id="cg-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#666" /></marker></defs>
        ${edgeSvg}${nodeSvg}
      </svg>
    </div>
  </div>`;
}

export async function fetchGitHubBranchDiff({
  owner,
  repo,
  base,
  head,
  token = "",
}) {
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok)
    throw new Error(
      `GitHub compare ${base}...${head} failed (HTTP ${res.status}).`,
    );
  const data = await res.json();
  return {
    status: data.status,
    aheadBy: data.ahead_by,
    behindBy: data.behind_by,
    files: (data.files || []).map((f) => ({
      filename: f.filename,
      status: f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch: f.patch || "",
    })),
  };
}

export function renderDiffView({ repoMeta, diffState }) {
  const d = diffState.result;
  return `<div class="stack">
    <div class="sap-panel sap-panel-pad stack">
      <div class="row-between">
        <strong>DIFF — Branch / PR Comparison (${esc(repoMeta.owner)}/${esc(repoMeta.repo)})</strong>
        <span class="muted">Also launchable via <code>?repo=owner/repo&amp;base=main&amp;head=feat/...</code></span>
      </div>
      <form id="diff-compare-form" class="row">
        <input id="diff-base" type="text" class="sap-input mono" value="${esc(diffState.base || repoMeta.branch || "main")}" placeholder="base branch" />
        <span>&#8594;</span>
        <input id="diff-head" type="text" class="sap-input mono" value="${esc(diffState.head || "")}" placeholder="head branch / commit" />
        <button type="submit" class="sap-btn-primary">Compare Branches</button>
      </form>
    </div>
    ${diffState.error ? `<div class="sap-panel sap-panel-pad status-error">${esc(diffState.error)}</div>` : ""}
    ${
      d
        ? `<div class="stack">
      <div class="muted">${d.files.length} changed file(s) · ahead by ${d.aheadBy}, behind by ${d.behindBy} (${esc(d.status)})</div>
      ${d.files
        .map(
          (f) => `<details class="sap-panel sap-panel-pad" open>
        <summary class="mono" style="cursor:pointer"><strong>${esc(f.filename)}</strong> <span class="badge">${esc(f.status)}</span> <span style="color:var(--success)">+${f.additions}</span> <span style="color:var(--error)">-${f.deletions}</span></summary>
        <pre class="diff-view mono" style="margin-top:6px;overflow:auto">${esc(f.patch || "(binary or empty diff)")}</pre>
      </details>`,
        )
        .join("")}
    </div>`
        : ""
    }
  </div>`;
}

export function validateHanaSeed(seed) {
  const errors = [];
  if (!seed || typeof seed !== "object")
    return { valid: false, errors: ["Seed must be a JSON object."] };
  if (seed.tables && typeof seed.tables !== "object")
    errors.push(
      "`tables` must be an object mapping table names to { keys, rows }.",
    );
  if (seed.tables && typeof seed.tables === "object") {
    for (const [tname, tdef] of Object.entries(seed.tables)) {
      if (!tdef || !Array.isArray(tdef.rows))
        errors.push(`Table ${tname} must have a \`rows\` array.`);
    }
  }
  if (seed.scenarios && !Array.isArray(seed.scenarios))
    errors.push("`scenarios` must be an array.");
  if (seed.mockFunctionModules && typeof seed.mockFunctionModules !== "object")
    errors.push("`mockFunctionModules` must be an object.");
  return { valid: errors.length === 0, errors };
}
