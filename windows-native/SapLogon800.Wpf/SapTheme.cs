using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace SapLogon800.Wpf;

/// <summary>
/// Authentic SAP GUI 8.00 Blue Crystal Palette (Light & Dark) with hover/pressed/focus states.
/// </summary>
public sealed class SapTheme
{
    public bool Dark { get; }

    public SapTheme(bool dark) => Dark = dark;

    private static Color Rgb(double r, double g, double b) =>
        Color.FromRgb((byte)Math.Round(r * 255), (byte)Math.Round(g * 255), (byte)Math.Round(b * 255));

    private static Color Hex(byte r, byte g, byte b) => Color.FromRgb(r, g, b);

    private static SolidColorBrush Solid(Color c)
    {
        var b = new SolidColorBrush(c);
        b.Freeze();
        return b;
    }

    public static LinearGradientBrush VGrad(params Color[] colors)
    {
        var g = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(0, 1) };
        if (colors.Length == 1)
        {
            g.GradientStops.Add(new GradientStop(colors[0], 0));
            g.GradientStops.Add(new GradientStop(colors[0], 1));
        }
        else
        {
            for (int i = 0; i < colors.Length; i++)
                g.GradientStops.Add(new GradientStop(colors[i], (double)i / (colors.Length - 1)));
        }
        g.Freeze();
        return g;
    }

    // Authentic SAP GUI 8.00 Blue Crystal Colors
    public Color MenuTopColor => Dark ? Hex(28, 40, 54) : Hex(246, 250, 254);
    public Color MenuBotColor => Dark ? Hex(22, 32, 44) : Hex(227, 238, 249);
    public Color ShellTopColor => Dark ? Hex(32, 46, 62) : Hex(242, 247, 252);
    public Color ShellMidColor => Dark ? Hex(25, 37, 51) : Hex(219, 234, 248);
    public Color ShellBotColor => Dark ? Hex(20, 30, 42) : Hex(197, 219, 240);
    public Color CanvasTopColor => Dark ? Hex(18, 27, 38) : Hex(234, 242, 250);
    public Color CanvasBotColor => Dark ? Hex(14, 22, 31) : Hex(218, 232, 246);
    public Color CardColor => Dark ? Hex(26, 38, 52) : Colors.White;
    public Color InputBgColor => Dark ? Hex(18, 28, 40) : Colors.White;
    public Color ReadOnlyBgColor => Dark ? Hex(24, 35, 48) : Hex(239, 244, 249);
    public Color PrimaryColor => Dark ? Hex(58, 160, 240) : Hex(0, 124, 192);       // SAP Blue Crystal #007CC0
    public Color PrimaryDarkColor => Dark ? Hex(36, 120, 196) : Hex(0, 90, 148);
    public Color HoverBgColor => Dark ? Hex(38, 62, 88) : Hex(214, 232, 250);
    public Color PressedBgColor => Dark ? Hex(28, 48, 70) : Hex(181, 213, 245);
    public Color LinkColor => Dark ? Hex(108, 194, 255) : Hex(0, 88, 158);
    public Color BorderColor => Dark ? Hex(54, 79, 107) : Hex(148, 178, 206);
    public Color InputBorderColor => Dark ? Hex(68, 96, 126) : Hex(137, 155, 173);
    public Color GridLineColor => Dark ? Hex(42, 62, 86) : Hex(196, 214, 230);
    public Color HeaderTopColor => Dark ? Hex(37, 52, 70) : Hex(237, 245, 252);
    public Color HeaderBotColor => Dark ? Hex(29, 42, 57) : Hex(212, 229, 245);
    public Color RowSelBtnColor => Dark ? Hex(34, 50, 68) : Hex(228, 239, 249);
    public Color RowSelectedColor => Dark ? Hex(46, 82, 122) : Hex(204, 230, 251);
    public Color ZebraColor => Dark ? Hex(30, 43, 58) : Hex(246, 250, 254);
    public Color FgColor => Dark ? Hex(232, 242, 252) : Hex(22, 34, 48);
    public Color MutedColor => Dark ? Hex(156, 182, 208) : Hex(74, 96, 118);
    public Color GreenColor => Dark ? Hex(76, 204, 112) : Hex(22, 128, 54);
    public Color AmberColor => Dark ? Hex(242, 178, 62) : Hex(196, 112, 0);
    public Color RedColor => Dark ? Hex(250, 96, 92) : Hex(200, 24, 24);

    public Brush MenuBrush => VGrad(MenuTopColor, MenuBotColor);
    public Brush ShellBrush => VGrad(ShellTopColor, ShellMidColor, ShellBotColor);
    public Brush CanvasBrush => VGrad(CanvasTopColor, CanvasBotColor);
    public Brush HeaderBrush => VGrad(HeaderTopColor, HeaderBotColor);
    public Brush TitleBarBrush => VGrad(CardColor, HeaderBotColor);
    public Brush StatusBarBrush => VGrad(ShellTopColor, ShellMidColor);
    public Brush ButtonBrush => VGrad(CardColor, ShellMidColor);
    public Brush ButtonHoverBrush => VGrad(HoverBgColor, ShellMidColor);
    public Brush ButtonPressedBrush => VGrad(PressedBgColor, ShellBotColor);
    public Brush PrimaryButtonBrush => VGrad(PrimaryColor, PrimaryDarkColor);

    public SolidColorBrush Card => Solid(CardColor);
    public SolidColorBrush InputBg => Solid(InputBgColor);
    public SolidColorBrush ReadOnlyBg => Solid(ReadOnlyBgColor);
    public SolidColorBrush Primary => Solid(PrimaryColor);
    public SolidColorBrush PrimaryDark => Solid(PrimaryDarkColor);
    public SolidColorBrush HoverBg => Solid(HoverBgColor);
    public SolidColorBrush Link => Solid(LinkColor);
    public SolidColorBrush Border => Solid(BorderColor);
    public SolidColorBrush InputBorder => Solid(InputBorderColor);
    public SolidColorBrush GridLine => Solid(GridLineColor);
    public SolidColorBrush RowSelBtn => Solid(RowSelBtnColor);
    public SolidColorBrush RowSelected => Solid(RowSelectedColor);
    public SolidColorBrush Zebra => Solid(ZebraColor);
    public SolidColorBrush Fg => Solid(FgColor);
    public SolidColorBrush Muted => Solid(MutedColor);
    public SolidColorBrush Green => Solid(GreenColor);
    public SolidColorBrush Amber => Solid(AmberColor);
    public SolidColorBrush Red => Solid(RedColor);

    public static readonly FontFamily MonoFont = new("Consolas, Cascadia Mono, Courier New");
    public static readonly FontFamily UiFont = new("Segoe UI");
}
