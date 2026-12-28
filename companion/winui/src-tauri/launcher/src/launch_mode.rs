//! The arguments the app is started with

const TRAY_ARGUMENT: &str = "tray";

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
