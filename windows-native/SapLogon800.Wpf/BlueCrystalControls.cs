using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace SapLogon800.Wpf;

public static class SapUi
{
    /// <summary>
    /// Creates an authentic SAP Blue Crystal button using a custom ControlTemplate
    /// (no default gray Windows/WPF button chrome).
    /// </summary>
    public static Button MakeButton(string text, SapTheme theme, Action onClick, bool primary = false, string? tooltip = null)
    {
        var btn = new Button
        {
            Content = text,
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            FontWeight = primary ? FontWeights.SemiBold : FontWeights.Normal,
            Foreground = primary ? Brushes.White : theme.Fg,
            Background = primary ? theme.PrimaryButtonBrush : theme.ButtonBrush,
            BorderBrush = primary ? theme.PrimaryDark : theme.Border,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(10, 3, 10, 3),
            MinHeight = 23,
            Cursor = Cursors.Hand,
            VerticalContentAlignment = VerticalAlignment.Center,
            HorizontalContentAlignment = HorizontalAlignment.Center,
            Template = BuildSapButtonTemplate(theme, primary)
        };
        if (!string.IsNullOrEmpty(tooltip)) btn.ToolTip = tooltip;
        btn.Click += (_, _) => onClick();
        return btn;
    }

    /// <summary>
    /// Creates a flat SAP Application Toolbar button (transparent until hover, crisp Blue Crystal highlight).
    /// </summary>
    public static Button MakeToolbarButton(string text, SapTheme theme, Action onClick, bool active = false, string? tooltip = null)
    {
        var btn = new Button
        {
            Content = text,
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
            Foreground = active ? theme.Primary : theme.Fg,
            Background = active ? theme.HoverBg : Brushes.Transparent,
            BorderBrush = active ? theme.Primary : Brushes.Transparent,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(7, 2, 7, 2),
            MinHeight = 22,
            Cursor = Cursors.Hand,
            Template = BuildSapToolbarButtonTemplate(theme, active)
        };
        if (!string.IsNullOrEmpty(tooltip)) btn.ToolTip = tooltip;
        btn.Click += (_, _) => onClick();
        return btn;
    }

    public static Button MakeIconButton(string glyph, Brush color, SapTheme theme, string tooltip, Action onClick, bool circular = false)
    {
        var btn = new Button
        {
            Content = glyph,
            FontFamily = SapTheme.UiFont,
            FontSize = 12,
            FontWeight = FontWeights.Bold,
            Foreground = color,
            Background = theme.ButtonBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(1),
            Width = 24,
            Height = 22,
            Padding = new Thickness(0),
            Cursor = Cursors.Hand,
            ToolTip = tooltip,
            Template = BuildSapButtonTemplate(theme, primary: false, cornerRadius: circular ? 11 : 2)
        };
        btn.Click += (_, _) => onClick();
        return btn;
    }

    public static Button MakeVectorToolbarButton(UIElement icon, string? label, SapTheme theme, Action onClick, bool active = false, string? tooltip = null)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        sp.Children.Add(icon);
        if (!string.IsNullOrEmpty(label))
        {
            sp.Children.Add(new TextBlock
            {
                Text = label,
                FontFamily = SapTheme.UiFont,
                FontSize = 11.5,
                FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = active ? theme.Primary : theme.Fg,
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(5, 0, 0, 0)
            });
        }
        var btn = new Button
        {
            Content = sp,
            Background = active ? theme.HoverBg : Brushes.Transparent,
            BorderBrush = active ? theme.Primary : Brushes.Transparent,
            BorderThickness = new Thickness(1),
            Padding = string.IsNullOrEmpty(label) ? new Thickness(4, 3, 4, 3) : new Thickness(6, 2, 7, 2),
            MinHeight = 23,
            Cursor = Cursors.Hand,
            Template = BuildSapToolbarButtonTemplate(theme, active)
        };
        if (!string.IsNullOrEmpty(tooltip)) btn.ToolTip = tooltip;
        btn.Click += (_, _) => onClick();
        return btn;
    }

    public static Button MakeF4Button(SapTheme theme, Action onClick, string tooltip = "Value Help (F4)")
    {
        var btn = new Button
        {
            Content = SapIcons.F4Help(theme, 12),
            Background = theme.ButtonBrush,
            BorderBrush = theme.InputBorder,
            BorderThickness = new Thickness(0, 1, 1, 1),
            Width = 22,
            Height = 22,
            Padding = new Thickness(0),
            Cursor = Cursors.Hand,
            ToolTip = tooltip,
            Template = BuildSapButtonTemplate(theme, primary: false, cornerRadius: 0)
        };
        btn.Click += (_, _) => onClick();
        return btn;
    }

    public static Border MakeToolbarSeparator(SapTheme theme) => new()
    {
        Width = 1,
        Height = 16,
        Background = theme.Border,
        Margin = new Thickness(4, 0, 4, 0),
        VerticalAlignment = VerticalAlignment.Center
    };

    private static ControlTemplate BuildSapButtonTemplate(SapTheme theme, bool primary, double cornerRadius = 2)
    {
        var template = new ControlTemplate(typeof(Button));
        var borderFactory = new FrameworkElementFactory(typeof(Border), "bd");
        borderFactory.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Button.BackgroundProperty));
        borderFactory.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(Button.BorderBrushProperty));
        borderFactory.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(Button.BorderThicknessProperty));
        borderFactory.SetValue(Border.CornerRadiusProperty, new CornerRadius(cornerRadius));
        borderFactory.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Button.PaddingProperty));

        var contentFactory = new FrameworkElementFactory(typeof(ContentPresenter));
        contentFactory.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        contentFactory.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
        borderFactory.AppendChild(contentFactory);
        template.VisualTree = borderFactory;

        if (!primary)
        {
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(Border.BackgroundProperty, theme.ButtonHoverBrush, "bd"));
            hover.Setters.Add(new Setter(Border.BorderBrushProperty, theme.Primary, "bd"));
            template.Triggers.Add(hover);

            var pressed = new Trigger { Property = System.Windows.Controls.Primitives.ButtonBase.IsPressedProperty, Value = true };
            pressed.Setters.Add(new Setter(Border.BackgroundProperty, theme.ButtonPressedBrush, "bd"));
            template.Triggers.Add(pressed);
        }
        else
        {
            var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hover.Setters.Add(new Setter(UIElement.OpacityProperty, 0.92, "bd"));
            template.Triggers.Add(hover);
        }
        return template;
    }

    private static ControlTemplate BuildSapToolbarButtonTemplate(SapTheme theme, bool active)
    {
        var template = new ControlTemplate(typeof(Button));
        var borderFactory = new FrameworkElementFactory(typeof(Border), "bd");
        borderFactory.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Button.BackgroundProperty));
        borderFactory.SetValue(Border.BorderBrushProperty, new TemplateBindingExtension(Button.BorderBrushProperty));
        borderFactory.SetValue(Border.BorderThicknessProperty, new TemplateBindingExtension(Button.BorderThicknessProperty));
        borderFactory.SetValue(Border.CornerRadiusProperty, new CornerRadius(2));
        borderFactory.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Button.PaddingProperty));

        var contentFactory = new FrameworkElementFactory(typeof(ContentPresenter));
        contentFactory.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        contentFactory.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
        borderFactory.AppendChild(contentFactory);
        template.VisualTree = borderFactory;

        var hover = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        hover.Setters.Add(new Setter(Border.BackgroundProperty, theme.HoverBg, "bd"));
        hover.Setters.Add(new Setter(Border.BorderBrushProperty, theme.Border, "bd"));
        template.Triggers.Add(hover);

        if (!active)
        {
            var pressed = new Trigger { Property = System.Windows.Controls.Primitives.ButtonBase.IsPressedProperty, Value = true };
            pressed.Setters.Add(new Setter(Border.BackgroundProperty, theme.ButtonPressedBrush, "bd"));
            template.Triggers.Add(pressed);
        }
        return template;
    }

    public static TextBox MakeTextBox(string text, SapTheme theme, double width = 220, bool mono = true, Action<string>? onTextChanged = null, Action? onEnter = null)
    {
        var tb = new TextBox
        {
            Text = text,
            Width = width,
            Height = 22,
            FontFamily = mono ? SapTheme.MonoFont : SapTheme.UiFont,
            FontSize = 11.5,
            Foreground = theme.Fg,
            Background = theme.InputBg,
            BorderBrush = theme.InputBorder,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(5, 1, 5, 1),
            VerticalContentAlignment = VerticalAlignment.Center,
            CaretBrush = theme.Fg
        };
        tb.GotFocus += (_, _) => tb.BorderBrush = theme.Primary;
        tb.LostFocus += (_, _) => tb.BorderBrush = theme.InputBorder;
        if (onTextChanged != null) tb.TextChanged += (_, _) => onTextChanged(tb.Text);
        if (onEnter != null)
        {
            tb.KeyDown += (_, e) =>
            {
                if (e.Key == Key.Enter) { onEnter(); e.Handled = true; }
            };
        }
        return tb;
    }

    public static Border MakeReadOnlyField(string text, SapTheme theme, double width = 240, bool mono = true, bool bold = false)
    {
        return new Border
        {
            Width = width,
            Height = 22,
            Background = theme.ReadOnlyBg,
            BorderBrush = theme.GridLine,
            BorderThickness = new Thickness(1),
            Padding = new Thickness(6, 1, 6, 1),
            Child = new TextBlock
            {
                Text = text,
                FontFamily = mono ? SapTheme.MonoFont : SapTheme.UiFont,
                FontSize = 11.5,
                FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal,
                Foreground = theme.Fg,
                VerticalAlignment = VerticalAlignment.Center,
                TextTrimming = TextTrimming.CharacterEllipsis
            }
        };
    }

    public static StackPanel MakeInputWithF4(string text, SapTheme theme, double width, Action<string> onChanged, Action onEnter, Action onF4)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal };
        var tb = MakeTextBox(text, theme, width, mono: true, onTextChanged: onChanged, onEnter: onEnter);
        tb.KeyDown += (_, e) =>
        {
            if (e.Key == Key.F4) { onF4(); e.Handled = true; }
        };
        sp.Children.Add(tb);
        sp.Children.Add(MakeF4Button(theme, onF4));
        return sp;
    }

    public static Border MakeSapFrame(string headerTitle, UIElement content, SapTheme theme)
    {
        var sp = new StackPanel();
        var hdr = new Border
        {
            Background = theme.HeaderBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Padding = new Thickness(10, 4, 10, 4),
            Child = new TextBlock
            {
                Text = headerTitle,
                FontFamily = SapTheme.UiFont,
                FontSize = 11.5,
                FontWeight = FontWeights.Bold,
                Foreground = theme.Link
            }
        };
        sp.Children.Add(hdr);
        sp.Children.Add(new Border { Padding = new Thickness(12, 10, 12, 10), Child = content });
        return new Border
        {
            Background = theme.Card,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(1),
            Child = sp
        };
    }

    public static Border MakeCard(UIElement child, SapTheme theme, Thickness? padding = null)
    {
        return new Border
        {
            Background = theme.Card,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(1),
            Padding = padding ?? new Thickness(10),
            Child = child
        };
    }

    public static Border MakeTableHeader(SapTheme theme, params (string Title, double Width, HorizontalAlignment Align)[] columns)
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal };
        row.Children.Add(new Border
        {
            Width = 24,
            Height = 23,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 1, 0)
        });
        foreach (var (title, width, align) in columns)
        {
            row.Children.Add(new Border
            {
                Width = width,
                Height = 23,
                BorderBrush = theme.Border,
                BorderThickness = new Thickness(0, 0, 1, 0),
                Child = new TextBlock
                {
                    Text = title,
                    FontFamily = SapTheme.UiFont,
                    FontSize = 11.5,
                    FontWeight = FontWeights.SemiBold,
                    Foreground = theme.Fg,
                    VerticalAlignment = VerticalAlignment.Center,
                    HorizontalAlignment = align,
                    Margin = new Thickness(6, 0, 6, 0),
                    TextTrimming = TextTrimming.CharacterEllipsis
                }
            });
        }
        return new Border
        {
            Background = theme.HeaderBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = row
        };
    }

    public static Border MakeTableRow(
        SapTheme theme,
        bool selected,
        bool isEven,
        Action? onClick,
        Action? onDoubleClick,
        params (string Text, double Width, bool Bold, bool Mono, Brush? Color, HorizontalAlignment Align)[] cells)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal };

        var selBox = new Border
        {
            Width = 24,
            Height = 22,
            Background = selected ? theme.Primary : theme.RowSelBtn,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 1, 0),
            Child = selected
                ? new TextBlock
                {
                    Text = "▶",
                    FontSize = 7.5,
                    Foreground = Brushes.White,
                    HorizontalAlignment = HorizontalAlignment.Center,
                    VerticalAlignment = VerticalAlignment.Center
                }
                : null
        };
        sp.Children.Add(selBox);

        foreach (var (text, width, bold, mono, color, align) in cells)
        {
            sp.Children.Add(new Border
            {
                Width = width,
                Height = 22,
                BorderBrush = theme.GridLine,
                BorderThickness = new Thickness(0, 0, 1, 0),
                Child = new TextBlock
                {
                    Text = text,
                    FontFamily = mono ? SapTheme.MonoFont : SapTheme.UiFont,
                    FontSize = 11.5,
                    FontWeight = bold ? FontWeights.SemiBold : FontWeights.Normal,
                    Foreground = color ?? theme.Fg,
                    VerticalAlignment = VerticalAlignment.Center,
                    HorizontalAlignment = align,
                    Margin = new Thickness(6, 0, 6, 0),
                    TextTrimming = TextTrimming.CharacterEllipsis
                }
            });
        }

        var defaultBg = selected ? theme.RowSelected : (isEven ? theme.Card : theme.Zebra);
        var border = new Border
        {
            Background = defaultBg,
            BorderBrush = theme.GridLine,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Cursor = (onClick != null || onDoubleClick != null) ? Cursors.Hand : Cursors.Arrow,
            Child = sp
        };

        if (onClick != null || onDoubleClick != null)
        {
            border.MouseEnter += (_, _) => { if (!selected) border.Background = theme.HoverBg; };
            border.MouseLeave += (_, _) => { if (!selected) border.Background = defaultBg; };
            border.MouseLeftButtonDown += (_, e) =>
            {
                if (e.ClickCount == 2 && onDoubleClick != null)
                {
                    onDoubleClick();
                    e.Handled = true;
                }
                else if (onClick != null)
                {
                    onClick();
                    e.Handled = true;
                }
            };
        }
        return border;
    }

    public static Border MakeTabStrip(SapTheme theme, string activeTab, IEnumerable<string> tabs, Action<string> onSelect)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(8, 5, 8, 0) };
        foreach (var tab in tabs)
        {
            bool active = tab.Equals(activeTab, StringComparison.OrdinalIgnoreCase);
            var tCopy = tab;
            var tabBorder = new Border
            {
                Background = active ? theme.Card : theme.HeaderBrush,
                BorderBrush = active ? theme.Primary : theme.Border,
                BorderThickness = active ? new Thickness(1, 2.5, 1, 0) : new Thickness(1, 1, 1, 0),
                Padding = new Thickness(12, 4, 12, 5),
                Margin = new Thickness(0, active ? 0 : 2, 2, active ? -1 : 0),
                Cursor = Cursors.Hand,
                Child = new TextBlock
                {
                    Text = tab,
                    FontFamily = SapTheme.UiFont,
                    FontSize = 11.5,
                    FontWeight = active ? FontWeights.Bold : FontWeights.Normal,
                    Foreground = active ? theme.Primary : theme.Fg
                }
            };
            if (!active)
            {
                tabBorder.MouseEnter += (_, _) => tabBorder.Background = theme.HoverBg;
                tabBorder.MouseLeave += (_, _) => tabBorder.Background = theme.HeaderBrush;
            }
            tabBorder.MouseLeftButtonDown += (_, _) => onSelect(tCopy);
            sp.Children.Add(tabBorder);
        }
        return new Border
        {
            Background = theme.CanvasBrush,
            BorderBrush = theme.Border,
            BorderThickness = new Thickness(0, 0, 0, 1),
            Child = sp
        };
    }

    public static StackPanel MakeFieldRow(string label, UIElement control, SapTheme theme, double labelWidth = 140)
    {
        var sp = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 3, 0, 3) };
        sp.Children.Add(new TextBlock
        {
            Text = label,
            Width = labelWidth,
            FontFamily = SapTheme.UiFont,
            FontSize = 11.5,
            Foreground = theme.Fg,
            VerticalAlignment = VerticalAlignment.Center
        });
        sp.Children.Add(control);
        return sp;
    }

    public static TextBlock MakeSectionTitle(string text, SapTheme theme) => new()
    {
        Text = text,
        FontFamily = SapTheme.UiFont,
        FontSize = 12,
        FontWeight = FontWeights.Bold,
        Foreground = theme.Link,
        Margin = new Thickness(0, 0, 0, 6)
    };
}
