//! The watcher against a real directory: a change under a watched tree and a new root file each
//! arrive as one batch, and everything else in the root stays quiet.

use std::path::{Path, PathBuf};
use std::time::Duration;

use dev_hot::changes::inputs::is_root_input;
use dev_hot::changes::watcher::{spawn, ChangeBatch, WatchConfig};
use dev_hot::types::RelPath;
use dev_hot::Result;
use tokio::time::timeout;
use tokio_util::sync::CancellationToken;

const WAIT: Duration = Duration::from_secs(20);
const POLL_INTERVAL: Duration = Duration::from_millis(50);
const DEBOUNCE: Duration = Duration::from_millis(100);
const BASELINE_AGE: Duration = Duration::from_millis(250);

fn scratch_directory(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("dev-watcher-{name}-{}", std::process::id()))
}

fn config(root: &Path) -> WatchConfig {
    WatchConfig {
        root: root.to_path_buf(),
        trees: vec![RelPath::new("src")],
        is_root_file: is_root_input,
        poll_interval: POLL_INTERVAL,
        debounce: DEBOUNCE,
    }
}

async fn next_paths(batches: &mut tokio::sync::mpsc::Receiver<ChangeBatch>) -> Vec<String> {
    let batch = timeout(WAIT, batches.recv()).await.ok().flatten();
    batch.map_or_else(Vec::new, |found| {
        found
            .events
            .iter()
            .map(|event| event.path.as_str().to_owned())
            .collect()
    })
}

#[tokio::test]
async fn reports_source_edits_and_root_inputs_relative_to_the_root() -> Result<()> {
    let root = scratch_directory("fs");
    std::fs::create_dir_all(root.join("src"))?;
    std::fs::write(root.join("src").join("a.ts"), b"1")?;
    let shutdown = CancellationToken::new();
    let mut batches = spawn(config(&root), shutdown.clone())?;
    // Polling compares modified times: let the baseline age past the filesystem clock tick
    tokio::time::sleep(BASELINE_AGE).await;

    std::fs::write(root.join("src").join("a.ts"), b"2 and longer")?;
    assert_eq!(next_paths(&mut batches).await, ["src/a.ts"]);

    std::fs::write(root.join("README.md"), b"ignored")?;
    std::fs::write(root.join(".env.local"), b"KEY=1")?;
    assert_eq!(next_paths(&mut batches).await, [".env.local"]);

    shutdown.cancel();
    assert!(timeout(WAIT, batches.recv())
        .await
        .is_ok_and(|batch| batch.is_none()));
    std::fs::remove_dir_all(&root)?;
    Ok(())
}
