//! The executable a package or a per-user install starts, and what the two app execution aliases run.
//! A package needs an exe and the app is Node: this finds `runtime\node.exe` and
//! `dist-app\main.js` beside itself, runs Node with the same arguments (`tray`
//! when there are none) and ends with its exit code
//!
//! When Edge spawns the native messaging host, Node inherits this process's
//! standard handles unchanged: binary pipes, no console window, no output of
//! its own. Every other launch is hidden too, since a window is the picker's own
//!
//! In the root of a per-user install there is no runtime beside it, and the
//! `winui-svelte-launcher` crate does the work: it starts the newest `app-x.y.z`
//! folder (`forward`), runs a lifecycle switch such as `--uninstall` (`dispatch`)
//! and, for `--apply <pid>` (`ApplyRequest::parse`), waits for the old app, starts the newest version and
//! rolls back to the previous one when it fails to start (`apply`)

#![windows_subsystem = "windows"]

mod launch_mode;

use launch_mode::app_arguments;
use std::io;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{exit, Command, ExitStatus};
use winui_svelte_launcher::{
    app_folder, dispatch, install_root_of, newest_runnable, Application, ApplyRequest, LaunchFlags,
    Launcher, LifecycleEvent, Version, APP_DIRECTORY_ENV, INSTALL_ROOT_ENV,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const FAILED: i32 = 1;
const NODE_FLAGS: [&str; 1] = ["--disable-warning=ExperimentalWarning"];
const LAUNCHER_ENV: &str = "CYBER_JOURNEYS_LAUNCHER";
const EXECUTABLE_NAME: &str = "cyber-journeys.exe";
const TITLE: &str = "Cyber Journeys";
const MB_ICONERROR: u32 = 0x10;

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(window: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn show_error(message: &str) {
    let text = wide(message);
    let caption = wide(TITLE);
    // SAFETY: both buffers are NUL-terminated and outlive the call.
    unsafe { MessageBoxW(0, text.as_ptr(), caption.as_ptr(), MB_ICONERROR) };
}

fn fail(message: &str) -> ! {
    show_error(message);
    exit(FAILED);
}

fn node_path(folder: &Path) -> PathBuf {
    folder.join("runtime").join("node.exe")
}

fn script_path(folder: &Path) -> PathBuf {
    folder.join("dist-app").join("main.js")
}

fn node_command(folder: &Path, arguments: &[String]) -> Command {
    let mut command = Command::new(node_path(folder));
    command
        .args(NODE_FLAGS)
        .arg(script_path(folder))
        .args(arguments)
        .current_dir(folder)
        .creation_flags(CREATE_NO_WINDOW);
    command
}

/// The app of an install root: a lifecycle switch is run by the Node of the version it names
struct JourneysApp {
    root: PathBuf,
}

impl Application for JourneysApp {
    fn executable_name(&self) -> &str {
        EXECUTABLE_NAME
    }

    fn on_lifecycle(&self, event: LifecycleEvent, version: &Version) -> io::Result<()> {
        let folder = app_folder(&self.root, *version);
        let arguments = [event.switch().to_string(), version.to_string()];
        let status = node_command(&folder, &arguments)
            .env(INSTALL_ROOT_ENV, &self.root)
            .env(APP_DIRECTORY_ENV, &folder)
            .status()?;
        if status.success() {
            return Ok(());
        }
        Err(io::Error::other(format!(
            "{} ended with {status}",
            event.switch()
        )))
    }
}

fn finish(result: io::Result<ExitStatus>) -> ! {
    match result {
        Ok(status) => exit(status.code().unwrap_or(FAILED)),
        Err(error) => fail(&format!("Cyber Journeys could not start: {error}")),
    }
}

fn run_install_root(launcher: &Launcher<JourneysApp>, arguments: &[String]) -> ! {
    if let Some(request) = ApplyRequest::parse(arguments) {
        match launcher.apply(&request) {
            Ok(_) => exit(0),
            Err(error) => fail(&format!("Cyber Journeys could not update: {error}")),
        }
    }
    let Some((newest, _)) = newest_runnable(launcher.root(), EXECUTABLE_NAME) else {
        fail(
            "Cyber Journeys is not installed: no app-x.y.z folder sits beside it. Reinstall the app.",
        );
    };
    if let Some(result) = dispatch(launcher.application(), arguments, &newest) {
        exit(if result.is_ok() { 0 } else { FAILED });
    }
    finish(
        launcher
            .forward(arguments, LaunchFlags::default())
            .and_then(|mut child| child.wait()),
    )
}

fn main() {
    let Ok(launcher_path) = std::env::current_exe() else {
        fail("Cyber Journeys could not find itself.");
    };
    let Some(directory) = launcher_path.parent() else {
        fail("Cyber Journeys could not find its folder.");
    };
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let node = node_path(directory);
    let script = script_path(directory);
    let is_install_root = !node.exists() && !script.exists();
    if is_install_root {
        let root = install_root_of(directory).unwrap_or_else(|| directory.to_path_buf());
        let launcher = Launcher::new(JourneysApp { root: root.clone() }, root);
        run_install_root(&launcher, &arguments);
    }
    if !node.exists() || !script.exists() {
        fail(&format!(
            "Cyber Journeys is incomplete: {} and {} must sit beside it. Reinstall the app.",
            node.display(),
            script.display()
        ));
    }

    // `status` hands Node this process's standard handles, so Edge's pipes reach it untouched
    let mut command = node_command(directory, &app_arguments(&arguments));
    command
        .env(APP_DIRECTORY_ENV, directory)
        .env(LAUNCHER_ENV, &launcher_path);
    finish(command.status());
}
