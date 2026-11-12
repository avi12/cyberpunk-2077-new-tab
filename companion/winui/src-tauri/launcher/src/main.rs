//! The executable a package starts, and what the two app execution aliases run.
//! A package needs an exe and the app is Node: this finds `runtime\node.exe` and
//! `dist-app\main.js` beside itself, runs Node with the same arguments (`tray`
//! when there are none) and ends with its exit code
//!
//! When Edge spawns the native messaging host, Node inherits this process's
//! standard handles unchanged: binary pipes, no console window, no output of
//! its own. Every other launch is hidden too, since a window is the picker's own

#![windows_subsystem = "windows"]

mod launch_mode;

use launch_mode::{app_arguments, is_host_launch};
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{exit, Command, Stdio};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const FAILED: i32 = 1;
const NODE_FLAGS: [&str; 1] = ["--disable-warning=ExperimentalWarning"];
const APP_DIRECTORY_ENV: &str = "CYBER_JOURNEYS_APP_DIR";
const LAUNCHER_ENV: &str = "CYBER_JOURNEYS_LAUNCHER";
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

fn main() {
    let Ok(launcher) = std::env::current_exe() else {
        show_error("Cyber Journeys could not find itself.");
        exit(FAILED);
    };
    let Some(directory) = launcher.parent().map(PathBuf::from) else {
        show_error("Cyber Journeys could not find its folder.");
        exit(FAILED);
    };
    let node = directory.join("runtime").join("node.exe");
    let script = directory.join("dist-app").join("main.js");
    if !node.exists() || !script.exists() {
        show_error(&format!(
            "Cyber Journeys is incomplete: {} and {} must sit beside it. Reinstall the app.",
            node.display(),
            script.display()
        ));
        exit(FAILED);
    }

    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let mut command = Command::new(&node);
    command
        .args(NODE_FLAGS)
        .arg(&script)
        .args(app_arguments(&arguments))
        .env(APP_DIRECTORY_ENV, &directory)
        .env(LAUNCHER_ENV, &launcher)
        .current_dir(&directory)
        .creation_flags(CREATE_NO_WINDOW);
    if is_host_launch(&arguments) {
        // Edge's pipes reach Node untouched: no redirection, no console.
        command.stdin(Stdio::inherit()).stdout(Stdio::inherit()).stderr(Stdio::inherit());
    }
    let status = command.status();
    match status {
        Ok(status) => exit(status.code().unwrap_or(FAILED)),
        Err(error) => {
            show_error(&format!("Cyber Journeys could not start: {error}"));
            exit(FAILED);
        }
    }
}
