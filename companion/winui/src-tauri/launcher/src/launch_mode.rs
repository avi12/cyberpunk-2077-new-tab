//! What a launch is, decided from the arguments alone: the alias a person or
//! Edge used to start it decides nothing

pub(crate) const TRAY_ARGUMENT: &str = "tray";
const HOST_ARGUMENT: &str = "host";
const EXTENSION_ORIGIN_PREFIX: &str = "chrome-extension://";

/// Edge spawns a native messaging host with the calling extension's origin as
/// its first argument; `host` is the same job typed by hand
pub(crate) fn is_host_launch(arguments: &[String]) -> bool {
    match arguments.first() {
        Some(first) => first == HOST_ARGUMENT || first.starts_with(EXTENSION_ORIGIN_PREFIX),
        None => false,
    }
}

/// The arguments Node gets after the script: the same ones, or `tray` for a
/// launch with none
pub(crate) fn app_arguments(arguments: &[String]) -> Vec<String> {
    if arguments.is_empty() {
        return vec![TRAY_ARGUMENT.to_string()];
    }
    arguments.to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(values: &[&str]) -> Vec<String> {
        values.iter().map(ToString::to_string).collect()
    }

    #[test]
    fn an_extension_origin_is_a_host_launch() {
        assert!(is_host_launch(&strings(&[
            "chrome-extension://abc/",
            "--parent-window=0"
        ])));
    }

    #[test]
    fn the_word_host_is_a_host_launch() {
        assert!(is_host_launch(&strings(&["host"])));
    }

    #[test]
    fn other_commands_and_no_arguments_are_not() {
        assert!(!is_host_launch(&strings(&[])));
        assert!(!is_host_launch(&strings(&["tray"])));
        assert!(!is_host_launch(&strings(&["profiles"])));
        assert!(!is_host_launch(&strings(&["hosted"])));
        assert!(!is_host_launch(&strings(&["x", "host"])));
    }

    #[test]
    fn no_arguments_mean_the_tray() {
        assert_eq!(app_arguments(&strings(&[])), strings(&["tray"]));
    }

    #[test]
    fn arguments_pass_through_unchanged() {
        let given = strings(&["chrome-extension://abc/", "--parent-window=0"]);
        assert_eq!(app_arguments(&given), given);
        assert_eq!(app_arguments(&strings(&["status"])), strings(&["status"]));
    }
}
