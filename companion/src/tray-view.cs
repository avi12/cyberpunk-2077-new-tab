// The tray icon, and nothing else. `tray.mjs` owns what the menu says and what picking an item does;
// this draws what it is handed and reports back what was picked.
//
// It is C# because the compiler is already on every Windows install (`csc.exe`, in the .NET
// Framework), so an icon costs no dependency and no SDK - and unlike a script, the binary inside the
// package is covered by the package's own signature rather than by whatever script policy the
// machine happens to be under.
//
// ## The protocol, one line each way, UTF-8
//
//   node -> here
//     menu <item>[TAB<item>...]  builds the whole menu; item is id|isEnabled|isChecked|text
//                                and an item with no id is a separator
//     text <id> <text>           retitles one item
//     check <id> 0|1             ticks or unticks one item
//     notify <title>TAB<body>    a balloon
//     quit                       hide the icon and exit
//
//   here -> node
//     opening                    the menu is about to show, so what it says can be refreshed first
//     <id>                       that menu item was picked
//
// The label comes last in an item so that it alone may contain the field separator - a registered
// manifest path is shown as it is, and nothing about it has to be escaped.
//
// Stdin closing says the same thing as `quit`: whoever is left has nobody to talk to.

using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;

static class TrayView
{
    const int PollMs = 100;
    const int BalloonMs = 5000;
    const char ItemSeparator = '\t';
    const char FieldSeparator = '|';
    const string Opening = "opening";
    const string Yes = "1";
    const int ItemFields = 4;

    static readonly Encoding Utf8 = new UTF8Encoding(false);
    static readonly ConcurrentQueue<string> incoming = new ConcurrentQueue<string>();
    static readonly Dictionary<string, ToolStripMenuItem> items =
        new Dictionary<string, ToolStripMenuItem>();

    static NotifyIcon icon;
    static ContextMenuStrip menu;
    static StreamWriter output;
    static volatile bool isReading = true;

    [STAThread]
    static void Main(string[] arguments)
    {
        output = new StreamWriter(Console.OpenStandardOutput(), Utf8);
        output.AutoFlush = true;

        Application.EnableVisualStyles();

        menu = new ContextMenuStrip();
        menu.Opening += delegate { Send(Opening); };

        icon = new NotifyIcon();
        icon.Icon = ReadIcon(ValueOf(arguments, "--icon"));
        icon.Text = ValueOf(arguments, "--tooltip");
        icon.ContextMenuStrip = menu;
        icon.Visible = true;

        Thread reader = new Thread(ReadStandardInput);
        reader.IsBackground = true;
        reader.Start();

        // Qualified, because `System.Threading` has a `Timer` too and this one has to tick on the
        // thread that owns the icon.
        System.Windows.Forms.Timer poll = new System.Windows.Forms.Timer();
        poll.Interval = PollMs;
        poll.Tick += Drain;
        poll.Start();

        Application.Run();

        // Hidden before disposed, or the icon sits in the tray until something repaints over it.
        icon.Visible = false;
        icon.Dispose();
    }

    static string ValueOf(string[] arguments, string name)
    {
        for (int i = 0; i < arguments.Length - 1; i++)
        {
            if (arguments[i] == name)
            {
                return arguments[i + 1];
            }
        }

        return "";
    }

    // The notification area draws at 16x16 and the artwork is 256x256, so it is resampled once here
    // rather than left to whatever the shell would have done with it.
    //
    // The mark's `.ico` holds one PNG-compressed frame, which neither `Icon.ToBitmap` nor GDI+'s icon
    // decoder can read - both throw. Windows itself has no such trouble, so the pixels are taken from
    // the icon handle it hands back rather than from the file a second time.
    static Icon ReadIcon(string path)
    {
        if (path.Length == 0 || !File.Exists(path))
        {
            return SystemIcons.Application;
        }

        try
        {
            Size size = SystemInformation.SmallIconSize;
            bool isIcon = Path.GetExtension(path).Equals(".ico", StringComparison.OrdinalIgnoreCase);

            using (Bitmap artwork = isIcon
                ? Bitmap.FromHicon(new Icon(path).Handle)
                : new Bitmap(path))
            using (Bitmap scaled = new Bitmap(size.Width, size.Height))
            {
                using (Graphics graphics = Graphics.FromImage(scaled))
                {
                    graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    graphics.DrawImage(artwork, 0, 0, size.Width, size.Height);
                }

                return Icon.FromHandle(scaled.GetHicon());
            }
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("the tray artwork would not load - " + error.Message);

            return SystemIcons.Application;
        }
    }

    // Reading a line blocks, and a blocked message loop is a frozen icon, so stdin gets a thread of
    // its own and the loop drains what it leaves behind. The thread ending is stdin closing.
    static void ReadStandardInput()
    {
        StreamReader input = new StreamReader(Console.OpenStandardInput(), Utf8);
        string line;
        while ((line = input.ReadLine()) != null)
        {
            incoming.Enqueue(line);
        }

        isReading = false;
    }

    static void Drain(object sender, EventArgs e)
    {
        string line;
        while (incoming.TryDequeue(out line))
        {
            try
            {
                Receive(line);
            }
            catch (Exception error)
            {
                Console.Error.WriteLine("choked on \"" + line + "\" - " + error.Message);
            }
        }

        if (!isReading)
        {
            Application.ExitThread();
        }
    }

    static void Receive(string line)
    {
        int space = line.IndexOf(' ');
        string verb = space < 0 ? line : line.Substring(0, space);
        string rest = space < 0 ? "" : line.Substring(space + 1);

        switch (verb)
        {
            case "menu":
                SetMenu(rest);
                return;
            case "text":
                Retitle(rest);
                return;
            case "check":
                Tick(rest);
                return;
            case "notify":
                Balloon(rest);
                return;
            case "quit":
                Application.ExitThread();
                return;
        }
    }

    static void SetMenu(string definition)
    {
        menu.Items.Clear();
        items.Clear();

        foreach (string entry in definition.Split(ItemSeparator))
        {
            string[] fields = entry.Split(new char[] { FieldSeparator }, ItemFields);
            if (fields.Length < ItemFields || fields[0].Length == 0)
            {
                menu.Items.Add(new ToolStripSeparator());
                continue;
            }

            ToolStripMenuItem item = new ToolStripMenuItem(Label(fields[3]));
            item.Tag = fields[0];
            item.Enabled = fields[1] == Yes;
            item.Checked = fields[2] == Yes;
            item.Click += Picked;
            menu.Items.Add(item);
            items[fields[0]] = item;
        }
    }

    static void Retitle(string rest)
    {
        int space = rest.IndexOf(' ');
        if (space < 0)
        {
            return;
        }

        ToolStripMenuItem item = Find(rest.Substring(0, space));
        if (item != null)
        {
            item.Text = Label(rest.Substring(space + 1));
        }
    }

    static void Tick(string rest)
    {
        int space = rest.IndexOf(' ');
        if (space < 0)
        {
            return;
        }

        ToolStripMenuItem item = Find(rest.Substring(0, space));
        if (item != null)
        {
            item.Checked = rest.Substring(space + 1) == Yes;
        }
    }

    static void Balloon(string rest)
    {
        string[] parts = rest.Split(new char[] { ItemSeparator }, 2);
        if (parts.Length < 2 || parts[1].Length == 0)
        {
            return;
        }

        icon.ShowBalloonTip(BalloonMs, parts[0], parts[1], ToolTipIcon.Info);
    }

    // A menu reads an ampersand as the underline before a shortcut key, and these labels carry paths.
    static string Label(string text)
    {
        return text.Replace("&", "&&");
    }

    static ToolStripMenuItem Find(string id)
    {
        ToolStripMenuItem item;

        return items.TryGetValue(id, out item) ? item : null;
    }

    static void Picked(object sender, EventArgs e)
    {
        Send((string)((ToolStripMenuItem)sender).Tag);
    }

    static void Send(string line)
    {
        output.WriteLine(line);
    }
}
