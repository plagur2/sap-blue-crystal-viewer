namespace SapLogon800.Core;

public enum SapTCode
{
    EasyAccess,
    Se24,
    Se11,
    Se16n,
    Se38,
    Se37,
    Se91,
    Se18,
    Se09,
    Se80
}

public static class SapTCodeExtensions
{
    public static string ToCode(this SapTCode tcode) => tcode switch
    {
        SapTCode.EasyAccess => "SESSION_MANAGER",
        SapTCode.Se24 => "SE24",
        SapTCode.Se11 => "SE11",
        SapTCode.Se16n => "SE16N",
        SapTCode.Se38 => "SE38",
        SapTCode.Se37 => "SE37",
        SapTCode.Se91 => "SE91",
        SapTCode.Se18 => "SE18",
        SapTCode.Se09 => "SE09",
        SapTCode.Se80 => "SE80",
        _ => "SESSION_MANAGER"
    };

    public static bool TryParseCode(string code, out SapTCode tcode)
    {
        switch (code.Trim().ToUpperInvariant())
        {
            case "SESSION_MANAGER": tcode = SapTCode.EasyAccess; return true;
            case "SE24": tcode = SapTCode.Se24; return true;
            case "SE11": tcode = SapTCode.Se11; return true;
            case "SE16N": tcode = SapTCode.Se16n; return true;
            case "SE38": tcode = SapTCode.Se38; return true;
            case "SE37": tcode = SapTCode.Se37; return true;
            case "SE91": tcode = SapTCode.Se91; return true;
            case "SE18": tcode = SapTCode.Se18; return true;
            case "SE09": tcode = SapTCode.Se09; return true;
            case "SE80": tcode = SapTCode.Se80; return true;
            default: tcode = SapTCode.EasyAccess; return false;
        }
    }
}

public sealed record AbapParam(
    string Name,
    string Kind, // IMPORTING, EXPORTING, CHANGING, RETURNING, TABLES
    string Typing,
    string TypeName,
    bool Optional
);

public sealed record AbapAttribute(
    string Name,
    string Level,
    string Visibility,
    string TypeName,
    string InitialValue
);

public sealed class AbapMethod
{
    public string Name { get; set; } = "";
    public string Level { get; set; } = "";
    public string Visibility { get; set; } = "";
    public string Description { get; set; } = "";
    public List<AbapParam> Parameters { get; set; } = new();
    public List<string> Exceptions { get; set; } = new();
    public string Code { get; set; } = "";
}

public sealed record WhereUsedHit(
    string ClassName,
    string MethodName,
    int Line,
    string Snippet
);

public sealed class AbapObject
{
    public string Name { get; set; } = "";
    public string Kind { get; set; } = "CLAS"; // CLAS, INTF, PROG
    public string Folder { get; set; } = "src";
    public string Description { get; set; } = "";
    public string Superclass { get; set; } = "";
    public List<string> Interfaces { get; set; } = new();
    public List<AbapAttribute> Attributes { get; set; } = new();
    public List<AbapMethod> Methods { get; set; } = new();
    public string FullSource { get; set; } = "";
    public string FilePath { get; set; } = "";
}

public sealed record DdicField(
    string Name,
    bool IsKey,
    bool NotNull,
    string Rollname,
    string CompType, // E=Data Element, S=Structure, T=Table Type, ""=Built-in
    string Datatype,
    int Length,
    string Description
);

public sealed record DdicFixedValue(string Low, string High, string Desc);

public sealed record DdicIndex(string Name, string Description, List<string> Fields);

public sealed class DdicObject
{
    public string Name { get; set; } = "";
    public string Kind { get; set; } = "TABL"; // TABL, STRU, DTEL, DOMA, TTYP, DDLS
    public string Description { get; set; } = "";
    public string DeliveryClass { get; set; } = "";
    public List<DdicField> Fields { get; set; } = new();
    public string Domain { get; set; } = "";
    public string Datatype { get; set; } = "";
    public int Length { get; set; }
    public int Decimals { get; set; }
    public int OutputLen { get; set; }
    public bool Lowercase { get; set; }
    public bool SignFlag { get; set; }
    public string ValueTable { get; set; } = "";
    public List<DdicFixedValue> FixedValues { get; set; } = new();

    // Data Element labels
    public string ScrTextS { get; set; } = "";
    public string ScrTextM { get; set; } = "";
    public string ScrTextL { get; set; } = "";
    public string RepText { get; set; } = "";
    public string ScrLen1 { get; set; } = "";
    public string ScrLen2 { get; set; } = "";
    public string ScrLen3 { get; set; } = "";
    public string HeadLen { get; set; } = "";
    public string RefKind { get; set; } = "";

    // Table Type metadata
    public string RowType { get; set; } = "";
    public string RowKind { get; set; } = "";
    public string AccessMode { get; set; } = "";
    public string KeyDef { get; set; } = "";
    public string KeyKind { get; set; } = "";

    // Table technical settings & indexes
    public string TabArt { get; set; } = "";
    public string TabKat { get; set; } = "";
    public string BufAllow { get; set; } = "";
    public string ExClass { get; set; } = "";
    public List<DdicIndex> Indexes { get; set; } = new();

    public string Ddl { get; set; } = "";
    public string RawXml { get; set; } = "";
    public string FilePath { get; set; } = "";
}

public sealed record GitHubRepoItem(
    string FullName,
    string Owner,
    string Repo,
    string DefaultBranch,
    bool IsLocal
)
{
    public string DisplayLabel => IsLocal
        ? $"LOCAL: {Repo} (SQLite 3)"
        : $"{FullName}{(Repo == "abap-ado-transport-sync" ? " ★" : "")}";
}

public sealed record SqlQueryResult(
    List<string> Columns,
    List<Dictionary<string, string>> Rows,
    string Message,
    string? Error
);

public sealed record AbapExecStep(
    int Id,
    int Line,
    string Statement,
    int SySubrc,
    int SyTabix,
    Dictionary<string, string> Locals
);

public sealed record AbapExecResult(
    bool Ok,
    double DurationMs,
    string? Returning,
    Dictionary<string, string> Locals,
    Dictionary<string, List<Dictionary<string, string>>> Tables,
    List<string> WriteOutput,
    List<string> SqlTrace,
    List<AbapExecStep> Trace,
    int SySubrc,
    int SyDbcnt,
    string? Error
);

public sealed record AbapUnitResult(
    string Method,
    bool Passed,
    double DurationMs,
    string Message
);

public sealed class FunctionModule
{
    public string Name { get; set; } = "";
    public string FunctionGroup { get; set; } = "";
    public string Description { get; set; } = "";
    public List<AbapParam> Parameters { get; set; } = new();
    public List<string> Exceptions { get; set; } = new();
    public string Code { get; set; } = "";
    public string FilePath { get; set; } = "";
}

public sealed record SapMessage(string Number, string Text);

public sealed class MessageClass
{
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public List<SapMessage> Messages { get; set; } = new();
    public string FilePath { get; set; } = "";
}

public sealed record BadiEntry(
    string Name,
    string Kind, // DEF | IMP
    string InterfaceName,
    string ImplClass,
    string Description,
    string FilePath
);

public sealed class SapRepositoryModel
{
    public Dictionary<string, AbapObject> Oo { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, DdicObject> Ddic { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, FunctionModule> Functions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, MessageClass> Messages { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<BadiEntry> Badis { get; set; } = new();
    public Dictionary<string, string> FileMap { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string? SandboxSeedJson { get; set; }
}
