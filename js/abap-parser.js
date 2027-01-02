/**
 * Pure-JS ABAP OO, Program, SE11 DDIC XML/DDL, and Dynamic SEGW Parser.
 * Works with any abapGit / VS Code ADT-compatible repository layout.
 */

export function xmlTag(xmlStr, tag) {
  if (!xmlStr) return "";
  const m = xmlStr.match(
    new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "i"),
  );
  return m
    ? m[1]
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .trim()
    : "";
}

export function xmlBlocks(xmlStr, tag) {
  if (!xmlStr) return [];
  const out = [];
  const rx = new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "gi");
  let m;
  while ((m = rx.exec(xmlStr)) !== null) out.push(m[1]);
  return out;
}

export function stripInlineComment(raw) {
  const trimmed = raw.trimStart();
  if (trimmed.startsWith("*") || trimmed.startsWith('"')) return "";
  let inSq = false,
    inPipe = false,
    out = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'" && !inPipe) inSq = !inSq;
    else if (ch === "|" && !inSq && (i === 0 || raw[i - 1] !== "\\"))
      inPipe = !inPipe;
    else if (ch === '"' && !inSq && !inPipe) break;
    out += ch;
  }
  return out;
}

export function splitAbapStatements(code) {
  const stmts = [];
  let pending = [],
    buf = [],
    startLine = 1;
  const lines = (code || "").split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const lineNo = idx + 1;
    const s = raw.trim();
    if (!s) {
      if (!buf.length) pending = [];
      continue;
    }
    if (s.startsWith('"') || s.startsWith("*")) {
      if (!buf.length) {
        const c = s.replace(/^["*!\s]+/, "").trim();
        if (c) pending.push(c);
      }
      continue;
    }
    const part = stripInlineComment(raw).trimEnd();
    if (!part.trim()) continue;
    if (!buf.length) startLine = lineNo;
    buf.push(part);
    if (part.trimEnd().endsWith(".")) {
      stmts.push({
        doc: pending.join(" "),
        stmt: buf.join("\n").trim(),
        line: startLine,
      });
      buf = [];
      pending = [];
    }
  }
  return stmts;
}

function parseMethodSig(stmt, level, visibility, doc, lineNo) {
  const body = stmt
    .replace(/^(CLASS-METHODS|METHODS)\s+/i, "")
    .replace(/\.$/, "")
    .trim();
  const nm = body.match(/^([^\s]+)\s*([\s\S]*)$/);
  if (!nm) return null;
  const name = nm[1].toUpperCase();
  const rest = nm[2].trim();
  const isRedef = /\bREDEFINITION\b/i.test(rest);
  const isTest = /\bFOR\s+TESTING\b/i.test(rest);
  const params = [];
  const exceptions = [];

  if (!isRedef) {
    const crx = /\b(IMPORTING|EXPORTING|CHANGING|RETURNING|RAISING)\b/gi;
    const matches = [];
    let m;
    while ((m = crx.exec(rest)) !== null) {
      matches.push({
        kind: m[1].toUpperCase(),
        start: m.index,
        end: m.index + m[0].length,
      });
    }
    for (let i = 0; i < matches.length; i++) {
      const kind = matches[i].kind;
      const chunk = rest
        .slice(
          matches[i].end,
          i + 1 < matches.length ? matches[i + 1].start : rest.length,
        )
        .trim();
      if (kind === "RAISING") {
        chunk.split(/\s+/).forEach((tok) => {
          const u = tok.trim().toUpperCase();
          if (u && u !== "RESUMABLE") exceptions.push(u);
        });
      } else {
        for (const pl of chunk.split("\n")) {
          const line = pl.trim();
          if (!line) continue;
          const pm = line.match(
            /^(?:(VALUE|REFERENCE)\(\s*([^)]+)\s*\)|(\S+))\s+(TYPE\s+REF\s+TO|TYPE|LIKE)\s+([^\s]+)(.*)$/i,
          );
          if (pm) {
            const tail = (pm[6] || "").trim();
            const dm = tail.match(/\bDEFAULT\s+(.+)$/i);
            params.push({
              name: (pm[2] || pm[3]).toUpperCase(),
              kind,
              passBy: (pm[1] || "REFERENCE").toUpperCase(),
              typing: pm[4].toUpperCase().replace(/\s+/g, " "),
              type: pm[5].toUpperCase(),
              optional: /\bOPTIONAL\b/i.test(tail) || Boolean(dm),
              default: dm ? dm[1].trim() : "",
            });
          }
        }
      }
    }
  }

  return {
    name,
    level,
    visibility,
    redefinition: isRedef,
    forTesting: isTest,
    description: doc,
    defLine: lineNo,
    parameters: params,
    exceptions,
    code: "",
    startLineInFull: 0,
    localDecls: {},
  };
}

/**
 * Analyzes all local variable declarations inside an ABAP method body.
 * Returns { VAR_NAME: { name, line, kind, type, refClass } } (1-based line within method).
 */
export function analyzeMethodDeclarations(code) {
  const decls = {};
  const lines = (code || "").split(/\r?\n/);

  const register = (name, line, kind, type = "", refClass = "") => {
    const u = name.toUpperCase();
    if (!decls[u]) {
      decls[u] = {
        name: u,
        line,
        kind,
        type: type.toUpperCase(),
        refClass: refClass.toUpperCase(),
      };
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const clean = stripInlineComment(lines[i]);
    if (!clean.trim()) continue;

    // 1. Explicit DATA / FINAL statement: DATA lv_x TYPE foo. / DATA lo_x TYPE REF TO zcl_x.
    const mDataStmt = clean.match(
      /^\s*(?:DATA|FINAL)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+(TYPE\s+REF\s+TO|TYPE\s+(?:STANDARD|SORTED|HASHED)\s+TABLE\s+OF|TYPE\s+RANGE\s+OF|TYPE|LIKE)\s+([^\s.]+)/i,
    );
    if (mDataStmt) {
      const typing = mDataStmt[2].toUpperCase();
      const t = mDataStmt[3].toUpperCase();
      register(
        mDataStmt[1],
        lineNo,
        "DATA",
        `${typing} ${t}`,
        typing.includes("REF TO") ? t : "",
      );
      continue;
    }

    // 2. Inline DATA(lv_x) or FINAL(lv_x) (including @DATA(ls_x), INTO DATA(lo_err), etc.)
    const rxInline = /\b(?:DATA|FINAL)\(\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\)/gi;
    let m;
    while ((m = rxInline.exec(clean)) !== null) {
      const vname = m[1];
      let inferredType = "";
      let refClass = "";
      // Check `= NEW zcl_foo(` or `= VALUE zts_foo(` or `= CONV zde_foo(` or `= CORRESPONDING zts_foo(`
      const after = clean.slice(m.index + m[0].length);
      const mNew = after.match(
        /^\s*=\s*NEW\s+([a-zA-Z_\/][a-zA-Z0-9_\/]*)\s*\(/i,
      );
      const mVal = after.match(
        /^\s*=\s*(?:VALUE|CONV|CORRESPONDING|COND|SWITCH)\s+([a-zA-Z_\/][a-zA-Z0-9_\/]*)\s*\(/i,
      );
      const mCatch = clean.match(
        /\bCATCH\s+([a-zA-Z_\/][a-zA-Z0-9_\/]*)\s+INTO\s+DATA\(/i,
      );
      if (mNew && mNew[1] !== "#") {
        refClass = mNew[1];
        inferredType = `REF TO ${mNew[1]}`;
      } else if (mVal && mVal[1] !== "#") {
        inferredType = mVal[1];
      } else if (mCatch) {
        refClass = mCatch[1];
        inferredType = `REF TO ${mCatch[1]}`;
      }
      register(vname, lineNo, "INLINE", inferredType, refClass);
    }

    // 3. Comprehension variables: FOR ls_x IN ..., INDEX INTO lv_i, INIT lv_sum = 0
    const rxFor = /\bFOR\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:IN|=)/gi;
    while ((m = rxFor.exec(clean)) !== null)
      register(m[1], lineNo, "FOR", "LOOP VAR");
    const rxIdx = /\bINDEX\s+INTO\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi;
    while ((m = rxIdx.exec(clean)) !== null)
      register(m[1], lineNo, "INDEX", "I");
    const rxInit = /\bINIT\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=/gi;
    while ((m = rxInit.exec(clean)) !== null)
      register(m[1], lineNo, "INIT", "REDUCE ACC");
  }
  return decls;
}

export function parseOoObject(
  path,
  raw,
  xmlStr = "",
  localsDef = "",
  localsImp = "",
  testClasses = "",
) {
  const isIntf = path.endsWith(".intf.abap");
  const isProg = path.endsWith(".prog.abap");
  const fname = path.split("/").pop();
  const name = fname.split(".")[0].toUpperCase();
  const parts = path.split("/");
  const folder = parts.length >= 3 ? parts[1] : "src";
  const desc = xmlTag(xmlStr, "DESCRIPT") || xmlTag(xmlStr, "TEXT");
  const category = xmlTag(xmlStr, "CATEGORY") || "00";

  if (isProg) {
    return {
      name,
      kind: "PROG",
      classType: "ABAP Program",
      folder,
      description: desc || "ABAP Program / Report",
      superclass: "",
      final: false,
      forTesting: false,
      instantiation: "—",
      interfaces: [],
      attributes: [],
      methods: [],
      sections: { PUBLIC: raw, PROTECTED: "", PRIVATE: "" },
      fullSource: raw,
      localsDef: "",
      localsImp: "",
      testClasses: "",
      files: [path, ...(xmlStr ? [path.replace(/\.abap$/, ".xml")] : [])],
    };
  }

  let defCode = raw;
  let implCode = "";
  let implStartOffset = 1;
  if (!isIntf) {
    const mImpl = raw.match(/^\s*CLASS\s+\S+\s+IMPLEMENTATION\s*\./im);
    if (mImpl) {
      defCode = raw.slice(0, mImpl.index).trim();
      implCode = raw.slice(mImpl.index).trim();
      implStartOffset = raw.slice(0, mImpl.index).split(/\r?\n/).length;
    }
  }

  const supM = defCode.match(/\bINHERITING\s+FROM\s+(\S+)/i);
  const headPart = defCode.split(/PUBLIC\s+SECTION/i)[0] || "";
  const isFinal = !isIntf && /\bFINAL\b/i.test(headPart);
  const isTesting = !isIntf && /\bFOR\s+TESTING\b/i.test(headPart);
  let instantiation = "Public";
  if (/\bCREATE\s+PROTECTED\b/i.test(headPart)) instantiation = "Protected";
  else if (/\bCREATE\s+PRIVATE\b/i.test(headPart)) instantiation = "Private";

  const classType = isIntf
    ? "Interface"
    : category === "40"
      ? "Exception Class"
      : isTesting || category === "05"
        ? "Test Class (ABAP Unit)"
        : "Usual ABAP Class";

  const interfaces = [];
  const attributes = [];
  const methods = [];
  let visibility = "Public";

  for (const { doc, stmt, line } of splitAbapStatements(defCode)) {
    const up = stmt.toUpperCase();
    if (/^PUBLIC\s+SECTION\./.test(up)) visibility = "Public";
    else if (/^PROTECTED\s+SECTION\./.test(up)) visibility = "Protected";
    else if (/^PRIVATE\s+SECTION\./.test(up)) visibility = "Private";
    else if (/^INTERFACES\s+/.test(up)) {
      interfaces.push({
        name: stmt
          .replace(/^INTERFACES\s+/i, "")
          .replace(/\.$/, "")
          .trim()
          .toUpperCase(),
        line,
        description: doc,
      });
    } else if (/^CONSTANTS\b/.test(up)) {
      let prefix = "";
      for (const rawIt of stmt
        .replace(/^CONSTANTS\s*:?\s*/i, "")
        .replace(/\.$/, "")
        .trim()
        .split(",")) {
        const it = rawIt.trim();
        if (!it) continue;
        const mb = it.match(/^BEGIN\s+OF\s+(\S+)$/i);
        if (mb) {
          prefix = mb[1].toUpperCase() + "-";
          continue;
        }
        if (/^END\s+OF\s+/i.test(it)) {
          prefix = "";
          continue;
        }
        const cm = it.match(
          /^(\S+)\s+(TYPE\s+REF\s+TO|TYPE|LIKE)\s+([^\s]+)\s+VALUE\s+([\s\S]+)$/i,
        );
        if (cm) {
          attributes.push({
            name: prefix + cm[1].toUpperCase(),
            level: "Constant",
            visibility,
            readOnly: true,
            typing: cm[2].toUpperCase().replace(/\s+/g, " "),
            type: cm[3].toUpperCase(),
            initialValue: cm[4].trim(),
            line,
            description: doc,
          });
        }
      }
    } else if (/^(CLASS-DATA|DATA)\s+/.test(up)) {
      const lvl = up.startsWith("CLASS-DATA")
        ? "Static Attribute"
        : "Instance Attribute";
      const dm = stmt
        .replace(/^(CLASS-DATA|DATA)\s+/i, "")
        .replace(/\.$/, "")
        .trim()
        .match(/^(\S+)\s+(TYPE\s+REF\s+TO|TYPE|LIKE)\s+([^\s]+)(.*)$/i);
      if (dm) {
        const tail = dm[4] || "";
        const vm = tail.match(/\bVALUE\s+(.+)$/i);
        attributes.push({
          name: dm[1].toUpperCase(),
          level: lvl,
          visibility,
          readOnly: /\bREAD-ONLY\b/i.test(tail),
          typing: dm[2].toUpperCase().replace(/\s+/g, " "),
          type: dm[3].toUpperCase(),
          initialValue: vm ? vm[1].trim() : "",
          line,
          description: doc,
        });
      }
    } else if (/^(CLASS-METHODS|METHODS)\s+/.test(up)) {
      const lvl = up.startsWith("CLASS-METHODS")
        ? "Static Method"
        : "Instance Method";
      const parsed = parseMethodSig(stmt, lvl, visibility, doc, line);
      if (parsed) methods.push(parsed);
    }
  }

  // Extract METHOD ... ENDMETHOD implementations with exact line offsets
  const implMap = {};
  const implLines = implCode.split(/\r?\n/);
  let curM = null,
    curBuf = [],
    curStart = 0;
  for (let i = 0; i < implLines.length; i++) {
    const ln = implLines[i];
    const mm = ln.match(/^\s*METHOD\s+([^\s.]+)\s*\.\s*$/i);
    if (mm) {
      curM = mm[1].toUpperCase();
      curBuf = [ln];
      curStart = implStartOffset + i;
    } else if (curM) {
      curBuf.push(ln);
      if (/^\s*ENDMETHOD\s*\.\s*$/i.test(ln)) {
        implMap[curM] = { code: curBuf.join("\n"), startLine: curStart };
        curM = null;
        curBuf = [];
      }
    }
  }

  const byName = Object.fromEntries(methods.map((m) => [m.name, m]));
  for (const [mname, info] of Object.entries(implMap)) {
    const decls = analyzeMethodDeclarations(info.code);
    if (byName[mname]) {
      byName[mname].code = info.code;
      byName[mname].startLineInFull = info.startLine;
      byName[mname].localDecls = decls;
    } else {
      methods.push({
        name: mname,
        level: "Instance Method",
        visibility: "Public",
        redefinition: false,
        forTesting: false,
        description: `Implements ${mname}`,
        defLine: info.startLine,
        parameters: [],
        exceptions: [],
        code: info.code,
        startLineInFull: info.startLine,
        localDecls: decls,
      });
    }
  }

  // Sections
  const sections = { PUBLIC: "", PROTECTED: "", PRIVATE: "" };
  if (isIntf) {
    sections.PUBLIC = defCode;
  } else {
    const srx = /^\s*(PUBLIC|PROTECTED|PRIVATE)\s+SECTION\s*\./gim;
    const sm = [];
    let x;
    while ((x = srx.exec(defCode)) !== null)
      sm.push({ sec: x[1].toUpperCase(), idx: x.index });
    for (let i = 0; i < sm.length; i++) {
      sections[sm[i].sec] = defCode
        .slice(sm[i].idx, i + 1 < sm.length ? sm[i + 1].idx : defCode.length)
        .trim();
    }
  }

  const files = [path];
  if (xmlStr) files.push(path.replace(/\.abap$/, ".xml"));
  if (localsDef)
    files.push(path.replace(/\.clas\.abap$/, ".clas.locals_def.abap"));
  if (localsImp)
    files.push(path.replace(/\.clas\.abap$/, ".clas.locals_imp.abap"));
  if (testClasses)
    files.push(path.replace(/\.clas\.abap$/, ".clas.testclasses.abap"));

  return {
    name,
    kind: isIntf ? "INTF" : "CLAS",
    classType,
    folder,
    description: desc,
    superclass: supM ? supM[1].toUpperCase() : "",
    final: isFinal,
    forTesting: isTesting,
    instantiation,
    interfaces,
    attributes,
    methods,
    sections,
    fullSource: raw,
    localsDef: localsDef || "",
    localsImp: localsImp || "",
    testClasses: testClasses || "",
    files,
  };
}

export function parseDdicFiles(fileMap) {
  const ddic = {};
  for (const [path, text] of Object.entries(fileMap)) {
    if (path.endsWith(".doma.xml")) {
      const name = xmlTag(text, "DOMNAME");
      if (!name) continue;
      ddic[name] = {
        name,
        kind: "DOMA",
        description: xmlTag(text, "DDTEXT"),
        datatype: xmlTag(text, "DATATYPE"),
        length: Number(xmlTag(text, "LENG") || 0),
        lowercase: xmlTag(text, "LOWERCASE") === "X",
        fixedValues: xmlBlocks(text, "DD07V").map((b) => ({
          value: xmlTag(b, "DOMVALUE_L"),
          description: xmlTag(b, "DDTEXT"),
        })),
        file: path,
      };
    } else if (path.endsWith(".dtel.xml")) {
      const name = xmlTag(text, "ROLLNAME");
      if (!name) continue;
      ddic[name] = {
        name,
        kind: "DTEL",
        description: xmlTag(text, "DDTEXT"),
        domain: xmlTag(text, "DOMNAME"),
        shortLabel: xmlTag(text, "SCRTEXT_S"),
        mediumLabel: xmlTag(text, "SCRTEXT_M"),
        longLabel: xmlTag(text, "SCRTEXT_L"),
        file: path,
      };
    } else if (path.endsWith(".tabl.xml")) {
      const name = xmlTag(text, "TABNAME");
      if (!name) continue;
      const isStru = xmlTag(text, "TABCLASS") === "INTTAB";
      const ddlPath = path.replace(
        /\.tabl\.xml$/,
        isStru ? ".stru.asstruc" : ".tabl.asdbtab",
      );
      ddic[name] = {
        name,
        kind: isStru ? "STRU" : "TABL",
        description: xmlTag(text, "DDTEXT"),
        deliveryClass: xmlTag(text, "CONTFLAG"),
        fields: xmlBlocks(text, "DD03P").map((b) => ({
          name: xmlTag(b, "FIELDNAME"),
          key: xmlTag(b, "KEYFLAG") === "X",
          rollname: xmlTag(b, "ROLLNAME"),
          datatype: xmlTag(b, "DATATYPE"),
          comptype: xmlTag(b, "COMPTYPE"),
          length: Number(xmlTag(b, "LENG") || 0),
        })),
        ddl: fileMap[ddlPath] || "",
        file: fileMap[ddlPath] ? ddlPath : path,
      };
    } else if (path.endsWith(".ttyp.xml")) {
      const name = xmlTag(text, "TYPENAME");
      if (!name) continue;
      ddic[name] = {
        name,
        kind: "TTYP",
        description: xmlTag(text, "DDTEXT"),
        rowType: xmlTag(text, "ROWTYPE"),
        accessMode: xmlTag(text, "ACCESSMODE") === "S" ? "Sorted" : "Standard",
        keys: xmlBlocks(text, "DD42V")
          .map((b) => xmlTag(b, "KEYFIELD"))
          .filter(Boolean),
        file: path,
      };
    } else if (path.endsWith(".ddls.asddls")) {
      const name = path.split("/").pop().split(".")[0].toUpperCase();
      const baseM = text.match(/\bselect\s+from\s+([a-zA-Z0-9_]+)/i);
      const labelM = text.match(/@EndUserText\.label\s*:\s*'([^']+)'/i);
      ddic[name] = {
        name,
        kind: "DDLS",
        description: labelM ? labelM[1] : "CDS Data Definition",
        baseTable: baseM ? baseM[1].toUpperCase() : "",
        ddl: text,
        fields: [],
        file: path,
      };
    } else if (path.endsWith(".bdef.asbdef")) {
      const name = path.split("/").pop().split(".")[0].toUpperCase();
      const ptM = text.match(/\bpersistent\s+table\s+([a-zA-Z0-9_]+)/i);
      const pt = ptM ? ptM[1].toUpperCase() : "";
      if (ddic[name]?.kind === "DDLS") {
        ddic[name].persistentTable = pt;
        ddic[name].bdefDdl = text;
      }
      const key = ddic[name]?.kind === "DDLS" ? `${name} (BDEF)` : name;
      ddic[key] = {
        name: key,
        kind: "BDEF",
        description: `RAP Behavior Definition${pt ? ` (${pt})` : ""}`,
        persistentTable: pt,
        ddl: text,
        fields: [],
        file: path,
      };
    }
  }
  return ddic;
}

/**
 * Dynamically discovers SAP Gateway (SEGW) OData V2 services from any MPC_EXT / DPC_EXT classes in the repo.
 */
export function discoverSegwServices(oo) {
  const services = [];
  const all = Object.values(oo);
  const mpcs = all.filter(
    (o) =>
      o.kind === "CLAS" &&
      (o.superclass.includes("MGW_ABS_MODEL") || o.name.includes("MPC")),
  );
  const dpcs = all.filter(
    (o) =>
      o.kind === "CLAS" &&
      ((o.superclass.includes("MGW") && o.superclass.includes("DATA")) ||
        o.name.includes("DPC")),
  );

  for (const mpc of mpcs) {
    const src = mpc.fullSource || "";
    const nsM = src.match(/set_schema_namespace\(\s*'([^']+)'\s*\)/i);
    const project = nsM
      ? nsM[1]
      : mpc.name.replace(/^ZCL_|_MPC_EXT$|_MPC$/g, "") + "_SRV";

    // Match paired DPC
    const stem = mpc.name.replace(/_MPC(_EXT)?$/, "");
    const dpc = dpcs.find((d) => d.name.startsWith(stem)) || dpcs[0] || null;

    // Parse constants to resolve gc_* names used in create_entity_type / create_action
    const constMap = {};
    for (const a of mpc.attributes) {
      if (a.level === "Constant")
        constMap[a.name] = a.initialValue.replace(/^'|'$/g, "");
    }
    const resolveName = (tok) => {
      const clean = tok.trim();
      if (clean.startsWith("'")) return clean.replace(/^'|'$/g, "");
      return constMap[clean.toUpperCase()] || clean;
    };

    const entM = src.match(/create_entity_type\(\s*([^)]+)\s*\)/i);
    const bindM = src.match(/bind_structure\(\s*'([^']+)'\s*\)/i);
    const esM = src.match(/create_entity_set\(\s*([^)]+)\s*\)/i);

    // Extract properties
    const properties = [];
    const propRx =
      /create_property\(\s*iv_property_name\s*=\s*'([^']+)'\s*iv_abap_fieldname\s*=\s*'([^']+)'\s*\)/gi;
    let pm;
    while ((pm = propRx.exec(src)) !== null) {
      const tail = src.slice(pm.index, pm.index + 320);
      const edmM = tail.match(/set_type_edm_([a-z0-9_]+)\(/i);
      const lenM = tail.match(/set_maxlength\(\s*(\d+)\s*\)/i);
      const edmBase = edmM
        ? "Edm." +
          edmM[1]
            .replace(/^./, (c) => c.toUpperCase())
            .replace("Int32", "Int32")
            .replace("Datetime", "DateTime")
        : "Edm.String";
      properties.push({
        name: pm[1],
        abap: pm[2],
        edm: lenM ? `${edmBase}(${lenM[1]})` : edmBase,
        key: /set_is_key\(\s*abap_true\s*\)/i.test(tail),
        filterable: /set_filterable\(\s*abap_true\s*\)/i.test(tail),
      });
    }

    // Extract Function Import
    const actM = src.match(/create_action\(\s*([^)]+)\s*\)/i);
    const httpM = src.match(/set_http_method\(\s*'([^']+)'\s*\)/i);
    const params = [];
    const parRx =
      /create_input_parameter\(\s*iv_parameter_name\s*=\s*'([^']+)'\s*iv_abap_fieldname\s*=\s*'([^']+)'\s*\)/gi;
    while ((pm = parRx.exec(src)) !== null) {
      const tail = src.slice(pm.index, pm.index + 260);
      const edmM = tail.match(/set_type_edm_([a-z0-9_]+)\(/i);
      const lenM = tail.match(/set_maxlength\(\s*(\d+)\s*\)/i);
      const edmBase = edmM
        ? "Edm." + edmM[1].replace(/^./, (c) => c.toUpperCase())
        : "Edm.String";
      params.push({
        name: pm[1],
        abap: pm[2],
        edm: lenM ? `${edmBase}(${lenM[1]})` : edmBase,
        required: /set_nullable\(\s*abap_false\s*\)/i.test(tail),
      });
    }

    const operations = dpc
      ? dpc.methods
          .filter((m) => m.name.includes("MGW") || m.redefinition)
          .map((m) => ({
            op: m.name.split("~").pop(),
            dpc: dpc.name,
            method: m.name,
          }))
      : [];

    services.push({
      project,
      description: mpc.description || "SAP Gateway OData V2 Service",
      mpcExt: mpc.name,
      dpcExt: dpc ? dpc.name : "",
      entityType: {
        name: entM ? resolveName(entM[1]) : "Entity",
        abapStructure: bindM ? bindM[1].toUpperCase() : "",
        entitySet: esM ? resolveName(esM[1]) : "",
        properties,
      },
      functionImport: actM
        ? {
            name: resolveName(actM[1]),
            httpMethod: httpM ? httpM[1] : "POST",
            parameters: params,
          }
        : null,
      operations,
    });
  }
  return services;
}

export function parseProgramSelectionScreen(code) {
  const params = [];
  for (const { stmt, line } of splitAbapStatements(code || "")) {
    const mPar = stmt.match(
      /^PARAMETERS?\s*:?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s+(?:TYPE|LIKE)\s+([^\s.]+)([\s\S]*)$/i,
    );
    if (mPar) {
      const tail = mPar[3] || "";
      const defM = tail.match(/\bDEFAULT\s+('[^']*'|\S+)/i);
      const isCheck = /\bAS\s+CHECKBOX\b/i.test(tail);
      params.push({
        name: mPar[1].toUpperCase(),
        kind: isCheck ? "CHECKBOX" : "PARAMETER",
        type: mPar[2].toUpperCase(),
        default: defM ? defM[1].replace(/^'|'$/g, "") : "",
        obligatory: /\bOBLIGATORY\b/i.test(tail),
        line,
      });
      continue;
    }
    const mSo = stmt.match(
      /^SELECT-OPTIONS\s*:?\s*([a-zA-Z_][a-zA-Z0-9_]*)\s+FOR\s+([^\s.]+)/i,
    );
    if (mSo) {
      params.push({
        name: mSo[1].toUpperCase(),
        kind: "SELECT-OPTION",
        type: mSo[2].toUpperCase(),
        default: "",
        obligatory: /\bOBLIGATORY\b/i.test(stmt),
        line,
      });
    }
  }
  return params;
}

export function parseFunctionModules(fileMap) {
  const fugr = {};
  const functionModules = {};
  for (const [path, text] of Object.entries(fileMap)) {
    if (path.endsWith(".fugr.xml")) {
      const fgName = path
        .split("/")
        .pop()
        .replace(/\.fugr\.xml$/i, "")
        .toUpperCase();
      fugr[fgName] = {
        name: fgName,
        description: xmlTag(text, "AREAT") || fgName,
        modules: [],
        file: path,
      };
    }
  }
  for (const [path, text] of Object.entries(fileMap)) {
    const m = path.match(/\/?([^/]+)\.fugr\.([^/]+)\.abap$/i);
    if (!m) continue;
    const fgName = m[1].toUpperCase();
    const fmFile = m[2].toUpperCase();
    const fnMatch = text.match(/^\s*FUNCTION\s+([a-zA-Z0-9_\/]+)\s*\./im);
    const fmName = fnMatch ? fnMatch[1].toUpperCase() : fmFile;
    if (!fugr[fgName])
      fugr[fgName] = {
        name: fgName,
        description: fgName,
        modules: [],
        file: path,
      };
    if (!fugr[fgName].modules.includes(fmName))
      fugr[fgName].modules.push(fmName);

    // Parse ABAP FM header comments ("* IMPORTING / EXPORTING / CHANGING / TABLES)
    const parameters = [];
    let curKind = "";
    for (const ln of text.split(/\r?\n/)) {
      const km = ln.match(
        /^"\*+\s*(IMPORTING|EXPORTING|CHANGING|TABLES|EXCEPTIONS)\b/i,
      );
      if (km) {
        curKind = km[1].toUpperCase();
        continue;
      }
      if (curKind && curKind !== "EXCEPTIONS") {
        const pm = ln.match(
          /^"\*+\s*(?:VALUE\(\s*([^)]+)\s*\)|REFERENCE\(\s*([^)]+)\s*\)|([A-Z0-9_]+))\s+(?:TYPE|LIKE|STRUCTURE)\s+([^\s.]+)/i,
        );
        if (pm) {
          parameters.push({
            name: (pm[1] || pm[2] || pm[3]).toUpperCase(),
            kind: curKind,
            type: pm[4].toUpperCase(),
            optional: /\bOPTIONAL\b|\bDEFAULT\b/i.test(ln),
          });
        }
      }
      if (/^\s*ENDFUNCTION\s*\./i.test(ln)) break;
    }

    // Extract body between FUNCTION ... and ENDFUNCTION.
    const bodyM = text.match(
      /FUNCTION\s+[a-zA-Z0-9_\/]+\s*\.([\s\S]*?)ENDFUNCTION\s*\./i,
    );
    const code = bodyM ? bodyM[1].trim() : text;
    functionModules[fmName] = {
      name: fmName,
      fugr: fgName,
      description: `Function Module ${fmName} (${fgName})`,
      parameters,
      code,
      fullSource: text,
      file: path,
    };
  }
  return { fugr, functionModules };
}

export function parseMessageClasses(fileMap) {
  const msag = {};
  for (const [path, text] of Object.entries(fileMap)) {
    if (!path.endsWith(".msag.xml")) continue;
    const name = (
      xmlTag(text, "ARBGB") ||
      path
        .split("/")
        .pop()
        .replace(/\.msag\.xml$/i, "")
    ).toUpperCase();
    const messages = xmlBlocks(text, "T100").map((b) => ({
      num: xmlTag(b, "MSGNR") || "000",
      text: xmlTag(b, "TEXT") || "",
    }));
    msag[name] = {
      name,
      description: xmlTag(text, "STEXT") || name,
      messages,
      file: path,
    };
  }
  return msag;
}

export function discoverEnhancements(fileMap, oo) {
  const spots = [];
  const badis = [];
  for (const [path, text] of Object.entries(fileMap)) {
    if (path.endsWith(".enhs.xml")) {
      const name = path
        .split("/")
        .pop()
        .replace(/\.enhs\.xml$/i, "")
        .toUpperCase();
      spots.push({
        name,
        description: xmlTag(text, "SHORTTEXT") || name,
        file: path,
      });
    } else if (path.endsWith(".enho.xml")) {
      const name = path
        .split("/")
        .pop()
        .replace(/\.enho\.xml$/i, "")
        .toUpperCase();
      badis.push({
        name,
        badiInterface: xmlTag(text, "INTERFACE_NAME") || "",
        implClass: xmlTag(text, "IMPL_CLASS") || "",
        description: xmlTag(text, "SHORTTEXT") || name,
        file: path,
      });
    }
  }
  // Auto-discover BAdI interfaces and implementing classes from OO model
  for (const obj of Object.values(oo)) {
    if (obj.kind !== "CLAS") continue;
    for (const intf of obj.interfaces || []) {
      const iname = intf.name.toUpperCase();
      if (iname.includes("BADI") || iname.startsWith("IF_EX_")) {
        if (
          !badis.some(
            (b) => b.badiInterface === iname && b.implClass === obj.name,
          )
        ) {
          badis.push({
            name: `${obj.name} (${iname})`,
            badiInterface: iname,
            implClass: obj.name,
            description: obj.description || `Implements ${iname}`,
            file: obj.files?.[0] || "",
          });
        }
      }
    }
  }
  return { spots, badis };
}

export function buildModelFromFileMap(fileMap) {
  const oo = {};
  for (const [path, text] of Object.entries(fileMap)) {
    if (
      path.endsWith(".clas.abap") ||
      path.endsWith(".intf.abap") ||
      path.endsWith(".prog.abap")
    ) {
      const xmlStr = fileMap[path.replace(/\.abap$/, ".xml")] || "";
      const lDef =
        fileMap[path.replace(/\.clas\.abap$/, ".clas.locals_def.abap")] || "";
      const lImp =
        fileMap[path.replace(/\.clas\.abap$/, ".clas.locals_imp.abap")] || "";
      const tCls =
        fileMap[path.replace(/\.clas\.abap$/, ".clas.testclasses.abap")] || "";
      const obj = parseOoObject(path, text, xmlStr, lDef, lImp, tCls);
      if (obj.kind === "PROG") {
        obj.selectionScreen = parseProgramSelectionScreen(text);
      }
      oo[obj.name] = obj;
    }
  }

  // Propagate interface method signatures onto implementing class methods
  for (const obj of Object.values(oo)) {
    if (obj.kind !== "CLAS") continue;
    for (const m of obj.methods) {
      if (m.name.includes("~") && !m.parameters.length) {
        const [iname, mshort] = m.name.split("~");
        const im = oo[iname]?.methods?.find((x) => x.name === mshort);
        if (im) {
          m.parameters = im.parameters;
          m.exceptions = im.exceptions;
          if (im.description) m.description = im.description;
        }
      }
    }
  }

  const ddic = parseDdicFiles(fileMap);
  const segw = discoverSegwServices(oo);
  const { fugr, functionModules } = parseFunctionModules(fileMap);
  const msag = parseMessageClasses(fileMap);
  const enhancements = discoverEnhancements(fileMap, oo);

  // Auto-discover optional local HANA sandbox seed file from the connected repo
  let sandboxSeed = null;
  const seedKey = Object.keys(fileMap).find((p) =>
    /(^|\/)(sandbox\/hana-seed\.json|\.sap-sandbox\.json)$/i.test(p),
  );
  if (seedKey) {
    try {
      sandboxSeed = JSON.parse(fileMap[seedKey]);
    } catch {
      sandboxSeed = null;
    }
  }

  return {
    oo,
    ddic,
    segw,
    fugr,
    functionModules,
    msag,
    enhancements,
    fileMap,
    sandboxSeed,
    sandboxSeedPath: seedKey || "",
  };
}
