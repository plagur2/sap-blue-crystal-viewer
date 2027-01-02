using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;

namespace SapLogon800.Wpf;

/// <summary>
/// Crisp 16x16 WPF Vector Icons matching SAP GUI 7.70 / 8.00 Blue Crystal (zero emojis).
/// </summary>
public static class SapIcons
{
    private static Viewbox MakeIcon(double size, Action<Canvas> draw)
    {
        var canvas = new Canvas { Width = 16, Height = 16 };
        draw(canvas);
        return new Viewbox
        {
            Width = size,
            Height = size,
            Stretch = Stretch.Uniform,
            Child = canvas
        };
    }

    private static Path MakePath(string data, Brush? fill = null, Brush? stroke = null, double strokeThickness = 1.4)
    {
        return new Path
        {
            Data = Geometry.Parse(data),
            Fill = fill,
            Stroke = stroke,
            StrokeThickness = stroke != null ? strokeThickness : 0,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round
        };
    }

    /// <summary>Green Circle with White Checkmark (SAP Enter / OK)</summary>
    public static UIElement EnterCircle(SapTheme t, double size = 16) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 14, Height = 14, Fill = t.Green, Margin = new Thickness(1) });
        c.Children.Add(MakePath("M4.2,8.2 L6.8,10.8 L11.8,5.4", stroke: Brushes.White, strokeThickness: 1.8));
    });

    /// <summary>Green Circle with White Left Arrow (SAP Back F3)</summary>
    public static UIElement BackCircle(SapTheme t, double size = 16) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 14, Height = 14, Fill = t.Green, Margin = new Thickness(1) });
        c.Children.Add(MakePath("M11.5,8 L5,8 M7.8,5 L4.8,8 L7.8,11", stroke: Brushes.White, strokeThickness: 1.7));
    });

    /// <summary>Yellow/Amber Circle with White Up Arrow (SAP Exit Shift+F3)</summary>
    public static UIElement ExitCircle(SapTheme t, double size = 16) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 14, Height = 14, Fill = t.Amber, Margin = new Thickness(1) });
        c.Children.Add(MakePath("M8,11.5 L8,5 M5,7.8 L8,4.8 L11,7.8", stroke: Brushes.White, strokeThickness: 1.7));
    });

    /// <summary>Red Circle with White X (SAP Cancel F12)</summary>
    public static UIElement CancelCircle(SapTheme t, double size = 16) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 14, Height = 14, Fill = t.Red, Margin = new Thickness(1) });
        c.Children.Add(MakePath("M5.2,5.2 L10.8,10.8 M10.8,5.2 L5.2,10.8", stroke: Brushes.White, strokeThickness: 1.7));
    });

    /// <summary>Classic SAP Floppy Diskette (Save Ctrl+S)</summary>
    public static UIElement Save(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M2.5,2 L11.5,2 L13.5,4 L13.5,13.5 L2.5,13.5 Z", fill: t.Primary, stroke: t.PrimaryDark, strokeThickness: 0.8));
        c.Children.Add(new Rectangle { Width = 6, Height = 4, Fill = Brushes.White, Margin = new Thickness(4.5, 2.2, 0, 0) });
        c.Children.Add(new Rectangle { Width = 7, Height = 4.5, Fill = Brushes.White, Margin = new Thickness(4.5, 8.5, 0, 0) });
    });

    /// <summary>SAP Execute Clock / Play (F8)</summary>
    public static UIElement Execute(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 12, Height = 12, Stroke = t.Primary, StrokeThickness = 1.4, Margin = new Thickness(2) });
        c.Children.Add(MakePath("M8,4.5 L8,8 L10.8,9.5", stroke: t.Green, strokeThickness: 1.6));
    });

    /// <summary>SAP Eyeglasses (Display F7)</summary>
    public static UIElement Display(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 5.5, Height = 5.5, Stroke = t.Primary, StrokeThickness = 1.4, Margin = new Thickness(1.5, 5.5, 0, 0) });
        c.Children.Add(new Ellipse { Width = 5.5, Height = 5.5, Stroke = t.Primary, StrokeThickness = 1.4, Margin = new Thickness(9, 5.5, 0, 0) });
        c.Children.Add(MakePath("M7,8 L9,8 M1.8,7.5 L3.5,4 M14.2,7.5 L12.5,4", stroke: t.Primary, strokeThickness: 1.3));
    });

    /// <summary>SAP Pencil (Change Ctrl+F1)</summary>
    public static UIElement Change(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M3,13 L4,9.5 L11,2.5 L13.5,5 L6.5,12 Z", fill: t.Amber, stroke: t.Fg, strokeThickness: 0.9));
    });

    /// <summary>SAP Check Syntax (Ctrl+F2)</summary>
    public static UIElement Check(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M3,2 L10,2 L13,5 L13,14 L3,14 Z", fill: t.Card, stroke: t.Muted, strokeThickness: 1.1));
        c.Children.Add(MakePath("M5,9 L7.2,11.2 L11.2,6.8", stroke: t.Green, strokeThickness: 1.7));
    });

    /// <summary>SAP Activate Matchstick/Spark (Ctrl+F3)</summary>
    public static UIElement Activate(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M9.5,1.5 L4.5,8.5 L8,8.5 L6.5,14.5 L11.5,7.5 L8,7.5 Z", fill: t.Amber, stroke: t.PrimaryDark, strokeThickness: 0.8));
    });

    /// <summary>SAP Magnifying Glass / Where-Used</summary>
    public static UIElement Find(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 8.5, Height = 8.5, Stroke = t.Primary, StrokeThickness = 1.5, Margin = new Thickness(2, 2, 0, 0) });
        c.Children.Add(MakePath("M9.5,9.5 L13.8,13.8", stroke: t.Primary, strokeThickness: 1.8));
    });

    /// <summary>SAP Pretty Printer (Shift+F1)</summary>
    public static UIElement PrettyPrint(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M2,3.5 L14,3.5 M4,7 L12,7 M4,10.5 L14,10.5 M2,13.5 L10,13.5", stroke: t.Primary, strokeThickness: 1.4));
    });

    /// <summary>SAP Folder (Open Local Repo / Easy Access Folder)</summary>
    public static UIElement Folder(SapTheme t, double size = 14) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M1.5,4 L6,4 L7.5,5.5 L14.5,5.5 L14.5,13 L1.5,13 Z", fill: t.Amber, stroke: t.Muted, strokeThickness: 0.8));
    });

    /// <summary>SAP Transaction Window Leaf Icon (Easy Access)</summary>
    public static UIElement TxNode(SapTheme t, double size = 13) => MakeIcon(size, c =>
    {
        c.Children.Add(new Rectangle { Width = 12, Height = 10, Stroke = t.Primary, Fill = t.Card, StrokeThickness = 1.2, Margin = new Thickness(2, 3, 0, 0) });
        c.Children.Add(new Rectangle { Width = 12, Height = 2.5, Fill = t.Primary, Margin = new Thickness(2, 3, 0, 0) });
    });

    /// <summary>SAP Reload / Refresh</summary>
    public static UIElement Refresh(SapTheme t, double size = 14) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M12.5,8 A4.5,4.5 0 1 1 11.2,4.8 M11.5,2.5 L11.5,5.5 L8.5,5.5", stroke: t.Primary, strokeThickness: 1.5));
    });

    /// <summary>SAP Customize Local Layout (Monitor + Gear, Alt+F12)</summary>
    public static UIElement LocalLayout(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(new Rectangle { Width = 12, Height = 8.5, Stroke = t.Primary, Fill = t.Card, StrokeThickness = 1.3, Margin = new Thickness(2, 2, 0, 0) });
        c.Children.Add(MakePath("M6,10.5 L6,13.5 M10,10.5 L10,13.5 M4.5,13.5 L11.5,13.5", stroke: t.Primary, strokeThickness: 1.3));
        c.Children.Add(new Rectangle { Width = 4, Height = 3, Fill = t.Amber, Margin = new Thickness(8.5, 4.5, 0, 0) });
    });

    /// <summary>SAP Debugger Stop/Bug (/h)</summary>
    public static UIElement Debugger(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(new Ellipse { Width = 8, Height = 9, Fill = t.Red, Margin = new Thickness(4, 4, 0, 0) });
        c.Children.Add(MakePath("M2,6 L4,7 M2,10 L4,10 M14,6 L12,7 M14,10 L12,10 M6,3 L8,4 L10,3", stroke: t.Fg, strokeThickness: 1.2));
    });

    /// <summary>SAP F4 Value Help Icon (two overlapping mini-windows)</summary>
    public static UIElement F4Help(SapTheme t, double size = 12) => MakeIcon(size, c =>
    {
        c.Children.Add(new Rectangle { Width = 8, Height = 8, Stroke = t.Primary, Fill = t.Card, StrokeThickness = 1.2, Margin = new Thickness(2, 2, 0, 0) });
        c.Children.Add(new Rectangle { Width = 8, Height = 8, Stroke = t.PrimaryDark, Fill = t.HoverBg, StrokeThickness = 1.2, Margin = new Thickness(6, 6, 0, 0) });
    });

    /// <summary>SAP Unit Test Checkered Flag / Beaker</summary>
    public static UIElement UnitTest(SapTheme t, double size = 15) => MakeIcon(size, c =>
    {
        c.Children.Add(MakePath("M3,2 L13,2 L13,14 L3,14 Z", fill: t.Card, stroke: t.Primary, strokeThickness: 1.1));
        c.Children.Add(MakePath("M5,6 L7,8 L11,4 M5,10.5 L11,10.5", stroke: t.Green, strokeThickness: 1.5));
    });
}
