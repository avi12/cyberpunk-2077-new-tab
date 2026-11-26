//! The one error type of the tooling binary.

use thiserror::Error;

/// Everything that can go wrong in the dev command.
#[derive(Debug, Error)]
#[non_exhaustive]
pub(crate) enum Error {
    /// The command line did not make sense.
    #[error("{0}")]
    Usage(String),
    /// The shared watching and protocol library failed.
    #[error(transparent)]
    Library(#[from] dev_hot::Error),
    /// A file, socket or pipe failed.
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    /// JSON did not parse or did not match its type.
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    /// A Node worker refused a request or went away.
    #[error("{0}")]
    Node(String),
    /// Another session holds this browser's lock.
    #[error(
        "a {browser} dev server is already running as process {owner}.\n\
         Two for one browser overwrite each other's build, so this one is stopping.\n\
         Stop that one first, or use its window - it is the same extension.\n\
         Another browser is fine: each has its own lock, output directory and port."
    )]
    AlreadyRunning {
        /// The browser's name.
        browser: &'static str,
        /// The other session's process id, as its lock recorded it.
        owner: String,
    },
    /// The tracing subscriber could not be installed.
    #[error("logging: {0}")]
    Logging(String),
}

pub(crate) type Result<T> = std::result::Result<T, Error>;

/// The library's loops report a failure of the Node side in its own words.
impl From<Error> for dev_hot::Error {
    fn from(error: Error) -> Self {
        Self::Host {
            message: error.to_string(),
        }
    }
}
