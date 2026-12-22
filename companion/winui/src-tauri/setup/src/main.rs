//! The one-click setup of the standalone Cyber Journeys: `winui-svelte-setup`
//! does the install; this names the app, registers it with
//! `cyber-journeys.exe install` and then starts the tray.

#![windows_subsystem = "windows"]

use std::process::ExitCode;
use winui_svelte_setup::{embedded, run, SetupApp};

/// Must equal `appDataFolder` in `winui/src/core/identity.ts`; a test compares them.
const INSTALL_FOLDER: &str = "Cyber Journeys";

const APP: SetupApp = SetupApp {
    product_name: "Cyber Journeys",
    install_folder: INSTALL_FOLDER,
    launcher_name: "cyber-journeys.exe",
    register_arguments: &["install"],
    start_arguments: Some(&["start"]),
};

fn main() -> ExitCode {
    run(&APP, embedded!())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_folder_matches_the_typescript_source() {
        let identity = include_str!("../../../src/core/identity.ts");
        let expected = format!("appDataFolder: \"{INSTALL_FOLDER}\",");
        assert!(identity.contains(&expected));
    }
}
