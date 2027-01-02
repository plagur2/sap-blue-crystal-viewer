using SapLogon800.Core;
using Xunit;

namespace SapLogon800.Tests;

public sealed class CoreTests
{
    [Fact]
    public void Parser_ParsesClassDdicAndFunctionModules()
    {
        var files = new Dictionary<string, string>
        {
            ["src/core/zcl_demo.clas.abap"] = """
                CLASS zcl_demo DEFINITION PUBLIC FINAL CREATE PUBLIC.
                  PUBLIC SECTION.
                    METHODS calc
                      IMPORTING iv_a TYPE i
                      RETURNING VALUE(rv_res) TYPE i.
                ENDCLASS.
                CLASS zcl_demo IMPLEMENTATION.
                  METHOD calc.
                    rv_res = iv_a + 10.
                  ENDMETHOD.
                ENDCLASS.
                """,
            ["src/core/zcl_demo.clas.xml"] = "<VSEOCLASS><DESCRIPT>Demo Class</DESCRIPT></VSEOCLASS>",
            ["src/ddic/domains/zdom_status.doma.xml"] = """
                <DD01V><DOMNAME>ZDOM_STATUS</DOMNAME><DATATYPE>CHAR</DATATYPE><LENG>000010</LENG><DDTEXT>Status</DDTEXT></DD01V>
                <DD07V><DOMVALUE_L>OPEN</DOMVALUE_L><DDTEXT>Open</DDTEXT></DD07V>
                """,
            ["src/ddic/data_elements/zdtel_status.dtel.xml"] = """
                <DD04V><ROLLNAME>ZDTEL_STATUS</ROLLNAME><DOMNAME>ZDOM_STATUS</DOMNAME><DDTEXT>Order Status</DDTEXT></DD04V>
                """,
            ["src/ddic/tables/zorders.tabl.xml"] = """
                <DD02V><TABNAME>ZORDERS</TABNAME><TABCLASS>TRANSP</TABCLASS><CONTFLAG>A</CONTFLAG><DDTEXT>Orders</DDTEXT></DD02V>
                <DD03P><FIELDNAME>ID</FIELDNAME><KEYFLAG>X</KEYFLAG><DATATYPE>CHAR</DATATYPE><LENG>000010</LENG></DD03P>
                <DD03P><FIELDNAME>STATUS</FIELDNAME><ROLLNAME>ZDTEL_STATUS</ROLLNAME></DD03P>
                """,
            ["src/fugr/zfg_demo.fugr.z_fm_echo.abap"] = """
                FUNCTION z_fm_echo.
                *"----------------------------------------------------------------------
                *"IMPORTING
                *"  VALUE(IV_TEXT) TYPE STRING
                *"EXPORTING
                *"  VALUE(EV_OUT) TYPE STRING
                *"----------------------------------------------------------------------
                  ev_out = iv_text.
                ENDFUNCTION.
                """
        };

        var model = AbapParser.BuildModel(files);

        Assert.True(model.Oo.ContainsKey("ZCL_DEMO"));
        Assert.Equal("Demo Class", model.Oo["ZCL_DEMO"].Description);
        Assert.Single(model.Oo["ZCL_DEMO"].Methods);
        Assert.Equal("CALC", model.Oo["ZCL_DEMO"].Methods[0].Name);

        Assert.True(model.Ddic.ContainsKey("ZORDERS"));
        var statusField = model.Ddic["ZORDERS"].Fields.First(f => f.Name == "STATUS");
        // Inherited from DTEL -> DOMA
        Assert.Equal("CHAR", statusField.Datatype);
        Assert.Equal(10, statusField.Length);

        Assert.True(model.Functions.ContainsKey("Z_FM_ECHO"));
        Assert.Equal(2, model.Functions["Z_FM_ECHO"].Parameters.Count);
    }

    [Fact]
    public void SqliteEngine_ExecutesAbapOpenSqlAndUnitAssertions()
    {
        using var engine = new NativeSqliteEngine(":memory:");
        var seed = """
            {
              "tables": {
                "E070": {
                  "columns": ["TRKORR", "TRSTATUS", "AS4USER"],
                  "rows": [
                    { "TRKORR": "DEVK900001", "TRSTATUS": "D", "AS4USER": "DEVELOPER" },
                    { "TRKORR": "DEVK900002", "TRSTATUS": "R", "AS4USER": "DEVELOPER" }
                  ]
                }
              }
            }
            """;
        Assert.Equal(1, engine.LoadSeedJson(seed));
        Assert.Contains("E070", engine.ListTableNames());

        var abap = """
            METHOD run.
              DATA(lv_status) = 'R'.
              SELECT * FROM E070 INTO TABLE lt_tr WHERE TRSTATUS = @lv_status.
              DATA(lv_cnt) = LINES( lt_tr ).
              CL_ABAP_UNIT_ASSERT=>ASSERT_EQUALS( ACT = lv_cnt EXP = 1 ).
              LOOP AT lt_tr INTO ls_row.
                rv_tr = ls_row-TRKORR.
                WRITE / |Found: { rv_tr }|.
              ENDLOOP.
            ENDMETHOD.
            """;

        var res = engine.ExecuteAbap(abap, new());
        Assert.True(res.Ok, res.Error);
        Assert.Equal("DEVK900002", res.Returning);
        Assert.Contains("Found: DEVK900002", res.WriteOutput);
        Assert.NotEmpty(res.Trace);
        Assert.Single(res.SqlTrace);
    }

    [Fact]
    public void SqliteEngine_SaveTableRowsAndCsvExport()
    {
        using var engine = new NativeSqliteEngine(":memory:");
        engine.ExecuteSql("CREATE TABLE ZTEST (ID TEXT, NAME TEXT)");
        var cols = new List<string> { "ID", "NAME" };
        var rows = new List<Dictionary<string, string>>
        {
            new() { ["ID"] = "1", ["NAME"] = "Alpha, Inc." },
            new() { ["ID"] = "2", ["NAME"] = "Beta" }
        };
        var saveRes = engine.SaveTableRows("ZTEST", cols, rows);
        Assert.Null(saveRes.Error);

        var q = engine.ExecuteSql("SELECT * FROM ZTEST ORDER BY ID");
        Assert.Equal(2, q.Rows.Count);
        Assert.Equal("Alpha, Inc.", q.Rows[0]["NAME"]);

        var csv = NativeSqliteEngine.ToCsv(cols, q.Rows);
        Assert.Contains("\"Alpha, Inc.\"", csv);
    }

    [Fact]
    public void AbapSyntax_PrettyPrintCheckAndLocalDeclaration()
    {
        var raw = "method test.\nif lv_x = 1.\nwrite / 'hi'.\nendif.\nendmethod.";
        var pretty = AbapSyntax.PrettyPrint(raw);
        Assert.Contains("METHOD test.", pretty);
        Assert.Contains("  IF lv_x = 1.", pretty);

        var (ok, _) = AbapSyntax.CheckSyntax(pretty);
        Assert.True(ok);

        var (badOk, badMsg) = AbapSyntax.CheckSyntax("IF lv_x = 1.\nWRITE / 'oops'.");
        Assert.False(badOk);
        Assert.Contains("unclosed IF", badMsg);

        var line = AbapSyntax.FindLocalDeclarationLine("LV_TOTAL", "METHOD m.\n  DATA(lv_total) = 42.\nENDMETHOD.");
        Assert.Equal(2, line);
    }

    [Fact]
    public void AppState_OkCodesCreateObjectAndForwardNavigation()
    {
        using var app = new SapAppState(dbPath: ":memory:", autoBootstrap: false);

        app.CreateNewSe24Object("ZCL_WIN_TEST", "CLAS", "Windows Native Test");
        Assert.True(app.Model.Oo.ContainsKey("ZCL_WIN_TEST"));
        Assert.True(app.Se24InObject);

        app.Se24TestMethod = "RUN";
        app.RunSe24MethodF8();
        Assert.NotNull(app.Se24ExecResult);
        Assert.True(app.Se24ExecResult!.Ok);
        Assert.Equal("Hello from ZCL_WIN_TEST", app.Se24ExecResult.Returning);

        app.ExecuteOkCode("/nSE11");
        Assert.Equal(SapTCode.Se11, app.TCode);
        app.CreateNewSe11Object("ZWIN_TAB", "TABL", "Windows Test Table");
        Assert.True(app.Model.Ddic.ContainsKey("ZWIN_TAB"));

        app.ExecuteOkCode("&SAP_EDIT");
        Assert.True(app.Se16EditMode);

        app.NavigateToDefinition("ZCL_WIN_TEST");
        Assert.Equal(SapTCode.Se24, app.TCode);
        Assert.Equal("ZCL_WIN_TEST", app.Se24InputName);
    }
}
