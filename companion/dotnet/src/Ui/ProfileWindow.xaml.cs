using System;
using System.Collections.Generic;
using System.Diagnostics;
using CommunityToolkit.WinUI.Controls;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Windows.Graphics;

namespace CyberpunkJourneys;

/// <summary>
/// The one window this app has: which Edge profile's Copilot Journeys the new tab is shown.
///
/// It is offered only where there is something to decide - two or more profiles with journeys - and
/// that stays true while it is open. Profiles are created and deleted in another program entirely,
/// so the list is rebuilt from a watch rather than read once: a profile added while this is up
/// appears in it, and a machine that drops back to one profile says so instead of leaving a stale
/// row to be picked.
/// </summary>
public sealed partial class ProfileWindow : Window
{
    const string AuthorUrl = "https://avi12.com";

    /// <summary>
    /// Wide enough that a settings card keeps its own shape. Below about 500 points the control
    /// stacks its content under the text - the layout Windows uses on a narrow settings page - and a
    /// radio button under its own label reads as a separate row rather than as the row's answer.
    ///
    /// The height is only where it starts: the window is taken to the height of its list as soon as
    /// there is one, and again every time the list changes. See `WindowChrome.FitToContent`.
    /// </summary>
    static readonly SizeInt32 WindowSize = new(620, 420);

    /// <summary>Past this the list scrolls, rather than a window opening taller than the screen.</summary>
    const int MaximumHeightPixels = 900;

    /// <summary>Segoe Fluent's contact and people glyphs: one profile, and whichever one is in use.</summary>
    const string OneProfileGlyph = "";

    const string AutomaticGlyph = "";

    readonly DispatcherQueue dispatcher;

    readonly ProfileWatch? watch;

    /// <summary>
    /// Raised by the radio buttons as the list is rebuilt, which is the same event a person clicking
    /// one raises. Set while rebuilding so the rebuild does not write a choice nobody made.
    /// </summary>
    bool isRebuilding;

    public ProfileWindow()
    {
        InitializeComponent();
        dispatcher = DispatcherQueue.GetForCurrentThread();

        TitleText.Text = Identity.DisplayName;
        VersionText.Text = Identity.Version;
        AuthorLink.Click += (_, _) => Open(AuthorUrl);

        WindowChrome.Apply(this, AppTitleBar, WindowSize);
        Build();

        // The first fit has to wait for a XamlRoot, which is what says how many real pixels an
        // effective one is - there is none until the content has loaded.
        Root.Loaded += (_, _) => Fit();

        watch = ProfileWatch.Start(() => dispatcher.TryEnqueue(Build));
        Closed += (_, _) => watch?.Dispose();
    }

    /// <summary>
    /// The whole list, every time, from what is on disk right now. Rebuilding rather than patching is
    /// what keeps the rows and the stored choice from drifting: both come out of the same read.
    /// </summary>
    void Build()
    {
        var profiles = EdgeProfiles.WithJourneys();
        var chosen = ProfileChoice.Settle(profiles);
        var isChoosable = EdgeProfiles.IsChoosable(profiles);

        isRebuilding = true;
        ProfileList.Children.Clear();
        SingleProfileNotice.IsOpen = !isChoosable;

        if (isChoosable)
        {
            ProfileList.Children.Add(AutomaticCard(chosen.Length == 0));
            foreach (var profile in profiles)
            {
                ProfileList.Children.Add(ProfileCard(profile, chosen == profile.Directory));
            }
        }

        isRebuilding = false;
        Fit();
    }

    /// <summary>
    /// Queued behind the layout rather than run inside the rebuild. A card added a moment ago has not
    /// had its template applied yet, and measuring it then answers for a control that is not yet the
    /// shape it will be - which is a window sized to a list that no longer exists. Low priority is
    /// after the layout pass that makes them real.
    /// </summary>
    void Fit() => dispatcher.TryEnqueue(
        DispatcherQueuePriority.Low,
        () => WindowChrome.FitToContent(this, Root, WindowSize.Width, MaximumHeightPixels)
    );

    /// <summary>
    /// The default, and the one option that is not a profile: no stored choice at all. Named for what
    /// it does rather than for being the absence of something, since that is how it behaves - the
    /// profile Edge wrote to last is the one being browsed.
    /// </summary>
    SettingsCard AutomaticCard(bool isChosen) => Card(
        "Whichever profile I used last",
        "Follows Edge as you switch profiles",
        AutomaticGlyph,
        isChosen,
        ProfileChoice.Clear
    );

    SettingsCard ProfileCard(EdgeProfile profile, bool isChosen) => Card(
        profile.Name,
        profile.Directory,
        OneProfileGlyph,
        isChosen,
        () => ProfileChoice.Write(profile.Directory)
    );

    /// <summary>
    /// One row, shaped like every other settings row in Windows: a glyph, a name, a line under it,
    /// and the control on the right. The whole card is the click target, so the radio is something to
    /// read rather than something to hit.
    /// </summary>
    SettingsCard Card(string header, string description, string glyph, bool isChosen, Action choose)
    {
        var radio = new RadioButton
        {
            GroupName = nameof(ProfileList),
            IsChecked = isChosen,
            MinWidth = 0,
            IsHitTestVisible = false,
            IsTabStop = false
        };
        radio.Checked += (_, _) =>
        {
            if (!isRebuilding)
            {
                choose();
            }
        };

        var card = new SettingsCard
        {
            Header = header,
            Description = description,
            HeaderIcon = new FontIcon { Glyph = glyph },
            IsClickEnabled = true,
            IsActionIconVisible = false,
            Content = radio
        };
        card.Click += (_, _) => radio.IsChecked = true;

        return card;
    }

    /// <summary>Handed to the shell, which is the one thing that knows what opens a link.</summary>
    static void Open(string target)
    {
        try
        {
            Process.Start(new ProcessStartInfo(target) { UseShellExecute = true });
        }
        catch (Exception error)
        {
            Log.Write($"picker: could not open {target} - {error.Message}");
        }
    }
}
