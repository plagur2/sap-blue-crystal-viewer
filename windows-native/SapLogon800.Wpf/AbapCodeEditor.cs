using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Media;
using SapLogon800.Core;

namespace SapLogon800.Wpf;

/// <summary>
/// Native WPF RichTextBox with live SAP Blue Crystal (Light & Dark) ABAP syntax highlighting,
/// double-click forward navigation (extracting CLASS=> / var-> qualifiers), and JumpToLine.
/// </summary>
public sealed class AbapCodeEditor : RichTextBox
{
    private static readonly Regex WordRx = new(@"\b[A-Za-z_][A-Za-z0-9_-]*\b", RegexOptions.Compiled);
    private static readonly Regex NumRx = new(@"\b\d+\b", RegexOptions.Compiled);
    private static readonly Regex StrRx = new(@"'(?:''|[^'])*'|\|(?:\\.|[^|])*\|", RegexOptions.Compiled);

    private bool _suppressTextChanged;
    private bool _isDarkMode;
    private string _currentText = "";

    public event Action<string>? SourceChanged;
    public event Action<string, string>? DoubleClickSymbol;

    public AbapCodeEditor()
    {
        FontFamily = SapTheme.MonoFont;
        FontSize = 12.5;
        AcceptsReturn = true;
        AcceptsTab = true;
        VerticalScrollBarVisibility = ScrollBarVisibility.Auto;
        HorizontalScrollBarVisibility = ScrollBarVisibility.Auto;
        BorderThickness = new Thickness(1);
        Padding = new Thickness(6);
        Document.PageWidth = 2400; // Prevent soft wrap for horizontal scrolling

        TextChanged += OnEditorTextChanged;
        PreviewMouseDoubleClick += OnPreviewMouseDoubleClick;
    }

    public void Configure(string source, bool isEditable, bool isDarkMode, SapTheme theme)
    {
        IsReadOnly = !isEditable;
        _isDarkMode = isDarkMode;
        BorderBrush = theme.Border;
        Background = isDarkMode
            ? new SolidColorBrush(isEditable ? Color.FromRgb(22, 32, 45) : Color.FromRgb(18, 27, 38))
            : new SolidColorBrush(isEditable ? Colors.White : Color.FromRgb(249, 252, 255));
        CaretBrush = isDarkMode ? Brushes.White : Brushes.Black;

        if (_currentText != source || Document.Blocks.Count == 0)
        {
            _currentText = source;
            RenderHighlighted(source);
        }
    }

    public void JumpToLine(int targetLine)
    {
        if (targetLine <= 0) return;
        int idx = 1;
        foreach (var block in Document.Blocks)
        {
            if (idx == targetLine && block is Paragraph p)
            {
                p.BringIntoView();
                Selection.Select(p.ContentStart, p.ContentEnd);
                Focus();
                return;
            }
            idx++;
        }
    }

    private void OnEditorTextChanged(object sender, TextChangedEventArgs e)
    {
        if (_suppressTextChanged) return;
        var plain = ExtractPlainText();
        if (plain != _currentText)
        {
            _currentText = plain;
            SourceChanged?.Invoke(plain);
        }
    }

    private string ExtractPlainText()
    {
        var lines = new List<string>();
        foreach (var block in Document.Blocks)
        {
            if (block is Paragraph p)
            {
                lines.Add(new TextRange(p.ContentStart, p.ContentEnd).Text);
            }
        }
        return string.Join("\n", lines);
    }

    private void OnPreviewMouseDoubleClick(object sender, MouseButtonEventArgs e)
    {
        if (!IsReadOnly && (Keyboard.Modifiers & ModifierKeys.Control) == 0) return;
        var pt = e.GetPosition(this);
        var ptr = GetPositionFromPoint(pt, true);
        if (ptr?.Paragraph == null) return;

        var lineText = new TextRange(ptr.Paragraph.ContentStart, ptr.Paragraph.ContentEnd).Text;
        var beforeText = new TextRange(ptr.Paragraph.ContentStart, ptr).Text;
        int idx = Math.Clamp(beforeText.Length, 0, Math.Max(0, lineText.Length - 1));
        if (lineText.Length == 0) return;

        static bool IsIdent(char c) =>
            (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') ||
            c == '_' || c == '/' || c == '~' || c == '<' || c == '>';

        int start = idx;
        int end = idx;
        while (start > 0 && IsIdent(lineText[start - 1])) start--;
        while (end < lineText.Length && IsIdent(lineText[end])) end++;
        if (end <= start) return;

        var sym = lineText[start..end];
        var qual = "";
        if (start >= 2)
        {
            var sep = lineText[(start - 2)..start];
            if (sep == "=>" || sep == "->")
            {
                int qStart = start - 2;
                while (qStart > 0 && IsIdent(lineText[qStart - 1])) qStart--;
                if (qStart < start - 2) qual = lineText[qStart..(start - 2)];
            }
        }

        DoubleClickSymbol?.Invoke(sym, qual);
        e.Handled = true;
    }

    private void RenderHighlighted(string source)
    {
        _suppressTextChanged = true;
        try
        {
            var baseBrush = new SolidColorBrush(_isDarkMode ? Color.FromRgb(230, 240, 250) : Color.FromRgb(20, 33, 46));
            var kwBrush = new SolidColorBrush(_isDarkMode ? Color.FromRgb(107, 189, 255) : Color.FromRgb(0, 0, 199));
            var strBrush = new SolidColorBrush(_isDarkMode ? Color.FromRgb(115, 217, 133) : Color.FromRgb(0, 122, 0));
            var cmtBrush = new SolidColorBrush(_isDarkMode ? Color.FromRgb(133, 158, 184) : Color.FromRgb(102, 125, 145));
            var numBrush = new SolidColorBrush(_isDarkMode ? Color.FromRgb(242, 168, 92) : Color.FromRgb(163, 20, 20));
            baseBrush.Freeze(); kwBrush.Freeze(); strBrush.Freeze(); cmtBrush.Freeze(); numBrush.Freeze();

            var doc = new FlowDocument
            {
                FontFamily = SapTheme.MonoFont,
                FontSize = 12.5,
                PageWidth = 2400,
                LineHeight = 17
            };

            var lines = source.Replace("\r\n", "\n").Split('\n');
            foreach (var line in lines)
            {
                var p = new Paragraph { Margin = new Thickness(0) };
                var trimmed = line.TrimStart();
                if (trimmed.StartsWith('*') || trimmed.StartsWith('"'))
                {
                    p.Inlines.Add(new Run(line) { Foreground = cmtBrush });
                }
                else
                {
                    // Find inline comment start outside quotes
                    int codeLen = line.Length;
                    bool inSq = false, inPipe = false;
                    for (int i = 0; i < line.Length; i++)
                    {
                        char ch = line[i];
                        if (ch == '\'' && !inPipe) inSq = !inSq;
                        else if (ch == '|' && !inSq) inPipe = !inPipe;
                        else if (ch == '"' && !inSq && !inPipe) { codeLen = i; break; }
                    }

                    var codePart = line[..codeLen];
                    AppendHighlightedCode(p, codePart, baseBrush, kwBrush, strBrush, numBrush);
                    if (codeLen < line.Length)
                    {
                        p.Inlines.Add(new Run(line[codeLen..]) { Foreground = cmtBrush });
                    }
                }
                doc.Blocks.Add(p);
            }

            Document = doc;
        }
        finally
        {
            _suppressTextChanged = false;
        }
    }

    private static void AppendHighlightedCode(
        Paragraph p,
        string code,
        Brush baseBrush,
        Brush kwBrush,
        Brush strBrush,
        Brush numBrush)
    {
        if (string.IsNullOrEmpty(code)) return;
        // Collect non-overlapping spans: strings > numbers > keywords
        var spans = new List<(int Start, int Length, Brush Brush, bool Bold)>();

        foreach (Match m in StrRx.Matches(code))
            spans.Add((m.Index, m.Length, strBrush, false));

        bool Overlaps(int s, int len) => spans.Any(x => s < x.Start + x.Length && s + len > x.Start);

        foreach (Match m in NumRx.Matches(code))
        {
            if (!Overlaps(m.Index, m.Length))
                spans.Add((m.Index, m.Length, numBrush, false));
        }

        foreach (Match m in WordRx.Matches(code))
        {
            if (AbapSyntax.Keywords.Contains(m.Value) && !Overlaps(m.Index, m.Length))
                spans.Add((m.Index, m.Length, kwBrush, true));
        }

        spans.Sort((a, b) => a.Start.CompareTo(b.Start));
        int pos = 0;
        foreach (var sp in spans)
        {
            if (sp.Start > pos)
                p.Inlines.Add(new Run(code[pos..sp.Start]) { Foreground = baseBrush });
            var run = new Run(code.Substring(sp.Start, sp.Length)) { Foreground = sp.Brush };
            if (sp.Bold) run.FontWeight = FontWeights.Bold;
            p.Inlines.Add(run);
            pos = sp.Start + sp.Length;
        }
        if (pos < code.Length)
            p.Inlines.Add(new Run(code[pos..]) { Foreground = baseBrush });
    }
}
