/**
 * Phase 8 — ADT-Grade ABAP Editor Intelligence:
 *  - Context-aware Code Completion (Ctrl+Space, ->, =>, -, FROM, TYPE)
 *  - Live Inline Diagnostics & Quick-Fixes (Ctrl+1)
 *  - Element Info Popup (F2)
 */
import { checkAbapSyntax } from "./workbench-tx.js";
import { analyzeMethodDeclarations } from "./abap-parser.js";

const CORE_ABAP_KW = [
  "DATA",
  "FINAL",
  "CONSTANTS",
  "TYPES",
  "FIELD-SYMBOLS",
  "SELECT",
  "SELECT SINGLE",
  "FROM",
  "WHERE",
  "INTO TABLE @DATA()",
  "INTO @DATA()",
  "LOOP AT",
  "ENDLOOP",
  "IF",
  "ELSEIF",
  "ELSE",
  "ENDIF",
  "CASE",
  "WHEN",
  "OTHERS",
  "ENDCASE",
  "TRY",
  "CATCH",
  "ENDTRY",
  "RAISE EXCEPTION NEW",
  "CALL FUNCTION",
  "METHOD",
  "ENDMETHOD",
  "APPEND",
  "INSERT",
  "MODIFY",
  "DELETE",
  "SORT",
  "CLEAR",
  "READ TABLE",
  "RETURN",
  "WRITE:",
  "MESSAGE",
  "VALUE #(",
  "CONV #(",
  "CORRESPONDING #(",
  "NEW ",
  "COND #(",
  "REDUCE #(",
];

function resolveVarType(
  varName,
  { code, model, currentObjectName, currentMethodName },
) {
  const up = String(varName || "").toUpperCase();
  const obj = model?.oo?.[currentObjectName];
  if (up === "ME")
    return { type: currentObjectName, refClass: currentObjectName };
  if (up === "SUPER" && obj?.superclass)
    return { type: obj.superclass, refClass: obj.superclass };

  const meth = obj?.methods?.find((m) => m.name === currentMethodName);
  const decls = {
    ...(meth?.localDecls || {}),
    ...analyzeMethodDeclarations(code || ""),
  };
  if (decls[up]) return decls[up];
  const param = meth?.parameters?.find((p) => p.name === up);
  if (param)
    return {
      type: param.type,
      refClass: param.typing?.includes("REF TO") ? param.type : "",
    };
  const attr = obj?.attributes?.find((a) => a.name === up);
  if (attr)
    return {
      type: attr.type,
      refClass: attr.typing?.includes("REF TO") ? attr.type : "",
    };
  return null;
}

/**
 * Computes context-aware ABAP code completion items at `cursorOffset`.
 */
export function getCompletionItems({
  code,
  cursorOffset,
  model,
  db,
  currentObjectName = "",
  currentMethodName = "",
}) {
  const before = String(code || "").slice(0, cursorOffset);
  const lineBefore = before.split(/\r?\n/).pop() || "";
  const items = [];
  const seen = new Set();
  const add = (label, insertText, kind, detail = "") => {
    const k = `${kind}:${label}`;
    if (seen.has(k)) return;
    seen.add(k);
    items.push({ label, insertText: insertText ?? label, kind, detail });
  };

  // 1. Static member access: `ZCL_FOO=>prefix`
  const mStatic = lineBefore.match(
    /([a-zA-Z_\/][a-zA-Z0-9_\/]*)=>([a-zA-Z0-9_~]*)$/,
  );
  if (mStatic) {
    const clsName = mStatic[1].toUpperCase();
    const pref = mStatic[2].toUpperCase();
    const cls = model?.oo?.[clsName];
    if (cls) {
      for (const m of cls.methods || []) {
        if (m.level === "Static Method" && m.name.startsWith(pref)) {
          add(
            m.name,
            `${m.name.toLowerCase()}( )`,
            "Method",
            `${m.visibility} static`,
          );
        }
      }
      for (const a of cls.attributes || []) {
        if (
          (a.level === "Constant" || a.level === "Static Attribute") &&
          a.name.startsWith(pref)
        ) {
          add(
            a.name,
            a.name.toLowerCase(),
            a.level === "Constant" ? "Const" : "Attr",
            a.type,
          );
        }
      }
    }
    return { replaceLen: mStatic[2].length, items: items.slice(0, 30) };
  }

  // 2. Instance member access: `me->prefix` or `lo_obj->prefix`
  const mInst = lineBefore.match(/([a-zA-Z_][a-zA-Z0-9_]*)->([a-zA-Z0-9_~]*)$/);
  if (mInst) {
    const varName = mInst[1].toUpperCase();
    const pref = mInst[2].toUpperCase();
    const vt = resolveVarType(varName, {
      code,
      model,
      currentObjectName,
      currentMethodName,
    });
    const cls = model?.oo?.[vt?.refClass || vt?.type];
    if (cls) {
      for (const m of cls.methods || []) {
        if (m.name.startsWith(pref)) {
          add(
            m.name,
            `${m.name.toLowerCase()}( )`,
            "Method",
            `${m.visibility} ${m.parameters?.length || 0}p`,
          );
        }
      }
      for (const a of cls.attributes || []) {
        if (a.name.startsWith(pref)) {
          add(a.name, a.name.toLowerCase(), "Attr", a.type);
        }
      }
    }
    return { replaceLen: mInst[2].length, items: items.slice(0, 30) };
  }

  // 3. Structure component access: `ls_row-prefix`
  const mStruct = lineBefore.match(/([a-zA-Z_][a-zA-Z0-9_]*)-([a-zA-Z0-9_]*)$/);
  if (mStruct) {
    const varName = mStruct[1].toUpperCase();
    const pref = mStruct[2].toUpperCase();
    if (varName === "SY") {
      for (const f of [
        "SUBRC",
        "DBCNT",
        "TABIX",
        "INDEX",
        "UNAME",
        "SYSID",
        "MANDT",
        "DATUM",
        "UZEIT",
        "LANGU",
      ]) {
        if (f.startsWith(pref)) add(f, f.toLowerCase(), "SY", "System field");
      }
      return { replaceLen: mStruct[2].length, items };
    }
    const vt = resolveVarType(varName, {
      code,
      model,
      currentObjectName,
      currentMethodName,
    });
    const ddic = model?.ddic?.[vt?.type];
    if (ddic?.fields?.length) {
      for (const f of ddic.fields) {
        if (f.name.startsWith(pref))
          add(
            f.name,
            f.name.toLowerCase(),
            "Field",
            f.rollname || f.datatype || "",
          );
      }
    }
    return { replaceLen: mStruct[2].length, items: items.slice(0, 30) };
  }

  // 4. Table name completion after FROM / UPDATE / DELETE FROM / INSERT
  const mFrom = lineBefore.match(
    /\b(?:FROM|UPDATE|MODIFY)\s+([a-zA-Z0-9_]*)$/i,
  );
  if (mFrom) {
    const pref = mFrom[1].toUpperCase();
    for (const t of db?.listTables?.() || []) {
      if (t.name.startsWith(pref))
        add(
          t.name,
          t.name.toLowerCase(),
          "HANA Table",
          `${t.rows.length} rows`,
        );
    }
    for (const d of Object.values(model?.ddic || {})) {
      if ((d.kind === "TABL" || d.kind === "DDLS") && d.name.startsWith(pref)) {
        add(d.name, d.name.toLowerCase(), d.kind, d.description || "");
      }
    }
    return { replaceLen: mFrom[1].length, items: items.slice(0, 30) };
  }

  // 5. Type completion after TYPE [REF TO]
  const mType = lineBefore.match(
    /\bTYPE(?:\s+REF\s+TO|\s+(?:STANDARD|SORTED|HASHED)\s+TABLE\s+OF)?\s+([a-zA-Z0-9_\/]*)$/i,
  );
  if (mType) {
    const pref = mType[1].toUpperCase();
    const wantRef = /\bREF\s+TO\s+/i.test(mType[0]);
    for (const o of Object.values(model?.oo || {})) {
      if (o.name.startsWith(pref))
        add(o.name, o.name.toLowerCase(), o.kind, o.description || "");
    }
    if (!wantRef) {
      for (const d of Object.values(model?.ddic || {})) {
        if (d.name.startsWith(pref))
          add(d.name, d.name.toLowerCase(), d.kind, d.description || "");
      }
      for (const bt of [
        "STRING",
        "I",
        "INT4",
        "ABAP_BOOL",
        "CHAR1",
        "DATS",
        "TIMS",
        "XSTRING",
      ]) {
        if (bt.startsWith(pref))
          add(bt, bt.toLowerCase(), "Built-in", "ABAP elementary type");
      }
    }
    return { replaceLen: mType[1].length, items: items.slice(0, 30) };
  }

  // 6. General identifier / keyword completion
  const mWord = lineBefore.match(/([a-zA-Z_\/][a-zA-Z0-9_\/]*)$/);
  const pref = mWord ? mWord[1].toUpperCase() : "";
  const decls = analyzeMethodDeclarations(code || "");
  for (const d of Object.values(decls)) {
    if (!pref || d.name.startsWith(pref))
      add(d.name, d.name.toLowerCase(), "Local", d.type || d.kind);
  }
  const obj = model?.oo?.[currentObjectName];
  const meth = obj?.methods?.find((m) => m.name === currentMethodName);
  for (const p of meth?.parameters || []) {
    if (!pref || p.name.startsWith(pref))
      add(p.name, p.name.toLowerCase(), "Param", `${p.kind} ${p.type}`);
  }
  for (const a of obj?.attributes || []) {
    if (!pref || a.name.startsWith(pref))
      add(a.name, a.name.toLowerCase(), "Attr", a.type);
  }
  for (const o of Object.values(model?.oo || {})) {
    if (pref && o.name.startsWith(pref))
      add(o.name, o.name.toLowerCase(), o.kind, o.description || "");
  }
  for (const kw of CORE_ABAP_KW) {
    if (!pref || kw.startsWith(pref)) add(kw, kw, "Keyword", "ABAP 7.40+");
  }
  return { replaceLen: pref.length, items: items.slice(0, 30) };
}

/**
 * Live diagnostics + Quick-Fixes (Ctrl+1) for the active ABAP code.
 */
export function getLiveDiagnostics(code, objectName = "ABAP") {
  const diags = checkAbapSyntax(code, objectName).map((i) => ({
    line: i.line,
    severity: "error",
    message: i.snippet,
    quickFix: null,
  }));

  const lines = String(code || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("*") || trimmed.startsWith('"'))
      continue;
    const mMove = trimmed.match(/^MOVE\s+(.+?)\s+TO\s+([^\s.]+)\s*\.$/i);
    if (mMove) {
      const idx = i;
      const indent = raw.match(/^\s*/)[0];
      diags.push({
        line: i + 1,
        severity: "warning",
        message: `Obsolete MOVE statement — modernize to "${mMove[2]} = ${mMove[1]}."`,
        quickFix: {
          label: `Replace with ${mMove[2]} = ${mMove[1]}.`,
          apply: (src) => {
            const arr = src.split(/\r?\n/);
            arr[idx] = `${indent}${mMove[2]} = ${mMove[1]}.`;
            return arr.join("\n");
          },
        },
      });
    }
  }
  return diags;
}

/**
 * ADT Element Info (F2) for any symbol under cursor or selected in Display Mode.
 */
export function getElementInfo({
  symbol,
  code = "",
  model,
  currentObjectName = "",
  currentMethodName = "",
}) {
  const up = String(symbol || "")
    .trim()
    .toUpperCase();
  if (!up) return null;

  const obj = model?.oo?.[currentObjectName];
  const meth = obj?.methods?.find((m) => m.name === currentMethodName);

  // 1. Method parameter
  const param = meth?.parameters?.find((p) => p.name === up);
  if (param) {
    return {
      title: param.name,
      kind: `Parameter (${param.kind})`,
      description: `${param.passBy} ${param.typing} ${param.type}${param.optional ? " OPTIONAL" : ""}`,
      details: [`Defined in ${currentObjectName}=>${currentMethodName}`],
    };
  }

  // 2. Local variable
  const decls = {
    ...(meth?.localDecls || {}),
    ...analyzeMethodDeclarations(code),
  };
  if (decls[up]) {
    const d = decls[up];
    return {
      title: up,
      kind: `Local Variable (${d.kind})`,
      description: d.type || "Inferred type",
      details: [`Declared at line ${d.line}`],
    };
  }

  // 3. Class method or attribute
  const ownM = obj?.methods?.find(
    (m) => m.name === up || m.name.endsWith("~" + up),
  );
  if (ownM) {
    return {
      title: `${obj.name}=>${ownM.name}`,
      kind: `${ownM.visibility} ${ownM.level}`,
      description: ownM.description || "Class method",
      details: ownM.parameters.map(
        (p) => `${p.kind} ${p.name} ${p.typing} ${p.type}`,
      ),
    };
  }
  const ownA = obj?.attributes?.find((a) => a.name === up);
  if (ownA) {
    return {
      title: `${obj.name}=>${ownA.name}`,
      kind: `${ownA.visibility} ${ownA.level}`,
      description: `${ownA.typing} ${ownA.type}${ownA.initialValue ? ` = ${ownA.initialValue}` : ""}`,
      details: ownA.description ? [ownA.description] : [],
    };
  }

  // 4. Global OO class / interface / program
  if (model?.oo?.[up]) {
    const o = model.oo[up];
    return {
      title: o.name,
      kind: `${o.kind} (${o.classType})`,
      description: o.description || "Repository OO object",
      details: [
        o.superclass ? `Inherits from: ${o.superclass}` : "",
        `Methods: ${o.methods.length} · Attributes: ${o.attributes.length}`,
        `Package: src/${o.folder}/`,
      ].filter(Boolean),
    };
  }

  // 5. Global DDIC object
  if (model?.ddic?.[up]) {
    const d = model.ddic[up];
    const details = [];
    if (d.fields?.length)
      details.push(
        `Fields (${d.fields.length}): ${d.fields
          .slice(0, 8)
          .map((f) => f.name)
          .join(", ")}`,
      );
    if (d.fixedValues?.length)
      details.push(
        `Fixed values: ${d.fixedValues.map((v) => `${v.value}=${v.description}`).join(" | ")}`,
      );
    if (d.domain) details.push(`Domain: ${d.domain}`);
    if (d.rowType) details.push(`Row Type: ${d.rowType} (${d.accessMode})`);
    return {
      title: d.name,
      kind: `SE11 ${d.kind}`,
      description: d.description || "ABAP Dictionary object",
      details,
    };
  }

  return null;
}
