using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace SapLogon800.Wpf;

/// <summary>
/// Authentic SAP GUI Blue Crystal F4 Value Help Hit List modal dialog.
/// </summary>
public sealed class F4HelpDialog : Window
{
    public string? SelectedValue { get; private set; }
    private readonly List<(string Key, string Kind, string Description)> _allItems;
    private readonly SapTheme _theme;
    private readonly StackPanel _rowsPanel = new();
    private readonly TextBox _filterBox;
    private string _selectedKey = "";

    private F4HelpDialog(string title, List<(string Key, string Kind, string Description)> items, SapTheme theme)
    {
        _allItems = items;
        _theme = theme;
        Title = $"F4 Value Help — {title}";
        Width = 660;
        Height = 460;
        WindowStartupLocation = WindowStartupLocation.CenterOwner;
        Background = theme.CanvasBrush;
        ResizeMode = ResizeMode.CanResizeWithGrip;

        var dock = new DockPanel();

        // Top filter bar
        var topStack = new StackPanel { Background = theme.HeaderBrush };
        var filterRow = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(10, 8, 10, 8) };
        filterRow.Children.Add(new TextBlock
        {
            Text = "Search / Filter:",
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            FontWeight = FontWeights.SemiBold,
            Foreground = theme.Fg,
            VerticalAlignment = VerticalAlignment.Center,
            Margin = new Thickness(0, 0, 8, 0)
        });
        _filterBox = SapUi.MakeTextBox("", theme, 320, mono: true, onTextChanged: _ => RefreshRows(), onEnter: AcceptSelection);
        filterRow.Children.Add(_filterBox);
        topStack.Children.Add(filterRow);
        topStack.Children.Add(SapUi.MakeTableHeader(theme,
            ("Object Name", 240, HorizontalAlignment.Left),
            ("Kind", 75, HorizontalAlignment.Center),
            ("Short Description", 300, HorizontalAlignment.Left)));
        DockPanel.SetDock(topStack, Dock.Top);
        dock.Children.Add(topStack);

        // Bottom OK/Cancel bar
        var botBar = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Margin = new Thickness(10, 6, 10, 8) };
        botBar.Children.Add(SapUi.MakeButton("✓ Copy (Enter)", theme, AcceptSelection, primary: true));
        botBar.Children.Add(new Border { Width = 6 });
        botBar.Children.Add(SapUi.MakeButton("✕ Cancel (Esc)", theme, () => { DialogResult = false; Close(); }));
        var botBorder = new Border
        {
            Background = theme.StatusBarBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 1, 0, 0),
            Child = botBar
        };
        DockPanel.SetDock(botBorder, Dock.Bottom);
        dock.Children.Add(botBorder);

        dock.Children.Add(new ScrollViewer
        {
            Content = _rowsPanel,
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Background = theme.Card
        });

        Content = dock;
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape) { DialogResult = false; Close(); e.Handled = true; }
        };
        Loaded += (_, _) => _filterBox.Focus();

        RefreshRows();
    }

    private void RefreshRows()
    {
        _rowsPanel.Children.Clear();
        var q = _filterBox.Text.Trim();
        var filtered = string.IsNullOrEmpty(q)
            ? _allItems
            : _allItems.Where(i =>
                i.Key.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                i.Kind.Contains(q, StringComparison.OrdinalIgnoreCase) ||
                i.Description.Contains(q, StringComparison.OrdinalIgnoreCase)).ToList();

        if (filtered.Count > 0 && !filtered.Any(x => x.Key == _selectedKey))
            _selectedKey = filtered[0].Key;

        for (int i = 0; i < filtered.Count; i++)
        {
            var item = filtered[i];
            bool sel = item.Key == _selectedKey;
            _rowsPanel.Children.Add(SapUi.MakeTableRow(_theme, sel, i % 2 == 0,
                onClick: () => { _selectedKey = item.Key; RefreshRows(); },
                onDoubleClick: () => { _selectedKey = item.Key; AcceptSelection(); },
                (item.Key, 240, true, true, _theme.Link, HorizontalAlignment.Left),
                (item.Kind, 75, false, true, _theme.Primary, HorizontalAlignment.Center),
                (item.Description, 300, false, false, _theme.Fg, HorizontalAlignment.Left)));
        }
    }

    private void AcceptSelection()
    {
        if (!string.IsNullOrEmpty(_selectedKey))
        {
            SelectedValue = _selectedKey;
            DialogResult = true;
            Close();
        }
    }

    public static string? Show(string title, List<(string Key, string Kind, string Description)> items, SapTheme theme)
    {
        var dlg = new F4HelpDialog(title, items, theme);
        if (Application.Current?.MainWindow != null)
            dlg.Owner = Application.Current.MainWindow;
        return dlg.ShowDialog() == true ? dlg.SelectedValue : null;
    }
}
