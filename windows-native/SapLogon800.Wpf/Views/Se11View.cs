using System.Windows;
using System.Windows.Controls;
using SapLogon800.Core;

namespace SapLogon800.Wpf.Views;

public static class Se11View
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        if (!app.Se11InObject) return BuildInitialScreen(app, theme);
        if (!app.Model.Ddic.TryGetValue(app.Se11InputName.ToUpperInvariant(), out var dd))
        {
            app.Se11InObject = false;
            return BuildInitialScreen(app, theme);
        }
        return BuildDdicDetail(app, dd, theme);
    }

    private static UIElement BuildInitialScreen(SapAppState app, SapTheme theme)
    {
        var items = app.Model.Ddic.Values.OrderBy(d => d.Kind).ThenBy(d => d.Name, StringComparer.Ordinal).ToList();
        var root = new StackPanel { Margin = new Thickness(14) };
        var form = new StackPanel();

        void AddRadio(string id, string label)
        {
            var rb = new RadioButton
            {
                Content = label,
                IsChecked = app.Se11Radio == id,
                Foreground = theme.Fg,
                FontSize = 11.5,
                Margin = new Thickness(0, 2, 14, 2),
                GroupName = "Se11Kind"
            };
            rb.Checked += (_, _) => { app.Se11Radio = id; app.NotifyChanged(); };
            form.Children.Add(rb);
        }

        AddRadio("TABL", "Database table / Structure (TABL / STRU)");
        AddRadio("DATA_TYPE", "Data type (Data Element / Table Type — DTEL / TTYP)");
        AddRadio("DOMA", "Domain (DOMA)");
        AddRadio("DDLS", "CDS Data Definition (DDLS)");

        var inputWithF4 = SapUi.MakeInputWithF4(
            app.Se11InputName,
            theme,
            300,
            onChanged: v => app.Se11InputName = v,
            onEnter: () => OpenSe11(app),
            onF4: () =>
            {
                var f4Items = items.Select(d => (d.Name, d.Kind, d.Description)).ToList();
                var picked = F4HelpDialog.Show("ABAP Dictionary Objects (SE11)", f4Items, theme);
                if (!string.IsNullOrEmpty(picked))
                {
                    app.Se11InputName = picked;
                    app.NotifyChanged();
                }
            });
        form.Children.Add(SapUi.MakeFieldRow("Object name", inputWithF4, theme, 120));

        var btnRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(120, 8, 0, 2) };
        btnRow.Children.Add(SapUi.MakeButton("Display", theme, () => OpenSe11(app), primary: true));
        btnRow.Children.Add(new Border { Width = 5 });
        btnRow.Children.Add(SapUi.MakeButton("Create", theme, () => app.CreateNewSe11Object(app.Se11InputName, app.Se11Radio, "New DDIC Object")));
        form.Children.Add(btnRow);

        var frame = SapUi.MakeSapFrame("ABAP Dictionary: Initial Screen", form, theme);
        frame.MaxWidth = 680;
        frame.HorizontalAlignment = HorizontalAlignment.Left;
        root.Children.Add(frame);
        root.Children.Add(new Border { Height = 12 });

        var listPanel = new StackPanel();
        listPanel.Children.Add(SapUi.MakeTableHeader(theme,
            ("Object Name", 250, HorizontalAlignment.Left),
            ("Kind", 70, HorizontalAlignment.Center),
            ("Data Type", 110, HorizontalAlignment.Left),
            ("Length", 70, HorizontalAlignment.Right),
            ("Description", 420, HorizontalAlignment.Left)));

        var rows = new StackPanel();
        for (int i = 0; i < items.Count; i++)
        {
            var d = items[i];
            bool sel = d.Name.Equals(app.Se11InputName, StringComparison.OrdinalIgnoreCase);
            rows.Children.Add(SapUi.MakeTableRow(theme, sel, i % 2 == 0,
                onClick: () => { app.Se11InputName = d.Name; app.NotifyChanged(); },
                onDoubleClick: () => { app.Se11InputName = d.Name; OpenSe11(app); },
                (d.Name, 250, true, true, theme.Link, HorizontalAlignment.Left),
                (d.Kind, 70, true, true, theme.Primary, HorizontalAlignment.Center),
                (d.Datatype, 110, false, true, theme.Fg, HorizontalAlignment.Left),
                (d.Length > 0 ? d.Length.ToString() : "", 70, false, true, theme.Fg, HorizontalAlignment.Right),
                (d.Description, 420, false, false, theme.Muted, HorizontalAlignment.Left)));
        }
        listPanel.Children.Add(new ScrollViewer { Content = rows, MaxHeight = 380, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        root.Children.Add(SapUi.MakeSapFrame($"Repository Dictionary Objects ({items.Count}) — Double-click to display", listPanel, theme));
        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private static void OpenSe11(SapAppState app)
    {
        var key = app.Se11InputName.Trim().ToUpperInvariant();
        if (!app.Model.Ddic.ContainsKey(key))
        {
            app.SetStatus($"Dictionary object {key} not found.", true);
            return;
        }
        app.PushHistory();
        app.Se11InputName = key;
        app.Se11InObject = true;
        app.SetStatus($"Displayed Dictionary object {key}.");
    }

    private static UIElement BuildDdicDetail(SapAppState app, DdicObject dd, SapTheme theme)
    {
        var root = new StackPanel { Margin = new Thickness(16) };

        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 10) };
        bar.Children.Add(SapUi.MakeButton("← Initial Screen (F3)", theme, () => { app.Se11InObject = false; app.NotifyChanged(); }));
        if (dd.Kind == "TABL")
        {
            bar.Children.Add(new Border { Width = 8 });
            bar.Children.Add(SapUi.MakeButton("Contents (SE16N)", theme, () =>
            {
                app.PushHistory();
                app.TCode = SapTCode.Se16n;
                app.Se16TableName = dd.Name;
                app.ExecuteSe16nQuery();
            }, primary: true));
        }
        root.Children.Add(bar);

        // Header summary card
        var hdrStack = new StackPanel();
        hdrStack.Children.Add(SapUi.MakeSectionTitle($"{dd.Kind}: {dd.Name} — {dd.Description}", theme));
        if (!string.IsNullOrEmpty(dd.DeliveryClass))
            hdrStack.Children.Add(SapUi.MakeFieldRow("Delivery Class:", new TextBlock { Text = dd.DeliveryClass, Foreground = theme.Fg }, theme));
        if (!string.IsNullOrEmpty(dd.Domain))
        {
            var domBtn = SapUi.MakeButton(dd.Domain, theme, () => app.NavigateToDefinition(dd.Domain));
            hdrStack.Children.Add(SapUi.MakeFieldRow("Domain / Row Type:", domBtn, theme));
        }
        if (!string.IsNullOrEmpty(dd.Datatype))
            hdrStack.Children.Add(SapUi.MakeFieldRow("Data Type / Length:", new TextBlock { Text = $"{dd.Datatype} ({dd.Length}, Dec: {dd.Decimals})", FontFamily = SapTheme.MonoFont, Foreground = theme.Fg }, theme));
        if (!string.IsNullOrEmpty(dd.TabArt))
            hdrStack.Children.Add(SapUi.MakeFieldRow("Technical Settings:", new TextBlock { Text = $"Data Class: {dd.TabArt}  |  Size Cat: {dd.TabKat}  |  Buffering: {dd.BufAllow}", Foreground = theme.Muted }, theme));
        root.Children.Add(SapUi.MakeCard(hdrStack, theme));

        // Fields table for TABL / STRU
        if (dd.Fields.Count > 0)
        {
            root.Children.Add(new Border { Height = 12 });
            var fStack = new StackPanel();
            fStack.Children.Add(SapUi.MakeSectionTitle($"Fields ({dd.Fields.Count})", theme));
            fStack.Children.Add(SapUi.MakeTableHeader(theme,
                ("Field", 180, HorizontalAlignment.Left),
                ("Key", 45, HorizontalAlignment.Center),
                ("Init", 45, HorizontalAlignment.Center),
                ("Data Element", 200, HorizontalAlignment.Left),
                ("Type", 80, HorizontalAlignment.Left),
                ("Len", 60, HorizontalAlignment.Right),
                ("Short Description", 300, HorizontalAlignment.Left)));
            for (int i = 0; i < dd.Fields.Count; i++)
            {
                var f = dd.Fields[i];
                fStack.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null,
                    !string.IsNullOrEmpty(f.Rollname) ? () => app.NavigateToDefinition(f.Rollname) : null,
                    (f.Name, 180, f.IsKey, true, theme.Fg, HorizontalAlignment.Left),
                    (f.IsKey ? "X" : "", 45, true, true, theme.Primary, HorizontalAlignment.Center),
                    (f.NotNull ? "X" : "", 45, false, true, theme.Muted, HorizontalAlignment.Center),
                    (f.Rollname, 200, false, true, theme.Link, HorizontalAlignment.Left),
                    (f.Datatype, 80, false, true, theme.Fg, HorizontalAlignment.Left),
                    (f.Length > 0 ? f.Length.ToString() : "", 60, false, true, theme.Fg, HorizontalAlignment.Right),
                    (f.Description, 300, false, false, theme.Muted, HorizontalAlignment.Left)));
            }
            root.Children.Add(SapUi.MakeCard(fStack, theme, new Thickness(10)));
        }

        // Fixed Values for DOMA
        if (dd.FixedValues.Count > 0)
        {
            root.Children.Add(new Border { Height = 12 });
            var fvStack = new StackPanel();
            fvStack.Children.Add(SapUi.MakeSectionTitle("Domain Value Range (Fixed Values)", theme));
            fvStack.Children.Add(SapUi.MakeTableHeader(theme,
                ("Fix.Val.", 140, HorizontalAlignment.Left),
                ("Upper Limit", 140, HorizontalAlignment.Left),
                ("Short Description", 440, HorizontalAlignment.Left)));
            for (int i = 0; i < dd.FixedValues.Count; i++)
            {
                var fv = dd.FixedValues[i];
                fvStack.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null, null,
                    (fv.Low, 140, true, true, theme.Fg, HorizontalAlignment.Left),
                    (fv.High, 140, false, true, theme.Fg, HorizontalAlignment.Left),
                    (fv.Desc, 440, false, false, theme.Muted, HorizontalAlignment.Left)));
            }
            root.Children.Add(SapUi.MakeCard(fvStack, theme, new Thickness(10)));
        }

        // Data Element Field Labels
        if (dd.Kind == "DTEL")
        {
            root.Children.Add(new Border { Height = 12 });
            var lblStack = new StackPanel();
            lblStack.Children.Add(SapUi.MakeSectionTitle("Field Labels", theme));
            lblStack.Children.Add(SapUi.MakeFieldRow($"Short ({dd.ScrLen1}):", new TextBlock { Text = dd.ScrTextS, Foreground = theme.Fg }, theme));
            lblStack.Children.Add(SapUi.MakeFieldRow($"Medium ({dd.ScrLen2}):", new TextBlock { Text = dd.ScrTextM, Foreground = theme.Fg }, theme));
            lblStack.Children.Add(SapUi.MakeFieldRow($"Long ({dd.ScrLen3}):", new TextBlock { Text = dd.ScrTextL, Foreground = theme.Fg }, theme));
            lblStack.Children.Add(SapUi.MakeFieldRow($"Heading ({dd.HeadLen}):", new TextBlock { Text = dd.RepText, Foreground = theme.Fg }, theme));
            root.Children.Add(SapUi.MakeCard(lblStack, theme));
        }

        // Secondary Indexes
        if (dd.Indexes.Count > 0)
        {
            root.Children.Add(new Border { Height = 12 });
            var idxStack = new StackPanel();
            idxStack.Children.Add(SapUi.MakeSectionTitle("Secondary Indexes", theme));
            foreach (var ix in dd.Indexes)
            {
                idxStack.Children.Add(new TextBlock
                {
                    Text = $"{ix.Name}: {string.Join(", ", ix.Fields)} — {ix.Description}",
                    FontFamily = SapTheme.MonoFont,
                    FontSize = 11.5,
                    Foreground = theme.Fg,
                    Margin = new Thickness(0, 2, 0, 2)
                });
            }
            root.Children.Add(SapUi.MakeCard(idxStack, theme));
        }

        // DDL / CDS Source
        if (!string.IsNullOrEmpty(dd.Ddl))
        {
            root.Children.Add(new Border { Height = 12 });
            var ddlCard = new StackPanel();
            ddlCard.Children.Add(SapUi.MakeSectionTitle("DDL Source", theme));
            var ed = new AbapCodeEditor { Height = 260 };
            ed.Configure(dd.Ddl, false, app.IsDarkMode, theme);
            ddlCard.Children.Add(ed);
            root.Children.Add(SapUi.MakeCard(ddlCard, theme));
        }

        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }
}
