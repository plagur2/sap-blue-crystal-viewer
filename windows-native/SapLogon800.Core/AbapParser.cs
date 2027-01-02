using System.Text.RegularExpressions;

namespace SapLogon800.Core;

public static class AbapParser
{
    public static readonly string[] SupportedSuffixes =
    {
        ".clas.abap", ".clas.xml", ".intf.abap", ".intf.xml",
        ".prog.abap", ".prog.xml", ".tabl.xml", ".tabl.asdbtab",
        ".stru.asstruc", ".dtel.xml", ".doma.xml", ".ttyp.xml",
        ".ddls.asddls", ".fugr.xml", ".msag.xml", ".abap",
        "hana-seed.json", ".sap-sandbox.json"
    };

    public static SapRepositoryModel LoadLocalDirectory(string dirPath)
    {
        var fileMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!Directory.Exists(dirPath)) return new SapRepositoryModel();

        foreach (var file in Directory.EnumerateFiles(dirPath, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(dirPath, file).Replace('\\', '/');
            if (rel.StartsWith(".git/", StringComparison.OrdinalIgnoreCase) ||
                rel.StartsWith("dist/", StringComparison.OrdinalIgnoreCase) ||
                rel.StartsWith("target/", StringComparison.OrdinalIgnoreCase) ||
                rel.StartsWith("node_modules/", StringComparison.OrdinalIgnoreCase) ||
                rel.Contains("/bin/", StringComparison.OrdinalIgnoreCase) ||
                rel.Contains("/obj/", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            var low = rel.ToLowerInvariant();
            if (SupportedSuffixes.Any(s => low.EndsWith(s, StringComparison.Ordinal)))
            {
                try
                {
                    fileMap[rel] = File.ReadAllText(file);
                }
                catch
                {
                    // Ignore unreadable files
                }
            }
        }
        return BuildModel(fileMap);
    }

    public static SapRepositoryModel BuildModel(Dictionary<string, string> fileMap)
    {
        var model = new SapRepositoryModel
        {
            FileMap = new Dictionary<string, string>(fileMap, StringComparer.OrdinalIgnoreCase)
        };

        // 1. Parse OO objects (CLAS, INTF, PROG) & sandbox seed
        foreach (var (path, raw) in fileMap)
        {
            var low = path.ToLowerInvariant();
            if (low.EndsWith(".clas.abap") || low.EndsWith(".intf.abap") || low.EndsWith(".prog.abap"))
            {
                var xmlPath = path[..^5] + ".xml";
                fileMap.TryGetValue(xmlPath, out var xmlStr);
                var obj = ParseOoObject(path, raw, xmlStr ?? "");
                model.Oo[obj.Name] = obj;
            }
            else if (low.EndsWith("hana-seed.json") || low.EndsWith(".sap-sandbox.json"))
            {
                model.SandboxSeedJson = raw;
            }
        }

        // 2. Parse SE11 DDIC objects
        foreach (var (path, text) in fileMap)
        {
            var low = path.ToLowerInvariant();
            if (low.EndsWith(".tabl.xml"))
            {
                var name = XmlTag(text, "TABNAME").ToUpperInvariant();
                if (string.IsNullOrEmpty(name)) continue;
                var isStru = XmlTag(text, "TABCLASS").Equals("INTTAB", StringComparison.OrdinalIgnoreCase);
                var ddlPath = path.Replace(".tabl.xml", isStru ? ".stru.asstruc" : ".tabl.asdbtab", StringComparison.OrdinalIgnoreCase);

                var fields = new List<DdicField>();
                foreach (var b in XmlBlocks(text, "DD03P"))
                {
                    var fn = XmlTag(b, "FIELDNAME").ToUpperInvariant();
                    if (string.IsNullOrEmpty(fn)) continue;
                    int.TryParse(XmlTag(b, "LENG"), out var len);
                    fields.Add(new DdicField(
                        fn,
                        XmlTag(b, "KEYFLAG").Equals("X", StringComparison.OrdinalIgnoreCase),
                        XmlTag(b, "NOTNULL").Equals("X", StringComparison.OrdinalIgnoreCase),
                        XmlTag(b, "ROLLNAME").ToUpperInvariant(),
                        XmlTag(b, "COMPTYPE").ToUpperInvariant(),
                        XmlTag(b, "DATATYPE").ToUpperInvariant(),
                        len,
                        XmlTag(b, "DDTEXT")
                    ));
                }

                var idxFields = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
                foreach (var b in XmlBlocks(text, "DD17V"))
                {
                    var iname = XmlTag(b, "INDEXNAME").ToUpperInvariant();
                    var fname = XmlTag(b, "FIELDNAME").ToUpperInvariant();
                    if (!string.IsNullOrEmpty(iname) && !string.IsNullOrEmpty(fname))
                    {
                        if (!idxFields.TryGetValue(iname, out var list))
                            idxFields[iname] = list = new List<string>();
                        list.Add(fname);
                    }
                }
                var indexes = new List<DdicIndex>();
                foreach (var b in XmlBlocks(text, "DD12V"))
                {
                    var iname = XmlTag(b, "INDEXNAME").ToUpperInvariant();
                    if (string.IsNullOrEmpty(iname)) continue;
                    idxFields.TryGetValue(iname, out var fList);
                    indexes.Add(new DdicIndex(iname, XmlTag(b, "DDTEXT"), fList ?? new List<string>()));
                }

                fileMap.TryGetValue(ddlPath, out var ddl);
                model.Ddic[name] = new DdicObject
                {
                    Name = name,
                    Kind = isStru ? "STRU" : "TABL",
                    Description = XmlTag(text, "DDTEXT"),
                    DeliveryClass = XmlTag(text, "CONTFLAG"),
                    Fields = fields,
                    Datatype = isStru ? "STRU" : "TRANSP",
                    TabArt = XmlTag(text, "TABART"),
                    TabKat = XmlTag(text, "TABKAT"),
                    BufAllow = XmlTag(text, "BUFALLOW"),
                    ExClass = XmlTag(text, "EXCLASS"),
                    Indexes = indexes,
                    Ddl = ddl ?? "",
                    RawXml = text,
                    FilePath = path
                };
            }
            else if (low.EndsWith(".dtel.xml"))
            {
                var name = XmlTag(text, "ROLLNAME").ToUpperInvariant();
                if (string.IsNullOrEmpty(name)) continue;
                int.TryParse(XmlTag(text, "LENG"), out var len);
                int.TryParse(XmlTag(text, "DECIMALS"), out var dec);
                int.TryParse(XmlTag(text, "OUTPUTLEN"), out var outLen);
                model.Ddic[name] = new DdicObject
                {
                    Name = name,
                    Kind = "DTEL",
                    Description = XmlTag(text, "DDTEXT"),
                    Domain = XmlTag(text, "DOMNAME").ToUpperInvariant(),
                    Datatype = XmlTag(text, "DATATYPE").ToUpperInvariant(),
                    Length = len,
                    Decimals = dec,
                    OutputLen = outLen,
                    Lowercase = XmlTag(text, "LOWERCASE").Equals("X", StringComparison.OrdinalIgnoreCase),
                    ScrTextS = XmlTag(text, "SCRTEXT_S"),
                    ScrTextM = XmlTag(text, "SCRTEXT_M"),
                    ScrTextL = XmlTag(text, "SCRTEXT_L"),
                    RepText = XmlTag(text, "REPTEXT"),
                    ScrLen1 = XmlTag(text, "SCRLEN1"),
                    ScrLen2 = XmlTag(text, "SCRLEN2"),
                    ScrLen3 = XmlTag(text, "SCRLEN3"),
                    HeadLen = XmlTag(text, "HEADLEN"),
                    RefKind = XmlTag(text, "REFKIND"),
                    RawXml = text,
                    FilePath = path
                };
            }
            else if (low.EndsWith(".doma.xml"))
            {
                var name = XmlTag(text, "DOMNAME").ToUpperInvariant();
                if (string.IsNullOrEmpty(name)) continue;
                var dd01v = XmlBlocks(text, "DD01V").FirstOrDefault() ?? text;
                var fvs = XmlBlocks(text, "DD07V")
                    .Select(b => new DdicFixedValue(XmlTag(b, "DOMVALUE_L"), XmlTag(b, "DOMVALUE_H"), XmlTag(b, "DDTEXT")))
                    .ToList();
                int.TryParse(XmlTag(dd01v, "LENG"), out var len);
                int.TryParse(XmlTag(dd01v, "DECIMALS"), out var dec);
                int.TryParse(XmlTag(dd01v, "OUTPUTLEN"), out var outLen);
                model.Ddic[name] = new DdicObject
                {
                    Name = name,
                    Kind = "DOMA",
                    Description = XmlTag(dd01v, "DDTEXT"),
                    Datatype = XmlTag(dd01v, "DATATYPE").ToUpperInvariant(),
                    Length = len,
                    Decimals = dec,
                    OutputLen = outLen,
                    Lowercase = XmlTag(dd01v, "LOWERCASE").Equals("X", StringComparison.OrdinalIgnoreCase),
                    SignFlag = XmlTag(dd01v, "SIGNFLAG").Equals("X", StringComparison.OrdinalIgnoreCase),
                    ValueTable = XmlTag(dd01v, "ENTITYTAB").ToUpperInvariant(),
                    FixedValues = fvs,
                    RawXml = text,
                    FilePath = path
                };
            }
            else if (low.EndsWith(".ttyp.xml"))
            {
                var name = XmlTag(text, "TYPENAME").ToUpperInvariant();
                if (string.IsNullOrEmpty(name)) continue;
                var rowType = XmlTag(text, "ROWTYPE").ToUpperInvariant();
                var dt = XmlTag(text, "DATATYPE").ToUpperInvariant();
                model.Ddic[name] = new DdicObject
                {
                    Name = name,
                    Kind = "TTYP",
                    Description = XmlTag(text, "DDTEXT"),
                    Domain = rowType,
                    Datatype = string.IsNullOrEmpty(dt) ? "TTYP" : dt,
                    RowType = rowType,
                    RowKind = XmlTag(text, "ROWKIND").ToUpperInvariant(),
                    AccessMode = XmlTag(text, "ACCESSMODE").ToUpperInvariant(),
                    KeyDef = XmlTag(text, "KEYDEF").ToUpperInvariant(),
                    KeyKind = XmlTag(text, "KEYKIND").ToUpperInvariant(),
                    RawXml = text,
                    FilePath = path
                };
            }
            else if (low.EndsWith(".ddls.asddls"))
            {
                var fname = Path.GetFileName(path);
                var name = fname.Split('.').FirstOrDefault()?.ToUpperInvariant() ?? "ZCDS";
                model.Ddic[name] = new DdicObject
                {
                    Name = name,
                    Kind = "DDLS",
                    Description = "CDS Data Definition",
                    Datatype = "DDLS",
                    Ddl = text,
                    FilePath = path
                };
            }
        }

        // 2b. Resolve inherited DDIC types/lengths/descriptions
        foreach (var d in model.Ddic.Values.Where(x => x.Kind == "DTEL"))
        {
            if (!string.IsNullOrEmpty(d.Domain) && model.Ddic.TryGetValue(d.Domain, out var dom))
            {
                if (string.IsNullOrEmpty(d.Datatype)) d.Datatype = dom.Datatype;
                if (d.Length == 0) d.Length = dom.Length;
                if (d.Decimals == 0) d.Decimals = dom.Decimals;
                if (d.OutputLen == 0) d.OutputLen = dom.OutputLen;
            }
        }
        foreach (var d in model.Ddic.Values.Where(x => x.Kind is "TABL" or "STRU"))
        {
            var resolved = new List<DdicField>(d.Fields.Count);
            foreach (var f in d.Fields)
            {
                var dt = f.Datatype;
                var ln = f.Length;
                var desc = f.Description;
                if (!string.IsNullOrEmpty(f.Rollname) && model.Ddic.TryGetValue(f.Rollname, out var rf))
                {
                    if (string.IsNullOrEmpty(dt)) dt = string.IsNullOrEmpty(rf.Datatype) ? rf.Kind : rf.Datatype;
                    if (ln == 0) ln = rf.Length;
                    if (string.IsNullOrEmpty(desc)) desc = rf.Description;
                }
                resolved.Add(f with { Datatype = dt, Length = ln, Description = desc });
            }
            d.Fields = resolved;
        }

        // 3. Parse Function Modules (.fugr.*.abap) and Message Classes (.msag.xml)
        var fmRx = new Regex(@"^\s*FUNCTION\s+([a-zA-Z0-9_/]+)\s*\.", RegexOptions.IgnoreCase | RegexOptions.Multiline);
        foreach (var (path, text) in fileMap)
        {
            var low = path.ToLowerInvariant();
            if (low.Contains(".fugr.") && low.EndsWith(".abap"))
            {
                var fname = Path.GetFileName(path);
                var fg = fname.Split('.').FirstOrDefault()?.ToUpperInvariant() ?? "ZFUGR";
                var m = fmRx.Match(text);
                if (m.Success)
                {
                    var fmName = m.Groups[1].Value.Trim().ToUpperInvariant();
                    if (!string.IsNullOrEmpty(fmName))
                    {
                        var (pars, excs) = ParseFunctionSignature(text);
                        model.Functions[fmName] = new FunctionModule
                        {
                            Name = fmName,
                            FunctionGroup = fg,
                            Description = $"Function Module in {fg}",
                            Parameters = pars,
                            Exceptions = excs,
                            Code = text,
                            FilePath = path
                        };
                    }
                }
            }
            else if (low.EndsWith(".msag.xml"))
            {
                var arbgb = XmlTag(text, "ARBGB").ToUpperInvariant();
                if (string.IsNullOrEmpty(arbgb)) continue;
                var msgs = XmlBlocks(text, "T100")
                    .Select(b => new SapMessage(XmlTag(b, "MSGNR"), XmlTag(b, "TEXT")))
                    .Where(x => !string.IsNullOrEmpty(x.Number))
                    .OrderBy(x => x.Number, StringComparer.Ordinal)
                    .ToList();
                model.Messages[arbgb] = new MessageClass
                {
                    Name = arbgb,
                    Description = XmlTag(text, "STEXT"),
                    Messages = msgs,
                    FilePath = path
                };
            }
        }

        // 4. Discover BAdI Definitions & Implementations
        foreach (var obj in model.Oo.Values.OrderBy(x => x.Name, StringComparer.Ordinal))
        {
            var lowPath = obj.FilePath.ToLowerInvariant();
            if (obj.Kind == "INTF" && (obj.Name.Contains("BADI") || obj.Name.StartsWith("IF_EX_") || lowPath.Contains("/badi/")))
            {
                model.Badis.Add(new BadiEntry(
                    obj.Name, "DEF", obj.Name, "",
                    string.IsNullOrEmpty(obj.Description) ? "BAdI Definition Interface" : obj.Description,
                    obj.FilePath));
            }
            else if (obj.Kind == "CLAS")
            {
                var badiIntf = obj.Interfaces.FirstOrDefault(i => i.Contains("BADI") || i.StartsWith("IF_EX_"));
                if (badiIntf != null || obj.Name.Contains("_IM_") || lowPath.Contains("/badi/"))
                {
                    model.Badis.Add(new BadiEntry(
                        obj.Name, "IMP",
                        badiIntf ?? obj.Interfaces.FirstOrDefault() ?? "IF_BADI_INTERFACE",
                        obj.Name,
                        string.IsNullOrEmpty(obj.Description) ? "BAdI Implementation Class" : obj.Description,
                        obj.FilePath));
                }
            }
        }

        // 5. Discover inline MESSAGE references if no .msag.xml exists
        if (model.Messages.Count == 0)
        {
            var msgRx = new Regex(@"MESSAGE\s+[EWIASX](\d{3})\(([A-Z0-9_/]+)\)", RegexOptions.IgnoreCase);
            var scanned = new Dictionary<string, Dictionary<string, string>>(StringComparer.OrdinalIgnoreCase);
            foreach (var obj in model.Oo.Values)
            {
                foreach (var line in obj.FullSource.Replace("\r\n", "\n").Split('\n'))
                {
                    var m = msgRx.Match(line);
                    if (m.Success)
                    {
                        var nr = m.Groups[1].Value;
                        var cls = m.Groups[2].Value.ToUpperInvariant();
                        if (!scanned.TryGetValue(cls, out var mp))
                            scanned[cls] = mp = new Dictionary<string, string>();
                        mp[nr] = line.Trim();
                    }
                }
            }
            foreach (var (cls, mp) in scanned)
            {
                var msgs = mp.Keys.OrderBy(k => k, StringComparer.Ordinal).Select(k => new SapMessage(k, mp[k])).ToList();
                model.Messages[cls] = new MessageClass
                {
                    Name = cls,
                    Description = "Scanned from ABAP MESSAGE statements",
                    Messages = msgs,
                    FilePath = "(scanned)"
                };
            }
        }

        return model;
    }

    public static AbapObject ParseOoObject(string path, string raw, string xmlStr)
    {
        var low = path.ToLowerInvariant();
        var kind = low.EndsWith(".intf.abap") ? "INTF" : (low.EndsWith(".prog.abap") ? "PROG" : "CLAS");
        var fname = Path.GetFileName(path);
        var name = (fname.Split('.').FirstOrDefault() ?? "ZOBJ").ToUpperInvariant();
        var comps = path.Replace('\\', '/').Split('/');
        var folder = comps.Length >= 3 ? comps[1] : "src";
        var desc = XmlTag(xmlStr, "DESCRIPT");
        if (string.IsNullOrEmpty(desc)) desc = XmlTag(xmlStr, "TEXT");

        if (kind == "PROG")
        {
            return new AbapObject
            {
                Name = name,
                Kind = "PROG",
                Folder = folder,
                Description = string.IsNullOrEmpty(desc) ? "ABAP Program" : desc,
                FullSource = raw,
                FilePath = path
            };
        }

        var defCode = raw;
        var implCode = "";
        if (kind == "CLAS")
        {
            var implMatch = Regex.Match(raw, @"^\s*CLASS\s+\S+\s+IMPLEMENTATION\s*\.", RegexOptions.IgnoreCase | RegexOptions.Multiline);
            if (implMatch.Success)
            {
                defCode = raw[..implMatch.Index];
                implCode = raw[implMatch.Index..];
            }
        }

        var superclass = "";
        var superMatch = Regex.Match(defCode, @"INHERITING\s+FROM\s+([a-zA-Z0-9_/]+)", RegexOptions.IgnoreCase);
        if (superMatch.Success) superclass = superMatch.Groups[1].Value.ToUpperInvariant();

        var interfaces = new List<string>();
        var attributes = new List<AbapAttribute>();
        var methods = new List<AbapMethod>();
        var vis = "Public";

        foreach (var stmt in SplitStatements(defCode))
        {
            var up = stmt.ToUpperInvariant();
            if (up.StartsWith("PUBLIC SECTION")) { vis = "Public"; continue; }
            if (up.StartsWith("PROTECTED SECTION")) { vis = "Protected"; continue; }
            if (up.StartsWith("PRIVATE SECTION")) { vis = "Private"; continue; }

            if (up.StartsWith("INTERFACES "))
            {
                var iname = stmt[11..].Trim().ToUpperInvariant();
                if (!string.IsNullOrEmpty(iname)) interfaces.Add(iname);
            }
            else if (up.StartsWith("DATA ") || up.StartsWith("CLASS-DATA ") || up.StartsWith("CONSTANTS "))
            {
                var lvl = up.StartsWith("CONSTANTS ") ? "Constant"
                    : (up.StartsWith("CLASS-DATA ") ? "Static Attribute" : "Instance Attribute");
                var parts = stmt.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length >= 4)
                {
                    var aname = parts[1].Replace(":", "").ToUpperInvariant();
                    var tname = parts[3].ToUpperInvariant();
                    attributes.Add(new AbapAttribute(aname, lvl, vis, tname, ""));
                }
            }
            else if (up.StartsWith("METHODS ") || up.StartsWith("CLASS-METHODS "))
            {
                var lvl = up.StartsWith("CLASS-METHODS ") ? "Static Method" : "Instance Method";
                var body = Regex.Replace(stmt, @"^(CLASS-METHODS|METHODS)\s+", "", RegexOptions.IgnoreCase);
                var toks = body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (toks.Length > 0)
                {
                    var mname = toks[0].ToUpperInvariant();
                    var (pars, excs) = ParseMethodSignature(body);
                    methods.Add(new AbapMethod
                    {
                        Name = mname,
                        Level = lvl,
                        Visibility = vis,
                        Parameters = pars,
                        Exceptions = excs
                    });
                }
            }
        }

        // Extract METHOD ... ENDMETHOD bodies
        var implMap = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        string? curM = null;
        var buf = new List<string>();
        foreach (var line in implCode.Replace("\r\n", "\n").Split('\n'))
        {
            var t = line.Trim();
            if (t.StartsWith("METHOD ", StringComparison.OrdinalIgnoreCase) && t.EndsWith('.'))
            {
                curM = t[7..^1].Trim().ToUpperInvariant();
                buf = new List<string> { line };
            }
            else if (curM != null)
            {
                buf.Add(line);
                if (t.Equals("ENDMETHOD.", StringComparison.OrdinalIgnoreCase))
                {
                    implMap[curM] = string.Join("\n", buf);
                    curM = null;
                    buf = new List<string>();
                }
            }
        }

        foreach (var m in methods)
        {
            if (implMap.TryGetValue(m.Name, out var body))
            {
                m.Code = body;
                implMap.Remove(m.Name);
            }
        }
        foreach (var (mname, body) in implMap.OrderBy(kv => kv.Key, StringComparer.Ordinal))
        {
            methods.Add(new AbapMethod
            {
                Name = mname,
                Level = "Instance Method",
                Visibility = "Public",
                Description = "Interface implementation",
                Code = body
            });
        }

        return new AbapObject
        {
            Name = name,
            Kind = kind,
            Folder = folder,
            Description = desc,
            Superclass = superclass,
            Interfaces = interfaces,
            Attributes = attributes,
            Methods = methods,
            FullSource = raw,
            FilePath = path
        };
    }

    public static (List<AbapParam> Params, List<string> Exceptions) ParseMethodSignature(string sig)
    {
        var outParams = new List<AbapParam>();
        var excs = new List<string>();
        var curKind = "";
        var paramRx = new Regex(@"^(?:VALUE|REFERENCE)?\(?\s*([a-zA-Z0-9_]+)\s*\)?\s+(TYPE\s+REF\s+TO|TYPE|LIKE)\s+([^\s]+)", RegexOptions.IgnoreCase);

        foreach (var rawLine in sig.Replace("\r\n", "\n").Split('\n'))
        {
            var line = rawLine.Trim();
            var up = line.ToUpperInvariant();
            foreach (var k in new[] { "IMPORTING", "EXPORTING", "CHANGING", "RETURNING", "RAISING" })
            {
                if (up.StartsWith(k)) curKind = k;
            }
            if (string.IsNullOrEmpty(curKind)) continue;

            if (curKind == "RAISING")
            {
                var clean = Regex.Replace(line, @"^RAISING\s+", "", RegexOptions.IgnoreCase);
                foreach (var tok in clean.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries))
                {
                    var u = tok.ToUpperInvariant().Replace("RESUMABLE(", "").Replace(")", "");
                    if (!string.IsNullOrEmpty(u) && u != "RESUMABLE") excs.Add(u);
                }
                continue;
            }

            var cleanLine = Regex.Replace(line, @"^(IMPORTING|EXPORTING|CHANGING|RETURNING)\s+", "", RegexOptions.IgnoreCase);
            var m = paramRx.Match(cleanLine);
            if (m.Success)
            {
                var pname = m.Groups[1].Value.ToUpperInvariant();
                var typing = m.Groups[2].Value.ToUpperInvariant();
                var tname = m.Groups[3].Value.ToUpperInvariant();
                outParams.Add(new AbapParam(pname, curKind, typing, tname, up.Contains("OPTIONAL") || up.Contains("DEFAULT")));
            }
        }
        return (outParams, excs);
    }

    public static (List<AbapParam> Params, List<string> Exceptions) ParseFunctionSignature(string src)
    {
        var pars = new List<AbapParam>();
        var excs = new List<string>();
        var curKind = "";
        foreach (var raw in src.Replace("\r\n", "\n").Split('\n'))
        {
            var t = raw.Trim();
            if (!t.StartsWith("*\"")) continue;
            var body = t[2..].Trim();
            var up = body.ToUpperInvariant();
            if (up.StartsWith("IMPORTING")) { curKind = "IMPORTING"; continue; }
            if (up.StartsWith("EXPORTING")) { curKind = "EXPORTING"; continue; }
            if (up.StartsWith("CHANGING")) { curKind = "CHANGING"; continue; }
            if (up.StartsWith("TABLES")) { curKind = "TABLES"; continue; }
            if (up.StartsWith("EXCEPTIONS")) { curKind = "EXCEPTIONS"; continue; }
            if (up.StartsWith("----") || string.IsNullOrEmpty(body)) continue;

            if (curKind == "EXCEPTIONS")
            {
                var ex = body.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.ToUpperInvariant() ?? "";
                if (!string.IsNullOrEmpty(ex)) excs.Add(ex);
            }
            else if (!string.IsNullOrEmpty(curKind))
            {
                var cleaned = body.Replace("VALUE(", "", StringComparison.OrdinalIgnoreCase)
                                  .Replace("REFERENCE(", "", StringComparison.OrdinalIgnoreCase)
                                  .Replace(")", "");
                var toks = cleaned.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
                if (toks.Length >= 3)
                {
                    pars.Add(new AbapParam(toks[0].ToUpperInvariant(), curKind, toks[1].ToUpperInvariant(), toks[2].ToUpperInvariant(), up.Contains("OPTIONAL")));
                }
            }
        }
        return (pars, excs);
    }

    public static List<string> SplitStatements(string code)
    {
        var stmts = new List<string>();
        var buf = new List<string>();
        foreach (var raw in code.Replace("\r\n", "\n").Split('\n'))
        {
            var t = raw.Trim();
            if (string.IsNullOrEmpty(t) || t.StartsWith('*') || t.StartsWith('"')) continue;
            buf.Add(t);
            if (t.EndsWith('.'))
            {
                var joined = string.Join("\n", buf);
                stmts.Add(joined[..^1].Trim());
                buf.Clear();
            }
        }
        return stmts;
    }

    public static string XmlTag(string xml, string tag)
    {
        if (string.IsNullOrEmpty(xml)) return "";
        var m = Regex.Match(xml, $@"<{tag}>([\s\S]*?)</{tag}>", RegexOptions.IgnoreCase);
        if (!m.Success) return "";
        return m.Groups[1].Value
            .Replace("&amp;", "&")
            .Replace("&lt;", "<")
            .Replace("&gt;", ">")
            .Trim();
    }

    public static List<string> XmlBlocks(string xml, string tag)
    {
        if (string.IsNullOrEmpty(xml)) return new List<string>();
        var matches = Regex.Matches(xml, $@"<{tag}>([\s\S]*?)</{tag}>", RegexOptions.IgnoreCase);
        var res = new List<string>(matches.Count);
        foreach (Match m in matches) res.Add(m.Groups[1].Value);
        return res;
    }
}
