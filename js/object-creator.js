/**
 * Interactive SE80 / SE24 / SE11 / SE37 / SE38 Object & Method Code Generators.
 * Generates valid abapGit + VS Code ADT source/XML files ready for live F8 execution & GitHub sync.
 */

export function generateNewSe80Object({
  kind,
  name,
  pkg = "core",
  description = "",
  fieldsSpec = "",
}) {
  const up = String(name || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_\/]/g, "");
  const lo = up.toLowerCase().replace(/\//g, "#");
  const folder =
    String(pkg || "core")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "") || "core";
  const desc = (description || up).replace(/[<>&]/g, "");
  if (!up) throw new Error("Object name is required.");

  if (kind === "CLAS" || kind === "CX" || kind === "TEST") {
    const isCx = kind === "CX";
    const isTest = kind === "TEST";
    const cat = isCx ? "40" : isTest ? "05" : "00";
    const header = isCx
      ? `CLASS ${lo} DEFINITION PUBLIC INHERITING FROM cx_static_check FINAL CREATE PUBLIC.`
      : isTest
        ? `CLASS ${lo} DEFINITION PUBLIC FINAL FOR TESTING RISK LEVEL HARMLESS DURATION SHORT.`
        : `CLASS ${lo} DEFINITION PUBLIC FINAL CREATE PUBLIC.`;
    const body = isCx
      ? `  PUBLIC SECTION.\n    DATA mv_message TYPE string READ-ONLY.\n    METHODS constructor IMPORTING iv_message TYPE string OPTIONAL.\n    METHODS if_message~get_text REDEFINITION.\nENDCLASS.\n\nCLASS ${lo} IMPLEMENTATION.\n  METHOD constructor.\n    super->constructor( ).\n    mv_message = iv_message.\n  ENDMETHOD.\n  METHOD if_message~get_text.\n    result = mv_message.\n  ENDMETHOD.\nENDCLASS.\n`
      : isTest
        ? `  PRIVATE SECTION.\n    METHODS test_example FOR TESTING.\nENDCLASS.\n\nCLASS ${lo} IMPLEMENTATION.\n  METHOD test_example.\n    cl_abap_unit_assert=>assert_equals( act = 1 exp = 1 ).\n  ENDMETHOD.\nENDCLASS.\n`
        : `  PUBLIC SECTION.\n    METHODS run\n      IMPORTING iv_input         TYPE string OPTIONAL\n      RETURNING VALUE(rv_result) TYPE string.\n  PROTECTED SECTION.\n  PRIVATE SECTION.\nENDCLASS.\n\nCLASS ${lo} IMPLEMENTATION.\n  METHOD run.\n    rv_result = |Processed: { iv_input }|.\n  ENDMETHOD.\nENDCLASS.\n`;
    return {
      [`src/${folder}/${lo}.clas.abap`]: `"! ${desc}\n${header}\n${body}`,
      [`src/${folder}/${lo}.clas.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><VSEOCLASS><CLSNAME>${up}</CLSNAME><LANGU>E</LANGU><DESCRIPT>${desc}</DESCRIPT><CATEGORY>${cat}</CATEGORY></VSEOCLASS></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "INTF") {
    return {
      [`src/${folder}/${lo}.intf.abap`]: `"! ${desc}\nINTERFACE ${lo} PUBLIC.\n  METHODS execute\n    IMPORTING iv_input         TYPE string\n    RETURNING VALUE(rv_output) TYPE string.\nENDINTERFACE.\n`,
      [`src/${folder}/${lo}.intf.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_INTF"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><VSEOINTERF><CLSNAME>${up}</CLSNAME><LANGU>E</LANGU><DESCRIPT>${desc}</DESCRIPT></VSEOINTERF></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "PROG") {
    return {
      [`src/programs/${lo}.prog.abap`]: `"! ${desc}\nREPORT ${lo}.\n\nPARAMETERS p_input TYPE string DEFAULT 'Hello ABAP'.\n\nSTART-OF-SELECTION.\n  WRITE: / 'Output:', p_input.\n`,
      [`src/programs/${lo}.prog.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><PROGDIR><NAME>${up}</NAME><SUBC>1</SUBC></PROGDIR><TPOOL><item><ID>R</ID><ENTRY>${desc}</ENTRY></item></TPOOL></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "FUNC") {
    const fg = `zfg_${folder}`;
    return {
      [`src/fugr/${fg}.fugr.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_FUGR"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><AREAT>${desc}</AREAT></asx:values></asx:abap></abapGit>\n`,
      [`src/fugr/${fg}.fugr.${lo}.abap`]: `FUNCTION ${lo}.\n*"----------------------------------------------------------------------\n*"  IMPORTING\n*"     VALUE(IV_INPUT) TYPE STRING\n*"  EXPORTING\n*"     VALUE(EV_OUTPUT) TYPE STRING\n*"----------------------------------------------------------------------\n  ev_output = |FM { iv_input }|.\nENDFUNCTION.\n`,
    };
  }

  if (kind === "TABL" || kind === "STRU") {
    const parsedFields = parseFieldsSpec(
      fieldsSpec || "ID:CHAR10:KEY,NAME:CHAR40,AMOUNT:INT4",
    );
    const isStru = kind === "STRU";
    const xmlFields = parsedFields
      .map(
        (f) =>
          `      <DD03P><FIELDNAME>${f.name}</FIELDNAME>${f.key ? "<KEYFLAG>X</KEYFLAG>" : ""}<DATATYPE>${f.dtype}</DATATYPE><LENG>${String(f.len).padStart(6, "0")}</LENG></DD03P>`,
      )
      .join("\n");
    const ddlFields = parsedFields
      .map(
        (f) =>
          `  ${f.key && !isStru ? "key " : ""}${f.name.toLowerCase()} : ${f.rawType.toLowerCase()}${f.key && !isStru ? " not null" : ""};`,
      )
      .join("\n");
    const subDir = isStru ? "structures" : "tables";
    const ddlExt = isStru ? ".stru.asstruc" : ".tabl.asdbtab";
    return {
      [`src/ddic/${subDir}/${lo}.tabl.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_TABL"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><DD02V><TABNAME>${up}</TABNAME><DDLANGUAGE>E</DDLANGUAGE><TABCLASS>${isStru ? "INTTAB" : "TRANSP"}</TABCLASS><DDTEXT>${desc}</DDTEXT></DD02V><DD03P_TABLE>\n${xmlFields}\n    </DD03P_TABLE></asx:values></asx:abap></abapGit>\n`,
      [`src/ddic/${subDir}/${lo}${ddlExt}`]: `@EndUserText.label : '${desc}'\ndefine ${isStru ? "structure" : "table"} ${lo} {\n${ddlFields}\n}\n`,
    };
  }

  if (kind === "DOMA") {
    return {
      [`src/ddic/domains/${lo}.doma.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_DOMA"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><DD01V><DOMNAME>${up}</DOMNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000020</LENG><DDTEXT>${desc}</DDTEXT></DD01V></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "DTEL") {
    return {
      [`src/ddic/data_elements/${lo}.dtel.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_DTEL"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><DD04V><ROLLNAME>${up}</ROLLNAME><DDLANGUAGE>E</DDLANGUAGE><DOMNAME>CHAR20</DOMNAME><DDTEXT>${desc}</DDTEXT><SCRTEXT_S>${desc.slice(0, 10)}</SCRTEXT_S><SCRTEXT_M>${desc.slice(0, 20)}</SCRTEXT_M><SCRTEXT_L>${desc.slice(0, 40)}</SCRTEXT_L></DD04V></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "TTYP") {
    const rowType = (fieldsSpec || "STRING").trim().toUpperCase();
    return {
      [`src/ddic/table_types/${lo}.ttyp.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_TTYP"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><DD40V><TYPENAME>${up}</TYPENAME><DDLANGUAGE>E</DDLANGUAGE><ROWTYPE>${rowType}</ROWTYPE><ACCESSMODE>T</ACCESSMODE><DDTEXT>${desc}</DDTEXT></DD40V></asx:values></asx:abap></abapGit>\n`,
    };
  }

  if (kind === "DDLS") {
    const srcTab = (fieldsSpec || "E070").trim().toLowerCase();
    return {
      [`src/ddic/cds/${lo}.ddls.asddls`]: `@AbapCatalog.sqlViewName: '${up.slice(0, 16)}'\n@EndUserText.label: '${desc}'\ndefine view ${up} as select from ${srcTab} {\n  *\n}\n`,
    };
  }

  if (kind === "MSAG") {
    return {
      [`src/messages/${lo}.msag.xml`]: `<?xml version="1.0" encoding="utf-8"?>\n<abapGit version="v1.0.0" serializer="LCL_OBJECT_MSAG"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values><T100A><ARBGB>${up}</ARBGB><MASTERLANG>E</MASTERLANG><STEXT>${desc}</STEXT></T100A><T100><T100><SPRSL>E</SPRSL><ARBGB>${up}</ARBGB><MSGNR>001</MSGNR><TEXT>${desc}: &amp;1</TEXT></T100></T100></asx:values></asx:abap></abapGit>\n`,
    };
  }

  throw new Error(`Unsupported object kind: ${kind}`);
}

function parseFieldsSpec(spec) {
  return String(spec || "")
    .split(",")
    .map((part) => {
      const [rawName, rawType = "CHAR20", flag = ""] = part.trim().split(":");
      const name = (rawName || "FIELD1").trim().toUpperCase();
      const rt = rawType.trim().toUpperCase();
      const mLen = rt.match(/^([A-Z]+)(\d+)$/);
      return {
        name,
        rawType: rt,
        dtype: mLen ? mLen[1] : rt === "INT4" || rt === "I" ? "INT4" : "CHAR",
        len: mLen ? Number(mLen[2]) : rt === "INT4" || rt === "I" ? 10 : 40,
        key: flag.trim().toUpperCase() === "KEY",
      };
    })
    .filter((f) => f.name);
}

/**
 * Adds a new method declaration + implementation stub into an existing `.clas.abap` source.
 */
export function addMethodToClassSource(
  fullSource,
  {
    methodName,
    level = "Instance",
    visibility = "PUBLIC",
    paramsSpec = "IMPORTING iv_input TYPE string, RETURNING VALUE(rv_result) TYPE string",
    raising = "",
  },
) {
  const mLo = String(methodName || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_~]/g, "");
  if (!mLo) throw new Error("Method name is required.");

  const kw = level === "Static" ? "CLASS-METHODS" : "METHODS";
  const paramLines = String(paramsSpec || "")
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `      ${p}`);
  if (raising.trim())
    paramLines.push(`      RAISING ${raising.trim().toLowerCase()}`);
  const decl = paramLines.length
    ? `    ${kw} ${mLo}\n${paramLines.join("\n")}.`
    : `    ${kw} ${mLo}.`;

  const secRx = new RegExp(`(${visibility}\\s+SECTION\\s*\\.)`, "i");
  let updated = fullSource;
  if (secRx.test(updated)) {
    updated = updated.replace(secRx, `$1\n${decl}\n`);
  } else {
    updated = updated.replace(
      /(ENDCLASS\s*\.)/i,
      `  ${visibility} SECTION.\n${decl}\n$1`,
    );
  }

  const implStub = `\n  METHOD ${mLo}.\n    " TODO: implement ${mLo}\n  ENDMETHOD.\n`;
  const lastEndCls = updated.toUpperCase().lastIndexOf("ENDCLASS.");
  if (lastEndCls >= 0) {
    updated =
      updated.slice(0, lastEndCls) + implStub + updated.slice(lastEndCls);
  } else {
    updated += implStub;
  }
  return updated;
}
