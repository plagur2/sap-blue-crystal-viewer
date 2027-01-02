using System.Windows;
using SapLogon800.Core;

namespace SapLogon800.Wpf;

public static class Program
{
    [STAThread]
    public static void Main(string[] args)
    {
        var app = new Application
        {
            ShutdownMode = ShutdownMode.OnMainWindowClose
        };

        var state = new SapAppState();
        if (args.Length > 0 && System.IO.Directory.Exists(args[0]))
        {
            state.LoadLocalRepo(args[0]);
        }

        var window = new MainWindow(state);
        app.Run(window);
    }
}
