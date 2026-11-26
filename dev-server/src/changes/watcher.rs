//! File watching with debounce.
//!
//! - [`notify::PollWatcher`] is used, never the native backend: `fs.watch` on Windows silently stops
//!   delivering, and reads by the build or an editor must not register as edits.
//! - The project root is watched one level deep for the files `is_root_file` keeps, so
//!   `node_modules` and the companion's locked build artifacts are never walked.
//! - notify compares modified times in whole seconds, so content hashing is switched on to catch an
//!   edit within a second of the previous scan.
//! - No initial scan events; directory events are dropped, only files count.
//! - Paths are emitted relative to the project root as [`RelPath`], deduplicated per batch.

use std::path::{Path, PathBuf};
use std::time::Duration;

use notify::event::EventKind;
use notify::{Config, PollWatcher, RecursiveMode, Watcher};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::error::Result;
use crate::types::RelPath;

mod debounce;
mod paths;

use debounce::run_loop;
pub use debounce::Debouncer;
pub use paths::relativize;

/// Capacity of the batch channel.
pub const BATCH_CHANNEL_CAPACITY: usize = 16;
/// Capacity of the channel from notify's thread to the debounce loop.
pub const RAW_EVENT_CHANNEL_CAPACITY: usize = 1024;

/// What happened to a path.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ChangeKind {
    /// Created or written.
    Modified,
    /// Deleted.
    Removed,
}

/// One changed path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangeEvent {
    /// Project-relative path.
    pub path: RelPath,
    /// What happened.
    pub kind: ChangeKind,
}

/// The paths that changed during one quiet-period window, in first-seen order, one event per path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangeBatch {
    /// The events.
    pub events: Vec<ChangeEvent>,
}

/// What to watch and how.
#[derive(Debug, Clone)]
pub struct WatchConfig {
    /// The project root events are made relative to.
    pub root: PathBuf,
    /// Project-relative directories watched with everything below them.
    pub trees: Vec<RelPath>,
    /// Which files directly in the root count, by name.
    pub is_root_file: fn(&str) -> bool,
    /// The polling interval.
    pub poll_interval: Duration,
    /// Quiet time before a batch is emitted.
    pub debounce: Duration,
}

fn change_kind(kind: EventKind) -> Option<ChangeKind> {
    match kind {
        EventKind::Create(_) | EventKind::Modify(_) => Some(ChangeKind::Modified),
        EventKind::Remove(_) => Some(ChangeKind::Removed),
        _ => None,
    }
}

fn root_file(config: &WatchConfig, path: &Path) -> Option<RelPath> {
    let is_in_root = path.parent() == Some(config.root.as_path());
    let name = path.file_name()?.to_str()?;
    (is_in_root && (config.is_root_file)(name)).then(|| RelPath::new(name))
}

/// notify's callback: keeps the watched file events and hands them to the async side.
fn event_handler(
    config: WatchConfig,
    sender: mpsc::Sender<ChangeEvent>,
) -> impl Fn(notify::Result<notify::Event>) + Send + 'static {
    move |result| {
        let event = match result {
            Ok(event) => event,
            Err(error) => {
                tracing::warn!("the watcher complained: {error}");
                return;
            }
        };
        let Some(kind) = change_kind(event.kind) else {
            return;
        };
        let changes = event
            .paths
            .iter()
            .filter(|path| !path.is_dir())
            .filter_map(|path| {
                relativize(&config.root, &config.trees, path).or_else(|| root_file(&config, path))
            });
        for path in changes {
            if sender.blocking_send(ChangeEvent { path, kind }).is_err() {
                return;
            }
        }
    }
}

/// Starts watching; batches arrive on the returned receiver until `shutdown` is cancelled, which
/// also stops the watcher and closes the channel.
pub fn spawn(
    config: WatchConfig,
    shutdown: CancellationToken,
) -> Result<mpsc::Receiver<ChangeBatch>> {
    let (raw_sender, raw_receiver) = mpsc::channel(RAW_EVENT_CHANNEL_CAPACITY);
    let (batch_sender, batch_receiver) = mpsc::channel(BATCH_CHANNEL_CAPACITY);

    let poll_config = Config::default()
        .with_poll_interval(config.poll_interval)
        .with_compare_contents(true);
    let debounce = config.debounce;
    let root = config.root.clone();
    let trees = config.trees.clone();
    let mut watcher = PollWatcher::new(event_handler(config, raw_sender), poll_config)?;
    watcher.watch(&root, RecursiveMode::NonRecursive)?;
    for tree in &trees {
        watcher.watch(&root.join(tree.as_str()), RecursiveMode::Recursive)?;
    }

    tokio::spawn(async move {
        run_loop(raw_receiver, batch_sender, debounce, shutdown).await;
        drop(watcher);
    });
    Ok(batch_receiver)
}
