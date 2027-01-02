using System.IO;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using SapLogon800.Core;

namespace SapLogon800.Wpf.Views;

public static class Se16nView
{
    public static UIElement Build(SapAppState app, SapTheme theme)
    {
        if (app.Se16ShowSql) return BuildSqlConsole(app, theme);
        if (app.Se16ShowResults) return BuildResultsGrid(app, theme);
        return BuildSelectionScreen(app, theme);
    }

    private static UIElement BuildSelectionScreen(SapAppState app, SapTheme theme)
    {
        var root = new StackPanel { Margin = new Thickness(20) };
        var card = new StackPanel();
        card.Children.Add(SapUi.MakeSectionTitle($"General Table Display (SE16N){(app.Se16EditMode ? " — &SAP_EDIT ACTIVE" : "")}", theme));

        var tables = app.Db.ListTableNames();
        var tblCombo = new ComboBox { Width = 280, IsEditable = true, FontFamily = SapTheme.MonoFont, FontSize = 12, Text = app.Se16TableName };
        foreach (var t in tables) tblCombo.Items.Add(t);
        tblCombo.SelectionChanged += (_, _) =>
        {
            if (tblCombo.SelectedItem is string s)
            {
                app.Se16TableName = s;
                app.Se16FromFilters.Clear();
                app.Se16ToFilters.Clear();
                app.NotifyChanged();
            }
        };
        tblCombo.LostFocus += (_, _) => app.Se16TableName = tblCombo.Text.Trim().ToUpperInvariant();

        card.Children.Add(SapUi.MakeFieldRow("Table:", tblCombo, theme, 130));
        card.Children.Add(SapUi.MakeFieldRow("Max. No. of Hits:", SapUi.MakeTextBox(app.Se16MaxHits, theme, 100, true, v => app.Se16MaxHits = v), theme, 130));

        var btnRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(130, 10, 0, 4) };
        btnRow.Children.Add(SapUi.MakeButton("Execute (F8)", theme, () => app.ExecuteSe16nQuery(), primary: true));
        btnRow.Children.Add(new Border { Width = 6 });
        btnRow.Children.Add(SapUi.MakeButton("SQL Console", theme, () => { app.Se16ShowSql = true; app.NotifyChanged(); }));
        btnRow.Children.Add(new Border { Width = 6 });
        btnRow.Children.Add(SapUi.MakeButton(app.Se16EditMode ? "&SAP_EDIT: ON" : "Enable &SAP_EDIT", theme, () => app.ExecuteOkCode("&SAP_EDIT")));
        card.Children.Add(btnRow);
        root.Children.Add(SapUi.MakeCard(card, theme));

        // Field selection criteria if table exists
        if (!string.IsNullOrWhiteSpace(app.Se16TableName))
        {
            var pragma = app.Db.ExecuteSql($"PRAGMA table_info(\"{NativeSqliteEngine.SanitizeIdent(app.Se16TableName)}\")");
            if (pragma.Rows.Count > 0)
            {
                root.Children.Add(new Border { Height = 12 });
                var fCard = new StackPanel();
                fCard.Children.Add(SapUi.MakeSectionTitle($"Selection Criteria — {app.Se16TableName}", theme));
                foreach (var r in pragma.Rows)
                {
                    if (!r.TryGetValue("NAME", out var colName) || string.IsNullOrEmpty(colName)) continue;
                    app.Se16FromFilters.TryGetValue(colName, out var fv);
                    app.Se16ToFilters.TryGetValue(colName, out var tv);
                    var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 2, 0, 2) };
                    row.Children.Add(new TextBlock { Text = colName, Width = 170, FontFamily = SapTheme.MonoFont, FontSize = 11.5, Foreground = theme.Fg, VerticalAlignment = VerticalAlignment.Center });
                    row.Children.Add(SapUi.MakeTextBox(fv ?? "", theme, 180, true, v => app.Se16FromFilters[colName] = v, () => app.ExecuteSe16nQuery()));
                    row.Children.Add(new TextBlock { Text = " to ", Foreground = theme.Muted, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(6, 0, 6, 0) });
                    row.Children.Add(SapUi.MakeTextBox(tv ?? "", theme, 180, true, v => app.Se16ToFilters[colName] = v, () => app.ExecuteSe16nQuery()));
                    fCard.Children.Add(row);
                }
                root.Children.Add(SapUi.MakeCard(fCard, theme));
            }
        }

        return new ScrollViewer { Content = root, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private static UIElement BuildResultsGrid(SapAppState app, SapTheme theme)
    {
        var dock = new DockPanel();
        var res = app.Se16SqlResult;

        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(10, 6, 10, 6) };
        bar.Children.Add(SapUi.MakeButton("← Selection (F3)", theme, () => { app.Se16ShowResults = false; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Refresh (F8)", theme, () => app.ExecuteSe16nQuery()));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("SQL Console", theme, () => { app.Se16ShowSql = true; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton(app.Se16EditMode ? "&SAP_EDIT: ON" : "&SAP_EDIT", theme, () => app.ExecuteOkCode("&SAP_EDIT"), app.Se16EditMode));

        if (app.Se16EditMode && res != null && res.Columns.Count > 0)
        {
            bar.Children.Add(new Border { Width = 6 });
            bar.Children.Add(SapUi.MakeButton("+ Append Row", theme, () =>
            {
                var empty = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                foreach (var c in res.Columns) empty[c] = "";
                res.Rows.Add(empty);
                app.NotifyChanged();
            }));
            bar.Children.Add(new Border { Width = 6 });
            bar.Children.Add(SapUi.MakeButton("Save Changes to SQLite", theme, () =>
            {
                var saved = app.Db.SaveTableRows(app.Se16TableName, res.Columns, res.Rows);
                app.SetStatus(saved.Message, saved.Error != null);
            }, primary: true));
        }

        if (res != null && res.Columns.Count > 0)
        {
            bar.Children.Add(new Border { Width = 6 });
            bar.Children.Add(SapUi.MakeButton("Export CSV", theme, () =>
            {
                var dlg = new SaveFileDialog
                {
                    FileName = $"{app.Se16TableName}.csv",
                    Filter = "CSV files (*.csv)|*.csv|All files (*.*)|*.*"
                };
                if (dlg.ShowDialog() == true)
                {
                    File.WriteAllText(dlg.FileName, NativeSqliteEngine.ToCsv(res.Columns, res.Rows));
                    app.SetStatus($"Exported {res.Rows.Count} row(s) to {dlg.FileName}.");
                }
            }));
        }

        var barBorder = new Border { Background = theme.HeaderBrush, BorderBrush = theme.Border, BorderThickness = new Thickness(0, 0, 0, 1), Child = bar };
        DockPanel.SetDock(barBorder, Dock.Top);
        dock.Children.Add(barBorder);

        if (res == null || res.Error != null)
        {
            dock.Children.Add(new TextBlock
            {
                Text = res?.Error ?? "No results.",
                Foreground = theme.Red,
                Margin = new Thickness(16),
                FontSize = 13
            });
            return dock;
        }

        double colWidth = Math.Clamp(1100.0 / Math.Max(1, res.Columns.Count), 120, 240);
        var gridStack = new StackPanel();
        gridStack.Children.Add(SapUi.MakeTableHeader(theme, res.Columns.Select(c => (c, colWidth, HorizontalAlignment.Left)).ToArray()));

        for (int rIdx = 0; rIdx < res.Rows.Count; rIdx++)
        {
            var row = res.Rows[rIdx];
            if (!app.Se16EditMode)
            {
                var cells = res.Columns.Select(c => (row.TryGetValue(c, out var v) ? v : "", colWidth, false, true, (System.Windows.Media.Brush?)theme.Fg, HorizontalAlignment.Left)).ToArray();
                gridStack.Children.Add(SapUi.MakeTableRow(theme, false, rIdx % 2 == 0, null, null, cells));
            }
            else
            {
                var rowSp = new StackPanel { Orientation = Orientation.Horizontal, Background = rIdx % 2 == 0 ? theme.Card : theme.Zebra };
                int capturedIdx = rIdx;
                var delBtn = SapUi.MakeIconButton("✕", theme.Red, theme, "Delete Row", () =>
                {
                    res.Rows.RemoveAt(capturedIdx);
                    app.NotifyChanged();
                });
                delBtn.Width = 24; delBtn.Height = 24;
                rowSp.Children.Add(delBtn);

                foreach (var c in res.Columns)
                {
                    var colKey = c;
                    row.TryGetValue(colKey, out var curVal);
                    var tb = SapUi.MakeTextBox(curVal ?? "", theme, colWidth, mono: true, onTextChanged: v => row[colKey] = v);
                    rowSp.Children.Add(tb);
                }
                gridStack.Children.Add(rowSp);
            }
        }

        dock.Children.Add(new ScrollViewer
        {
            Content = gridStack,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            Background = theme.Card
        });
        return dock;
    }

    private static UIElement BuildSqlConsole(SapAppState app, SapTheme theme)
    {
        var dock = new DockPanel { Margin = new Thickness(12) };

        var top = new StackPanel { Margin = new Thickness(0, 0, 0, 8) };
        var bar = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 0, 0, 6) };
        bar.Children.Add(SapUi.MakeButton("← Back to SE16N", theme, () => { app.Se16ShowSql = false; app.NotifyChanged(); }));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("Run SQL (F8)", theme, () =>
        {
            var r = app.Db.ExecuteSql(app.Se16SqlText);
            app.Se16SqlResult = r;
            app.SetStatus(r.Message, r.Error != null);
        }, primary: true));
        bar.Children.Add(new Border { Width = 6 });
        bar.Children.Add(SapUi.MakeButton("SHOW TABLES", theme, () =>
        {
            app.Se16SqlText = "SHOW TABLES";
            var r = app.Db.ExecuteSql("SHOW TABLES");
            app.Se16SqlResult = r;
            app.SetStatus(r.Message, r.Error != null);
        }));
        top.Children.Add(bar);

        var sqlBox = new TextBox
        {
            Text = app.Se16SqlText,
            AcceptsReturn = true,
            Height = 96,
            FontFamily = SapTheme.MonoFont,
            FontSize = 12,
            Foreground = theme.Fg,
            Background = theme.InputBg,
            BorderBrush = theme.Border,
            Padding = new Thickness(6),
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto
        };
        sqlBox.TextChanged += (_, _) => app.Se16SqlText = sqlBox.Text;
        top.Children.Add(sqlBox);

        DockPanel.SetDock(top, Dock.Top);
        dock.Children.Add(top);

        if (app.Se16SqlResult != null)
        {
            if (app.Se16SqlResult.Error != null)
            {
                dock.Children.Add(new TextBlock { Text = app.Se16SqlResult.Error, Foreground = theme.Red, Margin = new Thickness(4) });
            }
            else if (app.Se16SqlResult.Columns.Count > 0)
            {
                double colW = Math.Clamp(1050.0 / Math.Max(1, app.Se16SqlResult.Columns.Count), 130, 260);
                var sp = new StackPanel();
                sp.Children.Add(SapUi.MakeTableHeader(theme, app.Se16SqlResult.Columns.Select(c => (c, colW, HorizontalAlignment.Left)).ToArray()));
                for (int i = 0; i < app.Se16SqlResult.Rows.Count; i++)
                {
                    var row = app.Se16SqlResult.Rows[i];
                    var cells = app.Se16SqlResult.Columns.Select(c => (row.TryGetValue(c, out var v) ? v : "", colW, false, true, (System.Windows.Media.Brush?)theme.Fg, HorizontalAlignment.Left)).ToArray();
                    sp.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0, null, null, cells));
                }
                dock.Children.Add(new ScrollViewer { Content = sp, VerticalScrollBarVisibility = ScrollBarVisibility.Auto, HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, Background = theme.Card });
            }
        }
        return dock;
    }
}
