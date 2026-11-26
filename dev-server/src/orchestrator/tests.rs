#![expect(
    clippy::unused_async_trait_impl,
    reason = "the fakes answer at once, in the shape the traits ask for"
)]

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tokio::sync::mpsc;

use crate::changes::watcher::{ChangeBatch, ChangeEvent, ChangeKind};
use crate::error::{Error, Result};
use crate::orchestrator::rebuilt::{Builder, Pages, Rebuilder};
use crate::orchestrator::served::{self, CrashBudget, DevServer};
use crate::orchestrator::ExtensionHost;
use crate::reload_channel::ReloadChannel;
use crate::types::{Port, RelPath};

const CHANNEL_CAPACITY: usize = 8;
const ANY_FREE_PORT: u16 = 9;
const CRASH_CODE: i32 = 1;
const RESTARTS_BEFORE_GIVING_UP: usize = 5;

#[derive(Debug, Clone, Default)]
struct Journal(Arc<Mutex<Vec<&'static str>>>);

impl Journal {
    fn note(&self, step: &'static str) {
        if let Ok(mut steps) = self.0.lock() {
            steps.push(step);
        }
    }

    fn steps(&self) -> Vec<&'static str> {
        self.0
            .lock()
            .map_or_else(|_poisoned| Vec::new(), |steps| steps.clone())
    }
}

struct FakeBuilder {
    journal: Journal,
    output_directory: PathBuf,
    background: &'static str,
}

impl Builder for FakeBuilder {
    async fn build(&mut self, _: bool) -> Result<()> {
        self.journal.note("build");
        std::fs::write(self.output_directory.join("manifest.json"), "{}")?;
        std::fs::write(self.output_directory.join("background.js"), self.background)?;
        Ok(())
    }

    async fn prepare_output(&mut self, _output_directory: &Path) -> Result<bool> {
        self.journal.note("prepare");
        Ok(true)
    }

    async fn refresh_hot_graph(&mut self, _output_directory: &Path) -> Result<()> {
        self.journal.note("hot graph");
        Ok(())
    }
}

struct FakePages(Journal);

impl Pages for FakePages {
    async fn park(&self) -> Result<Vec<String>> {
        self.0.note("park");
        Ok(vec!["moz-extension://id/newtab.html".to_owned()])
    }

    async fn restore(&self, urls: &[String]) -> Result<usize> {
        self.0.note("restore");
        Ok(urls.len())
    }
}

struct FakeHost(Journal);

impl ExtensionHost for FakeHost {
    async fn is_build_written(&mut self) -> Result<bool> {
        Ok(true)
    }

    async fn reload(&mut self) -> Result<bool> {
        self.0.note("reload extension");
        Ok(true)
    }
}

struct CrashingServer(Journal);

impl DevServer for CrashingServer {
    async fn exited(&mut self) -> Result<Option<i32>> {
        Ok(Some(CRASH_CODE))
    }

    async fn restart(&mut self) -> Result<()> {
        self.0.note("restart");
        Ok(())
    }

    async fn is_answering(&mut self) -> bool {
        true
    }
}

fn batch(path: &str) -> ChangeBatch {
    ChangeBatch {
        events: vec![ChangeEvent {
            path: RelPath::new(path),
            kind: ChangeKind::Modified,
        }],
    }
}

/// Starts a Firefox loop, answers one saved file and returns the steps taken after the first build.
async fn steps_after_saving(path: &str, name: &str) -> Result<Vec<&'static str>> {
    let output_directory =
        std::env::temp_dir().join(format!("dev-rebuilt-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&output_directory)?;
    let journal = Journal::default();
    let builder = FakeBuilder {
        journal: journal.clone(),
        output_directory: output_directory.clone(),
        background: "same",
    };
    let channel = ReloadChannel::start(Port::new(ANY_FREE_PORT)?).await;
    let directory = output_directory.clone();
    let rebuilder = Rebuilder::start(builder, FakePages(journal.clone()), channel, async move {
        Ok(directory)
    })
    .await?;
    let first_steps = journal.steps().len();
    let (sender, receiver) = mpsc::channel(CHANNEL_CAPACITY);
    sender.send(batch(path)).await.ok();
    drop(sender);
    rebuilder
        .run(receiver, &mut FakeHost(journal.clone()))
        .await;
    std::fs::remove_dir_all(&output_directory)?;
    Ok(journal.steps().into_iter().skip(first_steps).collect())
}

#[tokio::test]
async fn a_component_is_swapped_without_parking_or_building() -> Result<()> {
    let steps = steps_after_saving("src/ui/Modal.svelte", "swap").await?;
    assert_eq!(steps, ["hot graph"]);
    Ok(())
}

#[tokio::test]
async fn other_source_parks_builds_and_restores_without_reloading_the_extension() -> Result<()> {
    let steps = steps_after_saving("src/app.css", "page").await?;
    assert_eq!(steps, ["park", "build", "prepare", "restore"]);
    Ok(())
}

#[tokio::test(start_paused = true)]
async fn a_server_that_keeps_crashing_ends_the_session() {
    let journal = Journal::default();
    let (_sender, receiver) = mpsc::channel(CHANNEL_CAPACITY);
    let outcome = served::run(
        receiver,
        CrashingServer(journal.clone()),
        &mut FakeHost(journal.clone()),
        CrashBudget::default(),
    )
    .await;
    assert!(matches!(outcome, Err(Error::DevServerGone(_))));
    let restarts = journal
        .steps()
        .into_iter()
        .filter(|step| *step == "restart")
        .count();
    assert_eq!(restarts, RESTARTS_BEFORE_GIVING_UP);
}
