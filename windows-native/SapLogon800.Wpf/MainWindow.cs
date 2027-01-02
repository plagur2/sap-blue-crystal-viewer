using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using SapLogon800.Core;
using SapLogon800.Wpf.Views;

namespace SapLogon800.Wpf;

public sealed class MainWindow : Window
{
    private readonly SapAppState _app;
    private readonly Grid _rootGrid = new();
    private TextBox? _okCodeBox;
    private AbapCodeEditor? _activeEditor;
    private bool _renderScheduled;

    public MainWindow(SapAppState app)
    {
        _app = app;
        Title = "SAP Logon 800 — S4H (800) — Blue Crystal Workbench";
        Width = 1320;
        Height = 840;
        MinWidth = 1120;
        MinHeight = 720;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Content = _rootGrid;

        _app.StateChanged += ScheduleRender;
        _app.EditorJumpRequested += line => Dispatcher.InvokeAsync(() => _activeEditor?.JumpToLine(line));
        _app.OkCodeFocusRequested += () => Dispatcher.InvokeAsync(() =>
        {
            _okCodeBox?.Focus();
            _okCodeBox?.SelectAll();
        });

        PreviewKeyDown += OnWindowKeyDown;
        Closed += (_, _) => _app.Dispose();

        Render();
    }

    private void ScheduleRender()
    {
        if (_renderScheduled) return;
        _renderScheduled = true;
        Dispatcher.InvokeAsync(() =>
        {
            _renderScheduled = false;
            Render();
        });
    }

    private void OnWindowKeyDown(object sender, KeyEventArgs e)
    {
        var mods = Keyboard.Modifiers;

        if ((e.Key == Key.F3 && mods == ModifierKeys.None) || (e.Key == Key.Left && mods == ModifierKeys.Alt))
        {
            _app.GoBack();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F3 && mods == ModifierKeys.Shift)
        {
            _app.ExecuteOkCode("/n");
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F12 && mods == ModifierKeys.None)
        {
            _app.GoBack();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F12 && mods == ModifierKeys.Alt)
        {
            _app.IsDarkMode = !_app.IsDarkMode;
            _app.NotifyChanged();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F8 && mods == ModifierKeys.None)
        {
            _app.TriggerExecuteF8();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F2 && mods == ModifierKeys.Control)
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) _app.CheckSe24Syntax();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F3 && mods == ModifierKeys.Control)
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject && _app.CheckSe24Syntax())
            {
                _app.SaveActiveSe24Edit();
                _app.SetStatus($"Activated {_app.Se24InputName.ToUpperInvariant()} (Ctrl+F3).");
            }
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F1 && mods == ModifierKeys.Shift)
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24EditMode) _app.PrettyPrintSe24Editor();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.F10 && mods == (ModifierKeys.Control | ModifierKeys.Shift))
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) _app.RunAbapUnitTestsForActiveClass();
            e.Handled = true;
            return;
        }
        if (e.Key == Key.S && mods == ModifierKeys.Control)
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) _app.SaveActiveSe24Edit();
            else if (_app.TCode == SapTCode.Se38 && _app.Se38InObject) _app.SaveActiveSe38Edit();
            e.Handled = true;
            return;
        }
        if ((e.Key == Key.K || e.Key == Key.L) && mods == ModifierKeys.Control)
        {
            _app.RequestOkCodeFocus();
            e.Handled = true;
        }
    }

    private void OpenLocalFolderDialog()
    {
        var dlg = new Microsoft.Win32.OpenFolderDialog
        {
            Title = "Select a local abapGit repository folder"
        };
        if (dlg.ShowDialog(this) == true && !string.IsNullOrWhiteSpace(dlg.FolderName))
        {
            _app.LoadLocalRepo(dlg.FolderName);
        }
    }

    private Menu BuildSapMenuBar(SapTheme theme)
    {
        var menu = new Menu
        {
            Background = theme.MenuBrush,
            Foreground = theme.Fg,
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            Padding = new Thickness(4, 1, 4, 1)
        };

        MenuItem MakeTop(string header) => new() { Header = header, Foreground = theme.Fg };
        MenuItem MakeItem(string header, Action action, string? shortcut = null)
        {
            var mi = new MenuItem { Header = header };
            if (!string.IsNullOrEmpty(shortcut)) mi.InputGestureText = shortcut;
            mi.Click += (_, _) => action();
            return mi;
        }

        // Context-sensitive SAP first menu
        string firstMenuTitle = _app.TCode switch
        {
            SapTCode.Se24 => "_Class",
            SapTCode.Se11 => "_Dictionary",
            SapTCode.Se16n => "_Table",
            SapTCode.Se38 => "_Program",
            SapTCode.Se37 => "_Function Module",
            SapTCode.Se80 => "_Workbench",
            _ => "_Menu"
        };
        var mObj = MakeTop(firstMenuTitle);
        mObj.Items.Add(MakeItem("Open Local ABAP Repository...", OpenLocalFolderDialog));
        mObj.Items.Add(MakeItem("Reload Current Repository", () => _ = _app.SelectRepoAsync(_app.SelectedRepoFullName)));
        mObj.Items.Add(new Separator());
        mObj.Items.Add(MakeItem("Check Syntax", () => { if (_app.TCode == SapTCode.Se24) _app.CheckSe24Syntax(); }, "Ctrl+F2"));
        mObj.Items.Add(MakeItem("Activate", () => { if (_app.TCode == SapTCode.Se24 && _app.CheckSe24Syntax()) _app.SaveActiveSe24Edit(); }, "Ctrl+F3"));
        mObj.Items.Add(MakeItem("Execute / Test", () => _app.TriggerExecuteF8(), "F8"));
        mObj.Items.Add(MakeItem("Run ABAP Unit Tests", () => _app.RunAbapUnitTestsForActiveClass(), "Ctrl+Shift+F10"));
        mObj.Items.Add(new Separator());
        mObj.Items.Add(MakeItem("Exit to SAP Easy Access", () => _app.ExecuteOkCode("/n"), "Shift+F3"));
        menu.Items.Add(mObj);

        var mEdit = MakeTop("_Edit");
        mEdit.Items.Add(MakeItem("Save", () =>
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) _app.SaveActiveSe24Edit();
            else if (_app.TCode == SapTCode.Se38 && _app.Se38InObject) _app.SaveActiveSe38Edit();
        }, "Ctrl+S"));
        mEdit.Items.Add(MakeItem("Pretty Printer", () => { if (_app.TCode == SapTCode.Se24 && _app.Se24EditMode) _app.PrettyPrintSe24Editor(); }, "Shift+F1"));
        mEdit.Items.Add(MakeItem("Toggle Display / Change", () =>
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) { _app.Se24EditMode = !_app.Se24EditMode; _app.NotifyChanged(); }
            else if (_app.TCode == SapTCode.Se38 && _app.Se38InObject) { _app.Se38EditMode = !_app.Se38EditMode; _app.NotifyChanged(); }
        }, "Ctrl+F1"));
        menu.Items.Add(mEdit);

        var mGoto = MakeTop("_Goto");
        mGoto.Items.Add(MakeItem("Back", () => _app.GoBack(), "F3"));
        mGoto.Items.Add(MakeItem("SAP Easy Access (/n)", () => _app.ExecuteOkCode("/n")));
        mGoto.Items.Add(new Separator());
        mGoto.Items.Add(MakeItem("SE24 — Class Builder", () => _app.ExecuteOkCode("/nSE24")));
        mGoto.Items.Add(MakeItem("SE11 — ABAP Dictionary", () => _app.ExecuteOkCode("/nSE11")));
        mGoto.Items.Add(MakeItem("SE16N — General Table Display", () => _app.ExecuteOkCode("/nSE16N")));
        mGoto.Items.Add(MakeItem("SE38 — ABAP Editor", () => _app.ExecuteOkCode("/nSE38")));
        mGoto.Items.Add(MakeItem("SE37 — Function Builder", () => _app.ExecuteOkCode("/nSE37")));
        mGoto.Items.Add(MakeItem("SE18 / SE19 — BAdI Builder", () => _app.ExecuteOkCode("/nSE18")));
        mGoto.Items.Add(MakeItem("SE91 — Message Maintenance", () => _app.ExecuteOkCode("/nSE91")));
        mGoto.Items.Add(MakeItem("SE09 — Transport Organizer", () => _app.ExecuteOkCode("/nSE09")));
        mGoto.Items.Add(MakeItem("SE80 — Object Navigator", () => _app.ExecuteOkCode("/nSE80")));
        menu.Items.Add(mGoto);

        var mUtil = MakeTop("_Utilities");
        mUtil.Items.Add(MakeItem("Where-Used List", () => _app.RunWhereUsed(_app.Se24ActiveMethod ?? _app.Se24InputName), "Ctrl+Shift+F3"));
        mUtil.Items.Add(MakeItem("Switch On/Off Debugger (/h)", () => _app.ExecuteOkCode("/h")));
        mUtil.Items.Add(MakeItem("Toggle SE16N Table Editing (&SAP_EDIT)", () => _app.ExecuteOkCode("&SAP_EDIT")));
        menu.Items.Add(mUtil);

        var mSys = MakeTop("_System");
        mSys.Items.Add(MakeItem("Focus Command Field", () => _app.RequestOkCodeFocus(), "Ctrl+K"));
        mSys.Items.Add(MakeItem("Customize Local Layout: Toggle Blue Crystal Light/Dark", () =>
        {
            _app.IsDarkMode = !_app.IsDarkMode;
            _app.NotifyChanged();
        }, "Alt+F12"));
        mSys.Items.Add(new Separator());
        mSys.Items.Add(MakeItem("Log Off / Close", () => Close(), "Alt+F4"));
        menu.Items.Add(mSys);

        var mHelp = MakeTop("_Help");
        mHelp.Items.Add(MakeItem("About SAP Logon 800 (Windows Native)", () =>
        {
            MessageBox.Show(this,
                $"SAP Logon 800 — Native Blue Crystal Workbench\nRuntime: .NET 8 WPF (Zero JS/WebView)\nDatabase: Embedded SQLite {_app.Db.SqliteVersion}\nSystem: S4H (Client 800)",
                "About SAP Logon 800", MessageBoxButton.OK, MessageBoxImage.Information);
        }));
        menu.Items.Add(mHelp);

        return menu;
    }

    private void Render()
    {
        var theme = new SapTheme(_app.IsDarkMode);
        _activeEditor = null;
        Title = $"SAP Logon 800 — {_app.ScreenTitle} [{_app.TCode.ToCode()}]";

        _rootGrid.Children.Clear();
        _rootGrid.RowDefinitions.Clear();
        _rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // 0: Menu + Standard Toolbar + Title Bar
        _rootGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // 1: Main Canvas
        _rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // 2: Optional Where-Used Dock
        _rootGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // 3: Status Bar

        // 0. Authentic SAP GUI 8.00 Top Chrome
        var topChrome = new StackPanel();
        topChrome.Children.Add(new Border { Height = 2, Background = theme.Primary });

        // 0a. Classic SAP Menu Bar
        topChrome.Children.Add(new Border
        {
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = BuildSapMenuBar(theme)
        });

        // 0b. Authentic SAP Standard Toolbar
        var toolbarDock = new DockPanel { Margin = new Thickness(8, 4, 8, 4) };

        // Right-side: Repository Selector + Open Folder + Reload + Customize Local Layout (Alt+F12)
        var rightTools = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        var repoCombo = new ComboBox
        {
            Width = 230,
            Height = 22,
            FontFamily = SapTheme.UiFont,
            FontSize = 11,
            VerticalContentAlignment = VerticalAlignment.Center
        };
        foreach (var r in _app.AvailableRepos) repoCombo.Items.Add(r.DisplayLabel);
        var selRepo = _app.AvailableRepos.FirstOrDefault(r => r.FullName.Equals(_app.SelectedRepoFullName, StringComparison.OrdinalIgnoreCase));
        if (selRepo != null) repoCombo.SelectedItem = selRepo.DisplayLabel;
        repoCombo.SelectionChanged += async (_, _) =>
        {
            if (repoCombo.SelectedIndex >= 0 && repoCombo.SelectedIndex < _app.AvailableRepos.Count)
            {
                var chosen = _app.AvailableRepos[repoCombo.SelectedIndex];
                if (!chosen.FullName.Equals(_app.SelectedRepoFullName, StringComparison.OrdinalIgnoreCase))
                    await _app.SelectRepoAsync(chosen.FullName);
            }
        };
        rightTools.Children.Add(repoCombo);
        rightTools.Children.Add(new Border { Width = 4 });
        rightTools.Children.Add(SapUi.MakeIconButton("📂", theme.Amber, theme, "Open Local ABAP Repository Folder", OpenLocalFolderDialog));
        rightTools.Children.Add(new Border { Width = 3 });
        rightTools.Children.Add(SapUi.MakeIconButton("↻", theme.Primary, theme, "Reload Repository", () => _ = _app.SelectRepoAsync(_app.SelectedRepoFullName)));
        rightTools.Children.Add(SapUi.MakeToolbarSeparator(theme));
        rightTools.Children.Add(SapUi.MakeIconButton(_app.IsDarkMode ? "☀" : "☾", theme.Primary, theme, "Customize Local Layout (Alt+F12): Toggle Light/Dark Blue Crystal", () =>
        {
            _app.IsDarkMode = !_app.IsDarkMode;
            _app.NotifyChanged();
        }));
        DockPanel.SetDock(rightTools, Dock.Right);
        toolbarDock.Children.Add(rightTools);

        // Left-side: Classic SAP Enter Circle + OK-Code Command Field + TCode Dropdown + Standard SAP Icons
        var leftTools = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };

        // Green Enter checkmark circle
        var enterBtn = new Button
        {
            Content = "✓",
            Width = 22,
            Height = 22,
            Foreground = Brushes.White,
            Background = theme.Green,
            BorderBrush = theme.Green,
            BorderThickness = new Thickness(1),
            FontWeight = FontWeights.Bold,
            FontSize = 11.5,
            Cursor = Cursors.Hand,
            ToolTip = "Enter / Execute Command"
        };
        enterBtn.Click += (_, _) => _app.ExecuteOkCode(_okCodeBox?.Text ?? "");
        leftTools.Children.Add(enterBtn);
        leftTools.Children.Add(new Border { Width = 2 });

        // OK-Code box + History dropdown button
        var okGroup = new StackPanel { Orientation = Orientation.Horizontal };
        _okCodeBox = SapUi.MakeTextBox(_app.OkCodeInput, theme, 154, mono: true,
            onTextChanged: v => _app.OkCodeInput = v,
            onEnter: () => _app.ExecuteOkCode(_okCodeBox?.Text ?? ""));
        _okCodeBox.BorderThickness = new Thickness(0);
        _okCodeBox.ToolTip = "Command Field (e.g. /nSE24, /nSE11, /nSE16N, /h, &SAP_EDIT, /n)";
        okGroup.Children.Add(_okCodeBox);

        var histMenu = new ContextMenu();
        foreach (var cmd in new[] { "/nSE24", "/nSE11", "/nSE16N", "/nSE38", "/nSE37", "/nSE18", "/nSE19", "/nSE91", "/nSE09", "/nSE80", "/h", "&SAP_EDIT", "/n" })
        {
            var c = cmd;
            var mi = new MenuItem { Header = c };
            mi.Click += (_, _) => _app.ExecuteOkCode(c);
            histMenu.Items.Add(mi);
        }
        var dropBtn = SapUi.MakeIconButton("▾", theme.Muted, theme, "Transaction History / Quick T-Codes", () =>
        {
            histMenu.Placement = PlacementMode.Bottom;
            histMenu.IsOpen = true;
        });
        dropBtn.Width = 18;
        dropBtn.BorderThickness = new Thickness(1, 0, 0, 0);
        okGroup.Children.Add(dropBtn);

        leftTools.Children.Add(new Border
        {
            BorderBrush = theme.InputBorder,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(1),
            Child = okGroup
        });

        leftTools.Children.Add(SapUi.MakeToolbarSeparator(theme));

        // Authentic SAP Standard Function Icons: Save | Back | Exit | Cancel | Execute | Where-Used
        leftTools.Children.Add(SapUi.MakeIconButton("💾", theme.Primary, theme, "Save (Ctrl+S)", () =>
        {
            if (_app.TCode == SapTCode.Se24 && _app.Se24InObject) _app.SaveActiveSe24Edit();
            else if (_app.TCode == SapTCode.Se38 && _app.Se38InObject) _app.SaveActiveSe38Edit();
        }));
        leftTools.Children.Add(SapUi.MakeToolbarSeparator(theme));
        leftTools.Children.Add(SapUi.MakeIconButton("←", theme.Green, theme, "Back (F3)", () => _app.GoBack(), circular: true));
        leftTools.Children.Add(new Border { Width = 3 });
        leftTools.Children.Add(SapUi.MakeIconButton("↑", theme.Amber, theme, "Exit to SAP Easy Access (Shift+F3 / /n)", () => _app.ExecuteOkCode("/n"), circular: true));
        leftTools.Children.Add(new Border { Width = 3 });
        leftTools.Children.Add(SapUi.MakeIconButton("✕", theme.Red, theme, "Cancel (F12)", () => _app.GoBack(), circular: true));
        leftTools.Children.Add(SapUi.MakeToolbarSeparator(theme));
        leftTools.Children.Add(SapUi.MakeIconButton("▶", theme.Green, theme, "Execute / Test (F8)", () => _app.TriggerExecuteF8()));
        leftTools.Children.Add(new Border { Width = 3 });
        leftTools.Children.Add(SapUi.MakeIconButton("🔍", theme.Primary, theme, "Where-Used List (Ctrl+Shift+F3)", () => _app.RunWhereUsed(_app.Se24ActiveMethod ?? _app.Se24InputName)));
        leftTools.Children.Add(SapUi.MakeToolbarSeparator(theme));

        // Compact SAP Quick-Launch Favorites Strip (subtle toolbar buttons, not loud blue pills)
        foreach (var tx in new[] { SapTCode.EasyAccess, SapTCode.Se24, SapTCode.Se11, SapTCode.Se16n, SapTCode.Se38, SapTCode.Se37, SapTCode.Se18, SapTCode.Se91, SapTCode.Se09, SapTCode.Se80 })
        {
            var code = tx.ToCode();
            var label = tx == SapTCode.EasyAccess ? "Easy Access" : code;
            leftTools.Children.Add(SapUi.MakeToolbarButton(label, theme, () => _app.ExecuteOkCode(tx == SapTCode.EasyAccess ? "/n" : "/n" + code), active: _app.TCode == tx));
        }

        toolbarDock.Children.Add(leftTools);
        topChrome.Children.Add(new Border
        {
            Background = theme.ShellBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = toolbarDock
        });

        // 0c. Authentic SAP Blue Crystal Screen Title Bar
        var titleDock = new DockPanel { Margin = new Thickness(12, 4, 12, 4) };
        var tcodeBadge = new TextBlock
        {
            Text = _app.TCode.ToCode(),
            FontFamily = SapTheme.MonoFont,
            FontSize = 11,
            FontWeight = FontWeights.SemiBold,
            Foreground = theme.Muted,
            VerticalAlignment = VerticalAlignment.Center
        };
        DockPanel.SetDock(tcodeBadge, Dock.Right);
        titleDock.Children.Add(tcodeBadge);
        titleDock.Children.Add(new TextBlock
        {
            Text = _app.ScreenTitle,
            FontFamily = SapTheme.UiFont,
            FontSize = 13.5,
            FontWeight = FontWeights.Bold,
            Foreground = theme.Fg,
            VerticalAlignment = VerticalAlignment.Center
        });
        topChrome.Children.Add(new Border
        {
            Background = theme.TitleBarBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = titleDock
        });

        Grid.SetRow(topChrome, 0);
        _rootGrid.Children.Add(topChrome);

        // 1. Main SAP Screen Canvas
        UIElement activeView = _app.TCode switch
        {
            SapTCode.EasyAccess => SapEasyAccessView.Build(_app, theme),
            SapTCode.Se24 => Se24View.Build(_app, theme, ed => _activeEditor = ed),
            SapTCode.Se11 => Se11View.Build(_app, theme),
            SapTCode.Se16n => Se16nView.Build(_app, theme),
            SapTCode.Se38 => Se38View.Build(_app, theme, ed => _activeEditor = ed),
            SapTCode.Se37 => Se37View.Build(_app, theme, ed => _activeEditor = ed),
            SapTCode.Se91 => Se91View.Build(_app, theme),
            SapTCode.Se18 => Se18View.Build(_app, theme),
            SapTCode.Se09 => Se09View.Build(_app, theme),
            SapTCode.Se80 => Se80View.Build(_app, theme, ed => _activeEditor = ed),
            _ => SapEasyAccessView.Build(_app, theme)
        };
        var canvasHost = new Border { Background = theme.CanvasBrush, Child = activeView };
        Grid.SetRow(canvasHost, 1);
        _rootGrid.Children.Add(canvasHost);

        // 2. Optional Bottom Where-Used Dock
        if (_app.ShowWhereUsedPanel)
        {
            var wuDock = BuildWhereUsedDock(theme);
            Grid.SetRow(wuDock, 2);
            _rootGrid.Children.Add(wuDock);
        }

        // 3. Authentic Recessed SAP GUI Status Bar
        var statusDock = new DockPanel { Margin = new Thickness(8, 3, 8, 3) };
        var rightStatus = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        foreach (var seg in new[] { "S4H (800)", "DEVELOPER", _app.TCode.ToCode(), $"SQLite {_app.Db.SqliteVersion}", "INS" })
        {
            rightStatus.Children.Add(new Border
            {
                BorderBrush = theme.Border,
                BorderThickness = new Thickness(1, 0, 0, 0),
                Padding = new Thickness(8, 1, 8, 1),
                Child = new TextBlock
                {
                    Text = seg,
                    FontFamily = SapTheme.MonoFont,
                    FontSize = 11,
                    Foreground = theme.Muted
                }
            });
        }
        DockPanel.SetDock(rightStatus, Dock.Right);
        statusDock.Children.Add(rightStatus);

        var leftStatus = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        leftStatus.Children.Add(new Border
        {
            Width = 15,
            Height = 15,
            CornerRadius = new CornerRadius(8),
            Background = _app.StatusIsError ? theme.Red : theme.Green,
            Margin = new Thickness(0, 0, 7, 0),
            Child = new TextBlock
            {
                Text = _app.StatusIsError ? "✕" : "✓",
                FontSize = 9.5,
                FontWeight = FontWeights.Bold,
                Foreground = Brushes.White,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center
            }
        });
        leftStatus.Children.Add(new TextBlock
        {
            Text = _app.StatusText,
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            Foreground = _app.StatusIsError ? theme.Red : theme.Fg,
            TextTrimming = TextTrimming.CharacterEllipsis
        });
        statusDock.Children.Add(leftStatus);

        var statusBorder = new Border
        {
            Background = theme.StatusBarBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 1, 0, 0),
            Child = statusDock
        };
        Grid.SetRow(statusBorder, 3);
        _rootGrid.Children.Add(statusBorder);
    }

    private UIElement BuildWhereUsedDock(SapTheme theme)
    {
        var sp = new StackPanel { Background = theme.Card };
        var hdr = new DockPanel { Margin = new Thickness(10, 4, 10, 4) };
        var closeBtn = SapUi.MakeButton("Close", theme, () => { _app.ShowWhereUsedPanel = false; _app.NotifyChanged(); });
        DockPanel.SetDock(closeBtn, Dock.Right);
        hdr.Children.Add(closeBtn);
        hdr.Children.Add(new TextBlock
        {
            Text = $"Where-Used List: {_app.WhereUsedSymbol} ({_app.WhereUsedHits.Count} hit(s))",
            FontSize = 11.5,
            FontWeight = FontWeights.Bold,
            Foreground = theme.Fg,
            VerticalAlignment = VerticalAlignment.Center
        });
        sp.Children.Add(new Border
        {
            Background = theme.HeaderBrush,
            BorderBrush = theme.Primary,
            BorderThickness = new Thickness(0, 2, 0, 0),
            Child = hdr
        });

        sp.Children.Add(SapUi.MakeTableHeader(theme,
            ("Class / Interface", 220, HorizontalAlignment.Left),
            ("Method", 240, HorizontalAlignment.Left),
            ("Line", 58, HorizontalAlignment.Right),
            ("Code Snippet", 520, HorizontalAlignment.Left)));

        var rows = new StackPanel();
        for (int i = 0; i < _app.WhereUsedHits.Count; i++)
        {
            var hit = _app.WhereUsedHits[i];
            rows.Children.Add(SapUi.MakeTableRow(theme, false, i % 2 == 0,
                onClick: () =>
                {
                    if (_app.Model.Oo.TryGetValue(hit.ClassName, out var obj))
                    {
                        var m = obj.Methods.FirstOrDefault(x => x.Name == hit.MethodName);
                        if (m != null)
                        {
                            _app.TCode = SapTCode.Se24;
                            _app.Se24InputName = obj.Name;
                            _app.Se24InObject = true;
                            _app.OpenSe24Method(m);
                        }
                    }
                },
                onDoubleClick: null,
                (hit.ClassName, 220, true, true, theme.Link, HorizontalAlignment.Left),
                (hit.MethodName, 240, false, true, theme.Fg, HorizontalAlignment.Left),
                (hit.Line.ToString(), 58, false, true, theme.Fg, HorizontalAlignment.Right),
                (hit.Snippet, 520, false, true, theme.Muted, HorizontalAlignment.Left)));
        }
        sp.Children.Add(new ScrollViewer { Content = rows, Height = 155, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
        return sp;
    }
}
