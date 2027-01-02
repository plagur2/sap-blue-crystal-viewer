using System.Collections.Concurrent;
using System.ComponentModel;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace SapLogon800.Core;

public sealed class NavSnapshot
{
    public SapTCode TCode { get; init; }
    public string Se24InputName { get; init; } = "";
    public bool Se24InObject { get; init; }
    public string Se24Tab { get; init; } = "Methods";
    public string? Se24ActiveMethod { get; init; }
    public string Se24EditorText { get; init; } = "";
    public bool Se24TestMode { get; init; }
    public string Se11InputName { get; init; } = "";
    public bool Se11InObject { get; init; }
    public string Se16TableName { get; init; } = "";
    public bool Se16ShowResults { get; init; }
    public string Se38InputName { get; init; } = "";
    public bool Se38InObject { get; init; }
}

public sealed class SapAppState : INotifyPropertyChanged, IDisposable
{
    private static readonly HttpClient Http = CreateHttpClient();

    private static HttpClient CreateHttpClient()
    {
        var c = new HttpClient { Timeout = TimeSpan.FromSeconds(25) };
        c.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("SapLogon800Windows", "8.0"));
        c.DefaultRequestHeaders.Accept.Add(new MediaTypeWithQualityHeaderValue("application/vnd.github+json"));
        return c;
    }

    public event PropertyChangedEventHandler? PropertyChanged;
    public event Action? StateChanged;
    public event Action<int>? EditorJumpRequested;
    public event Action? OkCodeFocusRequested;

    public NativeSqliteEngine Db { get; }
    public SapRepositoryModel Model { get; set; } = new();

    public SapTCode TCode { get; set; } = SapTCode.Se24;
    public bool IsDarkMode { get; set; }
    public string OkCodeInput { get; set; } = "";
    public string StatusText { get; set; } = "Initializing SAP Logon 800 Native (Windows)...";
    public bool StatusIsError { get; set; }

    public List<GitHubRepoItem> AvailableRepos { get; set; } = new();
    public string SelectedRepoFullName { get; set; } = "plagur2/abap-ado-transport-sync";
    public string? LocalRepoPath { get; set; }

    // SE24 State
    public string Se24InputName { get; set; } = "";
    public bool Se24InObject { get; set; }
    public bool Se24EditMode { get; set; }
    public string Se24Tab { get; set; } = "Methods";
    public string? Se24ActiveMethod { get; set; }
    public string Se24SelectedMethod { get; set; } = "";
    public string Se24MethodSubView { get; set; } = "list"; // list | params | exceptions
    public bool Se24ShowSignature { get; set; } = true;
    public string Se24EditorText { get; set; } = "";
    public string WhereUsedSymbol { get; set; } = "";
    public List<WhereUsedHit> WhereUsedHits { get; set; } = new();
    public bool ShowWhereUsedPanel { get; set; }
    public bool Se24TestMode { get; set; }
    public string Se24TestMethod { get; set; } = "";
    public Dictionary<string, string> Se24TestInputs { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public AbapExecResult? Se24ExecResult { get; set; }
    public bool DebuggerArmed { get; set; }
    public bool Se24DebugActive { get; set; }
    public int Se24DebugStepIdx { get; set; }
    public HashSet<int> Se24Breakpoints { get; set; } = new();
    public List<AbapUnitResult> Se24UnitResults { get; set; } = new();
    public bool ShowUnitTestPanel { get; set; }

    // SE11 State
    public string Se11Radio { get; set; } = "TABL";
    public string Se11InputName { get; set; } = "";
    public bool Se11InObject { get; set; }
    public string Se11Tab { get; set; } = "Fields";

    // SE16N State
    public string Se16TableName { get; set; } = "";
    public string Se16MaxHits { get; set; } = "500";
    public bool Se16ShowResults { get; set; }
    public bool Se16ShowSql { get; set; }
    public bool Se16EditMode { get; set; }
    public Dictionary<string, string> Se16FromFilters { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> Se16ToFilters { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public string Se16SqlText { get; set; } = "SELECT * FROM E070";
    public SqlQueryResult? Se16SqlResult { get; set; }

    // SE38 State
    public string Se38InputName { get; set; } = "";
    public bool Se38InObject { get; set; }
    public bool Se38EditMode { get; set; }
    public string Se38EditorText { get; set; } = "";
    public AbapExecResult? Se38ExecResult { get; set; }

    // SE37 State
    public string Se37InputName { get; set; } = "";
    public bool Se37InObject { get; set; }
    public string Se37Tab { get; set; } = "Source Code";
    public bool Se37EditMode { get; set; }
    public string Se37EditorText { get; set; } = "";
    public bool Se37TestMode { get; set; }
    public Dictionary<string, string> Se37TestInputs { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public AbapExecResult? Se37ExecResult { get; set; }

    // SE91 State
    public string Se91InputName { get; set; } = "";
    public bool Se91InObject { get; set; }

    // SE18 / SE19 State
    public string Se18Tab { get; set; } = "Implementations";

    // SE80 State
    public string Se80Filter { get; set; } = "";
    public string Se80DetailPane { get; set; } = "SE24";
    public string Se80SelectedNode { get; set; } = "";

    public List<NavSnapshot> History { get; } = new();

    public SapAppState(string? dbPath = null, bool autoBootstrap = true)
    {
        var resolvedDb = dbPath ?? Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".sap-logon-800",
            "sap_native.db");
        Db = new NativeSqliteEngine(resolvedDb);

        var envRepo = Environment.GetEnvironmentVariable("SAP_REPO_DIR");
        var defaultCts = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            ".gemini", "antigravity", "scratch", "abap-ado-transport-sync");
        var candidateLocal = !string.IsNullOrWhiteSpace(envRepo) ? envRepo : defaultCts;

        var localItem = new GitHubRepoItem("local/abap-ado-transport-sync", "local", "abap-ado-transport-sync", "local", true);
        var ghCtsItem = new GitHubRepoItem("plagur2/abap-ado-transport-sync", "plagur2", "abap-ado-transport-sync", "main", false);
        AvailableRepos = new List<GitHubRepoItem> { localItem, ghCtsItem };

        if (autoBootstrap)
        {
            if (Directory.Exists(candidateLocal))
            {
                LocalRepoPath = candidateLocal;
                SelectedRepoFullName = localItem.FullName;
                LoadLocalRepo(candidateLocal);
            }
            else
            {
                AvailableRepos = new List<GitHubRepoItem> { ghCtsItem };
                SelectedRepoFullName = ghCtsItem.FullName;
                _ = LoadGitHubRepoAsync("plagur2", "abap-ado-transport-sync", "main");
            }
            _ = FetchAllPlagur2ReposAsync();
        }
    }

    public void Dispose() => Db.Dispose();

    public void NotifyChanged([CallerMemberName] string? prop = null)
    {
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(prop));
        StateChanged?.Invoke();
    }

    public void RequestOkCodeFocus() => OkCodeFocusRequested?.Invoke();

    public string ScreenTitle => TCode switch
    {
        SapTCode.EasyAccess => "SAP Easy Access",
        SapTCode.Se24 => Se24TestMode
            ? $"Test Class {Se24InputName.ToUpperInvariant()} — Execution Environment"
            : Se24ActiveMethod != null
                ? $"Class Builder: {(Se24EditMode ? "Change" : "Display")} Method {Se24InputName.ToUpperInvariant()}=>{Se24ActiveMethod}"
                : Se24InObject
                    ? $"Class Builder: {(Se24EditMode ? "Change" : "Display")} Class {Se24InputName.ToUpperInvariant()}"
                    : "Class Builder: Initial Screen",
        SapTCode.Se11 => Se11InObject
            ? $"Dictionary: Display {(Model.Ddic.TryGetValue(Se11InputName.ToUpperInvariant(), out var d) ? d.Kind : "Object")} {Se11InputName.ToUpperInvariant()}"
            : "ABAP Dictionary: Initial Screen",
        SapTCode.Se16n => Se16ShowResults ? $"General Table Display: {Se16TableName} — ALV Grid" : "General Table Display",
        SapTCode.Se38 => Se38InObject
            ? $"ABAP Editor: {(Se38EditMode ? "Change" : "Display")} Report {Se38InputName.ToUpperInvariant()}"
            : "ABAP Editor: Initial Screen",
        SapTCode.Se37 => Se37TestMode
            ? $"Test Function Module: {Se37InputName.ToUpperInvariant()}"
            : Se37InObject
                ? $"Function Builder: Display {Se37InputName.ToUpperInvariant()}"
                : "Function Builder: Initial Screen",
        SapTCode.Se91 => Se91InObject
            ? $"Message Maintenance: Display Messages ({Se91InputName.ToUpperInvariant()})"
            : "Message Maintenance: Initial Screen",
        SapTCode.Se18 => Se18Tab == "Definitions" ? "BAdI Builder: Definitions (SE18)" : "BAdI Builder: Implementations (SE19)",
        SapTCode.Se09 => "Transport Organizer",
        SapTCode.Se80 => "Object Navigator",
        _ => "SAP Easy Access"
    };

    public void SetStatus(string msg, bool error = false)
    {
        StatusText = msg;
        StatusIsError = error;
        NotifyChanged(nameof(StatusText));
    }

    public void PushHistory()
    {
        History.Add(new NavSnapshot
        {
            TCode = TCode,
            Se24InputName = Se24InputName,
            Se24InObject = Se24InObject,
            Se24Tab = Se24Tab,
            Se24ActiveMethod = Se24ActiveMethod,
            Se24EditorText = Se24EditorText,
            Se24TestMode = Se24TestMode,
            Se11InputName = Se11InputName,
            Se11InObject = Se11InObject,
            Se16TableName = Se16TableName,
            Se16ShowResults = Se16ShowResults,
            Se38InputName = Se38InputName,
            Se38InObject = Se38InObject
        });
        if (History.Count > 60) History.RemoveAt(0);
    }

    public void GoBack()
    {
        if (History.Count > 0)
        {
            var prev = History[^1];
            History.RemoveAt(History.Count - 1);
            TCode = prev.TCode;
            Se24InputName = prev.Se24InputName;
            Se24InObject = prev.Se24InObject;
            Se24Tab = prev.Se24Tab;
            Se24ActiveMethod = prev.Se24ActiveMethod;
            Se24EditorText = prev.Se24EditorText;
            Se24TestMode = prev.Se24TestMode;
            Se11InputName = prev.Se11InputName;
            Se11InObject = prev.Se11InObject;
            Se16TableName = prev.Se16TableName;
            Se16ShowResults = prev.Se16ShowResults;
            Se38InputName = prev.Se38InputName;
            Se38InObject = prev.Se38InObject;
            SetStatus($"Returned to {ScreenTitle}.");
            return;
        }

        if (TCode == SapTCode.Se24)
        {
            if (Se24TestMode) Se24TestMode = false;
            else if (Se24ActiveMethod != null) Se24ActiveMethod = null;
            else if (Se24InObject) Se24InObject = false;
            else TCode = SapTCode.EasyAccess;
        }
        else if (TCode == SapTCode.Se11 && Se11InObject) Se11InObject = false;
        else if (TCode == SapTCode.Se16n && Se16ShowResults) Se16ShowResults = false;
        else if (TCode == SapTCode.Se38 && Se38InObject) Se38InObject = false;
        else if (TCode == SapTCode.Se37)
        {
            if (Se37TestMode) Se37TestMode = false;
            else if (Se37InObject) Se37InObject = false;
            else TCode = SapTCode.EasyAccess;
        }
        else if (TCode == SapTCode.Se91 && Se91InObject) Se91InObject = false;
        else TCode = SapTCode.EasyAccess;

        NotifyChanged();
    }

    public void TriggerExecuteF8()
    {
        switch (TCode)
        {
            case SapTCode.Se24:
                if (Se24TestMode)
                {
                    RunSe24MethodF8();
                }
                else if (Se24InObject && Model.Oo.TryGetValue(Se24InputName.ToUpperInvariant(), out var obj))
                {
                    if (Se24ActiveMethod != null)
                    {
                        Se24TestMethod = Se24ActiveMethod;
                        Se24ExecResult = null;
                        Se24TestMode = true;
                        NotifyChanged();
                    }
                    else
                    {
                        var selM = obj.Methods.FirstOrDefault(m => m.Name == Se24SelectedMethod && !string.IsNullOrEmpty(m.Code))
                                   ?? obj.Methods.FirstOrDefault(m => !string.IsNullOrEmpty(m.Code));
                        if (selM != null)
                        {
                            Se24TestMethod = selM.Name;
                            Se24ExecResult = null;
                            Se24TestMode = true;
                            NotifyChanged();
                        }
                    }
                }
                break;

            case SapTCode.Se38:
                if (Se38InObject)
                {
                    Se38ExecResult = Db.ExecuteAbap(Se38EditorText, new(), Model);
                    SetStatus($"Executed report {Se38InputName.ToUpperInvariant()} (F8).");
                }
                break;

            case SapTCode.Se37:
                if (Se37TestMode)
                {
                    Se37ExecResult = Db.ExecuteAbap(Se37EditorText, Se37TestInputs, Model);
                    SetStatus($"Executed Function Module {Se37InputName.ToUpperInvariant()} (F8).");
                }
                else if (Se37InObject)
                {
                    Se37ExecResult = null;
                    Se37TestMode = true;
                    NotifyChanged();
                }
                break;

            case SapTCode.Se16n:
                ExecuteSe16nQuery();
                break;
        }
    }

    public void ExecuteSe16nQuery()
    {
        if (string.IsNullOrWhiteSpace(Se16TableName)) return;
        int limit = int.TryParse(Se16MaxHits, out var n) && n > 0 ? n : 500;
        var tname = NativeSqliteEngine.SanitizeIdent(Se16TableName);
        var clauses = new List<string>();
        foreach (var (col, fromVal) in Se16FromFilters)
        {
            if (string.IsNullOrWhiteSpace(fromVal)) continue;
            var sc = NativeSqliteEngine.SanitizeIdent(col);
            Se16ToFilters.TryGetValue(col, out var toVal);
            if (!string.IsNullOrWhiteSpace(toVal))
            {
                clauses.Add($"\"{sc}\" >= '{fromVal.Replace("'", "''")}' AND \"{sc}\" <= '{toVal.Replace("'", "''")}'");
            }
            else if (fromVal.Contains('*'))
            {
                clauses.Add($"\"{sc}\" LIKE '{fromVal.Replace("'", "''").Replace('*', '%')}'");
            }
            else
            {
                clauses.Add($"\"{sc}\" = '{fromVal.Replace("'", "''")}'");
            }
        }
        var where = clauses.Count > 0 ? " WHERE " + string.Join(" AND ", clauses) : "";
        var sql = $"SELECT * FROM \"{tname}\"{where} LIMIT {limit}";
        var res = Db.ExecuteSql(sql);
        Se16SqlResult = res;
        Se16ShowResults = true;
        SetStatus(res.Message, res.Error != null);
    }

    public void ExecuteOkCode(string raw)
    {
        var cmd = raw.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(cmd)) return;
        OkCodeInput = "";

        if (cmd == "&SAP_EDIT")
        {
            Se16EditMode = !Se16EditMode;
            SetStatus(Se16EditMode ? "SAP editing function (&SAP_EDIT) is activated in SE16N." : "SAP editing function deactivated.");
            return;
        }
        if (cmd == "/H")
        {
            DebuggerArmed = !DebuggerArmed;
            SetStatus(DebuggerArmed ? "Debugging switched on (/h) — next F8 opens the Native ABAP Debugger." : "Debugging switched off.");
            return;
        }
        if (cmd == "/N")
        {
            TCode = SapTCode.EasyAccess;
            Se24InObject = false; Se24ActiveMethod = null; Se24TestMode = false;
            Se11InObject = false; Se16ShowResults = false; Se38InObject = false;
            History.Clear();
            SetStatus("Exited to SAP Easy Access.");
            return;
        }

        var target = (cmd.StartsWith("/N") || cmd.StartsWith("/O")) ? cmd[2..] : cmd;
        if (target == "SE19")
        {
            PushHistory();
            TCode = SapTCode.Se18;
            Se18Tab = "Implementations";
            SetStatus("Started transaction SE19 (BAdI Implementations).");
            return;
        }
        if (SapTCodeExtensions.TryParseCode(target, out var tx))
        {
            PushHistory();
            TCode = tx;
            if (tx == SapTCode.Se18) Se18Tab = "Definitions";
            Se24InObject = false; Se24ActiveMethod = null; Se24TestMode = false;
            Se11InObject = false; Se16ShowResults = false; Se38InObject = false;
            Se37InObject = false; Se37TestMode = false; Se91InObject = false;
            SetStatus($"Started transaction {tx.ToCode()}.");
        }
        else
        {
            SetStatus($"Transaction {target} does not exist. Try SE24, SE11, SE16N, SE38, SE37, SE91, SE18, SE19, SE09, SE80, or /n.", true);
        }
    }

    public void LoadLocalRepo(string dirPath)
    {
        LocalRepoPath = dirPath;
        var folderName = Path.GetFileName(dirPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
        var fullName = $"local/{folderName}";
        if (!AvailableRepos.Any(r => r.FullName.Equals(fullName, StringComparison.OrdinalIgnoreCase)))
        {
            AvailableRepos.Insert(0, new GitHubRepoItem(fullName, "local", folderName, "local", true));
        }
        SelectedRepoFullName = fullName;
        var parsed = AbapParser.LoadLocalDirectory(dirPath);
        ApplyLoadedModel(parsed, $"LOCAL {folderName}");
    }

    public void ApplyLoadedModel(SapRepositoryModel parsed, string label)
    {
        Model = parsed;
        int seedCount = 0;
        if (!string.IsNullOrEmpty(parsed.SandboxSeedJson))
        {
            seedCount = Db.LoadSeedJson(parsed.SandboxSeedJson);
        }

        var sortedClasses = parsed.Oo.Values
            .Where(o => o.Kind is "CLAS" or "INTF")
            .Select(o => o.Name)
            .OrderBy(n => n, StringComparer.Ordinal)
            .ToList();
        if (string.IsNullOrEmpty(Se24InputName) || !parsed.Oo.ContainsKey(Se24InputName))
            Se24InputName = sortedClasses.FirstOrDefault() ?? "";

        var sortedTables = parsed.Ddic.Values
            .Where(d => d.Kind == "TABL")
            .Select(d => d.Name)
            .OrderBy(n => n, StringComparer.Ordinal)
            .ToList();
        if (string.IsNullOrEmpty(Se11InputName) || !parsed.Ddic.ContainsKey(Se11InputName))
            Se11InputName = sortedTables.FirstOrDefault() ?? parsed.Ddic.Keys.OrderBy(k => k, StringComparer.Ordinal).FirstOrDefault() ?? "";

        var dbTables = Db.ListTableNames();
        if (string.IsNullOrEmpty(Se16TableName) || !dbTables.Contains(Se16TableName, StringComparer.OrdinalIgnoreCase))
            Se16TableName = dbTables.FirstOrDefault(t => t.StartsWith("Z", StringComparison.OrdinalIgnoreCase)) ?? dbTables.FirstOrDefault() ?? "";

        var progs = parsed.Oo.Values.Where(o => o.Kind == "PROG").Select(o => o.Name).OrderBy(n => n, StringComparer.Ordinal).ToList();
        Se38InputName = progs.FirstOrDefault() ?? "";
        Se37InputName = parsed.Functions.Keys.OrderBy(k => k, StringComparer.Ordinal).FirstOrDefault() ?? "";
        Se91InputName = parsed.Messages.Keys.OrderBy(k => k, StringComparer.Ordinal).FirstOrDefault() ?? "";

        SetStatus($"Connected to {label}: {parsed.Oo.Count} OO, {parsed.Ddic.Count} DDIC, {parsed.Functions.Count} FMs, {parsed.Badis.Count} BAdIs, {seedCount} SQLite tables (SQLite {Db.SqliteVersion}).");
    }

    public async Task SelectRepoAsync(string fullName)
    {
        SelectedRepoFullName = fullName;
        var item = AvailableRepos.FirstOrDefault(r => r.FullName.Equals(fullName, StringComparison.OrdinalIgnoreCase));
        if (item == null) return;
        Se24InObject = false; Se24ActiveMethod = null; Se24TestMode = false; Se11InObject = false;
        if (item.IsLocal && !string.IsNullOrEmpty(LocalRepoPath))
        {
            LoadLocalRepo(LocalRepoPath);
        }
        else
        {
            await LoadGitHubRepoAsync(item.Owner, item.Repo, item.DefaultBranch);
        }
    }

    public async Task FetchAllPlagur2ReposAsync()
    {
        try
        {
            var json = await Http.GetStringAsync("https://api.github.com/users/plagur2/repos?per_page=100&sort=updated");
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return;
            var fetched = new List<GitHubRepoItem>();
            foreach (var r in doc.RootElement.EnumerateArray())
            {
                var fn = r.TryGetProperty("full_name", out var fnEl) ? fnEl.GetString() : null;
                var name = r.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
                var owner = r.TryGetProperty("owner", out var oEl) && oEl.TryGetProperty("login", out var lEl) ? lEl.GetString() : null;
                var br = r.TryGetProperty("default_branch", out var bEl) ? (bEl.GetString() ?? "main") : "main";
                if (!string.IsNullOrEmpty(fn) && !string.IsNullOrEmpty(name) && !string.IsNullOrEmpty(owner))
                    fetched.Add(new GitHubRepoItem(fn, owner, name, br, false));
            }
            var list = new List<GitHubRepoItem>();
            if (!string.IsNullOrEmpty(LocalRepoPath))
            {
                var folder = Path.GetFileName(LocalRepoPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                list.Add(new GitHubRepoItem($"local/{folder}", "local", folder, "local", true));
            }
            fetched.Sort((a, b) =>
            {
                if (a.Repo == "abap-ado-transport-sync") return -1;
                if (b.Repo == "abap-ado-transport-sync") return 1;
                return string.Compare(a.FullName, b.FullName, StringComparison.OrdinalIgnoreCase);
            });
            list.AddRange(fetched);
            if (list.Count > 0)
            {
                AvailableRepos = list;
                NotifyChanged(nameof(AvailableRepos));
            }
        }
        catch
        {
            // Offline or rate-limited — keep defaults
        }
    }

    public async Task LoadGitHubRepoAsync(string owner, string repo, string branch)
    {
        SetStatus($"Loading {owner}/{repo}@{branch} from GitHub...");
        try
        {
            var treeJson = await Http.GetStringAsync($"https://api.github.com/repos/{owner}/{repo}/git/trees/{branch}?recursive=1");
            using var doc = JsonDocument.Parse(treeJson);
            if (!doc.RootElement.TryGetProperty("tree", out var treeEl) || treeEl.ValueKind != JsonValueKind.Array)
            {
                SetStatus($"Could not read tree for {owner}/{repo}@{branch}.", true);
                return;
            }
            var paths = new List<string>();
            foreach (var item in treeEl.EnumerateArray())
            {
                if (item.TryGetProperty("type", out var tEl) && tEl.GetString() == "blob" &&
                    item.TryGetProperty("path", out var pEl))
                {
                    var p = pEl.GetString() ?? "";
                    var low = p.ToLowerInvariant();
                    if (AbapParser.SupportedSuffixes.Any(s => low.EndsWith(s, StringComparison.Ordinal)))
                        paths.Add(p);
                }
            }
            var fileMap = new ConcurrentDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            using var sem = new SemaphoreSlim(12);
            var tasks = paths.Select(async p =>
            {
                await sem.WaitAsync();
                try
                {
                    var rawUrl = $"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{p}";
                    var txt = await Http.GetStringAsync(rawUrl);
                    fileMap[p] = txt;
                }
                catch { }
                finally { sem.Release(); }
            });
            await Task.WhenAll(tasks);

            var parsed = AbapParser.BuildModel(new Dictionary<string, string>(fileMap, StringComparer.OrdinalIgnoreCase));
            ApplyLoadedModel(parsed, $"{owner}/{repo}@{branch}");
        }
        catch (Exception ex)
        {
            SetStatus($"GitHub error: {ex.Message}", true);
        }
    }

    public void OpenSe24Object(bool edit)
    {
        var key = Se24InputName.Trim().ToUpperInvariant();
        if (!Model.Oo.TryGetValue(key, out var obj))
        {
            SetStatus($"Class/Interface {key} does not exist in repository.", true);
            return;
        }
        PushHistory();
        Se24InputName = obj.Name;
        Se24EditMode = edit;
        Se24InObject = true;
        Se24ActiveMethod = null;
        Se24MethodSubView = "list";
        Se24SelectedMethod = obj.Methods.FirstOrDefault()?.Name ?? "";
        Se24TestMode = false;
        Se24EditorText = obj.FullSource;
        SetStatus($"{(edit ? "Change" : "Display")} {obj.Kind} {obj.Name}.");
    }

    public void OpenSe24Method(AbapMethod m)
    {
        PushHistory();
        Se24ActiveMethod = m.Name;
        Se24EditorText = string.IsNullOrEmpty(m.Code) ? "* Interface declaration — no implementation body." : m.Code;
        SetStatus($"Opened method {Se24InputName}=>{m.Name}.");
    }

    public void SaveActiveSe24Edit()
    {
        var key = Se24InputName.ToUpperInvariant();
        if (!Model.Oo.TryGetValue(key, out var obj)) return;
        if (Se24ActiveMethod != null)
        {
            var m = obj.Methods.FirstOrDefault(x => x.Name.Equals(Se24ActiveMethod, StringComparison.OrdinalIgnoreCase));
            if (m != null)
            {
                var oldCode = m.Code;
                m.Code = Se24EditorText;
                if (!string.IsNullOrEmpty(oldCode))
                    obj.FullSource = obj.FullSource.Replace(oldCode, Se24EditorText, StringComparison.Ordinal);
            }
        }
        else
        {
            obj.FullSource = Se24EditorText;
        }

        if (SelectedRepoFullName.StartsWith("local/", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(LocalRepoPath))
        {
            WriteLocalFileIfConnected(obj.FilePath, obj.FullSource);
            SetStatus($"Saved {obj.FilePath} directly to local filesystem.");
        }
        else
        {
            SetStatus($"Saved changes to {obj.Name} in workspace (ready for F8).");
        }
    }

    public void SaveActiveSe38Edit()
    {
        var key = Se38InputName.ToUpperInvariant();
        if (!Model.Oo.TryGetValue(key, out var obj)) return;
        obj.FullSource = Se38EditorText;
        if (SelectedRepoFullName.StartsWith("local/", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(LocalRepoPath))
        {
            WriteLocalFileIfConnected(obj.FilePath, obj.FullSource);
            SetStatus($"Saved {obj.FilePath} directly to local filesystem.");
        }
        else
        {
            SetStatus($"Saved changes to report {obj.Name} in workspace.");
        }
    }

    /// <summary>
    /// Authentic SAP Forward Navigation: double-click any method, class, interface, table, DDIC type, or local declaration.
    /// </summary>
    public void NavigateToDefinition(string rawSym, string rawQual = "")
    {
        var sym = rawSym.Trim().ToUpperInvariant();
        var qual = rawQual.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(sym)) return;

        // 1. Qualified call: CLASS=>METHOD or CLASS=>ATTR
        if (!string.IsNullOrEmpty(qual) && Model.Oo.TryGetValue(qual, out var targetObj))
        {
            var m = targetObj.Methods.FirstOrDefault(x => x.Name == sym || x.Name.EndsWith("~" + sym, StringComparison.OrdinalIgnoreCase));
            if (m != null)
            {
                PushHistory();
                TCode = SapTCode.Se24; Se24InputName = targetObj.Name; Se24InObject = true; Se24TestMode = false;
                Se24SelectedMethod = m.Name;
                OpenSe24Method(m);
                SetStatus($"Navigated to {targetObj.Name}=>{m.Name}.");
                return;
            }
            if (targetObj.Attributes.Any(a => a.Name == sym))
            {
                PushHistory();
                TCode = SapTCode.Se24; Se24InputName = targetObj.Name; Se24InObject = true; Se24ActiveMethod = null; Se24Tab = "Attributes";
                SetStatus($"Navigated to attribute {targetObj.Name}=>{sym}.");
                return;
            }
        }

        // 2. Own method or attribute on currently open SE24 class
        if (TCode == SapTCode.Se24 && Model.Oo.TryGetValue(Se24InputName.ToUpperInvariant(), out var curObj))
        {
            var m = curObj.Methods.FirstOrDefault(x => x.Name == sym || x.Name.EndsWith("~" + sym, StringComparison.OrdinalIgnoreCase));
            if (m != null)
            {
                Se24SelectedMethod = m.Name;
                OpenSe24Method(m);
                SetStatus($"Navigated to {curObj.Name}=>{m.Name}.");
                return;
            }
            if (curObj.Attributes.Any(a => a.Name == sym))
            {
                PushHistory();
                Se24ActiveMethod = null; Se24Tab = "Attributes";
                SetStatus($"Navigated to attribute {curObj.Name}=>{sym}.");
                return;
            }
        }

        // 3. Global OO object
        if (Model.Oo.TryGetValue(sym, out var ooObj))
        {
            PushHistory();
            if (ooObj.Kind == "PROG")
            {
                TCode = SapTCode.Se38; Se38InputName = ooObj.Name; Se38EditorText = ooObj.FullSource; Se38InObject = true;
            }
            else
            {
                TCode = SapTCode.Se24; Se24InputName = ooObj.Name; Se24InObject = true; Se24ActiveMethod = null; Se24TestMode = false;
                Se24Tab = ooObj.Methods.Count == 0 ? "Attributes" : "Methods";
                Se24SelectedMethod = ooObj.Methods.FirstOrDefault()?.Name ?? "";
                Se24EditorText = ooObj.FullSource;
            }
            SetStatus($"Opened {ooObj.Kind} {ooObj.Name}.");
            return;
        }

        // 4. SE11 DDIC Object
        if (Model.Ddic.TryGetValue(sym, out var dd))
        {
            PushHistory();
            TCode = SapTCode.Se11; Se11InputName = dd.Name; Se11InObject = true;
            SetStatus($"Opened SE11 {dd.Kind} {dd.Name}.");
            return;
        }

        // 4b. SE37 Function Module or SE91 Message Class
        if (Model.Functions.TryGetValue(sym, out var fm))
        {
            PushHistory();
            TCode = SapTCode.Se37; Se37InputName = fm.Name; Se37EditorText = fm.Code; Se37InObject = true; Se37TestMode = false;
            SetStatus($"Opened Function Module {fm.Name} in SE37.");
            return;
        }
        if (Model.Messages.TryGetValue(sym, out var mc))
        {
            PushHistory();
            TCode = SapTCode.Se91; Se91InputName = mc.Name; Se91InObject = true;
            SetStatus($"Opened Message Class {mc.Name} in SE91.");
            return;
        }

        // 5. Method on any class in repository
        foreach (var obj in Model.Oo.Values.OrderBy(o => o.Name, StringComparer.Ordinal))
        {
            var m = obj.Methods.FirstOrDefault(x => x.Name == sym || x.Name.EndsWith("~" + sym, StringComparison.OrdinalIgnoreCase));
            if (m != null)
            {
                PushHistory();
                TCode = SapTCode.Se24; Se24InputName = obj.Name; Se24InObject = true; Se24TestMode = false;
                Se24SelectedMethod = m.Name;
                OpenSe24Method(m);
                SetStatus($"Navigated to {obj.Name}=>{m.Name}.");
                return;
            }
        }

        // 6. Local SQLite table
        if (Db.ListTableNames().Contains(sym, StringComparer.OrdinalIgnoreCase))
        {
            PushHistory();
            TCode = SapTCode.Se16n; Se16TableName = sym; Se16ShowResults = false;
            SetStatus($"Opened local SQLite table {sym} in SE16N.");
            return;
        }

        // 7a. Local declaration in active editor
        var activeCode = TCode switch
        {
            SapTCode.Se38 => Se38EditorText,
            SapTCode.Se37 => Se37EditorText,
            _ => Se24EditorText
        };
        var lineNo = AbapSyntax.FindLocalDeclarationLine(sym, activeCode);
        if (lineNo.HasValue)
        {
            EditorJumpRequested?.Invoke(lineNo.Value);
            SetStatus($"Navigated to local definition of {sym} at line {lineNo.Value}.");
            return;
        }

        // 7b. Parameters of currently open SE24 method
        if ((TCode == SapTCode.Se24 || (TCode == SapTCode.Se80 && Se80DetailPane == "SE24")) &&
            Model.Oo.TryGetValue(Se24InputName.ToUpperInvariant(), out var curSe24) &&
            Se24ActiveMethod != null)
        {
            var curM = curSe24.Methods.FirstOrDefault(m => m.Name.Equals(Se24ActiveMethod, StringComparison.OrdinalIgnoreCase));
            var param = curM?.Parameters.FirstOrDefault(p => p.Name.Equals(sym, StringComparison.OrdinalIgnoreCase));
            if (param != null)
            {
                Se24ShowSignature = true;
                SetStatus($"Local Parameter {param.Name}: {param.Kind} {param.Typing} {param.TypeName} (shown in Signature).");
                return;
            }
        }

        // 7c. Full source of current SE24 class
        if ((TCode == SapTCode.Se24 || (TCode == SapTCode.Se80 && Se80DetailPane == "SE24")) &&
            Model.Oo.TryGetValue(Se24InputName.ToUpperInvariant(), out var curSe24Full))
        {
            var fullLine = AbapSyntax.FindLocalDeclarationLine(sym, curSe24Full.FullSource);
            if (fullLine.HasValue)
            {
                PushHistory();
                Se24ActiveMethod = null;
                Se24Tab = "Source Code";
                Se24EditorText = curSe24Full.FullSource;
                SetStatus($"Navigated to local definition of {sym} in {curSe24Full.Name} at line {fullLine.Value}.");
                EditorJumpRequested?.Invoke(fullLine.Value);
                return;
            }

            // 7d. Companion local include files (.clas.locals_def.abap / .clas.locals_imp.abap)
            var basePrefix = curSe24Full.FilePath.Replace(".clas.abap", ".clas.locals_", StringComparison.OrdinalIgnoreCase);
            foreach (var (path, content) in Model.FileMap)
            {
                if (!path.StartsWith(basePrefix, StringComparison.OrdinalIgnoreCase)) continue;
                var incLine = AbapSyntax.FindLocalDeclarationLine(sym, content);
                if (incLine.HasValue)
                {
                    PushHistory();
                    Se24ActiveMethod = null;
                    Se24Tab = "Source Code";
                    Se24EditorText = content;
                    SetStatus($"Navigated to {sym} in {Path.GetFileName(path)} at line {incLine.Value}.");
                    EditorJumpRequested?.Invoke(incLine.Value);
                    return;
                }
            }
        }

        SetStatus($"No repository or local definition found for \"{sym}\".");
    }

    public void RunWhereUsed(string symbol)
    {
        var sym = symbol.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(sym)) return;
        var hits = new List<WhereUsedHit>();
        foreach (var obj in Model.Oo.Values.OrderBy(o => o.Name, StringComparer.Ordinal))
        {
            foreach (var m in obj.Methods)
            {
                var lines = m.Code.Replace("\r\n", "\n").Split('\n');
                for (int i = 0; i < lines.Length; i++)
                {
                    if (lines[i].Contains(sym, StringComparison.OrdinalIgnoreCase))
                        hits.Add(new WhereUsedHit(obj.Name, m.Name, i + 1, lines[i].Trim()));
                }
            }
        }
        WhereUsedSymbol = sym;
        WhereUsedHits = hits;
        ShowWhereUsedPanel = true;
        SetStatus($"Where-Used List for {sym}: {hits.Count} hit(s) found.");
    }

    public void PrettyPrintSe24Editor()
    {
        Se24EditorText = AbapSyntax.PrettyPrint(Se24EditorText);
        SetStatus("Pretty Printer applied (keywords uppercased & indentation normalized).");
    }

    public bool CheckSe24Syntax()
    {
        var (ok, msg) = AbapSyntax.CheckSyntax(Se24EditorText);
        SetStatus(msg, !ok);
        return ok;
    }

    public void AddStubMethodToActiveClass(string name, string level, string visibility)
    {
        var key = Se24InputName.ToUpperInvariant();
        var mname = name.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(mname) || !Model.Oo.TryGetValue(key, out var obj)) return;
        if (obj.Methods.Any(m => m.Name.Equals(mname, StringComparison.OrdinalIgnoreCase)))
        {
            SetStatus($"Method {mname} already exists in {obj.Name}.", true);
            return;
        }
        var stub = $"  METHOD {mname.ToLowerInvariant()}.\n    \" TODO: implement {mname.ToLowerInvariant()}\n  ENDMETHOD.";
        obj.Methods.Add(new AbapMethod
        {
            Name = mname,
            Level = level,
            Visibility = visibility,
            Description = "New method",
            Code = stub
        });
        var m = Regex.Match(obj.FullSource, @"^\s*ENDCLASS\s*\.", RegexOptions.IgnoreCase | RegexOptions.Multiline | RegexOptions.RightToLeft);
        if (m.Success)
            obj.FullSource = obj.FullSource.Insert(m.Index, $"\n{stub}\n");
        Se24SelectedMethod = mname;
        SetStatus($"Added method {mname} to {obj.Name}.");
    }

    public void DeleteSelectedMethodFromActiveClass()
    {
        var key = Se24InputName.ToUpperInvariant();
        var mname = Se24SelectedMethod;
        if (string.IsNullOrEmpty(mname) || !Model.Oo.TryGetValue(key, out var obj)) return;
        obj.Methods.RemoveAll(m => m.Name.Equals(mname, StringComparison.OrdinalIgnoreCase));
        Se24SelectedMethod = obj.Methods.FirstOrDefault()?.Name ?? "";
        SetStatus($"Removed method {mname} from {obj.Name} (in workspace).");
    }

    public void CreateNewSe24Object(string rawName, string kind, string description)
    {
        var name = rawName.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(name)) { SetStatus("Enter a class or interface name first.", true); return; }
        if (Model.Oo.ContainsKey(name)) { SetStatus($"Object {name} already exists.", true); return; }
        var low = name.ToLowerInvariant();
        bool isIntf = kind.Equals("INTF", StringComparison.OrdinalIgnoreCase);
        var relPath = isIntf ? $"src/core/{low}.intf.abap" : $"src/core/{low}.clas.abap";
        var xmlPath = isIntf ? $"src/core/{low}.intf.xml" : $"src/core/{low}.clas.xml";
        var src = isIntf
            ? $"INTERFACE {low} PUBLIC.\n  METHODS run\n    RETURNING VALUE(rv_ok) TYPE abap_bool.\nENDINTERFACE.\n"
            : $"CLASS {low} DEFINITION PUBLIC FINAL CREATE PUBLIC.\n  PUBLIC SECTION.\n    METHODS run\n      RETURNING VALUE(rv_msg) TYPE string.\nENDCLASS.\n\nCLASS {low} IMPLEMENTATION.\n  METHOD run.\n    rv_msg = 'Hello from {name}'.\n    WRITE / rv_msg.\n  ENDMETHOD.\nENDCLASS.\n";
        var xml = isIntf
            ? $"<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><VSEOINTERF><CLSNAME>{name}</CLSNAME><LANGU>E</LANGU><DESCRIPT>{description}</DESCRIPT></VSEOINTERF></asx:values></asx:abap></abapGit>\n"
            : $"<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><VSEOCLASS><CLSNAME>{name}</CLSNAME><LANGU>E</LANGU><DESCRIPT>{description}</DESCRIPT></VSEOCLASS></asx:values></asx:abap></abapGit>\n";
        var obj = AbapParser.ParseOoObject(relPath, src, xml);
        Model.Oo[name] = obj;
        Model.FileMap[relPath] = src;
        Model.FileMap[xmlPath] = xml;
        WriteLocalFileIfConnected(relPath, src);
        WriteLocalFileIfConnected(xmlPath, xml);
        Se24InputName = name;
        OpenSe24Object(edit: true);
        SetStatus($"Created {kind} {name} ({relPath}).");
    }

    public void CreateNewSe38Program(string rawName, string description)
    {
        var name = rawName.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(name)) { SetStatus("Enter a program name first.", true); return; }
        if (Model.Oo.ContainsKey(name)) { SetStatus($"Program {name} already exists.", true); return; }
        var low = name.ToLowerInvariant();
        var relPath = $"src/reports/{low}.prog.abap";
        var src = $"REPORT {low}.\n* {description}\n\nSTART-OF-SELECTION.\n  WRITE / 'Report {name} executed on Native SQLite 3'.\n";
        var obj = AbapParser.ParseOoObject(relPath, src, $"<TEXT>{description}</TEXT>");
        Model.Oo[name] = obj;
        Model.FileMap[relPath] = src;
        WriteLocalFileIfConnected(relPath, src);
        Se38InputName = name;
        Se38EditorText = src;
        Se38EditMode = true;
        Se38InObject = true;
        SetStatus($"Created program {name} ({relPath}).");
    }

    public void CreateNewSe11Object(string rawName, string radioKind, string description)
    {
        var name = rawName.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(name)) { SetStatus("Enter a Dictionary object name first.", true); return; }
        if (Model.Ddic.ContainsKey(name)) { SetStatus($"Dictionary object {name} already exists.", true); return; }
        var low = name.ToLowerInvariant();
        string kind, relPath, xml;
        if (radioKind == "DOMA")
        {
            kind = "DOMA";
            relPath = $"src/ddic/domains/{low}.doma.xml";
            xml = $"<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD01V><DOMNAME>{name}</DOMNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000040</LENG><OUTPUTLEN>000040</OUTPUTLEN><DDTEXT>{description}</DDTEXT></DD01V></asx:values></asx:abap></abapGit>\n";
        }
        else if (radioKind == "DATA_TYPE")
        {
            kind = "DTEL";
            relPath = $"src/ddic/data_elements/{low}.dtel.xml";
            xml = $"<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD04V><ROLLNAME>{name}</ROLLNAME><DDLANGUAGE>E</DDLANGUAGE><DATATYPE>CHAR</DATATYPE><LENG>000040</LENG><DDTEXT>{description}</DDTEXT><SCRTEXT_S>{name}</SCRTEXT_S><SCRTEXT_M>{description}</SCRTEXT_M><SCRTEXT_L>{description}</SCRTEXT_L></DD04V></asx:values></asx:abap></abapGit>\n";
        }
        else
        {
            kind = "TABL";
            relPath = $"src/ddic/tables/{low}.tabl.xml";
            xml = $"<?xml version=\"1.0\" encoding=\"utf-8\"?><abapGit version=\"v1.0.0\"><asx:abap xmlns:asx=\"http://www.sap.com/abapxml\" version=\"1.0\"><asx:values><DD02V><TABNAME>{name}</TABNAME><DDLANGUAGE>E</DDLANGUAGE><TABCLASS>TRANSP</TABCLASS><CONTFLAG>A</CONTFLAG><DDTEXT>{description}</DDTEXT></DD02V><DD03P_TABLE><DD03P><FIELDNAME>MANDT</FIELDNAME><KEYFLAG>X</KEYFLAG><NOTNULL>X</NOTNULL><ROLLNAME>MANDT</ROLLNAME><DATATYPE>CLNT</DATATYPE><LENG>000003</LENG></DD03P><DD03P><FIELDNAME>ID</FIELDNAME><KEYFLAG>X</KEYFLAG><NOTNULL>X</NOTNULL><DATATYPE>CHAR</DATATYPE><LENG>000020</LENG></DD03P></DD03P_TABLE></asx:values></asx:abap></abapGit>\n";
            Db.ExecuteSql($"CREATE TABLE IF NOT EXISTS \"{name}\" (\"MANDT\" TEXT, \"ID\" TEXT)");
        }

        WriteLocalFileIfConnected(relPath, xml);
        Model.FileMap[relPath] = xml;
        var rebuilt = AbapParser.BuildModel(Model.FileMap);
        if (rebuilt.Ddic.TryGetValue(name, out var created)) Model.Ddic[name] = created;
        Se11InputName = name;
        Se11InObject = true;
        SetStatus($"Created {kind} {name} ({relPath}).");
    }

    private void WriteLocalFileIfConnected(string relPath, string content)
    {
        if (!SelectedRepoFullName.StartsWith("local/", StringComparison.OrdinalIgnoreCase) || string.IsNullOrEmpty(LocalRepoPath))
            return;
        try
        {
            var target = Path.Combine(LocalRepoPath, relPath.Replace('/', Path.DirectorySeparatorChar));
            var dir = Path.GetDirectoryName(target);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(target, content);
        }
        catch { }
    }

    public void RunSe24MethodF8()
    {
        var key = Se24InputName.ToUpperInvariant();
        if (!Model.Oo.TryGetValue(key, out var obj))
        {
            SetStatus("Select a class first.", true);
            return;
        }
        var m = obj.Methods.FirstOrDefault(x => x.Name.Equals(Se24TestMethod, StringComparison.OrdinalIgnoreCase));
        if (m == null)
        {
            SetStatus("Select a method to execute.", true);
            return;
        }
        var res = Db.ExecuteAbap(m.Code, Se24TestInputs, Model, obj.Name);
        Se24ExecResult = res;
        if (DebuggerArmed)
        {
            Se24DebugActive = true;
            Se24DebugStepIdx = 0;
            DebuggerArmed = false;
            SetStatus($"New ABAP Debugger (/h) stopped at step 1 of {res.Trace.Count}.");
        }
        else
        {
            SetStatus(
                res.Ok ? $"Executed {obj.Name}=>{m.Name} natively in {res.DurationMs} ms (SQLite {Db.SqliteVersion})." : (res.Error ?? "Execution error"),
                !res.Ok);
        }
    }

    public void RunAbapUnitTestsForActiveClass()
    {
        var key = Se24InputName.ToUpperInvariant();
        if (!Model.Oo.TryGetValue(key, out var obj)) return;
        var testMethods = obj.Methods.Where(m =>
            !string.IsNullOrEmpty(m.Code) &&
            (m.Name.StartsWith("TEST", StringComparison.OrdinalIgnoreCase) ||
             obj.Name.Contains("UNIT_TEST", StringComparison.OrdinalIgnoreCase) ||
             obj.FullSource.Contains("FOR TESTING", StringComparison.OrdinalIgnoreCase)))
            .ToList();
        if (testMethods.Count == 0)
        {
            SetStatus($"No ABAP Unit test methods found in {obj.Name}.", true);
            return;
        }
        var results = new List<AbapUnitResult>();
        foreach (var m in testMethods)
        {
            var res = Db.ExecuteAbap(m.Code, new(), Model, obj.Name);
            results.Add(new AbapUnitResult(m.Name, res.Ok, res.DurationMs, res.Ok ? $"Passed (SY-SUBRC={res.SySubrc})" : (res.Error ?? "Failed")));
        }
        Se24UnitResults = results;
        ShowUnitTestPanel = true;
        int passed = results.Count(r => r.Passed);
        SetStatus($"ABAP Unit ({obj.Name}): {passed}/{results.Count} test(s) passed.", passed < results.Count);
    }
}
