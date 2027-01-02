using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using SapLogon800.Core;

namespace SapLogon800.Wpf.Views;

public static class Se38View
{
    public static UIElement Build(SapAppState app, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        if (!app.Se38InObject)
        {
            var root = new StackPanel { Margin = new Thickness(20) };
            var card = new StackPanel();
            card.Children.Add(SapUi.MakeSectionTitle("ABAP Editor: Initial Screen (SE38)", theme));
            var nameBox = SapUi.MakeTextBox(app.Se38InputName, theme, 320, true,
                v => app.Se38InputName = v,
                () => OpenProg(app, false));
            card.Children.Add(SapUi.MakeFieldRow("Program:", nameBox, theme, 120));

            var btns = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(120, 10, 0, 4) };
            btns.Children.Add(SapUi.MakeButton("Display", theme, () => OpenProg(app, false), primary: true));
            btns.Children.Add(new Border { Width = 6 });
            btns.Children.Add(SapUi.MakeButton("Change", theme, () => OpenProg(app, true)));
            btns.Children.Add(new Border { Width = 6 });
            btns.Children.Add(SapUi.MakeButton("Create", theme, () => app.CreateNewSe38Program(app.Se38InputName, "New ABAP Report")));
            card.Children.Add(btns);
            root.Children.Add(SapUi.MakeCard(card, theme));

            var progs = app.Model.Oo.Values.Where(o => o.Kind == "PROG").OrderBy(o => o.Name, StringComparer.Ordinal).ToList();
            root.Children.Add(new Border { Height = 12 });
            var list = new StackPanel();
            list.Children.Add(SapUi.MakeSectionTitle($"Repository Reports ({progs.Count})", theme));
            list.Children.Add(SapUi.MakeTableHeader(theme, ("Program", 260, HorizontalAlignment.Left), ("Description", 440, HorizontalAlignment.Left)));
            for (int i = 0; i < progs.Count; i++)
            {
                var p = progs[i];
                list.Children.Add(SapUi.MakeTableRow(theme, p.Name.Equals(app.Se38InputName, StringComparison.OrdinalIgnoreCase), i % 2 == 0,
                    () => { app.Se38InputName = p.Name; app.NotifyChanged(); },
                    () => { app.Se38InputName = p.Name; OpenProg(app, false); },
                    (p.Name, 260, true, true, theme.Link, HorizontalAlignment.Left),
                    (p.Description, 440, false, false, theme.Muted, HorizontalAlignment.Left)));
            }
            root.Children.Add(SapUi.MakeCard(list, theme, new Thickness(10)));
            return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        }

        var dock = new DockPanel();
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(10, 6, 10, 6) };
        bar.Children.Add(SapUi.MakeButton("← Back (F3)", theme, () => { app.Se38InObject = false; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton(app.Se38EditMode ? "Display Mode" : "Change", theme, () => { app.Se38EditMode = !app.Se38EditMode; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Save (Ctrl+S)", theme, () => app.SaveActiveSe38Edit()));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Execute (F8)", theme, () => app.TriggerExecuteF8(), primary: true));
        var barBorder = new Border { Background = theme.HeaderBrush, BorderBrush = theme.Border, BorderThickness = new Thickness(0, 0, 0, 1), Child = bar };
        DockPanel.SetDock(barBorder, Dock.Top);
        dock.Children.Add(barBorder);

        if (app.Se38ExecResult != null)
        {
            var resSv = new ScrollViewer
            {
                Content = Se24View.BuildExecResultCard(app.Se38ExecResult, theme),
                MaxHeight = 240,
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                Margin = new Thickness(8)
            };
            DockPanel.SetDock(resSv, Dock.Bottom);
            dock.Children.Add(resSv);
        }

        var ed = new AbapCodeEditor();
        ed.Configure(app.Se38EditorText, app.Se38EditMode, app.IsDarkMode, theme);
        ed.SourceChanged += t => app.Se38EditorText = t;
        ed.DoubleClickSymbol += (sym, qual) => app.NavigateToDefinition(sym, qual);
        registerEditor(ed);
        dock.Children.Add(ed);
        return dock;
    }

    private static void OpenProg(SapAppState app, bool edit)
    {
        var key = app.Se38InputName.Trim().ToUpperInvariant();
        if (!app.Model.Oo.TryGetValue(key, out var obj) || obj.Kind != "PROG")
        {
            app.SetStatus($"Program {key} not found.", true);
            return;
        }
        app.PushHistory();
        app.Se38InputName = obj.Name;
        app.Se38EditorText = obj.FullSource;
        app.Se38EditMode = edit;
        app.Se38InObject = true;
        app.Se38ExecResult = null;
        app.SetStatus($"Opened report {obj.Name}.");
    }
}

public static class Se37View
{
    public static UIElement Build(SapAppState app, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        if (!app.Se37InObject)
        {
            var root = new StackPanel { Margin = new Thickness(20) };
            var card = new StackPanel();
            card.Children.Add(SapUi.MakeSectionTitle("Function Builder: Initial Screen (SE37)", theme));
            var box = SapUi.MakeTextBox(app.Se37InputName, theme, 320, true, v => app.Se37InputName = v, () => OpenFm(app));
            card.Children.Add(SapUi.MakeFieldRow("Function Module:", box, theme, 130));
            var btns = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(130, 10, 0, 4) };
            btns.Children.Add(SapUi.MakeButton("Display", theme, () => OpenFm(app), primary: true));
            card.Children.Add(btns);
            root.Children.Add(SapUi.MakeCard(card, theme));

            var fms = app.Model.Functions.Values.OrderBy(f => f.Name, StringComparer.Ordinal).ToList();
            root.Children.Add(new Border { Height = 12 });
            var list = new StackPanel();
            list.Children.Add(SapUi.MakeSectionTitle($"Repository Function Modules ({fms.Count})", theme));
            list.Children.Add(SapUi.MakeTableHeader(theme, ("Function Module", 280, HorizontalAlignment.Left), ("Function Group", 160, HorizontalAlignment.Left), ("Description", 360, HorizontalAlignment.Left)));
            for (int i = 0; i < fms.Count; i++)
            {
                var f = fms[i];
                list.Children.Add(SapUi.MakeTableRow(theme, f.Name.Equals(app.Se37InputName, StringComparison.OrdinalIgnoreCase), i % 2 == 0,
                    () => { app.Se37InputName = f.Name; app.NotifyChanged(); },
                    () => { app.Se37InputName = f.Name; OpenFm(app); },
                    (f.Name, 280, true, true, theme.Link, HorizontalAlignment.Left),
                    (f.FunctionGroup, 160, false, true, theme.Muted, HorizontalAlignment.Left),
                    (f.Description, 360, false, false, theme.Fg, HorizontalAlignment.Left)));
            }
            root.Children.Add(SapUi.MakeCard(list, theme, new Thickness(10)));
            return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        }

        if (!app.Model.Functions.TryGetValue(app.Se37InputName.ToUpperInvariant(), out var fm))
        {
            app.Se37InObject = false;
            return Build(app, theme, registerEditor);
        }

        var dock = new DockPanel();
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(10, 6, 10, 6) };
        bar.Children.Add(SapUi.MakeButton("← Back (F3)", theme, () => { app.Se37InObject = false; app.Se37TestMode = false; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Single Test (F8)", theme, () => app.TriggerExecuteF8(), primary: true));
        var barBorder = new Border { Background = theme.HeaderBrush, BorderBrush = theme.Border, BorderThickness = new Thickness(0, 0, 0, 1), Child = bar };
        DockPanel.SetDock(barBorder, Dock.Top);
        dock.Children.Add(barBorder);

        if (app.Se37TestMode)
        {
            var sp = new StackPanel { Margin = new Thickness(16) };
            sp.Children.Add(SapUi.MakeSectionTitle($"Test Function Module: {fm.Name}", theme));
            foreach (var p in fm.Parameters.Where(x => x.Kind is "IMPORTING" or "CHANGING"))
            {
                app.Se37TestInputs.TryGetValue(p.Name, out var cv);
                sp.Children.Add(SapUi.MakeFieldRow($"{p.Name} ({p.TypeName}):", SapUi.MakeTextBox(cv ?? "", theme, 260, true, v => app.Se37TestInputs[p.Name] = v), theme, 220));
            }
            if (app.Se37ExecResult != null)
            {
                sp.Children.Add(new Border { Height = 10 });
                sp.Children.Add(Se24View.BuildExecResultCard(app.Se37ExecResult, theme));
            }
            dock.Children.Add(new ScrollViewer { Content = SapUi.MakeCard(sp, theme), VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
            return dock;
        }

        var ed = new AbapCodeEditor();
        ed.Configure(app.Se37EditorText, app.Se37EditMode, app.IsDarkMode, theme);
        ed.SourceChanged += t => app.Se37EditorText = t;
        ed.DoubleClickSymbol += (sym, qual) => app.NavigateToDefinition(sym, qual);
        registerEditor(ed);
        dock.Children.Add(ed);
        return dock;
    }

    private static void OpenFm(SapAppState app)
    {
        var key = app.Se37InputName.Trim().ToUpperInvariant();
        if (!app.Model.Functions.TryGetValue(key, out var fm))
        {
            app.SetStatus($"Function Module {key} not found.", true);
            return;
        }
        app.PushHistory();
        app.Se37InputName = fm.Name;
        app.Se37EditorText = fm.Code;
        app.Se37InObject = true;
        app.Se37TestMode = false;
        app.SetStatus($"Opened Function Module {fm.Name}.");
    }
}

public static class Se91View
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        var root = new StackPanel { Margin = new Thickness(20) };
        if (!app.Se91InObject)
        {
            var card = new StackPanel();
            card.Children.Add(SapUi.MakeSectionTitle("Message Maintenance: Initial Screen (SE91)", theme));
            card.Children.Add(SapUi.MakeFieldRow("Message Class:", SapUi.MakeTextBox(app.Se91InputName, theme, 260, true, v => app.Se91InputName = v, () => OpenMsag(app)), theme, 130));
            var btn = SapUi.MakeButton("Display", theme, () => OpenMsag(app), primary: true);
            btn.Margin = new Thickness(130, 8, 0, 0);
            btn.HorizontalAlignment = HorizontalAlignment.Left;
            card.Children.Add(btn);
            root.Children.Add(SapUi.MakeCard(card, theme));

            var list = new StackPanel();
            list.Children.Add(SapUi.MakeSectionTitle($"Message Classes ({app.Model.Messages.Count})", theme));
            list.Children.Add(SapUi.MakeTableHeader(theme, ("Message Class", 220, HorizontalAlignment.Left), ("Count", 70, HorizontalAlignment.Right), ("Description", 440, HorizontalAlignment.Left)));
            int i = 0;
            foreach (var mc in app.Model.Messages.Values.OrderBy(x => x.Name, StringComparer.Ordinal))
            {
                list.Children.Add(SapUi.MakeTableRow(theme, false, i++ % 2 == 0,
                    () => { app.Se91InputName = mc.Name; app.NotifyChanged(); },
                    () => { app.Se91InputName = mc.Name; OpenMsag(app); },
                    (mc.Name, 220, true, true, theme.Link, HorizontalAlignment.Left),
                    (mc.Messages.Count.ToString(), 70, false, true, theme.Fg, HorizontalAlignment.Right),
                    (mc.Description, 440, false, false, theme.Muted, HorizontalAlignment.Left)));
            }
            root.Children.Add(new Border { Height = 12 });
            root.Children.Add(SapUi.MakeCard(list, theme, new Thickness(10)));
            return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        }

        if (!app.Model.Messages.TryGetValue(app.Se91InputName.ToUpperInvariant(), out var cur))
        {
            app.Se91InObject = false;
            return Build(app, theme);
        }

        var back = SapUi.MakeButton("← Initial Screen (F3)", theme, () => { app.Se91InObject = false; app.NotifyChanged(); });
        back.HorizontalAlignment = HorizontalAlignment.Left;
        back.Margin = new Thickness(0, 0, 0, 10);
        root.Children.Add(back);

        var tbl = new StackPanel();
        tbl.Children.Add(SapUi.MakeSectionTitle($"Message Class {cur.Name} — {cur.Description}", theme));
        tbl.Children.Add(SapUi.MakeTableHeader(theme, ("Msg. No.", 90, HorizontalAlignment.Center), ("Message Short Text", 720, HorizontalAlignment.Left)));
        for (int i = 0; i < cur.Messages.Count; i++)
        {
            var m = cur.Messages[i];
            tbl.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null, null,
                (m.Number, 90, true, true, theme.Primary, HorizontalAlignment.Center),
                (m.Text, 720, false, false, theme.Fg, HorizontalAlignment.Left)));
        }
        root.Children.Add(SapUi.MakeCard(tbl, theme, new Thickness(10)));
        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private static void OpenMsag(SapAppState app)
    {
        var key = app.Se91InputName.Trim().ToUpperInvariant();
        if (!app.Model.Messages.ContainsKey(key)) { app.SetStatus($"Message Class {key} not found.", true); return; }
        app.PushHistory();
        app.Se91InputName = key;
        app.Se91InObject = true;
        app.SetStatus($"Opened Message Class {key}.");
    }
}

public static class Se18View
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        var dock = new DockPanel();
        var tabs = SapUi.MakeTabStrip(theme, app.Se18Tab, new[] { "Definitions", "Implementations" }, t => { app.Se18Tab = t; app.NotifyChanged(); });
        DockPanel.SetDock(tabs, Dock.Top);
        dock.Children.Add(tabs);

        var kind = app.Se18Tab == "Definitions" ? "DEF" : "IMP";
        var entries = app.Model.Badis.Where(b => b.Kind == kind).ToList();
        var sp = new StackPanel { Margin = new Thickness(16) };
        sp.Children.Add(SapUi.MakeSectionTitle($"BAdI {(kind == "DEF" ? "Definitions (SE18)" : "Implementations (SE19)")} — {entries.Count} found", theme));
        sp.Children.Add(SapUi.MakeTableHeader(theme,
            ("Name", 280, HorizontalAlignment.Left),
            ("Interface", 260, HorizontalAlignment.Left),
            ("Description", 360, HorizontalAlignment.Left)));
        for (int i = 0; i < entries.Count; i++)
        {
            var b = entries[i];
            sp.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                () => app.NavigateToDefinition(b.Name),
                (b.Name, 280, true, true, theme.Link, HorizontalAlignment.Left),
                (b.InterfaceName, 260, false, true, theme.Primary, HorizontalAlignment.Left),
                (b.Description, 360, false, false, theme.Muted, HorizontalAlignment.Left)));
        }
        dock.Children.Add(new ScrollViewer { Content = SapUi.MakeCard(sp, theme, new Thickness(10)), VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        return dock;
    }
}

public static class Se09View
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        var root = new StackPanel { Margin = new Thickness(20) };
        var res = app.Db.ExecuteSql("SELECT TRKORR, TRFUNCTION, TRSTATUS, AS4USER, AS4DATE, AS4TIME FROM E070 ORDER BY TRKORR DESC");
        var card = new StackPanel();
        card.Children.Add(SapUi.MakeSectionTitle("Transport Organizer (SE09 / SE10) — Native SQLite E070", theme));
        if (res.Error != null)
        {
            card.Children.Add(new TextBlock { Text = $"No E070 transport table loaded in SQLite yet ({res.Error}).", Foreground = theme.Muted });
        }
        else
        {
            card.Children.Add(SapUi.MakeTableHeader(theme,
                ("Request / Task", 160, HorizontalAlignment.Left),
                ("Type", 70, HorizontalAlignment.Center),
                ("Status", 70, HorizontalAlignment.Center),
                ("Owner", 140, HorizontalAlignment.Left),
                ("Date", 120, HorizontalAlignment.Left),
                ("Time", 100, HorizontalAlignment.Left)));
            for (int i = 0; i < res.Rows.Count; i++)
            {
                var r = res.Rows[i];
                string Get(string k) => r.TryGetValue(k, out var v) ? v : "";
                card.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null, null,
                    (Get("TRKORR"), 160, true, true, theme.Primary, HorizontalAlignment.Left),
                    (Get("TRFUNCTION"), 70, false, true, theme.Fg, HorizontalAlignment.Center),
                    (Get("TRSTATUS"), 70, true, true, Get("TRSTATUS") == "R" ? theme.Green : theme.Amber, HorizontalAlignment.Center),
                    (Get("AS4USER"), 140, false, true, theme.Fg, HorizontalAlignment.Left),
                    (Get("AS4DATE"), 120, false, true, theme.Muted, HorizontalAlignment.Left),
                    (Get("AS4TIME"), 100, false, true, theme.Muted, HorizontalAlignment.Left)));
            }
        }
        root.Children.Add(SapUi.MakeCard(card, theme, new Thickness(12)));
        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
}

public static class Se80View
{
    public static UIElement Build(SapAppState app, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        var grid = new Grid();
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(290) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        // Left Object Navigator Tree
        var leftDock = new DockPanel { Background = theme.Card };
        var filterBox = SapUi.MakeTextBox(app.Se80Filter, theme, 266, false, v => { app.Se80Filter = v; app.NotifyChanged(); });
        filterBox.Margin = new Thickness(8);
        filterBox.ToolTip = "Filter repository objects...";
        DockPanel.SetDock(filterBox, Dock.Top);
        leftDock.Children.Add(filterBox);

        var tree = new StackPanel { Margin = new Thickness(6, 0, 6, 8) };
        bool Match(string s) => string.IsNullOrWhiteSpace(app.Se80Filter) || s.Contains(app.Se80Filter, StringComparison.OrdinalIgnoreCase);

        void AddGroup(string title, IEnumerable<string> names, Action<string> onOpen)
        {
            var matched = names.Where(Match).OrderBy(x => x, StringComparer.Ordinal).ToList();
            if (matched.Count == 0) return;
            tree.Children.Add(new TextBlock
            {
                Text = $"▾ {title} ({matched.Count})",
                FontWeight = FontWeights.Bold,
                FontSize = 11.5,
                Foreground = theme.Primary,
                Margin = new Thickness(4, 8, 4, 3)
            });
            foreach (var n in matched)
            {
                var nameCopy = n;
                bool sel = nameCopy.Equals(app.Se80SelectedNode, StringComparison.OrdinalIgnoreCase);
                var itemBtn = new Button
                {
                    Content = nameCopy,
                    HorizontalContentAlignment = HorizontalAlignment.Left,
                    FontFamily = SapTheme.MonoFont,
                    FontSize = 11.5,
                    Foreground = sel ? Brushes.White : theme.Fg,
                    Background = sel ? theme.Primary : Brushes.Transparent,
                    BorderThickness = new Thickness(0),
                    Padding = new Thickness(14, 3, 6, 3),
                    Cursor = System.Windows.Input.Cursors.Hand
                };
                itemBtn.Click += (_, _) =>
                {
                    app.Se80SelectedNode = nameCopy;
                    onOpen(nameCopy);
                };
                tree.Children.Add(itemBtn);
            }
        }

        AddGroup("Classes & Interfaces", app.Model.Oo.Values.Where(o => o.Kind is "CLAS" or "INTF").Select(o => o.Name), n =>
        {
            app.Se80DetailPane = "SE24";
            app.Se24InputName = n;
            app.OpenSe24Object(false);
        });
        AddGroup("Programs", app.Model.Oo.Values.Where(o => o.Kind == "PROG").Select(o => o.Name), n =>
        {
            app.Se80DetailPane = "SE38";
            app.Se38InputName = n;
            app.Se38EditorText = app.Model.Oo[n].FullSource;
            app.Se38InObject = true;
            app.NotifyChanged();
        });
        AddGroup("Dictionary (SE11)", app.Model.Ddic.Keys, n =>
        {
            app.Se80DetailPane = "SE11";
            app.Se11InputName = n;
            app.Se11InObject = true;
            app.NotifyChanged();
        });

        leftDock.Children.Add(new ScrollViewer { Content = tree, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });

        var leftBorder = new Border
        {
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 1, 0),
            Child = leftDock
        };
        Grid.SetColumn(leftBorder, 0);
        grid.Children.Add(leftBorder);

        UIElement rightPane = app.Se80DetailPane switch
        {
            "SE11" => Se11View.Build(app, theme),
            "SE38" => Se38View.Build(app, theme, registerEditor),
            _ => Se24View.Build(app, theme, registerEditor)
        };
        Grid.SetColumn(rightPane, 1);
        grid.Children.Add(rightPane);
        return grid;
    }
}

public static class SapEasyAccessView
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        var outer = new DockPanel();

        // Authentic SAP Easy Access Application Toolbar
        var appBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(8, 2, 8, 2) };
        foreach (var (code, tip) in new[] {
            ("SE24", "Class Builder"),
            ("SE11", "ABAP Dictionary"),
            ("SE16N", "General Table Display"),
            ("SE38", "ABAP Editor"),
            ("SE37", "Function Builder"),
            ("SE18", "BAdI Builder"),
            ("SE91", "Message Maintenance"),
            ("SE09", "Transport Organizer"),
            ("SE80", "Object Navigator")
        })
        {
            var c = code;
            appBar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.TxNode(theme, 13), c, theme, () => app.ExecuteOkCode("/n" + c), tooltip: $"{c} — {tip}"));
        }
        var appBarBorder = new Border
        {
            Background = theme.HeaderBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = appBar
        };
        DockPanel.SetDock(appBarBorder, Dock.Top);
        outer.Children.Add(appBarBorder);

        var grid = new Grid();
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(430) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        // Left: Authentic SAP Easy Access TreeView with crisp vector folder & transaction icons
        var tree = new TreeView
        {
            Background = theme.Card,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 1, 0),
            Padding = new Thickness(8, 6, 8, 8),
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5
        };

        TreeViewItem MakeFolder(string title, bool expanded = true)
        {
            var sp = new StackPanel { Orientation = Orientation.Horizontal };
            sp.Children.Add(SapIcons.Folder(theme, 13));
            sp.Children.Add(new TextBlock
            {
                Text = title,
                Foreground = theme.Fg,
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(6, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            });
            return new TreeViewItem { Header = sp, IsExpanded = expanded, Margin = new Thickness(0, 1, 0, 1) };
        }

        TreeViewItem MakeTx(string code, string desc)
        {
            var sp = new StackPanel { Orientation = Orientation.Horizontal };
            sp.Children.Add(SapIcons.TxNode(theme, 12));
            sp.Children.Add(new TextBlock
            {
                Text = code,
                FontFamily = SapTheme.MonoFont,
                FontWeight = FontWeights.Bold,
                Foreground = theme.Link,
                Width = 60,
                Margin = new Thickness(6, 0, 0, 0),
                VerticalAlignment = VerticalAlignment.Center
            });
            sp.Children.Add(new TextBlock { Text = desc, Foreground = theme.Fg, VerticalAlignment = VerticalAlignment.Center });
            var item = new TreeViewItem { Header = sp, Cursor = System.Windows.Input.Cursors.Hand, Padding = new Thickness(2, 2, 4, 2) };
            item.MouseDoubleClick += (_, e) => { app.ExecuteOkCode("/n" + code); e.Handled = true; };
            item.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Enter) { app.ExecuteOkCode("/n" + code); e.Handled = true; } };
            return item;
        }

        var favs = MakeFolder("Favorites");
        favs.Items.Add(MakeTx("SE24", "Class Builder"));
        favs.Items.Add(MakeTx("SE11", "ABAP Dictionary"));
        favs.Items.Add(MakeTx("SE16N", "General Table Display"));
        favs.Items.Add(MakeTx("SE38", "ABAP Editor"));
        favs.Items.Add(MakeTx("SE80", "Object Navigator"));
        tree.Items.Add(favs);

        var sapMenu = MakeFolder("SAP Menu");
        var tools = MakeFolder("Tools");
        var wb = MakeFolder("ABAP Workbench");
        var dev = MakeFolder("Development");
        dev.Items.Add(MakeTx("SE24", "Class Builder"));
        dev.Items.Add(MakeTx("SE11", "ABAP Dictionary"));
        dev.Items.Add(MakeTx("SE38", "ABAP Editor"));
        dev.Items.Add(MakeTx("SE37", "Function Builder"));
        dev.Items.Add(MakeTx("SE18", "BAdI Builder — Definitions"));
        dev.Items.Add(MakeTx("SE19", "BAdI Builder — Implementations"));
        dev.Items.Add(MakeTx("SE91", "Message Maintenance"));
        var ov = MakeFolder("Overview");
        ov.Items.Add(MakeTx("SE80", "Object Navigator"));
        ov.Items.Add(MakeTx("SE16N", "General Table Display (SQLite 3)"));
        ov.Items.Add(MakeTx("SE09", "Transport Organizer"));
        wb.Items.Add(dev);
        wb.Items.Add(ov);
        tools.Items.Add(wb);
        sapMenu.Items.Add(tools);
        tree.Items.Add(sapMenu);

        Grid.SetColumn(tree, 0);
        grid.Children.Add(tree);

        // Right: Iconic SAP Blue Crystal Geometric Crystal Facet Wallpaper + Classic SAP Parallelogram Logo
        var rightCanvas = new Grid { ClipToBounds = true };
        var facetCanvas = new Canvas { IsHitTestVisible = false };
        var f1 = new SolidColorBrush(theme.Dark ? Color.FromArgb(40, 58, 160, 240) : Color.FromArgb(45, 0, 124, 192));
        var f2 = new SolidColorBrush(theme.Dark ? Color.FromArgb(24, 108, 194, 255) : Color.FromArgb(30, 88, 165, 224));
        var f3 = new SolidColorBrush(theme.Dark ? Color.FromArgb(32, 36, 120, 196) : Color.FromArgb(35, 160, 206, 240));
        facetCanvas.Children.Add(new System.Windows.Shapes.Polygon { Points = new PointCollection { new(0, 0), new(520, 0), new(220, 420), new(0, 260) }, Fill = f3 });
        facetCanvas.Children.Add(new System.Windows.Shapes.Polygon { Points = new PointCollection { new(520, 0), new(980, 0), new(760, 520), new(220, 420) }, Fill = f2 });
        facetCanvas.Children.Add(new System.Windows.Shapes.Polygon { Points = new PointCollection { new(220, 420), new(760, 520), new(980, 820), new(0, 820) }, Fill = f1 });
        rightCanvas.Children.Add(facetCanvas);

        // Classic SAP Parallelogram Blue Badge
        var badgeHost = new StackPanel
        {
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Bottom,
            Margin = new Thickness(0, 0, 32, 28)
        };
        var sapPoly = new Grid { Width = 148, Height = 56, HorizontalAlignment = HorizontalAlignment.Right };
        sapPoly.Children.Add(new System.Windows.Shapes.Polygon
        {
            Points = new PointCollection { new(0, 0), new(148, 0), new(102, 56), new(0, 56) },
            Fill = theme.PrimaryButtonBrush
        });
        sapPoly.Children.Add(new TextBlock
        {
            Text = "SAP",
            FontFamily = SapTheme.UiFont,
            FontSize = 30,
            FontWeight = FontWeights.ExtraBold,
            Foreground = Brushes.White,
            Margin = new Thickness(18, 6, 0, 0)
        });
        badgeHost.Children.Add(sapPoly);
        badgeHost.Children.Add(new TextBlock
        {
            Text = $"SAP Logon 800  •  S4H (800)  •  SQLite {app.Db.SqliteVersion}",
            FontFamily = SapTheme.MonoFont,
            FontSize = 11,
            Foreground = theme.Muted,
            HorizontalAlignment = HorizontalAlignment.Right,
            Margin = new Thickness(0, 6, 0, 0)
        });
        rightCanvas.Children.Add(badgeHost);

        Grid.SetColumn(rightCanvas, 1);
        grid.Children.Add(rightCanvas);
        outer.Children.Add(grid);
        return outer;
    }
}
