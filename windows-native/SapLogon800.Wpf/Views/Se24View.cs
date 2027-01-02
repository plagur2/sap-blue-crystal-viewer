using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using SapLogon800.Core;

namespace SapLogon800.Wpf.Views;

public static class Se24View
{
    public static UIElement Build(SapAppState app, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        if (!app.Se24InObject) return BuildInitialScreen(app, theme);
        if (!app.Model.Oo.TryGetValue(app.Se24InputName.ToUpperInvariant(), out var obj))
        {
            app.Se24InObject = false;
            return BuildInitialScreen(app, theme);
        }
        if (app.Se24TestMode) return BuildTestScreen(app, obj, theme);
        if (app.Se24ActiveMethod != null) return BuildMethodEditor(app, obj, theme, registerEditor);
        return BuildClassDisplay(app, obj, theme, registerEditor);
    }

    private static UIElement BuildInitialScreen(SapAppState app, SapTheme theme)
    {
        var objects = app.Model.Oo.Values
            .Where(o => o.Kind is "CLAS" or "INTF")
            .OrderBy(o => o.Name, StringComparer.Ordinal)
            .ToList();

        var root = new StackPanel { Margin = new Thickness(14) };

        var form = new StackPanel();
        var inputWithF4 = SapUi.MakeInputWithF4(
            app.Se24InputName,
            theme,
            300,
            onChanged: v => app.Se24InputName = v,
            onEnter: () => app.OpenSe24Object(edit: false),
            onF4: () =>
            {
                var items = objects.Select(o => (o.Name, o.Kind, o.Description)).ToList();
                var picked = F4HelpDialog.Show("Classes & Interfaces (SE24)", items, theme);
                if (!string.IsNullOrEmpty(picked))
                {
                    app.Se24InputName = picked;
                    app.NotifyChanged();
                }
            });
        form.Children.Add(SapUi.MakeFieldRow("Object type", inputWithF4, theme, 120));

        var btnRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(120, 8, 0, 2) };
        btnRow.Children.Add(SapUi.MakeButton("Display", theme, () => app.OpenSe24Object(edit: false), primary: true, tooltip: "Display Object (F7)"));
        btnRow.Children.Add(new Border { Width = 5 });
        btnRow.Children.Add(SapUi.MakeButton("Change", theme, () => app.OpenSe24Object(edit: true), tooltip: "Change Object (Ctrl+F1)"));
        btnRow.Children.Add(new Border { Width = 5 });
        btnRow.Children.Add(SapUi.MakeButton("Create", theme, () =>
        {
            var nm = app.Se24InputName.Trim().ToUpperInvariant();
            var kind = nm.StartsWith("ZIF_") || nm.StartsWith("IF_") ? "INTF" : "CLAS";
            app.CreateNewSe24Object(string.IsNullOrEmpty(nm) ? "ZCL_NEW_CLASS" : nm, kind, "Created in SAP Logon 800");
        }, tooltip: "Create Class or Interface"));
        btnRow.Children.Add(new Border { Width = 5 });
        btnRow.Children.Add(SapUi.MakeButton("Test (F8)", theme, () =>
        {
            app.OpenSe24Object(edit: false);
            app.TriggerExecuteF8();
        }));
        btnRow.Children.Add(new Border { Width = 5 });
        btnRow.Children.Add(SapUi.MakeButton("Where-Used", theme, () => app.RunWhereUsed(app.Se24InputName)));
        form.Children.Add(btnRow);

        var frame = SapUi.MakeSapFrame("Class Builder: Initial Screen", form, theme);
        frame.MaxWidth = 680;
        frame.HorizontalAlignment = HorizontalAlignment.Left;
        root.Children.Add(frame);
        root.Children.Add(new Border { Height = 12 });

        // Authentic SAP GUI Table Control listing all repository classes/interfaces
        var listGrid = new DockPanel();
        var tblHeader = SapUi.MakeTableHeader(theme,
            ("Type", 58, HorizontalAlignment.Center),
            ("Object Name", 270, HorizontalAlignment.Left),
            ("Package", 95, HorizontalAlignment.Left),
            ("Methods", 70, HorizontalAlignment.Right),
            ("Short Description", 440, HorizontalAlignment.Left));
        DockPanel.SetDock(tblHeader, Dock.Top);
        listGrid.Children.Add(tblHeader);

        var rowsStack = new StackPanel();
        for (int i = 0; i < objects.Count; i++)
        {
            var o = objects[i];
            bool sel = o.Name.Equals(app.Se24InputName, StringComparison.OrdinalIgnoreCase);
            rowsStack.Children.Add(SapUi.MakeTableRow(theme, sel, i % 2 == 0,
                onClick: () => { app.Se24InputName = o.Name; app.NotifyChanged(); },
                onDoubleClick: () => { app.Se24InputName = o.Name; app.OpenSe24Object(edit: false); },
                (o.Kind, 58, true, true, o.Kind == "INTF" ? theme.Amber : theme.Primary, HorizontalAlignment.Center),
                (o.Name, 270, true, true, theme.Link, HorizontalAlignment.Left),
                (o.Folder.ToUpperInvariant(), 95, false, true, theme.Muted, HorizontalAlignment.Left),
                (o.Methods.Count.ToString(), 70, false, true, theme.Fg, HorizontalAlignment.Right),
                (o.Description, 440, false, false, theme.Fg, HorizontalAlignment.Left)));
        }

        var sv = new ScrollViewer { Content = rowsStack, MaxHeight = 420, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        listGrid.Children.Add(sv);
        root.Children.Add(SapUi.MakeSapFrame($"Repository Classes & Interfaces ({objects.Count}) — Click to select, Double-click to open", listGrid, theme));
        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private static UIElement BuildClassDisplay(SapAppState app, AbapObject obj, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        var dock = new DockPanel();

        // Authentic Flat SAP Application Toolbar with crisp vector SAP icons
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(8, 2, 8, 2) };
        bar.Children.Add(SapUi.MakeVectorToolbarButton(app.Se24EditMode ? SapIcons.Display(theme) : SapIcons.Change(theme),
            app.Se24EditMode ? "Display" : "Change", theme, () =>
            {
                app.Se24EditMode = !app.Se24EditMode;
                app.SetStatus($"{(app.Se24EditMode ? "Change" : "Display")} mode for {obj.Name}.");
            }, active: app.Se24EditMode, tooltip: "Display <-> Change (Ctrl+F1)"));
        bar.Children.Add(SapUi.MakeToolbarSeparator(theme));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.Check(theme), "Check", theme, () => _ = app.CheckSe24Syntax(), tooltip: "Syntax Check (Ctrl+F2)"));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.Activate(theme), "Activate", theme, () =>
        {
            if (app.CheckSe24Syntax())
            {
                app.SaveActiveSe24Edit();
                app.SetStatus($"Activated {obj.Name} (Ctrl+F3).");
            }
        }, tooltip: "Activate (Ctrl+F3)"));
        bar.Children.Add(SapUi.MakeToolbarSeparator(theme));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.Execute(theme), "Test (F8)", theme, () => app.TriggerExecuteF8(), tooltip: "Test Class (F8)"));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.UnitTest(theme), "ABAP Unit", theme, () => app.RunAbapUnitTestsForActiveClass(), tooltip: "Run ABAP Unit Tests (Ctrl+Shift+F10)"));
        bar.Children.Add(SapUi.MakeToolbarSeparator(theme));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.Find(theme), "Where-Used", theme, () => app.RunWhereUsed(obj.Name), tooltip: "Where-Used List (Ctrl+Shift+F3)"));
        bar.Children.Add(SapUi.MakeVectorToolbarButton(SapIcons.Debugger(theme), app.DebuggerArmed ? "/h Armed" : "/h", theme, () => app.ExecuteOkCode("/h"), active: app.DebuggerArmed, tooltip: "Switch On/Off ABAP Debugger (/h)"));

        var barBorder = new Border
        {
            Background = theme.HeaderBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = bar
        };
        DockPanel.SetDock(barBorder, Dock.Top);
        dock.Children.Add(barBorder);

        // Authentic 2-column SAP SE24 Object Header Block
        var hdrGrid = new Grid { Margin = new Thickness(12, 7, 12, 5) };
        hdrGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        hdrGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(24) });
        hdrGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var leftCol = new StackPanel();
        leftCol.Children.Add(SapUi.MakeFieldRow(obj.Kind == "INTF" ? "Interface" : "Class", SapUi.MakeReadOnlyField(obj.Name, theme, 260, true, bold: true), theme, 90));
        leftCol.Children.Add(SapUi.MakeFieldRow("Description", SapUi.MakeReadOnlyField(obj.Description, theme, 260, false), theme, 90));
        Grid.SetColumn(leftCol, 0);
        hdrGrid.Children.Add(leftCol);

        var rightCol = new StackPanel();
        var statusBadge = new Border
        {
            Background = theme.ReadOnlyBg,
            BorderBrush = theme.GridLine,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(8, 2, 8, 2),
            Child = new TextBlock { Text = "Active", FontWeight = FontWeights.Bold, FontSize = 11.5, Foreground = theme.Green }
        };
        rightCol.Children.Add(SapUi.MakeFieldRow("Status", statusBadge, theme, 85));
        if (!string.IsNullOrEmpty(obj.Superclass))
        {
            rightCol.Children.Add(SapUi.MakeFieldRow("Superclass", SapUi.MakeButton(obj.Superclass, theme, () => app.NavigateToDefinition(obj.Superclass)), theme, 85));
        }
        else
        {
            rightCol.Children.Add(SapUi.MakeFieldRow("Package", SapUi.MakeReadOnlyField(obj.Folder.ToUpperInvariant(), theme, 180, true), theme, 85));
        }
        Grid.SetColumn(rightCol, 2);
        hdrGrid.Children.Add(rightCol);

        DockPanel.SetDock(hdrGrid, Dock.Top);
        dock.Children.Add(hdrGrid);

        // Optional ABAP Unit Test Results Panel
        if (app.ShowUnitTestPanel && app.Se24UnitResults.Count > 0)
        {
            var unitPanel = BuildUnitTestPanel(app, theme);
            DockPanel.SetDock(unitPanel, Dock.Bottom);
            dock.Children.Add(unitPanel);
        }

        // Tabs
        var tabStrip = SapUi.MakeTabStrip(theme, app.Se24Tab,
            new[] { "Methods", "Attributes", "Interfaces", "Source Code" },
            t =>
            {
                app.Se24Tab = t;
                if (t == "Source Code") app.Se24EditorText = obj.FullSource;
                app.NotifyChanged();
            });
        DockPanel.SetDock(tabStrip, Dock.Top);
        dock.Children.Add(tabStrip);

        UIElement content = app.Se24Tab switch
        {
            "Attributes" => BuildAttributesTab(obj, theme, app),
            "Interfaces" => BuildInterfacesTab(obj, theme, app),
            "Source Code" => BuildSourceCodeTab(app, theme, registerEditor),
            _ => BuildMethodsTab(app, obj, theme)
        };
        dock.Children.Add(content);
        return dock;
    }

    private static UIElement BuildMethodsTab(SapAppState app, AbapObject obj, SapTheme theme)
    {
        var dock = new DockPanel { Background = theme.Card };

        // Sub-toolbar: Parameters / Exceptions / Add / Delete
        var subBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(8, 5, 8, 5) };
        subBar.Children.Add(SapUi.MakeButton("Methods List", theme, () => { app.Se24MethodSubView = "list"; app.NotifyChanged(); }, app.Se24MethodSubView == "list"));
        subBar.Children.Add(new Border { Width = 4 });
        subBar.Children.Add(SapUi.MakeButton("Parameters", theme, () => { app.Se24MethodSubView = "params"; app.NotifyChanged(); }, app.Se24MethodSubView == "params"));
        subBar.Children.Add(new Border { Width = 4 });
        subBar.Children.Add(SapUi.MakeButton("Exceptions", theme, () => { app.Se24MethodSubView = "exceptions"; app.NotifyChanged(); }, app.Se24MethodSubView == "exceptions"));
        subBar.Children.Add(new Border { Width = 14 });

        if (app.Se24EditMode)
        {
            var newNameBox = SapUi.MakeTextBox("", theme, 160);
            newNameBox.ToolTip = "New method name";
            subBar.Children.Add(newNameBox);
            subBar.Children.Add(new Border { Width = 4 });
            subBar.Children.Add(SapUi.MakeButton("+ Add Method", theme, () =>
            {
                if (!string.IsNullOrWhiteSpace(newNameBox.Text))
                    app.AddStubMethodToActiveClass(newNameBox.Text, "Instance Method", "Public");
            }));
            subBar.Children.Add(new Border { Width = 4 });
            subBar.Children.Add(SapUi.MakeButton("Delete Method", theme, () => app.DeleteSelectedMethodFromActiveClass()));
        }

        DockPanel.SetDock(subBar, Dock.Top);
        dock.Children.Add(subBar);

        if (app.Se24MethodSubView == "params")
        {
            var selM = obj.Methods.FirstOrDefault(m => m.Name.Equals(app.Se24SelectedMethod, StringComparison.OrdinalIgnoreCase));
            var header = SapUi.MakeTableHeader(theme,
                ("Parameter", 220, HorizontalAlignment.Left),
                ("Kind", 120, HorizontalAlignment.Left),
                ("Typing", 120, HorizontalAlignment.Left),
                ("Associated Type", 240, HorizontalAlignment.Left),
                ("Optional", 80, HorizontalAlignment.Center));
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var rows = new StackPanel();
            var pars = selM?.Parameters ?? new List<AbapParam>();
            for (int i = 0; i < pars.Count; i++)
            {
                var p = pars[i];
                rows.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                    () => app.NavigateToDefinition(p.TypeName),
                    (p.Name, 220, true, true, theme.Fg, HorizontalAlignment.Left),
                    (p.Kind, 120, false, true, theme.Primary, HorizontalAlignment.Left),
                    (p.Typing, 120, false, true, theme.Muted, HorizontalAlignment.Left),
                    (p.TypeName, 240, false, true, theme.Link, HorizontalAlignment.Left),
                    (p.Optional ? "X" : "", 80, false, true, theme.Fg, HorizontalAlignment.Center)));
            }
            dock.Children.Add(new ScrollViewer { Content = rows, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
            return dock;
        }

        if (app.Se24MethodSubView == "exceptions")
        {
            var selM = obj.Methods.FirstOrDefault(m => m.Name.Equals(app.Se24SelectedMethod, StringComparison.OrdinalIgnoreCase));
            var header = SapUi.MakeTableHeader(theme, ("Exception Class", 360, HorizontalAlignment.Left));
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var rows = new StackPanel();
            var excs = selM?.Exceptions ?? new List<string>();
            for (int i = 0; i < excs.Count; i++)
            {
                var ex = excs[i];
                rows.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                    () => app.NavigateToDefinition(ex),
                    (ex, 360, true, true, theme.Link, HorizontalAlignment.Left)));
            }
            dock.Children.Add(new ScrollViewer { Content = rows, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
            return dock;
        }

        var hdr = SapUi.MakeTableHeader(theme,
            ("Method", 280, HorizontalAlignment.Left),
            ("Level", 140, HorizontalAlignment.Left),
            ("Visibility", 100, HorizontalAlignment.Left),
            ("Params", 70, HorizontalAlignment.Right),
            ("Description", 360, HorizontalAlignment.Left));
        DockPanel.SetDock(hdr, Dock.Top);
        dock.Children.Add(hdr);

        var sp = new StackPanel();
        for (int i = 0; i < obj.Methods.Count; i++)
        {
            var m = obj.Methods[i];
            bool sel = m.Name.Equals(app.Se24SelectedMethod, StringComparison.OrdinalIgnoreCase);
            sp.Children.Add(SapUi.MakeTableRow(theme, sel, i % 2 == 0,
                onClick: () => { app.Se24SelectedMethod = m.Name; app.NotifyChanged(); },
                onDoubleClick: () => { app.Se24SelectedMethod = m.Name; app.OpenSe24Method(m); },
                (m.Name, 280, true, true, theme.Link, HorizontalAlignment.Left),
                (m.Level, 140, false, false, theme.Fg, HorizontalAlignment.Left),
                (m.Visibility, 100, false, false, theme.Muted, HorizontalAlignment.Left),
                (m.Parameters.Count.ToString(), 70, false, true, theme.Fg, HorizontalAlignment.Right),
                (m.Description, 360, false, false, theme.Muted, HorizontalAlignment.Left)));
        }
        dock.Children.Add(new ScrollViewer { Content = sp, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        return dock;
    }

    private static UIElement BuildAttributesTab(AbapObject obj, SapTheme theme, SapAppState app)
    {
        var dock = new DockPanel { Background = theme.Card };
        var hdr = SapUi.MakeTableHeader(theme,
            ("Attribute", 240, HorizontalAlignment.Left),
            ("Level", 150, HorizontalAlignment.Left),
            ("Visibility", 100, HorizontalAlignment.Left),
            ("Associated Type", 260, HorizontalAlignment.Left));
        DockPanel.SetDock(hdr, Dock.Top);
        dock.Children.Add(hdr);

        var sp = new StackPanel();
        for (int i = 0; i < obj.Attributes.Count; i++)
        {
            var a = obj.Attributes[i];
            sp.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                () => app.NavigateToDefinition(a.TypeName),
                (a.Name, 240, true, true, theme.Fg, HorizontalAlignment.Left),
                (a.Level, 150, false, false, theme.Muted, HorizontalAlignment.Left),
                (a.Visibility, 100, false, false, theme.Muted, HorizontalAlignment.Left),
                (a.TypeName, 260, false, true, theme.Link, HorizontalAlignment.Left)));
        }
        dock.Children.Add(new ScrollViewer { Content = sp, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        return dock;
    }

    private static UIElement BuildInterfacesTab(AbapObject obj, SapTheme theme, SapAppState app)
    {
        var dock = new DockPanel { Background = theme.Card };
        var hdr = SapUi.MakeTableHeader(theme, ("Interface", 360, HorizontalAlignment.Left));
        DockPanel.SetDock(hdr, Dock.Top);
        dock.Children.Add(hdr);

        var sp = new StackPanel();
        for (int i = 0; i < obj.Interfaces.Count; i++)
        {
            var intf = obj.Interfaces[i];
            sp.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                () => app.NavigateToDefinition(intf),
                (intf, 360, true, true, theme.Link, HorizontalAlignment.Left)));
        }
        dock.Children.Add(new ScrollViewer { Content = sp, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        return dock;
    }

    private static UIElement BuildSourceCodeTab(SapAppState app, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        var dock = new DockPanel();
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(8, 5, 8, 5) };
        if (app.Se24EditMode)
        {
            bar.Children.Add(SapUi.MakeButton("Pretty Printer (Shift+F1)", theme, () => app.PrettyPrintSe24Editor()));
            bar.Children.Add(new Border { Width = 6 });
            bar.Children.Add(SapUi.MakeButton("Save (Ctrl+S)", theme, () => app.SaveActiveSe24Edit(), primary: true));
            bar.Children.Add(new Border { Width = 6 });
        }
        bar.Children.Add(new TextBlock
        {
            Text = "Tip: Double-click any symbol (or Ctrl+Double-Click in Change mode) for Forward Navigation.",
            FontSize = 11.5,
            Foreground = theme.Muted,
            VerticalAlignment = VerticalAlignment.Center
        });
        DockPanel.SetDock(bar, Dock.Top);
        dock.Children.Add(bar);

        var editor = new AbapCodeEditor();
        editor.Configure(app.Se24EditorText, app.Se24EditMode, app.IsDarkMode, theme);
        editor.SourceChanged += txt => app.Se24EditorText = txt;
        editor.DoubleClickSymbol += (sym, qual) => app.NavigateToDefinition(sym, qual);
        registerEditor(editor);
        dock.Children.Add(editor);
        return dock;
    }

    private static UIElement BuildMethodEditor(SapAppState app, AbapObject obj, SapTheme theme, Action<AbapCodeEditor> registerEditor)
    {
        var dock = new DockPanel();
        var m = obj.Methods.FirstOrDefault(x => x.Name.Equals(app.Se24ActiveMethod, StringComparison.OrdinalIgnoreCase));

        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(10, 6, 10, 6) };
        bar.Children.Add(SapUi.MakeButton("← Methods (F3)", theme, () => { app.Se24ActiveMethod = null; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton(app.Se24EditMode ? "Display Mode" : "Change (Ctrl+F1)", theme, () => { app.Se24EditMode = !app.Se24EditMode; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Signature", theme, () => { app.Se24ShowSignature = !app.Se24ShowSignature; app.NotifyChanged(); }, app.Se24ShowSignature));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Pretty Printer (Shift+F1)", theme, () => app.PrettyPrintSe24Editor()));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Check (Ctrl+F2)", theme, () => _ = app.CheckSe24Syntax()));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Save (Ctrl+S)", theme, () => app.SaveActiveSe24Edit()));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Test Method (F8)", theme, () => app.TriggerExecuteF8(), primary: true));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Where-Used", theme, () => app.RunWhereUsed(app.Se24ActiveMethod ?? obj.Name)));

        var barBorder = new Border { Background = theme.HeaderBrush, BorderBrush = theme.Border, BorderThickness = new Thickness(0, 0, 0, 1), Child = bar };
        DockPanel.SetDock(barBorder, Dock.Top);
        dock.Children.Add(barBorder);

        if (app.Se24ShowSignature && m != null && m.Parameters.Count > 0)
        {
            var sigStack = new StackPanel();
            sigStack.Children.Add(SapUi.MakeTableHeader(theme,
                ("Parameter", 200, HorizontalAlignment.Left),
                ("Kind", 110, HorizontalAlignment.Left),
                ("Typing", 110, HorizontalAlignment.Left),
                ("Type", 240, HorizontalAlignment.Left),
                ("Opt", 50, HorizontalAlignment.Center)));
            for (int i = 0; i < m.Parameters.Count; i++)
            {
                var p = m.Parameters[i];
                sigStack.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                    () => app.NavigateToDefinition(p.TypeName),
                    (p.Name, 200, true, true, theme.Fg, HorizontalAlignment.Left),
                    (p.Kind, 110, false, true, theme.Primary, HorizontalAlignment.Left),
                    (p.Typing, 110, false, true, theme.Muted, HorizontalAlignment.Left),
                    (p.TypeName, 240, false, true, theme.Link, HorizontalAlignment.Left),
                    (p.Optional ? "X" : "", 50, false, true, theme.Fg, HorizontalAlignment.Center)));
            }
            var sigSv = new ScrollViewer { Content = sigStack, MaxHeight = 140, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Background = theme.Card };
            DockPanel.SetDock(sigSv, Dock.Top);
            dock.Children.Add(sigSv);
        }

        var editor = new AbapCodeEditor();
        editor.Configure(app.Se24EditorText, app.Se24EditMode, app.IsDarkMode, theme);
        editor.SourceChanged += txt => app.Se24EditorText = txt;
        editor.DoubleClickSymbol += (sym, qual) => app.NavigateToDefinition(sym, qual);
        registerEditor(editor);
        dock.Children.Add(editor);
        return dock;
    }

    private static UIElement BuildTestScreen(SapAppState app, AbapObject obj, SapTheme theme)
    {
        var root = new StackPanel { Margin = new Thickness(16) };

        var topBar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 10) };
        topBar.Children.Add(SapUi.MakeButton("← Back (F3)", theme, () => { app.Se24TestMode = false; app.Se24DebugActive = false; app.NotifyChanged(); }));
        topBar.Children.Add(new Border { Width = 8 });
        topBar.Children.Add(SapUi.MakeButton("Execute (F8)", theme, () => app.RunSe24MethodF8(), primary: true));
        topBar.Children.Add(new Border { Width = 8 });
        topBar.Children.Add(SapUi.MakeButton(app.DebuggerArmed ? "/h Armed ●" : "Arm /h Debugger", theme, () => app.ExecuteOkCode("/h")));
        root.Children.Add(topBar);

        var method = obj.Methods.FirstOrDefault(x => x.Name.Equals(app.Se24TestMethod, StringComparison.OrdinalIgnoreCase));
        var cardStack = new StackPanel();
        cardStack.Children.Add(SapUi.MakeSectionTitle($"Test Method: {obj.Name}=>{app.Se24TestMethod}", theme));

        // Method picker
        var combo = new ComboBox { Width = 300, FontFamily = SapTheme.MonoFont, FontSize = 12 };
        foreach (var m in obj.Methods.Where(x => !string.IsNullOrEmpty(x.Code)))
            combo.Items.Add(m.Name);
        combo.SelectedItem = app.Se24TestMethod;
        combo.SelectionChanged += (_, _) =>
        {
            if (combo.SelectedItem is string s && s != app.Se24TestMethod)
            {
                app.Se24TestMethod = s;
                app.Se24ExecResult = null;
                app.NotifyChanged();
            }
        };
        cardStack.Children.Add(SapUi.MakeFieldRow("Method:", combo, theme, 130));

        // Importing parameters
        if (method != null)
        {
            foreach (var p in method.Parameters.Where(x => x.Kind is "IMPORTING" or "CHANGING"))
            {
                app.Se24TestInputs.TryGetValue(p.Name, out var curVal);
                var tb = SapUi.MakeTextBox(curVal ?? "", theme, 280, mono: true,
                    onTextChanged: v => app.Se24TestInputs[p.Name] = v,
                    onEnter: () => app.RunSe24MethodF8());
                cardStack.Children.Add(SapUi.MakeFieldRow($"{p.Name} ({p.TypeName}):", tb, theme, 220));
            }
        }
        root.Children.Add(SapUi.MakeCard(cardStack, theme));

        // /h New ABAP Debugger Step-Through Panel
        if (app.Se24DebugActive && app.Se24ExecResult != null && app.Se24ExecResult.Trace.Count > 0)
        {
            root.Children.Add(new Border { Height = 12 });
            root.Children.Add(BuildDebuggerPanel(app, app.Se24ExecResult, theme));
        }

        // Execution Output
        if (app.Se24ExecResult != null)
        {
            root.Children.Add(new Border { Height = 12 });
            root.Children.Add(BuildExecResultCard(app.Se24ExecResult, theme));
        }

        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private static UIElement BuildDebuggerPanel(SapAppState app, AbapExecResult res, SapTheme theme)
    {
        int idx = Math.Clamp(app.Se24DebugStepIdx, 0, Math.Max(0, res.Trace.Count - 1));
        var step = res.Trace[idx];

        var sp = new StackPanel();
        var hdr = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 8) };
        hdr.Children.Add(new TextBlock
        {
            Text = $"New ABAP Debugger (/h) — Step {idx + 1} / {res.Trace.Count} (Line {step.Line})  SY-SUBRC={step.SySubrc}  SY-TABIX={step.SyTabix}",
            FontWeight = FontWeights.Bold,
            FontSize = 12.5,
            Foreground = theme.Amber,
            VerticalAlignment = VerticalAlignment.Center
        });
        hdr.Children.Add(new Border { Width = 14 });
        hdr.Children.Add(SapUi.MakeButton("Prev", theme, () => { app.Se24DebugStepIdx = Math.Max(0, idx - 1); app.NotifyChanged(); }));
        hdr.Children.Add(new Border { Width = 4 });
        hdr.Children.Add(SapUi.MakeButton("Step (F5)", theme, () => { app.Se24DebugStepIdx = Math.Min(res.Trace.Count - 1, idx + 1); app.NotifyChanged(); }, primary: true));
        hdr.Children.Add(new Border { Width = 4 });
        hdr.Children.Add(SapUi.MakeButton("Continue (F8)", theme, () => { app.Se24DebugStepIdx = res.Trace.Count - 1; app.NotifyChanged(); }));
        hdr.Children.Add(new Border { Width = 4 });
        hdr.Children.Add(SapUi.MakeButton("Close Debugger", theme, () => { app.Se24DebugActive = false; app.NotifyChanged(); }));
        sp.Children.Add(hdr);

        sp.Children.Add(new Border
        {
            Background = theme.InputBg,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(8),
            Margin = new Thickness(0, 0, 0, 8),
            Child = new TextBlock
            {
                Text = $"▶ Line {step.Line}: {step.Statement}",
                FontFamily = SapTheme.MonoFont,
                FontSize = 12,
                Foreground = theme.Primary,
                FontWeight = FontWeights.Bold
            }
        });

        sp.Children.Add(SapUi.MakeTableHeader(theme, ("Local Variable", 240, HorizontalAlignment.Left), ("Value", 520, HorizontalAlignment.Left)));
        var locStack = new StackPanel();
        int rowIdx = 0;
        foreach (var kv in step.Locals.OrderBy(x => x.Key, StringComparer.Ordinal))
        {
            locStack.Children.Add(SapUi.MakeTableRow(theme, false, rowIdx++ % 2 == 0, null, null,
                (kv.Key, 240, true, true, theme.Fg, HorizontalAlignment.Left),
                (kv.Value, 520, false, true, theme.Muted, HorizontalAlignment.Left)));
        }
        sp.Children.Add(new ScrollViewer { Content = locStack, MaxHeight = 180, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });

        return SapUi.MakeCard(sp, theme);
    }

    public static UIElement BuildExecResultCard(AbapExecResult res, SapTheme theme)
    {
        var sp = new StackPanel();
        sp.Children.Add(new TextBlock
        {
            Text = res.Ok
                ? $"✓ Execution Succeeded in {res.DurationMs} ms  |  SY-SUBRC = {res.SySubrc}  |  SY-DBCNT = {res.SyDbcnt}"
                : $"✖ Execution Failed: {res.Error}",
            FontWeight = FontWeights.Bold,
            FontSize = 12.5,
            Foreground = res.Ok ? theme.Green : theme.Red,
            Margin = new Thickness(0, 0, 0, 8)
        });

        if (res.Returning != null)
        {
            sp.Children.Add(new TextBlock
            {
                Text = $"RETURNING: {res.Returning}",
                FontFamily = SapTheme.MonoFont,
                FontSize = 12,
                FontWeight = FontWeights.Bold,
                Foreground = theme.Primary,
                Margin = new Thickness(0, 0, 0, 6)
            });
        }

        if (res.WriteOutput.Count > 0)
        {
            sp.Children.Add(new TextBlock { Text = "ABAP List Output (WRITE):", FontWeight = FontWeights.Bold, FontSize = 11.5, Foreground = theme.Muted, Margin = new Thickness(0, 4, 0, 4) });
            sp.Children.Add(new Border
            {
                Background = theme.InputBg,
                BorderBrush = theme.Border,
                BorderThickness = new Thickness(1),
                Padding = new Thickness(8),
                Margin = new Thickness(0, 0, 0, 8),
                Child = new TextBlock
                {
                    Text = string.Join("\n", res.WriteOutput),
                    FontFamily = SapTheme.MonoFont,
                    FontSize = 12,
                    Foreground = theme.Fg
                }
            });
        }

        if (res.SqlTrace.Count > 0)
        {
            sp.Children.Add(new TextBlock { Text = $"SQLite 3 Trace ({res.SqlTrace.Count}):", FontWeight = FontWeights.Bold, FontSize = 11.5, Foreground = theme.Muted, Margin = new Thickness(0, 4, 0, 4) });
            sp.Children.Add(new TextBlock
            {
                Text = string.Join("\n", res.SqlTrace),
                FontFamily = SapTheme.MonoFont,
                FontSize = 11,
                Foreground = theme.Muted,
                Margin = new Thickness(0, 0, 0, 8)
            });
        }

        if (res.Locals.Count > 0)
        {
            sp.Children.Add(SapUi.MakeTableHeader(theme, ("Variable", 240, HorizontalAlignment.Left), ("Value", 520, HorizontalAlignment.Left)));
            int i = 0;
            foreach (var kv in res.Locals.OrderBy(x => x.Key, StringComparer.Ordinal))
            {
                sp.Children.Add(SapUi.MakeTableRow(theme, false, i++ % 2 == 0, null, null,
                    (kv.Key, 240, true, true, theme.Fg, HorizontalAlignment.Left),
                    (kv.Value, 520, false, true, theme.Muted, HorizontalAlignment.Left)));
            }
        }

        return SapUi.MakeCard(sp, theme);
    }

    private static UIElement BuildUnitTestPanel(SapAppState app, SapTheme theme)
    {
        var sp = new StackPanel { Background = theme.Card };
        var hdr = new DockPanel { Background = theme.HeaderBrush };
        var closeBtn = SapUi.MakeButton("Close", theme, () => { app.ShowUnitTestPanel = false; app.NotifyChanged(); });
        DockPanel.SetDock(closeBtn, Dock.Right);
        hdr.Children.Add(closeBtn);
        hdr.Children.Add(new TextBlock
        {
            Text = $"ABAP Unit Results — {app.Se24UnitResults.Count(r => r.Passed)}/{app.Se24UnitResults.Count} passed",
            FontWeight = FontWeights.Bold,
            FontSize = 12,
            Foreground = theme.Fg,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(8, 4, 8, 4)
        });
        sp.Children.Add(hdr);
        sp.Children.Add(SapUi.MakeTableHeader(theme,
            ("Status", 75, HorizontalAlignment.Center),
            ("Test Method", 260, HorizontalAlignment.Left),
            ("Duration", 90, HorizontalAlignment.Right),
            ("Message", 440, HorizontalAlignment.Left)));
        for (int i = 0; i < app.Se24UnitResults.Count; i++)
        {
            var r = app.Se24UnitResults[i];
            sp.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null, null,
                (r.Passed ? "PASS" : "FAIL", 75, true, true, r.Passed ? theme.Green : theme.Red, HorizontalAlignment.Center),
                (r.Method, 260, true, true, theme.Fg, HorizontalAlignment.Left),
                ($"{r.DurationMs} ms", 90, false, true, theme.Muted, HorizontalAlignment.Right),
                (r.Message, 440, false, false, r.Passed ? theme.Fg : theme.Red, HorizontalAlignment.Left)));
        }
        return new Border
        {
            BorderBrush = theme.Primary,
            BorderThickness = new Thickness(0, 2, 0, 0),
            Child = sp
        };
    }
}
