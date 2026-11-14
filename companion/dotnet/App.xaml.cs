using Microsoft.UI.Xaml;

namespace CyberJourneys;

/// <summary>
/// The WinUI half of the app, which is only ever the profile picker.
///
/// Reached from one place and one launch: `Program.Main` peels off the host Edge spawns and the tray
/// that sits resident before any of this is touched, so nothing that runs all day is paying for a UI
/// framework. What is left here is a window a person opened, and closing it ends the process.
/// </summary>
public partial class App : Application
{
    private Window? window;

    /// <inheritdoc/>
    public App()
    {
        InitializeComponent();
        // A crash in a window the reader opened should leave something to read afterwards. The log is
        // already the place this app explains itself, and the tray's "Open logs" is how it is found.
        UnhandledException += (_, e) => Log.Write($"picker: {e.Message}");
    }

    /// <inheritdoc/>
    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        window = new ProfileWindow();
        window.Activate();
    }
}
