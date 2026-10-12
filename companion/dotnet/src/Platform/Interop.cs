using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace CyberJourneys;

/// <summary>
/// The parts of Windows this app talks to directly.
///
/// A tray icon and a menu are Win32 to begin with - Windows Forms is a wrapper around exactly these
/// calls - and the wrapper is what a native build cannot have: ahead-of-time compilation refuses
/// Windows Forms outright, and the alternative is carrying a 100 MB runtime to draw one icon. So the
/// icon is `Shell_NotifyIcon`, the menu is `TrackPopupMenu`, and the app is a megabyte.
/// </summary>
internal static class Interop
{
    /// <summary>The first message id an application may define for itself.</summary>
    public const uint WmApp = 0x8000;

    public const uint WmDestroy = 0x0002;
    public const uint WmClose = 0x0010;
    public const uint WmRightButtonUp = 0x0205;
    public const uint WmLeftButtonUp = 0x0202;
    public const uint WmLeftButtonDoubleClick = 0x0203;
    public const uint WmContextMenu = 0x007B;

    /// <summary>What the shell posts to every window when Explorer restarts and the tray is empty again.</summary>
    public const string TaskbarCreatedMessage = "TaskbarCreated";

    public const uint NimAdd = 0x00000000;
    public const uint NimModify = 0x00000001;
    public const uint NimDelete = 0x00000002;

    public const uint NifMessage = 0x00000001;
    public const uint NifIcon = 0x00000002;
    public const uint NifTip = 0x00000004;
    public const uint NifInfo = 0x00000010;

    public const uint MfString = 0x00000000;
    public const uint MfSeparator = 0x00000800;
    public const uint MfGrayed = 0x00000001;
    public const uint MfChecked = 0x00000008;

    /// <summary>Brings a window back from minimised without moving or resizing it.</summary>
    public const int ShowRestore = 9;

    public const uint TpmRightButton = 0x0002;
    public const uint TpmReturnCommand = 0x0100;

    /// <summary>
    /// Dark where Windows is dark, light where it is light. The other modes force one or the other,
    /// which is a decision an app with no theme of its own has no business making.
    /// </summary>
    public const int PreferredAppModeAllowDark = 1;

    public const uint MessageBoxOk = 0x00000000;
    public const uint MessageBoxIconInformation = 0x00000040;
    public const uint MessageBoxIconError = 0x00000010;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct NotifyIconData
    {
        public int cbSize;
        public nint hWnd;
        public uint uID;
        public uint uFlags;
        public uint uCallbackMessage;
        public nint hIcon;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
        public string szTip;

        public uint dwState;
        public uint dwStateMask;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string szInfo;

        public uint uVersion;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 64)]
        public string szInfoTitle;

        public uint dwInfoFlags;
        public Guid guidItem;
        public nint hBalloonIcon;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct WindowClass
    {
        public uint style;
        public nint lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public nint hInstance;
        public nint hIcon;
        public nint hCursor;
        public nint hbrBackground;
        public string? lpszMenuName;
        public string lpszClassName;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Point
    {
        public int x;
        public int y;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct Message
    {
        public nint hwnd;
        public uint message;
        public nint wParam;
        public nint lParam;
        public uint time;
        public Point pt;
        public uint lPrivate;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern ushort RegisterClassW(ref WindowClass windowClass);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern nint CreateWindowExW(
        uint exStyle,
        string className,
        string? windowName,
        uint style,
        int x,
        int y,
        int width,
        int height,
        nint parent,
        nint menu,
        nint instance,
        nint param
    );

    [DllImport("user32.dll")]
    public static extern nint DefWindowProcW(nint window, uint message, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    public static extern bool DestroyWindow(nint window);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern uint RegisterWindowMessageW(string name);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetMessageW(out Message message, nint window, uint filterMin, uint filterMax);

    [DllImport("user32.dll")]
    public static extern bool TranslateMessage(ref Message message);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern nint DispatchMessageW(ref Message message);

    [DllImport("user32.dll")]
    public static extern void PostQuitMessage(int exitCode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessageW(nint window, uint message, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(nint window);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(nint window, int command);

    [DllImport("user32.dll")]
    public static extern bool GetCursorPos(out Point point);

    [DllImport("user32.dll")]
    public static extern nint CreatePopupMenu();

    [DllImport("user32.dll")]
    public static extern bool DestroyMenu(nint menu);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool AppendMenuW(nint menu, uint flags, nuint itemId, string? item);

    [DllImport("user32.dll")]
    public static extern int TrackPopupMenu(
        nint menu,
        uint flags,
        int x,
        int y,
        int reserved,
        nint window,
        nint rectangle
    );

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int MessageBoxW(nint window, string text, string caption, uint type);

    [DllImport("user32.dll")]
    public static extern nint LoadIconW(nint instance, nint iconName);

    /*
     * The three uxtheme calls that let a Win32 menu go dark. Windows exports them by ordinal and by
     * nothing else - no names, no headers, no documentation - so they are imported by number, which
     * is why they sit together with this note rather than among the named imports above.
     */

    /// <summary>Hands back the mode it replaced, which nothing here has a use for.</summary>
    [DllImport("uxtheme.dll", EntryPoint = "#135")]
    public static extern void SetPreferredAppMode(int mode);

    [DllImport("uxtheme.dll", EntryPoint = "#104")]
    public static extern void RefreshImmersiveColorPolicyState();

    [DllImport("uxtheme.dll", EntryPoint = "#136")]
    public static extern void FlushMenuThemes();

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern bool Shell_NotifyIconW(uint message, ref NotifyIconData data);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern nint ExtractIconW(nint instance, string executablePath, uint iconIndex);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern nint GetModuleHandleW(string? moduleName);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool AttachConsole(int processId);

    /// <summary>The access `ProcThreadAttributeParentProcess` needs on the process it names.</summary>
    public const uint ProcessCreateProcess = 0x0080;

    public const uint ExtendedStartupInfoPresent = 0x00080000;
    public const nint ProcThreadAttributeParentProcess = 0x00020000;

    [StructLayout(LayoutKind.Sequential)]
    public struct StartupInfoEx
    {
        public int cb;
        public nint lpReserved;
        public nint lpDesktop;
        public nint lpTitle;
        public int dwX;
        public int dwY;
        public int dwXSize;
        public int dwYSize;
        public int dwXCountChars;
        public int dwYCountChars;
        public int dwFillAttribute;
        public int dwFlags;
        public short wShowWindow;
        public short cbReserved2;
        public nint lpReserved2;
        public nint hStdInput;
        public nint hStdOutput;
        public nint hStdError;
        public nint lpAttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct ProcessInformation
    {
        public nint hProcess;
        public nint hThread;
        public int dwProcessId;
        public int dwThreadId;
    }

    [DllImport("user32.dll")]
    public static extern nint GetShellWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(nint window, out int processId);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern nint OpenProcess(uint access, bool isInheritable, int processId);

    [DllImport("kernel32.dll")]
    public static extern bool CloseHandle(nint handle);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool InitializeProcThreadAttributeList(nint list, int count, int flags, ref nint size);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool UpdateProcThreadAttribute(
        nint list,
        uint flags,
        nint attribute,
        nint value,
        nint size,
        nint previousValue,
        nint returnSize
    );

    [DllImport("kernel32.dll")]
    public static extern void DeleteProcThreadAttributeList(nint list);

    /// <summary>The command line is a pointer because Windows writes into it, which a .NET string must never see.</summary>
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool CreateProcessW(
        string? applicationName,
        nint commandLine,
        nint processAttributes,
        nint threadAttributes,
        bool isInheritingHandles,
        uint creationFlags,
        nint environment,
        string? currentDirectory,
        ref StartupInfoEx startupInfo,
        out ProcessInformation processInformation
    );

    /// <summary>
    /// Called directly because .NET refuses to: its own `Disconnect` will not run on an instance it
    /// still thinks is waiting, which is exactly the instance a client that left too early leaves.
    /// </summary>
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool DisconnectNamedPipe(SafePipeHandle pipe);
}
