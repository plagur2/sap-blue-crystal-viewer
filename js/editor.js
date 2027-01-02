/**
 * SAP Blue Crystal ABAP Editor Engine (Display Mode):
 *  - ABAP syntax highlighting (classic SAP Blue Crystal colors)
 *  - Code Folding (- / + gutter buttons on METHOD/IF/CASE/LOOP/WHILE/DO/TRY/CLASS)
 *  - Single-click Occurrence Highlighting + Symbol Info in Status Bar
 *  - Double-click Usage -> Go to Definition / Double-click Definition -> Where-Used
 *  - In-Editor Find (Ctrl+F) with Next/Prev & Match Counter
 *  - Go to Line (Ctrl+G), Word Wrap toggle, Copy ABAP
 */

const ABAP_KEYWORDS = new Set([
  "CLASS",
  "ENDCLASS",
  "INTERFACE",
  "ENDINTERFACE",
  "DEFINITION",
  "IMPLEMENTATION",
  "PUBLIC",
  "PROTECTED",
  "PRIVATE",
  "SECTION",
  "FINAL",
  "CREATE",
  "INHERITING",
  "FROM",
  "INTERFACES",
  "METHODS",
  "CLASS-METHODS",
  "METHOD",
  "ENDMETHOD",
  "DATA",
  "CLASS-DATA",
  "CONSTANTS",
  "IMPORTING",
  "EXPORTING",
  "CHANGING",
  "RETURNING",
  "RAISING",
  "VALUE",
  "REFERENCE",
  "TYPE",
  "REF",
  "TO",
  "LIKE",
  "OPTIONAL",
  "DEFAULT",
  "READ-ONLY",
  "REDEFINITION",
  "FOR",
  "TESTING",
  "DURATION",
  "SHORT",
  "RISK",
  "LEVEL",
  "HARMLESS",
  "IF",
  "ELSEIF",
  "ELSE",
  "ENDIF",
  "CASE",
  "WHEN",
  "OTHERS",
  "ENDCASE",
  "LOOP",
  "AT",
  "INTO",
  "ENDLOOP",
  "WHILE",
  "ENDWHILE",
  "DO",
  "TIMES",
  "ENDDO",
  "TRY",
  "CATCH",
  "CLEANUP",
  "ENDTRY",
  "RAISE",
  "EXCEPTION",
  "NEW",
  "RETURN",
  "CONTINUE",
  "EXIT",
  "CLEAR",
  "APPEND",
  "INSERT",
  "TABLE",
  "MODIFY",
  "SELECT",
  "SINGLE",
  "WHERE",
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "INITIAL",
  "BOUND",
  "SUPPLIED",
  "ORDER",
  "BY",
  "DESCENDING",
  "ASCENDING",
  "APPENDING",
  "ALL",
  "ENTRIES",
  "CALL",
  "FUNCTION",
  "BADI",
  "GET",
  "TIME",
  "STAMP",
  "FIELD",
  "MESSAGE",
  "AUTHORITY-CHECK",
  "OBJECT",
  "ID",
  "DUMMY",
  "SPLIT",
  "READ",
  "REPORT",
  "SORT",
  "COND",
  "SWITCH",
  "CONV",
  "CORRESPONDING",
  "REDUCE",
  "INIT",
  "NEXT",
  "BASE",
  "LINES",
  "OF",
  "WITH",
  "EMPTY",
  "KEY",
  "HASHED",
  "SORTED",
  "STANDARD",
  "UNIQUE",
  "RANGE",
  "SUPER",
  "ME",
  "SY-SUBRC",
  "SY-UNAME",
  "SY-SYSID",
  "SY-DATUM",
  "SY-UZEIT",
  "SY-LANGU",
  "ABAP_TRUE",
  "ABAP_FALSE",
  "XSDBOOL",
  "LINE_EXISTS",
  "NMAX",
  "NMIN",
  "STRLEN",
  "TO_LOWER",
  "TO_UPPER",
  "CONDENSE",
  "SUBSTRING",
  "REPLACE",
  "CONCAT_LINES_OF",
  "EXCEPTIONS",
  "TABLES",
  "MAX",
  "DEFINE",
]);

const FOLD_PAIRS = {
  METHOD: "ENDMETHOD",
  IF: "ENDIF",
  CASE: "ENDCASE",
  LOOP: "ENDLOOP",
  WHILE: "ENDWHILE",
  DO: "ENDDO",
  TRY: "ENDTRY",
  CLASS: "ENDCLASS",
  INTERFACE: "ENDINTERFACE",
};
const FOLD_CLOSERS = new Set(Object.values(FOLD_PAIRS));

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function computeFoldRanges(lines) {
  const stack = [];
  const ranges = {}; // startLine(1-based) -> endLine(1-based)

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("*") || trimmed.startsWith('"'))
      continue;
    const first = trimmed.split(/[\s.(]+/)[0].toUpperCase();
    if (FOLD_PAIRS[first]) {
      // Ignore one-line statements like `CLASS x DEFINITION DEFERRED.` or `ENDCLASS.` on same line
      const closer = FOLD_PAIRS[first];
      if (!new RegExp(`\\b${closer}\\b`, "i").test(trimmed)) {
        stack.push({ opener: first, closer, line: i + 1 });
      }
    } else if (FOLD_CLOSERS.has(first)) {
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].closer === first) {
          const start = stack[s].line;
          const end = i + 1;
          if (end - start >= 2) ranges[start] = end;
          stack.splice(s, 1);
          break;
        }
      }
    }
  }
  return ranges;
}

/**
 * Tokenizes & syntax-highlights a single ABAP line, preserving exact character offsets
 * so double-clicking any identifier knows its exact column and preceding context.
 */
export function highlightAbapLine(
  line,
  { model, selectedToken = "", findQuery = "", lineNo = 1 },
) {
  const trimmed = line.trimStart();
  if (trimmed.startsWith("*") || trimmed.startsWith('"')) {
    return `<span class="abap-cmt">${applyFindHighlight(esc(line), findQuery)}</span>`;
  }

  let codePart = line,
    cmtPart = "";
  let inSq = false,
    inPipe = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "'" && !inPipe) inSq = !inSq;
    else if (ch === "|" && !inSq && (i === 0 || line[i - 1] !== "\\"))
      inPipe = !inPipe;
    else if (ch === '"' && !inSq && !inPipe) {
      codePart = line.slice(0, i);
      cmtPart = line.slice(i);
      break;
    }
  }

  const selUp = (selectedToken || "").toUpperCase();
  const tokenRx =
    /('(?:''|[^'])*'|\|(?:\\.|[^|])*\||[A-Za-z_\/][A-Za-z0-9_\/~]*|\b\d+\b)/g;

  let out = "";
  let lastIdx = 0;
  let m;
  while ((m = tokenRx.exec(codePart)) !== null) {
    if (m.index > lastIdx) {
      out += applyFindHighlight(
        esc(codePart.slice(lastIdx, m.index)),
        findQuery,
      );
    }
    const tok = m[0];
    const col = m.index;
    lastIdx = col + tok.length;

    if (tok.startsWith("'") || tok.startsWith("|")) {
      out += `<span class="abap-str">${applyFindHighlight(esc(tok), findQuery)}</span>`;
      continue;
    }
    if (/^\d+$/.test(tok)) {
      out += `<span class="abap-num">${esc(tok)}</span>`;
      continue;
    }

    const up = tok.toUpperCase();
    const isKnownGlobal = Boolean(model?.oo?.[up] || model?.ddic?.[up]);
    const isKw = ABAP_KEYWORDS.has(up) && !isKnownGlobal;
    const isOcc = selUp && up === selUp;

    if (isKw) {
      out += `<span class="abap-kw">${applyFindHighlight(esc(tok), findQuery)}</span>`;
    } else {
      const cls = [
        isKnownGlobal ? "abap-sym" : "abap-id",
        isOcc ? "abap-occ" : "",
      ]
        .filter(Boolean)
        .join(" ");
      out += `<span class="${cls}" data-tok="${esc(up)}" data-line="${lineNo}" data-col="${col}" title="Click to highlight occurrences · Double-click: Go to Definition / Where-Used">${applyFindHighlight(esc(tok), findQuery)}</span>`;
    }
  }

  if (lastIdx < codePart.length) {
    out += applyFindHighlight(esc(codePart.slice(lastIdx)), findQuery);
  }
  if (cmtPart) {
    out += `<span class="abap-cmt">${applyFindHighlight(esc(cmtPart), findQuery)}</span>`;
  }
  return out;
}

function applyFindHighlight(escapedText, findQuery) {
  if (!findQuery) return escapedText;
  const rx = new RegExp(findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return escapedText.replace(rx, (m) => `<mark class="find-hit">${m}</mark>`);
}

export function highlightAbapCodeBlock(code, model) {
  const lines = String(code || "").split(/\r?\n/);
  const html = lines
    .map((ln, i) => highlightAbapLine(ln, { model, lineNo: i + 1 }))
    .join("\n");
  return String(code || "").endsWith("\n") ? html + "\n " : html;
}

export function renderAbapEditor({
  code,
  model,
  title = "ABAP Editor (Display)",
  selectedToken = "",
  jumpLine = 0,
  foldedStarts = new Set(),
  wordWrap = false,
  findOpen = false,
  findQuery = "",
  findCount = 0,
  breakpoints = null,
  debugLine = 0,
}) {
  const lines = (code || "").split(/\r?\n/);
  const foldRanges = computeFoldRanges(lines);

  // Determine hidden lines from active folds
  const hiddenLines = new Set();
  for (const start of foldedStarts) {
    const end = foldRanges[start];
    if (end) {
      for (let ln = start + 1; ln <= end; ln++) hiddenLines.add(ln);
    }
  }

  const bodyHtml = lines
    .map((ln, idx) => {
      const lineNo = idx + 1;
      const isHidden = hiddenLines.has(lineNo);
      const hasFold = Boolean(foldRanges[lineNo]);
      const isFolded = hasFold && foldedStarts.has(lineNo);
      const foldBtn = hasFold
        ? `<button class="fold-btn" data-fold-line="${lineNo}" title="${isFolded ? "Expand block" : "Fold block"}">${isFolded ? "+" : "−"}</button>`
        : `<span style="width:13px;display:inline-block"></span>`;
      const foldBadge = isFolded
        ? `<span class="fold-badge" data-fold-line="${lineNo}">… ${foldRanges[lineNo] - lineNo} lines hidden</span>`
        : "";
      const hasBp = breakpoints && breakpoints.has(lineNo);
      const isDebugCur = debugLine === lineNo;
      const bpDot = `<button class="bp-dot ${hasBp ? "bp-active" : ""}" data-bp-line="${lineNo}" title="${hasBp ? "Remove Breakpoint" : "Set Breakpoint"}">${isDebugCur ? "&#9654;" : hasBp ? "&#9679;" : ""}</button>`;
      const lineCls = [
        "code-line",
        jumpLine === lineNo ? "line-jump" : "",
        isDebugCur ? "line-debug-cur" : "",
        isHidden ? "line-folded-hidden" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `<div class="${lineCls}" data-code-line="${lineNo}">
      <span class="code-gutter">${bpDot}${foldBtn}<span>${lineNo}</span></span>
      <span class="code-text">${highlightAbapLine(ln, { model, selectedToken, findQuery, lineNo })}${foldBadge}</span>
    </div>`;
    })
    .join("");

  const findBar = findOpen
    ? `
    <div class="editor-bar" style="background:var(--sidebar)">
      <div class="row">
        <span class="muted">Find:</span>
        <input id="inp-editor-find" type="text" class="sap-input mono" style="width:200px" value="${esc(findQuery)}" placeholder="Search in code (Ctrl+F)..." />
        <span class="muted mono">${findQuery ? `${findCount} match(es)` : ""}</span>
      </div>
      <div class="row">
        <button id="btn-find-next" class="sap-btn">Next &#8595;</button>
        <button id="btn-find-close" class="sap-btn">&times;</button>
      </div>
    </div>`
    : "";

  return `<div class="editor-shell">
    <div class="editor-bar">
      <div class="row">
        <strong>${esc(title)}</strong>
        <span class="muted mono">${lines.length} lines</span>
        <span id="ed-selected-badge" class="badge mono ${selectedToken ? "" : "hidden"}">Selected: <strong>${esc(selectedToken)}</strong></span>
      </div>
      <div class="row">
        <button id="btn-ed-find" class="sap-btn" title="Find in Code (Ctrl+F)">Find (Ctrl+F)</button>
        <button id="btn-ed-goto" class="sap-btn" title="Go to Line (Ctrl+G)">Go to Line</button>
        <button id="btn-ed-fold-all" class="sap-btn" title="Fold / Unfold All Blocks">Fold/Expand</button>
        <button id="btn-ed-wrap" class="sap-btn">${wordWrap ? "No Wrap" : "Wrap"}</button>
        <button id="btn-ed-copy" class="sap-btn">Copy ABAP</button>
      </div>
    </div>
    ${findBar}
    <div id="abap-editor-body" class="editor-body ${wordWrap ? "wrap" : ""}">${bodyHtml}</div>
  </div>`;
}
