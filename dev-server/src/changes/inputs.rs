//! Which saved files a build reads, and which of them can be swapped into a running page.

use crate::types::RelPath;

/// The directory holding the extension's own source.
pub const SOURCE_DIRECTORY: &str = "src";

const CONFIG_FILE: &str = "wxt.config.ts";
const ENV_FILE: &str = ".env";
const ENV_FILE_PREFIX: &str = ".env.";
const IGNORED_ENV_FILE: &str = ".env.example";
/// Components only, because Svelte's `hmr` option wraps nothing else.
const HOT_MODULE_SUFFIX: &str = ".svelte";

/// Whether a file at the project root is baked into a build.
pub fn is_root_input(name: &str) -> bool {
    let is_env_file = name == ENV_FILE || name.starts_with(ENV_FILE_PREFIX);
    let is_read_env_file = is_env_file && name != IGNORED_ENV_FILE;
    is_read_env_file || name == CONFIG_FILE
}

/// Whether a saved file can be re-imported by the open page without reloading it.
pub fn is_hot_module(path: &RelPath) -> bool {
    path.is_source() && path.as_str().ends_with(HOT_MODULE_SUFFIX)
}

#[cfg(test)]
mod tests {
    use crate::changes::inputs::*;

    #[test]
    fn only_env_and_config_files_at_the_root_are_build_inputs() {
        for name in [".env", ".env.local", ".env.development", "wxt.config.ts"] {
            assert!(is_root_input(name), "{name}");
        }
        for name in [".env.example", "README.md", "package.json", ".envrc"] {
            assert!(!is_root_input(name), "{name}");
        }
    }

    #[test]
    fn only_components_under_the_source_are_hot() {
        assert!(is_hot_module(&RelPath::new("src/ui/Modal.svelte")));
        assert!(!is_hot_module(&RelPath::new("src/lib/glitch.svelte.ts")));
        assert!(!is_hot_module(&RelPath::new("src/app.css")));
        assert!(!is_hot_module(&RelPath::new("reference/A.svelte")));
    }
}
