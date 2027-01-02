/**
 * Generic abapGit / VS Code ADT + Local HANA Sandbox Starter Template Generator.
 * Matches `plagur2/abap-viewer-starter-template` so users can bootstrap a new
 * ABAP repository or load an offline starter sandbox directly inside the viewer.
 */

export function buildStarterTemplateFileMap(prefix = "zsample") {
  const p =
    String(prefix || "zsample")
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "") || "zsample";
  const P = p.toUpperCase();

  return {
    ".abapgit.xml": `<?xml version="1.0" encoding="utf-8"?>
<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
    <DATA>
      <MASTER_LANGUAGE>E</MASTER_LANGUAGE>
      <STARTING_FOLDER>/src/</STARTING_FOLDER>
      <FOLDER_LOGIC>PREFIX</FOLDER_LOGIC>
    </DATA>
  </asx:values>
</asx:abap>\n`,
    "abaplint.json":
      JSON.stringify(
        {
          global: { files: "/src/**/*.*" },
          syntax: { version: "v750", errorNamespace: "^Z" },
          rules: { parser_error: true, check_syntax: true },
        },
        null,
        2,
      ) + "\n",
    "README.md": `# ${P} — ABAP Starter Project\n\nGeneric abapGit / ADT starter repository pre-configured for **SAP Blue Crystal ABAP Viewer** (\`SE80\` / \`SE24\` / \`SE38\` / \`SE37\` / \`SE11\` / \`SE16N\`) and in-browser \`F8\` execution with local HANA seed data (\`sandbox/hana-seed.json\`).\n`,

    [`src/ddic/domains/zd_${p}_status.doma.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_DOMA">
  <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
    <DD01V><DOMNAME>ZD_${P}_STATUS</DOMNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000010</LENG><DDTEXT>Order Status</DDTEXT></DD01V>
    <DD07V_TAB>
      <DD07V><DOMVALUE_L>OPEN</DOMVALUE_L><DDTEXT>Open Order</DDTEXT></DD07V>
      <DD07V><DOMVALUE_L>APPROVED</DOMVALUE_L><DDTEXT>Approved</DDTEXT></DD07V>
      <DD07V><DOMVALUE_L>CLOSED</DOMVALUE_L><DDTEXT>Closed</DDTEXT></DD07V>
    </DD07V_TAB>
  </asx:values></asx:abap>
</abapGit>\n`,

    [`src/ddic/data_elements/zde_${p}_status.dtel.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_DTEL">
  <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
    <DD04V><ROLLNAME>ZDE_${P}_STATUS</ROLLNAME><DDLANGUAGE>E</DDLANGUAGE><DOMNAME>ZD_${P}_STATUS</DOMNAME><DDTEXT>Sample Order Status</DDTEXT><SCRTEXT_S>Status</SCRTEXT_S><SCRTEXT_M>Order Status</SCRTEXT_M><SCRTEXT_L>Sample Order Status</SCRTEXT_L></DD04V>
  </asx:values></asx:abap>
</abapGit>\n`,

    [`src/ddic/tables/${p}_orders.tabl.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_TABL">
  <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
    <DD02V><TABNAME>${P}_ORDERS</TABNAME><DDLANGUAGE>E</DDLANGUAGE><TABCLASS>TRANSP</TABCLASS><DDTEXT>Sample Orders Table</DDTEXT></DD02V>
    <DD03P_TABLE>
      <DD03P><FIELDNAME>ORDER_ID</FIELDNAME><KEYFLAG>X</KEYFLAG><DATATYPE>CHAR</DATATYPE><LENG>000010</LENG></DD03P>
      <DD03P><FIELDNAME>CUSTOMER</FIELDNAME><DATATYPE>CHAR</DATATYPE><LENG>000030</LENG></DD03P>
      <DD03P><FIELDNAME>AMOUNT</FIELDNAME><DATATYPE>INT4</DATATYPE><LENG>000010</LENG></DD03P>
      <DD03P><FIELDNAME>STATUS</FIELDNAME><ROLLNAME>ZDE_${P}_STATUS</ROLLNAME><COMPTYPE>E</COMPTYPE></DD03P>
    </DD03P_TABLE>
  </asx:values></asx:abap>
</abapGit>\n`,

    [`src/ddic/tables/${p}_orders.tabl.asdbtab`]: `@EndUserText.label : 'Sample Orders Table'
define table ${p}_orders {
  key order_id : char10 not null;
  customer     : char30;
  amount       : int4;
  status       : zde_${p}_status;
}\n`,

    [`src/ddic/structures/zts_${p}_summary.tabl.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_TABL">
  <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
    <DD02V><TABNAME>ZTS_${P}_SUMMARY</TABNAME><DDLANGUAGE>E</DDLANGUAGE><TABCLASS>INTTAB</TABCLASS><DDTEXT>Order Summary Structure</DDTEXT></DD02V>
    <DD03P_TABLE>
      <DD03P><FIELDNAME>STATUS</FIELDNAME><ROLLNAME>ZDE_${P}_STATUS</ROLLNAME><COMPTYPE>E</COMPTYPE></DD03P>
      <DD03P><FIELDNAME>ORDER_COUNT</FIELDNAME><DATATYPE>INT4</DATATYPE><LENG>000010</LENG></DD03P>
      <DD03P><FIELDNAME>TOTAL_AMOUNT</FIELDNAME><DATATYPE>INT4</DATATYPE><LENG>000010</LENG></DD03P>
    </DD03P_TABLE>
  </asx:values></asx:abap>
</abapGit>\n`,

    [`src/ddic/table_types/ztt_${p}_orders.ttyp.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_TTYP">
  <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
    <DD40V><TYPENAME>ZTT_${P}_ORDERS</TYPENAME><DDLANGUAGE>E</DDLANGUAGE><ROWTYPE>${P}_ORDERS</ROWTYPE><ACCESSMODE>T</ACCESSMODE><DDTEXT>Table of Sample Orders</DDTEXT></DD40V>
  </asx:values></asx:abap>
</abapGit>\n`,

    [`src/core/zif_${p}_service.intf.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_INTF"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <VSEOINTERF><CLSNAME>ZIF_${P}_SERVICE</CLSNAME><LANGU>E</LANGU><DESCRIPT>Sample Service Interface</DESCRIPT></VSEOINTERF>
</asx:values></asx:abap></abapGit>\n`,

    [`src/core/zif_${p}_service.intf.abap`]: `INTERFACE zif_${p}_service PUBLIC.
  METHODS get_summary
    IMPORTING iv_status         TYPE zde_${p}_status
    RETURNING VALUE(rs_summary) TYPE zts_${p}_summary.

  METHODS approve_order
    IMPORTING iv_order_id     TYPE char10
    RETURNING VALUE(rs_order) TYPE ${p}_orders
    RAISING   zcx_${p}_error.
ENDINTERFACE.\n`,

    [`src/core/zcx_${p}_error.clas.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <VSEOCLASS><CLSNAME>ZCX_${P}_ERROR</CLSNAME><LANGU>E</LANGU><DESCRIPT>Sample Exception Class</DESCRIPT><CATEGORY>40</CATEGORY></VSEOCLASS>
</asx:values></asx:abap></abapGit>\n`,

    [`src/core/zcx_${p}_error.clas.abap`]: `CLASS zcx_${p}_error DEFINITION PUBLIC INHERITING FROM cx_static_check FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    DATA mv_message TYPE string READ-ONLY.
    METHODS constructor IMPORTING iv_message TYPE string OPTIONAL.
    METHODS if_message~get_text REDEFINITION.
ENDCLASS.

CLASS zcx_${p}_error IMPLEMENTATION.
  METHOD constructor.
    super->constructor( ).
    mv_message = iv_message.
  ENDMETHOD.
  METHOD if_message~get_text.
    result = mv_message.
  ENDMETHOD.
ENDCLASS.\n`,

    [`src/core/zcl_${p}_service.clas.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <VSEOCLASS><CLSNAME>ZCL_${P}_SERVICE</CLSNAME><LANGU>E</LANGU><DESCRIPT>Sample Order Service</DESCRIPT></VSEOCLASS>
</asx:values></asx:abap></abapGit>\n`,

    [`src/core/zcl_${p}_service.clas.abap`]: `CLASS zcl_${p}_service DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES zif_${p}_service.
ENDCLASS.

CLASS zcl_${p}_service IMPLEMENTATION.
  METHOD zif_${p}_service~get_summary.
    SELECT * FROM ${p}_orders
      WHERE status = @iv_status
      INTO TABLE @DATA(lt_orders).

    rs_summary = VALUE zts_${p}_summary(
      status       = iv_status
      order_count  = lines( lt_orders )
      total_amount = REDUCE i( INIT s = 0 FOR o IN lt_orders NEXT s = s + o-amount ) ).
  ENDMETHOD.

  METHOD zif_${p}_service~approve_order.
    SELECT SINGLE * FROM ${p}_orders
      WHERE order_id = @iv_order_id
      INTO @rs_order.

    IF sy-subrc <> 0.
      RAISE EXCEPTION NEW zcx_${p}_error( iv_message = |Order { iv_order_id } not found.| ).
    ENDIF.

    rs_order-status = 'APPROVED'.
    MODIFY ${p}_orders FROM @rs_order.
  ENDMETHOD.
ENDCLASS.\n`,

    [`src/programs/zrep_${p}_demo.prog.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_PROG"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <PROGDIR><NAME>ZREP_${P}_DEMO</NAME><SUBC>1</SUBC></PROGDIR>
  <TPOOL><item><ID>R</ID><ENTRY>Sample Order Summary Report</ENTRY></item></TPOOL>
</asx:values></asx:abap></abapGit>\n`,

    [`src/programs/zrep_${p}_demo.prog.abap`]: `REPORT zrep_${p}_demo.

PARAMETERS p_status TYPE zde_${p}_status DEFAULT 'OPEN'.

START-OF-SELECTION.
  DATA(lo_svc) = NEW zcl_${p}_service( ).
  DATA(ls_sum) = lo_svc->zif_${p}_service~get_summary( iv_status = p_status ).
  WRITE: / 'Status:', ls_sum-status, 'Count:', ls_sum-order_count, 'Total:', ls_sum-total_amount.\n`,

    [`src/fugr/zfg_${p}.fugr.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_FUGR"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <AREAT>Sample Function Group</AREAT>
</asx:values></asx:abap></abapGit>\n`,

    [`src/fugr/zfg_${p}.fugr.z_${p}_calc.abap`]: `FUNCTION z_${p}_calc.
*"----------------------------------------------------------------------
*"  IMPORTING
*"     VALUE(IV_A) TYPE I
*"     VALUE(IV_B) TYPE I
*"  EXPORTING
*"     VALUE(EV_SUM) TYPE I
*"----------------------------------------------------------------------
  ev_sum = iv_a + iv_b.
ENDFUNCTION.\n`,

    [`src/messages/zmsg_${p}.msag.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_MSAG"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <T100A><ARBGB>ZMSG_${P}</ARBGB><MASTERLANG>E</MASTERLANG><STEXT>Sample Message Class</STEXT></T100A>
  <T100>
    <T100><SPRSL>E</SPRSL><ARBGB>ZMSG_${P}</ARBGB><MSGNR>001</MSGNR><TEXT>Order &amp;1 approved successfully.</TEXT></T100>
    <T100><SPRSL>E</SPRSL><ARBGB>ZMSG_${P}</ARBGB><MSGNR>002</MSGNR><TEXT>Order &amp;1 was not found in database.</TEXT></T100>
  </T100>
</asx:values></asx:abap></abapGit>\n`,

    [`src/tests/zcl_${p}_unit_tests.clas.xml`]: `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="LCL_OBJECT_CLAS"><asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0"><asx:values>
  <VSEOCLASS><CLSNAME>ZCL_${P}_UNIT_TESTS</CLSNAME><LANGU>E</LANGU><DESCRIPT>Sample ABAP Unit Tests</DESCRIPT><CATEGORY>05</CATEGORY></VSEOCLASS>
</asx:values></asx:abap></abapGit>\n`,

    [`src/tests/zcl_${p}_unit_tests.clas.abap`]: `CLASS zcl_${p}_unit_tests DEFINITION PUBLIC FINAL FOR TESTING RISK LEVEL HARMLESS DURATION SHORT.
  PRIVATE SECTION.
    METHODS test_get_summary FOR TESTING.
    METHODS test_approve_order FOR TESTING RAISING zcx_${p}_error.
ENDCLASS.

CLASS zcl_${p}_unit_tests IMPLEMENTATION.
  METHOD test_get_summary.
    DATA(lo_cut) = NEW zcl_${p}_service( ).
    DATA(ls_sum) = lo_cut->zif_${p}_service~get_summary( iv_status = 'OPEN' ).
    cl_abap_unit_assert=>assert_equals( act = ls_sum-order_count exp = 2 ).
    cl_abap_unit_assert=>assert_equals( act = ls_sum-total_amount exp = 350 ).
  ENDMETHOD.

  METHOD test_approve_order.
    DATA(lo_cut) = NEW zcl_${p}_service( ).
    DATA(ls_ord) = lo_cut->zif_${p}_service~approve_order( iv_order_id = 'ORD-0001' ).
    cl_abap_unit_assert=>assert_equals( act = ls_ord-status exp = 'APPROVED' ).
  ENDMETHOD.
ENDCLASS.\n`,

    "sandbox/hana-seed.json":
      JSON.stringify(
        {
          schemaVersion: "1.0",
          system: {
            sysid: "DEV",
            mandt: "100",
            uname: "DEVELOPER",
            langu: "E",
          },
          tables: {
            [`${P}_ORDERS`]: {
              keys: ["ORDER_ID"],
              description: "Sample Orders Table",
              rows: [
                {
                  ORDER_ID: "ORD-0001",
                  CUSTOMER: "ACME Corp",
                  AMOUNT: 150,
                  STATUS: "OPEN",
                },
                {
                  ORDER_ID: "ORD-0002",
                  CUSTOMER: "Globex Ltd",
                  AMOUNT: 200,
                  STATUS: "OPEN",
                },
                {
                  ORDER_ID: "ORD-0003",
                  CUSTOMER: "Initech",
                  AMOUNT: 500,
                  STATUS: "APPROVED",
                },
              ],
            },
          },
          mockFunctionModules: {},
          scenarios: [
            {
              id: "sample-summary",
              title: "Get OPEN Orders Summary",
              className: `ZCL_${P}_SERVICE`,
              methodName: `ZIF_${P}_SERVICE~GET_SUMMARY`,
              inputs: { IV_STATUS: "OPEN" },
            },
            {
              id: "sample-approve",
              title: "Approve Order ORD-0001 (updates HANA DB)",
              className: `ZCL_${P}_SERVICE`,
              methodName: `ZIF_${P}_SERVICE~APPROVE_ORDER`,
              inputs: { IV_ORDER_ID: "ORD-0001" },
            },
          ],
        },
        null,
        2,
      ) + "\n",
  };
}
