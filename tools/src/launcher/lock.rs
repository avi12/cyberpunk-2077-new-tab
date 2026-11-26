//! One session per browser: two for one browser overwrite each other's `.output` build, while
//! different browsers have their own output directory and port and run side by side. The file lock
//! is the system's, so a crashed session never leaves it held.

use std::fs::{File, TryLockError};
use std::path::Path;

use crate::error::{Error, Result};
use crate::options::Browser;

const LOCK_DIRECTORY: &str = "node_modules/.cache";

/// Held until dropped.
#[derive(Debug)]
pub(super) struct SessionLock {
    _file: File,
}

impl SessionLock {
    pub(super) fn claim(root: &Path, browser: Browser) -> Result<Self> {
        let directory = root.join(LOCK_DIRECTORY);
        std::fs::create_dir_all(&directory)?;
        let name = format!("wxt-dev-{}", browser.name());
        let file = File::create(directory.join(format!("{name}.lock")))?;
        // Beside the lock, because Windows refuses to read a file another process has locked
        let owner_file = directory.join(format!("{name}.pid"));
        match file.try_lock() {
            Ok(()) => {
                std::fs::write(owner_file, std::process::id().to_string())?;
                Ok(Self { _file: file })
            }
            Err(TryLockError::WouldBlock) => Err(Error::AlreadyRunning {
                browser: browser.name(),
                owner: std::fs::read_to_string(owner_file).unwrap_or_default(),
            }),
            Err(TryLockError::Error(error)) => Err(error.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::launcher::lock::*;

    #[test]
    fn a_second_session_for_one_browser_is_refused_and_another_browser_is_not() -> Result<()> {
        let root = std::env::temp_dir().join(format!("dev-lock-{}", std::process::id()));
        let first = SessionLock::claim(&root, Browser::Edge)?;
        let second = SessionLock::claim(&root, Browser::Edge);
        assert!(matches!(second, Err(Error::AlreadyRunning { .. })));
        SessionLock::claim(&root, Browser::Firefox)?;
        drop(first);
        SessionLock::claim(&root, Browser::Edge)?;
        std::fs::remove_dir_all(&root)?;
        Ok(())
    }
}
