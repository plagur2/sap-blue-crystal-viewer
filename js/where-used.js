/**
 * SAP Where-Used List, Smart Double-Click Go-to-Definition / Definition->Where-Used,
 * Type Hierarchy, and Repository Code Scanner.
 */
import { stripInlineComment } from "./abap-parser.js";

function escapeRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function makeWordRx(sym) {
  // Match whole ABAP identifier (allowing /namespace/ and ~)
  return new RegExp(`(?<![A-Za-z0-9_/])${escapeRx(sym)}(?![A-Za-z0-9_])`, "i");
}

/**
 * Finds all occurrences of a local variable or method parameter within a single method.
 */
export function findLocalWhereUsed(obj, method, symbolName) {
  const sym = symbolName.toUpperCase();
  const rx = makeWordRx(sym);
  const hits = [];

  // Check signature parameters first
  const param = (method.parameters || []).find((p) => p.name === sym);
  if (param) {
    hits.push({
      targetKind: "PARAM",
      objectName: obj.name,
      methodName: method.name,
      subObject: `Signature (${param.kind})`,
      line: 0,
      usage: "Definition",
      snippet: `${param.kind} ${param.passBy}(${param.name}) ${param.typing} ${param.type}`,
    });
  }

  const decl = method.localDecls?.[sym];
  const lines = (method.code || "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const clean = stripInlineComment(lines[i]);
    if (!rx.test(clean)) continue;
    const lineNo = i + 1;
    const isDef = Boolean(decl && decl.line === lineNo);
    hits.push({
      targetKind: "METHOD_LINE",
      objectName: obj.name,
      methodName: method.name,
      subObject: `${obj.name}=>${method.name}`,
      line: lineNo,
      usage: isDef ? "Definition" : "Usage",
      snippet: lines[i].trim(),
    });
  }
  return hits;
}

/**
 * Repository-wide Where-Used list for any global object (CLAS, INTF, PROG,
 * SE11 DDIC: TABL/STRU/TTYP/DTEL/DOMA), method, attribute, or constant.
 */
export function findGlobalWhereUsed(model, symbolName, ownerHint = "") {
  const sym = symbolName.toUpperCase();
  const shortSym = sym.includes("~") ? sym.split("~")[1] : sym;
  const rx = makeWordRx(sym);
  const rxShort = shortSym !== sym ? makeWordRx(shortSym) : null;
  const hits = [];

  // 1. Scan all OO objects (interfaces, superclass, attributes, method signatures, method bodies, locals)
  for (const obj of Object.values(model.oo)) {
    if (obj.superclass === sym) {
      hits.push({
        targetKind: "OO_PROP",
        objectName: obj.name,
        subObject: "Properties (Superclass)",
        line: 1,
        usage: "Inheritance",
        snippet: `CLASS ${obj.name} INHERITING FROM ${sym}`,
      });
    }

    for (const inf of obj.interfaces || []) {
      if (inf.name === sym) {
        hits.push({
          targetKind: "OO_INTF",
          objectName: obj.name,
          subObject: "Interfaces Tab",
          line: inf.line || 1,
          usage: "Implements",
          snippet: `INTERFACES ${inf.name}.`,
        });
      }
    }

    for (const attr of obj.attributes || []) {
      if (attr.name === sym && (!ownerHint || ownerHint === obj.name)) {
        hits.push({
          targetKind: "OO_ATTR",
          objectName: obj.name,
          attrName: attr.name,
          subObject: `Attributes (${attr.visibility})`,
          line: attr.line || 1,
          usage: "Definition",
          snippet: `${attr.level}: ${attr.name} ${attr.typing} ${attr.type}`,
        });
      } else if (attr.type === sym) {
        hits.push({
          targetKind: "OO_ATTR",
          objectName: obj.name,
          attrName: attr.name,
          subObject: `Attribute ${attr.name}`,
          line: attr.line || 1,
          usage: "Type Ref",
          snippet: `${attr.name} ${attr.typing} ${attr.type}`,
        });
      }
    }

    for (const m of obj.methods || []) {
      // Method definition itself
      if (
        (m.name === sym || (rxShort && m.name.endsWith("~" + shortSym))) &&
        (!ownerHint ||
          ownerHint === obj.name ||
          m.name.startsWith(ownerHint + "~"))
      ) {
        hits.push({
          targetKind: "METHOD_LINE",
          objectName: obj.name,
          methodName: m.name,
          subObject: `${obj.name}=>${m.name}`,
          line: 1,
          usage: "Definition",
          snippet: `METHOD ${m.name.toLowerCase()}.`,
        });
      }

      // Parameters & Exceptions
      for (const p of m.parameters || []) {
        if (p.type === sym || (p.default && rx.test(p.default))) {
          hits.push({
            targetKind: "PARAM",
            objectName: obj.name,
            methodName: m.name,
            subObject: `${m.name} (${p.kind} ${p.name})`,
            line: 0,
            usage: "Parameter",
            snippet: `${p.kind} ${p.name} ${p.typing} ${p.type}${p.default ? " DEFAULT " + p.default : ""}`,
          });
        }
      }
      for (const ex of m.exceptions || []) {
        if (ex === sym) {
          hits.push({
            targetKind: "PARAM",
            objectName: obj.name,
            methodName: m.name,
            subObject: `${m.name} (RAISING)`,
            line: 0,
            usage: "Exception",
            snippet: `RAISING ${ex}`,
          });
        }
      }

      // Method implementation lines
      const lines = (m.code || "").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (i === 0 && /^\s*METHOD\s+/i.test(lines[i])) continue; // already logged as Definition
        const clean = stripInlineComment(lines[i]);
        if (rx.test(clean) || (rxShort && rxShort.test(clean))) {
          const isCall = new RegExp(
            `(?:->|=>|\\s|^)${escapeRx(shortSym)}\\s*\\(`,
            "i",
          ).test(clean);
          hits.push({
            targetKind: "METHOD_LINE",
            objectName: obj.name,
            methodName: m.name,
            subObject: `${obj.name}=>${m.name}`,
            line: i + 1,
            usage: isCall ? "Call" : "Usage",
            snippet: lines[i].trim(),
          });
        }
      }
    }

    // Local helper includes (CCDEF / CCIMP / CCAU)
    for (const [incKey, label] of [
      ["localsDef", "Local Defs (CCDEF)"],
      ["localsImp", "Local Imps (CCIMP)"],
      ["testClasses", "Test Classes"],
    ]) {
      const src = obj[incKey];
      if (!src) continue;
      const lines = src.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const clean = stripInlineComment(lines[i]);
        if (rx.test(clean) || (rxShort && rxShort.test(clean))) {
          hits.push({
            targetKind: "OO_INCLUDE",
            objectName: obj.name,
            includeKey: incKey,
            subObject: `${obj.name} (${label})`,
            line: i + 1,
            usage: "Local Include",
            snippet: lines[i].trim(),
          });
        }
      }
    }
  }

  // 2. Scan all SE11 DDIC objects (fields, domains, table type row types)
  for (const d of Object.values(model.ddic)) {
    if (d.kind === "DTEL" && d.domain === sym) {
      hits.push({
        targetKind: "DDIC",
        ddicName: d.name,
        objectName: d.name,
        subObject: "SE11 Data Element",
        line: 0,
        usage: "Domain Ref",
        snippet: `DTEL ${d.name} -> DOMAIN ${sym}`,
      });
    } else if (d.kind === "TTYP" && d.rowType === sym) {
      hits.push({
        targetKind: "DDIC",
        ddicName: d.name,
        objectName: d.name,
        subObject: "SE11 Table Type",
        line: 0,
        usage: "Line Type",
        snippet: `TTYP ${d.name} -> LINE TYPE ${sym}`,
      });
    } else if ((d.kind === "TABL" || d.kind === "STRU") && d.fields) {
      for (const f of d.fields) {
        if (f.rollname === sym) {
          hits.push({
            targetKind: "DDIC",
            ddicName: d.name,
            fieldName: f.name,
            objectName: d.name,
            subObject: `SE11 ${d.kind} (${f.name})`,
            line: 0,
            usage: "Component Type",
            snippet: `${d.name}-${f.name} : ${sym}`,
          });
        }
      }
    }
  }

  return hits;
}

/**
 * Finds a method implementation starting from `startCls` (walking superclasses,
 * and if `startCls` is an interface or abstract/empty body, resolving to concrete
 * implementing classes in `model.oo`).
 */
function resolveMethodTarget(model, startCls, methodSym) {
  const sym = methodSym.toUpperCase();
  const shortSym = sym.includes("~") ? sym.split("~")[1] : sym;

  // 1. Walk class & superclass chain
  let cursor = startCls;
  const visited = new Set();
  while (cursor && !visited.has(cursor.name)) {
    visited.add(cursor.name);
    const tm = (cursor.methods || []).find(
      (m) =>
        m.name === sym ||
        m.name.endsWith("~" + shortSym) ||
        (sym.includes("~") && m.name === shortSym),
    );
    if (tm) {
      if (tm.code && tm.code.trim()) {
        return {
          action: "goto",
          targetKind: "METHOD_LINE",
          objectName: cursor.name,
          methodName: tm.name,
          line: 1,
          info: `Opened method ${cursor.name}=>${tm.name}`,
        };
      }
      // Interface method or empty body: try finding a concrete implementing class in repo
      if (cursor.kind === "INTF") {
        const impl = findInterfaceMethodImpl(model, cursor.name, shortSym);
        if (impl) return impl;
      }
      return {
        action: "goto",
        targetKind: "METHOD_LINE",
        objectName: cursor.name,
        methodName: tm.name,
        line: 1,
        info: `Opened method declaration ${cursor.name}=>${tm.name}`,
      };
    }
    cursor = cursor.superclass ? model.oo[cursor.superclass] : null;
  }

  // 2. If startCls is an interface (even if method is inherited by interface), check implementers
  if (startCls?.kind === "INTF") {
    const impl = findInterfaceMethodImpl(model, startCls.name, shortSym);
    if (impl) return impl;
  }

  return null;
}

function findInterfaceMethodImpl(model, intfName, shortMethodName) {
  const fullName = `${intfName.toUpperCase()}~${shortMethodName.toUpperCase()}`;
  const candidates = [];
  for (const o of Object.values(model.oo)) {
    if (o.kind !== "CLAS") continue;
    const m = (o.methods || []).find(
      (x) =>
        (x.name === fullName ||
          (x.name === shortMethodName.toUpperCase() &&
            (o.interfaces || []).some(
              (i) => i.name === intfName.toUpperCase(),
            ))) &&
        x.code &&
        x.code.trim(),
    );
    if (m) candidates.push({ objectName: o.name, methodName: m.name });
  }
  if (candidates.length) {
    const first = candidates[0];
    return {
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: first.objectName,
      methodName: first.methodName,
      line: 1,
      info: `Opened implementation ${first.objectName}=>${first.methodName} (implements ${intfName}=>${shortMethodName})`,
    };
  }
  return null;
}

function findAnyRepoMethodWithCode(model, methodSym) {
  const sym = methodSym.toUpperCase();
  const shortSym = sym.includes("~") ? sym.split("~")[1] : sym;
  const withCode = [];
  for (const o of Object.values(model.oo)) {
    const m = (o.methods || []).find(
      (x) => x.name === sym || x.name.endsWith("~" + shortSym),
    );
    if (m && m.code && m.code.trim()) {
      withCode.push({ objectName: o.name, methodName: m.name });
    }
  }
  if (withCode.length) {
    const first = withCode[0];
    return {
      action: "goto",
      targetKind: "METHOD_LINE",
      objectName: first.objectName,
      methodName: first.methodName,
      line: 1,
      info: `Opened method ${first.objectName}=>${first.methodName}`,
    };
  }
  return null;
}

/**
 * Resolves the target action when the user DOUBLE-CLICKS an identifier in the ABAP Editor:
 *   - On a METHOD call or METHODS declaration -> jumps straight to its implementation code
 *   - On a local variable / param / attr / object USAGE -> jumps to its definition
 *   - On a local variable / class / DDIC / METHOD-header DEFINITION -> opens Where-Used
 */
export function resolveDoubleClick(
  model,
  ctx,
  token,
  lineNo,
  rawLine,
  tokenStartCol,
) {
  const sym = token.toUpperCase();
  const obj = ctx.objectName ? model.oo[ctx.objectName] : null;
  const method =
    obj && ctx.methodName
      ? obj.methods.find((m) => m.name === ctx.methodName)
      : null;
  const before = rawLine.slice(0, Math.max(0, tokenStartCol));
  const after = rawLine.slice(Math.max(0, tokenStartCol + token.length));

  // Check if preceded by receiver-> or CLASS=>
  const mStatic = before.match(/([A-Za-z_\/][A-Za-z0-9_\/]*)=>\s*$/);
  const mInst = before.match(/([A-Za-z_][A-Za-z0-9_]*)->\s*$/);

  // 1. Static member access: CLASS=>MEMBER (method or constant)
  if (mStatic) {
    const targetClsName = mStatic[1].toUpperCase();
    const targetCls = model.oo[targetClsName];
    if (targetCls) {
      const mRes = resolveMethodTarget(model, targetCls, sym);
      if (mRes) return mRes;
      const ta = targetCls.attributes.find(
        (a) => a.name === sym || a.name.startsWith(sym + "-"),
      );
      if (ta) {
        return {
          action: "goto",
          targetKind: "OO_ATTR",
          objectName: targetCls.name,
          attrName: ta.name,
        };
      }
    }
    const anyM = findAnyRepoMethodWithCode(model, sym);
    if (anyM) return anyM;
  }

  // 2. Instance member access: lo_obj->method_or_attr / me->method / super->method / chained()->method
  if (mInst || /->\s*$/.test(before)) {
    const recv = mInst ? mInst[1].toUpperCase() : "";
    let targetCls = null;
    if (obj && recv) {
      if (recv === "ME") {
        targetCls = obj;
      } else if (recv === "SUPER" && obj.superclass) {
        targetCls = model.oo[obj.superclass];
      } else {
        // Check method local declarations
        const loc = method?.localDecls?.[recv];
        if (loc?.refClass && model.oo[loc.refClass])
          targetCls = model.oo[loc.refClass];
        // Check method parameters
        if (!targetCls && method) {
          const prm = method.parameters.find((p) => p.name === recv);
          if (prm && model.oo[prm.type]) targetCls = model.oo[prm.type];
        }
        // Check class attributes (e.g. mo_diff_utils -> ZCL_ADO_CTS_DIFF_UTILS, mo_git_client -> ZIF_ADO_GIT_CLIENT)
        if (!targetCls) {
          const attr = obj.attributes.find((a) => a.name === recv);
          if (attr && model.oo[attr.type]) targetCls = model.oo[attr.type];
        }
      }
    }
    if (targetCls) {
      const mRes = resolveMethodTarget(model, targetCls, sym);
      if (mRes) return mRes;
      const ta = targetCls.attributes.find((a) => a.name === sym);
      if (ta) {
        return {
          action: "goto",
          targetKind: "OO_ATTR",
          objectName: targetCls.name,
          attrName: ta.name,
        };
      }
    }
    // Chained or inferred-type fallback: jump directly to matching method implementation in repo
    const anyM = findAnyRepoMethodWithCode(model, sym);
    if (anyM) return anyM;
  }

  // 3. Inside a Method Editor: check Method header, Local Variables, and Parameters
  if (obj && method) {
    // 3a. Clicking the method name on its own `METHOD foo.` header -> WHERE-USED!
    if (
      lineNo === 1 &&
      /^\s*METHOD\s+/i.test(rawLine) &&
      (sym === method.name || method.name.endsWith("~" + sym))
    ) {
      return {
        action: "where_used",
        symbol: method.name,
        scope: "Repository",
        hits: findGlobalWhereUsed(model, method.name, obj.name),
      };
    }

    // 3b. Local variable declared in this method
    const localDecl = method.localDecls?.[sym];
    if (localDecl) {
      if (localDecl.line === lineNo) {
        // Double-clicked on the DEFINITION -> show Where-Used!
        return {
          action: "where_used",
          symbol: sym,
          scope: `${obj.name}=>${method.name}`,
          hits: findLocalWhereUsed(obj, method, sym),
        };
      }
      // Double-clicked on a USAGE -> jump to its definition line!
      return {
        action: "goto",
        targetKind: "METHOD_LINE",
        objectName: obj.name,
        methodName: method.name,
        line: localDecl.line,
        info: `Jumped to definition of local variable ${sym} (line ${localDecl.line})`,
      };
    }

    // 3c. Method parameter usage -> jump to Signature panel & highlight parameter!
    const param = (method.parameters || []).find((p) => p.name === sym);
    if (param) {
      return {
        action: "goto",
        targetKind: "PARAM",
        objectName: obj.name,
        methodName: method.name,
        paramName: param.name,
        info: `Parameter ${param.name} (${param.kind} ${param.typing} ${param.type})`,
      };
    }
  }

  // 4. Class attribute / constant or method in current class (or superclass)
  if (obj) {
    const attr = obj.attributes.find((a) => a.name === sym);
    if (attr) {
      const isDefLine = /^\s*(?:DATA|CLASS-DATA|CONSTANTS)\b/i.test(rawLine);
      if (isDefLine && !method) {
        return {
          action: "where_used",
          symbol: attr.name,
          scope: "Repository",
          hits: findGlobalWhereUsed(model, attr.name, obj.name),
        };
      }
      return {
        action: "goto",
        targetKind: "OO_ATTR",
        objectName: obj.name,
        attrName: attr.name,
        info: `Attribute ${attr.name} (${attr.visibility} ${attr.level} ${attr.typing} ${attr.type})`,
      };
    }

    // Method of current class or superclass:
    // - Double-clicking a call `foo( ... )` OR `METHODS foo` / `CLASS-METHODS foo` in section/source -> move directly to its code!
    // - Double-clicking `METHOD foo.` inside full Source Code-Based view -> move directly to its code in the Method Editor!
    const ownRes = resolveMethodTarget(model, obj, sym);
    if (ownRes) return ownRes;
  }

  // 4b. Interface-qualified method name anywhere in code (e.g. `zif_ado_git_client~ensure_repository`)
  if (sym.includes("~")) {
    const [intfPart, methPart] = sym.split("~");
    const impl = findInterfaceMethodImpl(model, intfPart, methPart);
    if (impl) return impl;
    const anyM = findAnyRepoMethodWithCode(model, sym);
    if (anyM) return anyM;
  }

  // 5. Global OO Class / Interface
  if (model.oo[sym]) {
    const isDefLine =
      /^\s*(?:CLASS|INTERFACE)\s+/i.test(rawLine) && obj?.name === sym;
    if (isDefLine) {
      return {
        action: "where_used",
        symbol: sym,
        scope: "Repository",
        hits: findGlobalWhereUsed(model, sym),
      };
    }
    return { action: "goto", targetKind: "OO_OBJ", objectName: sym };
  }

  // 6. Global SE11 DDIC Object (TABL, STRU, TTYP, DTEL, DOMA, DDLS)
  if (model.ddic[sym]) {
    const isDefLine = /^\s*define\s+(?:table|structure|domain|type)\s+/i.test(
      rawLine,
    );
    if (isDefLine) {
      return {
        action: "where_used",
        symbol: sym,
        scope: "Repository",
        hits: findGlobalWhereUsed(model, sym),
      };
    }
    return { action: "goto", targetKind: "DDIC", ddicName: sym };
  }

  // 6b. Syntactic method call `foo(` anywhere -> jump to matching method code in repo
  if (/^\s*\(/.test(after)) {
    const anyM = findAnyRepoMethodWithCode(model, sym);
    if (anyM) return anyM;
  }

  // 7. Fallback: repo-wide where-used search if symbol appears anywhere
  const globalHits = findGlobalWhereUsed(model, sym);
  if (globalHits.length) {
    return {
      action: "where_used",
      symbol: sym,
      scope: "Repository",
      hits: globalHits,
    };
  }
  return null;
}

/**
 * Computes Class / Interface Type Hierarchy (Superclass, Interfaces, Subclasses, Implementers).
 */
export function buildTypeHierarchy(model, objName) {
  const u = objName.toUpperCase();
  const obj = model.oo[u];
  if (!obj) return null;

  const subclasses = Object.values(model.oo)
    .filter((o) => o.superclass === u)
    .map((o) => o.name);
  const implementers = Object.values(model.oo)
    .filter((o) => (o.interfaces || []).some((i) => i.name === u))
    .map((o) => o.name);

  return {
    name: obj.name,
    kind: obj.kind,
    superclass: obj.superclass,
    interfaces: (obj.interfaces || []).map((i) => i.name),
    subclasses,
    implementers,
  };
}

/**
 * Repository-wide Code Scanner (CODE_SCANNER / Ctrl+Shift+F).
 */
export function scanRepository(model, query, matchCase = false) {
  if (!query || !query.trim()) return [];
  const q = query.trim();
  const rx = new RegExp(escapeRx(q), matchCase ? "" : "i");
  const results = [];

  for (const obj of Object.values(model.oo)) {
    for (const m of obj.methods || []) {
      const lines = (m.code || "").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          results.push({
            targetKind: "METHOD_LINE",
            objectName: obj.name,
            methodName: m.name,
            subObject: `${obj.name}=>${m.name}`,
            line: i + 1,
            snippet: lines[i].trim(),
          });
        }
      }
    }
    for (const [incKey, label] of [
      ["localsDef", "CCDEF"],
      ["localsImp", "CCIMP"],
    ]) {
      const lines = (obj[incKey] || "").split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          results.push({
            targetKind: "OO_INCLUDE",
            objectName: obj.name,
            includeKey: incKey,
            subObject: `${obj.name} (${label})`,
            line: i + 1,
            snippet: lines[i].trim(),
          });
        }
      }
    }
  }

  for (const d of Object.values(model.ddic)) {
    if (rx.test(d.name) || rx.test(d.description || "")) {
      results.push({
        targetKind: "DDIC",
        ddicName: d.name,
        objectName: d.name,
        subObject: `SE11 ${d.kind}`,
        line: 0,
        snippet: `${d.name} — ${d.description || ""}`,
      });
    }
    const lines = (d.ddl || "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (rx.test(lines[i])) {
        results.push({
          targetKind: "DDIC_DDL",
          ddicName: d.name,
          objectName: d.name,
          subObject: `SE11 ${d.kind} DDL`,
          line: i + 1,
          snippet: lines[i].trim(),
        });
      }
    }
  }
  return results.slice(0, 250);
}
