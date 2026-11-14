using System;
using System.IO;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using Windows.Foundation;
using Windows.Graphics;

namespace CyberJourneys;

/// <summary>
/// The dressing that makes this window look like it belongs to Windows rather than to us: the
/// system's own translucency, its own title bar, and a size it opens at rather than one it is
/// dragged to.
/// </summary>
internal static class WindowChrome
{
    private const int CenterDivisor = 2;

    /// <summary>
    /// Acrylic rather than Mica. Mica tints a window against the desktop and reads as solid, which is
    /// right for something a person lives in; this is a short visit from a tray menu, and the frosted
    /// surface is what says so.
    /// </summary>
    public static void Apply(Window window, UIElement titleBar, SizeInt32 size)
    {
        window.SystemBackdrop = new DesktopAcrylicBackdrop();
        window.ExtendsContentIntoTitleBar = true;
        window.SetTitleBar(titleBar);
        window.Title = Identity.DisplayName;

        var icon = Path.Combine(AppContext.BaseDirectory, "Assets", "companion.ico");
        if (File.Exists(icon))
        {
            window.AppWindow.SetIcon(icon);
        }

        // Nothing here rewards being resized: the list is one column, and the rows are the width of
        // a profile name.
        if (window.AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.IsResizable = false;
            presenter.IsMaximizable = false;
        }

        window.AppWindow.Resize(size);
        CenterOnScreen(window.AppWindow);
    }

    /// <summary>
    /// The window taken to the height of what is in it, and moved back to the middle at that height.
    ///
    /// A list whose length is a person's own business - how many profiles they keep - cannot have a
    /// height picked for it in advance: one guess leaves dead space under two profiles and cuts off
    /// six. So the content is measured and the window follows it, up to a ceiling past which the list
    /// scrolls rather than the window growing taller than the screen it opens on.
    ///
    /// Measured in effective pixels and resized in real ones, which on a scaled display are not the
    /// same number - the window manager counts the pixels the panel has, XAML counts the ones the
    /// reader sees.
    /// </summary>
    public static void FitToContent(Window window, FrameworkElement content, int widthPixels, int maximumHeightPixels)
    {
        var scale = content.XamlRoot?.RasterizationScale ?? 0;
        if (scale <= 0)
        {
            return;
        }

        // Measured against the width it will actually have and with no ceiling on height, so the
        // answer is what the list wants rather than what it was last given.
        content.Measure(new Size(widthPixels / scale, double.PositiveInfinity));
        content.UpdateLayout();
        var wanted = (int)Math.Ceiling((content.DesiredSize.Height * scale) + ChromeHeightPixels(window));

        window.AppWindow.Resize(new SizeInt32(widthPixels, Math.Min(wanted, maximumHeightPixels)));
        CenterOnScreen(window.AppWindow);
    }

    /// <summary>
    /// What the window is beyond the panel inside it - the resize border, top and bottom. Asked of
    /// the window rather than assumed, because it is a theme's decision and not ours.
    /// </summary>
    private static double ChromeHeightPixels(Window window)
        => window.AppWindow.Size.Height - window.AppWindow.ClientSize.Height;

    /// <summary>
    /// Opened where the eye already is, rather than at whatever cascade position Windows picked. The
    /// work area and not the whole screen, so it never opens under the taskbar.
    /// </summary>
    private static void CenterOnScreen(AppWindow appWindow)
    {
        var display = DisplayArea.GetFromWindowId(appWindow.Id, DisplayAreaFallback.Nearest);
        if (display is null)
        {
            return;
        }

        var area = display.WorkArea;
        appWindow.Move(new PointInt32(
            area.X + ((area.Width - appWindow.Size.Width) / CenterDivisor),
            area.Y + ((area.Height - appWindow.Size.Height) / CenterDivisor)
        ));
    }
}
