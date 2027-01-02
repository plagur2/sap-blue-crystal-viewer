using System.Text.RegularExpressions;

namespace SapLogon800.Core;

public static class AbapSyntax
{
    public static readonly HashSet<string> Keywords = new(StringComparer.OrdinalIgnoreCase)
    {
        "CLASS","ENDCLASS","INTERFACE","ENDINTERFACE","DEFINITION","IMPLEMENTATION","PUBLIC","PROTECTED","PRIVATE",
        "SECTION","FINAL","CREATE","INHERITING","FROM","INTERFACES","METHODS","CLASS-METHODS","METHOD","ENDMETHOD",
        "DATA","CLASS-DATA","CONSTANTS","TYPES","FIELD-SYMBOLS","IMPORTING","EXPORTING","CHANGING","RETURNING",
        "RAISING","VALUE","REFERENCE","TYPE","REF","TO","LIKE","OPTIONAL","DEFAULT","READ-ONLY","REDEFINITION",
        "FOR","TESTING","IF","ELSEIF","ELSE","ENDIF","CASE","WHEN","OTHERS","ENDCASE","LOOP","AT","INTO","ENDLOOP",
        "WHILE","ENDWHILE","DO","TIMES","ENDDO","TRY","CATCH","CLEANUP","ENDTRY","RAISE","EXCEPTION","NEW","RETURN",
        "CONTINUE","EXIT","CLEAR","APPEND","INSERT","TABLE","MODIFY","DELETE","SELECT","SINGLE","WHERE","AND","OR",
        "NOT","IN","IS","INITIAL","BOUND","SUPPLIED","ORDER","BY","DESCENDING","ASCENDING","APPENDING","ALL","ENTRIES",
        "CALL","FUNCTION","BADI","GET","TIME","STAMP","FIELD","MESSAGE","AUTHORITY-CHECK","OBJECT","ID","DUMMY",
        "SPLIT","READ","REPORT","SORT","COND","SWITCH","CONV","CORRESPONDING","REDUCE","INIT","NEXT","BASE","LINES",
        "OF","WITH","EMPTY","KEY","HASHED","SORTED","STANDARD","UNIQUE","RANGE","SUPER","ME","SY-SUBRC","SY-DBCNT",
        "SY-UNAME","SY-SYSID","SY-DATUM","SY-UZEIT","ABAP_TRUE","ABAP_FALSE","WRITE","ULINE","SKIP","PARAMETERS",
        "START-OF-SELECTION","END-OF-SELECTION","FORM","ENDFORM","PERFORM","SELECT-OPTIONS","TABLES","FUNCTION","ENDFUNCTION"
    };

    private static readonly HashSet<string> DecBefore = new(StringComparer.OrdinalIgnoreCase)
    {
        "ENDIF","ELSEIF","ELSE","ENDLOOP","ENDCASE","WHEN","ENDDO","ENDWHILE","ENDTRY","CATCH","CLEANUP","ENDMETHOD","ENDCLASS","ENDINTERFACE"
    };

    private static readonly HashSet<string> IncAfter = new(StringComparer.OrdinalIgnoreCase)
    {
        "IF","ELSEIF","ELSE","LOOP","CASE","WHEN","DO","WHILE","TRY","CATCH","CLEANUP","METHOD"
    };

    private static readonly Dictionary<string, string> BlockPairs = new(StringComparer.OrdinalIgnoreCase)
    {
        ["IF"] = "ENDIF",
        ["LOOP"] = "ENDLOOP",
        ["CASE"] = "ENDCASE",
        ["TRY"] = "ENDTRY",
        ["DO"] = "ENDDO",
        ["WHILE"] = "ENDWHILE",
        ["METHOD"] = "ENDMETHOD"
    };

    private static readonly HashSet<string> BlockClosers = new(BlockPairs.Values, StringComparer.OrdinalIgnoreCase);

    public static string PrettyPrint(string source)
    {
        int indent = 0;
        var lines = source.Replace("\r\n", "\n").Split('\n');
        var output = new List<string>(lines.Length);

        foreach (var raw in lines)
        {
            var t = raw.Trim();
            if (string.IsNullOrEmpty(t))
            {
                output.Add("");
                continue;
            }
            var first = t.Split(new[] { ' ', '.', '(' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "";
            if (DecBefore.Contains(first)) indent = Math.Max(0, indent - 1);

            var pad = new string(' ', indent * 2);
            if (t.StartsWith('*') || t.StartsWith('"'))
            {
                output.Add(pad + t);
            }
            else
            {
                var tokens = t.Split(' ');
                for (int i = 0; i < tokens.Length; i++)
                {
                    var tok = tokens[i];
                    var bare = tok.Trim('.', ',', '(', ')');
                    if (!tok.StartsWith('\'') && !tok.StartsWith('|') && Keywords.Contains(bare))
                    {
                        tokens[i] = tok.ToUpperInvariant();
                    }
                }
                output.Add(pad + string.Join(' ', tokens));
            }

            if (IncAfter.Contains(first)) indent++;
        }

        return string.Join("\n", output);
    }

    public static (bool Ok, string Message) CheckSyntax(string source)
    {
        var stack = new Stack<(string Open, string ExpectedClose, int Line)>();
        var lines = source.Replace("\r\n", "\n").Split('\n');
        for (int i = 0; i < lines.Length; i++)
        {
            var t = lines[i].Trim();
            if (string.IsNullOrEmpty(t) || t.StartsWith('*') || t.StartsWith('"')) continue;
            var first = t.Split(new[] { ' ', '.', ':', '(' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "";
            if (BlockPairs.TryGetValue(first, out var expected))
            {
                stack.Push((first, expected, i + 1));
            }
            else if (BlockClosers.Contains(first))
            {
                if (stack.Count == 0 || !string.Equals(stack.Peek().ExpectedClose, first, StringComparison.OrdinalIgnoreCase))
                {
                    return (false, $"Syntax error at line {i + 1}: unexpected {first}.");
                }
                stack.Pop();
            }
        }
        if (stack.Count > 0)
        {
            var unclosed = stack.Peek();
            return (false, $"Syntax error at line {unclosed.Line}: unclosed {unclosed.Open} (missing {unclosed.ExpectedClose}).");
        }
        return (true, "Syntax Check (Ctrl+F2): No syntax errors found.");
    }

    public static int? FindLocalDeclarationLine(string symbol, string source)
    {
        if (string.IsNullOrWhiteSpace(symbol) || string.IsNullOrWhiteSpace(source)) return null;
        var esc = Regex.Escape(symbol);
        var patterns = new[]
        {
            $@"^\s*(?:CLASS-)?(?:DATA|CONSTANTS|TYPES|STATICS|PARAMETERS|SELECT-OPTIONS|FIELD-SYMBOLS)\b[:\s]+(?:BEGIN\s+OF\s+)?{esc}\b",
            $@"\b(?:DATA|FINAL|FIELD-SYMBOL)\(\s*{esc}\s*\)",
            $@"^\s*{esc}\s+(?:TYPE|LIKE|VALUE)\b",
            $@"^\s*(?:CLASS|INTERFACE|FORM|METHOD)\s+{esc}\b",
            $@"^\s*(?:CLASS-)?METHODS\s+{esc}\b"
        };
        var lines = source.Replace("\r\n", "\n").Split('\n');
        foreach (var pat in patterns)
        {
            var rx = new Regex(pat, RegexOptions.IgnoreCase);
            for (int idx = 0; idx < lines.Length; idx++)
            {
                var t = lines[idx].Trim();
                if (t.StartsWith('*') || t.StartsWith('"')) continue;
                if (rx.IsMatch(lines[idx])) return idx + 1;
            }
        }
        return null;
    }
}
