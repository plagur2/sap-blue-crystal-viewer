/**
 * SAP Where-Used List, Smart Double-Click Go-to-Definition / Definition->Where-Used,
 * Type Hierarchy, and Repository Code Scanner.
 */
import { stripInlineComment } from './abap-parser.js';

function escapeRx(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeWordRx(sym) {
  // Match whole ABAP identifier (allowing /namespace/ and ~)
  return new RegExp(`(?<![A-Za-z0-9_/])${escapeRx(sym)}(?![A-Za-z0-9_])`, 'i');
}

/**
 * Finds all occurrences of a local variable or method parameter within a single method.
 */
export function findLocalWhereUsed(obj, method, symbolName) {
  const sym = symbolName.toUpperCase();
  const rx = makeWordRx(sym);
  const hits = [];

  // Check signature parameters first
  const param = (method.parameters || []).find(p => p.name === sym);
  if (param) {
    hits.push({
      targetKind: 'PARAM',
      objectName: obj.name,
      methodName: method.name,
      subObject: `Signature (${param.kind})`,
      line: 0,
      usage: 'Definition',
      snippet: `${param.kind} ${param.passBy}(${param.name}) ${param.typing} ${param.type}`,
    });
  }

  const decl = method.localDecls?.[sym];
  const lines = (method.code || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const clean = stripInlineComment(lines[i]);
    if (!rx.test(clean)) continue;
    const lineNo = i + 1;
    const isDef = Boolean(decl && decl.line === lineNo);
    hits.push({
      targetKind: 'METHOD_LINE',
      objectName: obj.name,
      methodName: method.name,
      subObject: `${obj.name}=>${method.name}`,
      line: lineNo,
      usage: isDef ? 'Definition' : 'Usage',
      snippet: lines[i].trim(),
    });
  }
  return hits;
}

/**
 * Repository-wide Where-Used list for any global object (CLAS, INTF, PROG,
 * SE11 DDIC: TABL/STRU/TTYP/DTEL/DOMA), method, attribute, or constant.
 */
export function findGlobalWhereUsed(model, symbolName, ownerHint = '') {
  const sym = symbolName.toUpperCase();
  const shortSym = sym.includes('~') ? sym.split('~')[1] : sym;
  const rx = makeWordRx(sym);
  const rxShort = shortSym !== sym ? makeWordRx(shortSym) : null;
  const hits = [];

  // 1. Scan all OO objects (interfaces, superclass, attributes, method signatures, method bodies, locals)
  for (const obj of Object.values(model.oo)) {
    if (obj.superclass === sym) {
      hits.push({
        targetKind: 'OO_PROP',
        objectName: obj.name,
        subObject: 'Properties (Superclass)',
        line: 1,
        usage: 'Inheritance',
        snippet: `CLASS ${obj.name} INHERITING FROM ${sym}`,
      });
    }

    for (const inf of obj.interfaces || []) {
      if (inf.name === sym) {
        hits.push({
          targetKind: 'OO_INTF',
          objectName: obj.name,
          subObject: 'Interfaces Tab',
          line: inf.line || 1,
          usage: 'Implements',
          snippet: `INTERFACES ${inf.name}.`,
        });
      }
    }

    for (const attr of obj.attributes || []) {
      if (attr.name === sym && (!ownerHint || ownerHint === obj.name)) {
        hits.push({
          targetKind: 'OO_ATTR',
          objectName: obj.name,
          attrName: attr.name,
          subObject: `Attributes (${attr.visibility})`,
          line: attr.line || 1,
          usage: 'Definition',
          snippet: `${attr.level}: ${attr.name} ${attr.typing} ${attr.type}`,
        });
      } else if (attr.type === sym) {
        hits.push({
          targetKind: 'OO_ATTR',
          objectName: obj.name,
          attrName: attr.name,
          subObject: `Attribute ${attr.name}`,
          line: attr.line || 1,
          usage: 'Type Ref',
          snippet: `${attr.name} ${attr.typing} ${attr.type}`,
        });
      }
    }

    for (const m of obj.methods || []) {
      // Method definition itself
      if ((m.name === sym || (rxShort && m.name.endsWith('~' + shortSym))) && (!ownerHint || ownerHint === obj.name || m.name.startsWith(ownerHint + '~'))) {
        hits.push({
          targetKind: 'METHOD_LINE',
          objectName: obj.name,
          methodName: m.name,
          subObject: `${obj.name}=>${m.name}`,
          line: 1,
          usage: 'Definition',
          snippet: `METHOD ${m.name.toLowerCase()}.`,
        });
      }

      // Parameters & Exceptions
      for (const p of m.parameters || []) {
        if (p.type === sym || (p.default && rx.test(p.default))) {
          hits.push({
            targetKind: 'PARAM',
            objectName: obj.name,
            methodName: m.name,
            subObject: `${m.name} (${p.kind} ${p.name})`,
            line: 0,
            usage: 'Parameter',
            snippet: `${p.kind} ${p.name} ${p.typing} ${p.type}${p.default ? ' DEFAULT ' + p.default : ''}`,
          });
        }
      }
      for (const ex of m.exceptions || []) {
        if (ex === sym) {
          hits.push({
            targetKind: 'PARAM',
            objectName: obj.name,
            methodName: m.name,
            subObject: `${m.name} (RAISING)`,
            line: 0,
            usage: 'Exception',
            snippet: `RAISING ${ex}`,
          });
        }
      }

      // Method implementation lines
      const lines = (m.code || '').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (i === 0 && /^\s*METHOD\s+/i.test(lines[i])) continue; // already logged as Definition
        const clean = stripInlineComment(lines[i]);
        if (rx.test(clean) || (rxShort && rxShort.test(clean))) {
          const isCall = new RegExp(`(?:->|=>|\\s|^)${escapeRx(shortSym)}\\s*\\(`, 'i').test(clean);
          hits.push({
            targetKind: 'METHOD_LINE',
            objectName: obj.name,
            methodName: m.name,
            subObject: `${obj.name}=>${m.name}`,
            line: i + 1,
            usage: isCall ? 'Call' : 'Usage',
            snippet: lines[i].trim(),
          });
        }
      }
    }

    // Local helper includes (CCDEF / CCIMP / CCAU)
    for (const [incKey, label] of [['localsDef', 'Local Defs (CCDEF)'], ['localsImp', 'Local Imps (CCIMP)'], ['testClasses', 'Test Classes']]) {
      const src = obj[incKey];
      if (!src) continue;
      const lines = src.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const clean = stripInlineComment(lines[i]);
        if (rx.test(clean) || (rxShort && rxShort.test(clean))) {
          hits.push({
            targetKind: 'OO_INCLUDE',
            objectName: obj.name,
            includeKey: incKey,
            subObject: `${obj.name} (${label})`,
            line: i + 1,
            usage: 'Local Include',
            snippet: lines[i].trim(),
          });
        }
      }
    }
  }

  // 2. Scan all SE11 DDIC objects (fields, domains, table type row types)
  for (const d of Object.values(model.ddic)) {
    if (d.kind === 'DTEL' && d.domain === sym) {
      hits.push({
        targetKind: 'DDIC',
        ddicName: d.name,
        objectName: d.name,
        subObject: 'SE11 Data Element',
        line: 0,
        usage: 'Domain Ref',
        snippet: `DTEL ${d.name} -> DOMAIN ${sym}`,
      });
    } else if (d.kind === 'TTYP' && d.rowType === sym) {
      hits.push({
        targetKind: 'DDIC',
        ddicName: d.name,
        objectName: d.name,
        subObject: 'SE11 Table Type',
        line: 0,
        usage: 'Line Type',
        snippet: `TTYP ${d.name} -> LINE TYPE ${sym}`,
      });
    } else if ((d.kind === 'TABL' || d.kind === 'STRU') && d.fields) {
      for (const f of d.fields) {
        if (f.rollname === sym) {
          hits.push({
            targetKind: 'DDIC',
            ddicName: d.name,
            fieldName: f.name,
            objectName: d.name,
            subObject: `SE11 ${d.kind} (${f.name})`,
            line: 0,
            usage: 'Component Type',
            snippet: `${d.name}-${f.name} : ${sym}`,
          });
        }
      }
    }
  }

  return hits;
}

/**
 * Resolves the target action when the user DOUBLE-CLICKS an identifier in the ABAP Editor:
 *   - On a DEFINITION -> { action: 'where_used', symbol, scope, ownerHint, hits }
 *   - On a USAGE      -> { action: 'goto', targetKind, ... }
 */
export function resolveDoubleClick(model, ctx, token, lineNo, rawLine, tokenStartCol) {
  const sym = token.toUpperCase();
  const obj = ctx.objectName ? model.oo[ctx.objectName] : null;
  const method = obj && ctx.methodName ? obj.methods.find(m => m.name === ctx.methodName) : null;
  const before = rawLine.slice(0, Math.max(0, tokenStartCol));

  // Check if preceded by receiver-> or CLASS=>
  const mStatic = before.match(/([A-Za-z_\/][A-Za-z0-9_\/]*)=>\s*$/);
  const mInst = before.match(/([A-Za-z_][A-Za-z0-9_]*)->\s*$/);

  // 1. Static member access: CLASS=>MEMBER (method or constant)
  if (mStatic) {
    const targetClsName = mStatic[1].toUpperCase();
    const targetCls = model.oo[targetClsName];
    if (targetCls) {
      const tm = targetCls.methods.find(m => m.name === sym);
      if (tm) {
        return { action: 'goto', targetKind: 'METHOD_LINE', objectName: targetCls.name, methodName: tm.name, line: 1 };
      }
      const ta = targetCls.attributes.find(a => a.name === sym || a.name.startsWith(sym + '-'));
      if (ta) {
        return { action: 'goto', targetKind: 'OO_ATTR', objectName: targetCls.name, attrName: ta.name };
      }
    }
  }

  // 2. Instance member access: lo_obj->method_or_attr / me->method / super->method
  if (mInst && obj) {
    const recv = mInst[1].toUpperCase();
    let targetCls = null;
    if (recv === 'ME') {
      targetCls = obj;
    } else if (recv === 'SUPER' && obj.superclass) {
      targetCls = model.oo[obj.superclass];
    } else {
      // Check method local declarations
      const loc = method?.localDecls?.[recv];
      if (loc?.refClass && model.oo[loc.refClass]) targetCls = model.oo[loc.refClass];
      // Check method parameters
      if (!targetCls && method) {
        const prm = method.parameters.find(p => p.name === recv);
        if (prm && model.oo[prm.type]) targetCls = model.oo[prm.type];
      }
      // Check class attributes (e.g. mo_diff_utils -> ZCL_ADO_CTS_DIFF_UTILS)
      if (!targetCls) {
        const attr = obj.attributes.find(a => a.name === recv);
        if (attr && model.oo[attr.type]) targetCls = model.oo[attr.type];
      }
    }
    if (targetCls) {
      const tm = targetCls.methods.find(m => m.name === sym || m.name.endsWith('~' + sym));
      if (tm) {
        return { action: 'goto', targetKind: 'METHOD_LINE', objectName: targetCls.name, methodName: tm.name, line: 1 };
      }
      const ta = targetCls.attributes.find(a => a.name === sym);
      if (ta) {
        return { action: 'goto', targetKind: 'OO_ATTR', objectName: targetCls.name, attrName: ta.name };
      }
    }
  }

  // 3. Inside a Method Editor: check Method header, Local Variables, and Parameters
  if (obj && method) {
    // 3a. Clicking the method name on its own `METHOD foo.` header -> WHERE-USED!
    if (lineNo === 1 && /^\s*METHOD\s+/i.test(rawLine) && (sym === method.name || method.name.endsWith('~' + sym))) {
      return {
        action: 'where_used',
        symbol: method.name,
        scope: 'Repository',
        hits: findGlobalWhereUsed(model, method.name, obj.name),
      };
    }

    // 3b. Local variable declared in this method
    const localDecl = method.localDecls?.[sym];
    if (localDecl) {
      if (localDecl.line === lineNo) {
        // Double-clicked on the DEFINITION -> show Where-Used!
        return {
          action: 'where_used',
          symbol: sym,
          scope: `${obj.name}=>${method.name}`,
          hits: findLocalWhereUsed(obj, method, sym),
        };
      }
      // Double-clicked on a USAGE -> jump to its definition line!
      return {
        action: 'goto',
        targetKind: 'METHOD_LINE',
        objectName: obj.name,
        methodName: method.name,
        line: localDecl.line,
        info: `Jumped to definition of local variable ${sym} (line ${localDecl.line})`,
      };
    }

    // 3c. Method parameter usage -> jump to Signature panel & highlight parameter!
    const param = (method.parameters || []).find(p => p.name === sym);
    if (param) {
      return {
        action: 'goto',
        targetKind: 'PARAM',
        objectName: obj.name,
        methodName: method.name,
        paramName: param.name,
        info: `Parameter ${param.name} (${param.kind} ${param.typing} ${param.type})`,
      };
    }
  }

  // 4. Class attribute or constant in current class (usage vs definition in section/source)
  if (obj) {
    const attr = obj.attributes.find(a => a.name === sym);
    if (attr) {
      const isDefLine = /^\s*(?:DATA|CLASS-DATA|CONSTANTS)\b/i.test(rawLine);
      if (isDefLine && !method) {
        return {
          action: 'where_used',
          symbol: attr.name,
          scope: 'Repository',
          hits: findGlobalWhereUsed(model, attr.name, obj.name),
        };
      }
      return {
        action: 'goto',
        targetKind: 'OO_ATTR',
        objectName: obj.name,
        attrName: attr.name,
        info: `Attribute ${attr.name} (${attr.visibility} ${attr.level} ${attr.typing} ${attr.type})`,
      };
    }

    // Direct call to another method of the same class (or interface method in same class)
    const ownMethod = obj.methods.find(m => m.name === sym || m.name.endsWith('~' + sym));
    if (ownMethod) {
      const isDefLine = /^\s*(?:METHODS|CLASS-METHODS|METHOD)\s+/i.test(rawLine);
      if (isDefLine) {
        return {
          action: 'where_used',
          symbol: ownMethod.name,
          scope: 'Repository',
          hits: findGlobalWhereUsed(model, ownMethod.name, obj.name),
        };
      }
      return {
        action: 'goto',
        targetKind: 'METHOD_LINE',
        objectName: obj.name,
        methodName: ownMethod.name,
        line: 1,
      };
    }
  }

  // 5. Global OO Class / Interface
  if (model.oo[sym]) {
    const isDefLine = /^\s*(?:CLASS|INTERFACE)\s+/i.test(rawLine) && obj?.name === sym;
    if (isDefLine) {
      return {
        action: 'where_used',
        symbol: sym,
        scope: 'Repository',
        hits: findGlobalWhereUsed(model, sym),
      };
    }
    return { action: 'goto', targetKind: 'OO_OBJ', objectName: sym };
  }

  // 6. Global SE11 DDIC Object (TABL, STRU, TTYP, DTEL, DOMA, DDLS)
  if (model.ddic[sym]) {
    const isDefLine = /^\s*define\s+(?:table|structure|domain|type)\s+/i.test(rawLine);
    if (isDefLine) {
      return {
        action: 'where_used',
        symbol: sym,
        scope: 'Repository',
        hits: findGlobalWhereUsed(model, sym),
      };
    }
    return { action: 'goto', targetKind: 'DDIC', ddicName: sym };
  }

  // 7. Fallback: repo-wide where-used search if symbol appears anywhere
  const globalHits = findGlobalWhereUsed(model, sym);
  if (globalHits.length) {
    return { action: 'where_used', symbol: sym, scope: 'Repository', hits: globalHits };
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

  const subclasses = Object.values(model.oo).filter(o => o.superclass === u).map(o => o.name);
  const implementers = Object.values(model.oo)
    .filter(o => (o.interfaces || []).some(i => i.name === u))
    .map(o => o.name);

  return {
    name: obj.name,
    kind: obj.kind,
    superclass: obj.superclass,
    interfaces: (obj.interfaces || []).map(i => i.name),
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
  const rx = new RegExp(escapeRx(q), matchCase ? '' : 'i');
  const results = [];

  for (const obj of Object.values(model.oo)) {
    for (const m of obj.methods || []) {
      const lines = (m.code || '').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          results.push({
            targetKind: 'METHOD_LINE',
            objectName: obj.name,
            methodName: m.name,
            subObject: `${obj.name}=>${m.name}`,
            line: i + 1,
            snippet: lines[i].trim(),
          });
        }
      }
    }
    for (const [incKey, label] of [['localsDef', 'CCDEF'], ['localsImp', 'CCIMP']]) {
      const lines = (obj[incKey] || '').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        if (rx.test(lines[i])) {
          results.push({
            targetKind: 'OO_INCLUDE',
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
    if (rx.test(d.name) || rx.test(d.description || '')) {
      results.push({
        targetKind: 'DDIC',
        ddicName: d.name,
        objectName: d.name,
        subObject: `SE11 ${d.kind}`,
        line: 0,
        snippet: `${d.name} — ${d.description || ''}`,
      });
    }
    const lines = (d.ddl || '').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (rx.test(lines[i])) {
        results.push({
          targetKind: 'DDIC_DDL',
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
