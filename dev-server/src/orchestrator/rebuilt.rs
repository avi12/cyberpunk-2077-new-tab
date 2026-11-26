//! The loop for a browser that cannot be served: every save is built, then answered with the
//! smallest update - a component swap, a page reload, or an add-on reload. Strictly one build at a
//! time: saves landing during a build are merged into a follow-up run.

use std::future::Future;
use std::path::{Path, PathBuf};

use tokio::sync::mpsc;

use crate::changes::inputs::is_hot_module;
use crate::changes::watcher::ChangeBatch;
use crate::error::Result;
use crate::orchestrator::{announce_reload, ExtensionHost};
use crate::reload_channel::{PageEvent, ReloadChannel};
use crate::types::RelPath;

/// Only an add-on reload picks these up; everything else a page reload refetches.
const EXTENSION_OWNED_FILES: [&str; 2] = ["background.js", "manifest.json"];

/// Builds the extension into the directory the browser loaded it from.
pub trait Builder: Send {
    /// Runs one full build; `is_project_change` when a build input outside the source changed.
    fn build(&mut self, is_project_change: bool) -> impl Future<Output = Result<()>> + Send;
    /// Writes the reload client and the hot module graph into a fresh build; whether its pages can
    /// take a swap.
    fn prepare_output(
        &mut self,
        output_directory: &Path,
    ) -> impl Future<Output = Result<bool>> + Send;
    /// Rebuilds only the hot module graph.
    fn refresh_hot_graph(
        &mut self,
        output_directory: &Path,
    ) -> impl Future<Output = Result<()>> + Send;
}

/// The extension's open tabs.
pub trait Pages: Send + Sync {
    /// Moves them to a blank page; returns where they were.
    fn park(&self) -> impl Future<Output = Result<Vec<String>>> + Send;
    /// Points tabs back at these addresses; returns how many were navigated.
    fn restore(&self, urls: &[String]) -> impl Future<Output = Result<usize>> + Send;
}

/// The built files whose change calls for an add-on reload, read off the output, since only the
/// bundler knows which sources reach the background.
#[derive(Debug, Default, PartialEq, Eq)]
struct ExtensionStamp(Vec<Vec<u8>>);

impl ExtensionStamp {
    fn read(output_directory: &Path) -> Result<Self> {
        let contents = EXTENSION_OWNED_FILES
            .iter()
            .map(|name| std::fs::read(output_directory.join(name)))
            .collect::<std::io::Result<_>>()?;
        Ok(Self(contents))
    }
}

/// Merges the paths of `batch` into `changed`.
fn collect(changed: &mut Vec<RelPath>, batch: ChangeBatch) {
    for event in batch.events {
        if !changed.contains(&event.path) {
            changed.push(event.path);
        }
    }
}

/// The state carried from one save to the next.
#[derive(Debug)]
pub struct Rebuilder<B, P> {
    builder: B,
    pages: P,
    channel: ReloadChannel,
    output_directory: PathBuf,
    is_hot_planted: bool,
    stamp: ExtensionStamp,
    parked: Vec<String>,
}

impl<B: Builder, P: Pages> Rebuilder<B, P> {
    /// Builds once and prepares the output, ready for the browser to install it. A failed build is
    /// logged, and the last one still on disk is used.
    pub async fn start(
        mut builder: B,
        pages: P,
        channel: ReloadChannel,
        output_directory: impl Future<Output = Result<PathBuf>> + Send,
    ) -> Result<Self> {
        if let Err(error) = builder.build(false).await {
            tracing::error!("{error}");
        }
        let output_directory = output_directory.await?;
        let is_hot_planted = builder.prepare_output(&output_directory).await?;
        let stamp = ExtensionStamp::read(&output_directory)?;
        Ok(Self {
            builder,
            pages,
            channel,
            output_directory,
            is_hot_planted,
            stamp,
            parked: Vec::new(),
        })
    }

    /// The directory the browser installs the add-on from.
    pub fn output_directory(&self) -> &Path {
        &self.output_directory
    }

    /// Answers every batch of changes until the watcher stops. A failed build or reload is logged
    /// and the next save tries again.
    pub async fn run(
        mut self,
        mut batches: mpsc::Receiver<ChangeBatch>,
        host: &mut impl ExtensionHost,
    ) {
        while let Some(batch) = batches.recv().await {
            let mut changed = Vec::new();
            collect(&mut changed, batch);
            if let Err(error) = self.answer(changed, &mut batches, host).await {
                tracing::error!("{error} - the window is still running the last build that worked");
            }
        }
    }

    fn is_swappable(&self, changed: &[RelPath]) -> bool {
        self.is_hot_planted && changed.iter().all(is_hot_module)
    }

    /// Builds until no further save arrived during the build; returns everything that was built.
    async fn build_until_settled(
        &mut self,
        mut changed: Vec<RelPath>,
        batches: &mut mpsc::Receiver<ChangeBatch>,
    ) -> Result<Vec<RelPath>> {
        loop {
            let is_swappable = self.is_swappable(&changed);
            let names = changed
                .iter()
                .map(RelPath::as_str)
                .collect::<Vec<_>>()
                .join(", ");
            let action = if is_swappable {
                "swapping"
            } else {
                "rebuilding"
            };
            tracing::info!("{names} changed - {action}");
            let outcome = if is_swappable {
                self.builder.refresh_hot_graph(&self.output_directory).await
            } else {
                self.park().await;
                let is_project_change = changed.iter().any(|path| !path.is_source());
                self.builder.build(is_project_change).await
            };
            let mut has_queued = false;
            while let Ok(queued) = batches.try_recv() {
                has_queued = true;
                collect(&mut changed, queued);
            }
            if !has_queued {
                return outcome.map(|()| changed);
            }
        }
    }

    /// Before the build, because a build closes the extension's tabs, which can close the window.
    async fn park(&mut self) {
        match self.pages.park().await {
            Ok(urls) => self.parked.extend(urls),
            Err(error) => tracing::warn!("the pages were not parked: {error}"),
        }
    }

    async fn put_pages_back(&mut self) {
        if self.parked.is_empty() {
            return;
        }
        match self.pages.restore(&self.parked).await {
            Ok(restored) => {
                self.parked.clear();
                tracing::info!("{restored} page(s) put back where they were");
            }
            Err(error) => tracing::warn!("the pages were not put back: {error}"),
        }
    }

    async fn answer(
        &mut self,
        changed: Vec<RelPath>,
        batches: &mut mpsc::Receiver<ChangeBatch>,
        host: &mut impl ExtensionHost,
    ) -> Result<()> {
        let changed = self.build_until_settled(changed, batches).await?;
        if self.is_swappable(&changed) {
            self.swap(changed);
            return Ok(());
        }
        // The build emptied the output directory, reload client included
        self.is_hot_planted = self.builder.prepare_output(&self.output_directory).await?;
        let stamp = ExtensionStamp::read(&self.output_directory)?;
        let is_extension_changed = stamp != self.stamp;
        self.stamp = stamp;
        if is_extension_changed {
            announce_reload(host).await?;
        } else {
            // A temporary add-on reads its files off disk on demand, so a page reload is enough
            self.channel.notify(&PageEvent::Reload);
            tracing::info!("the extension was left alone - only its pages came back");
        }
        self.put_pages_back().await;
        Ok(())
    }

    fn swap(&self, changed: Vec<RelPath>) {
        for module in changed {
            let listeners = self.channel.notify(&PageEvent::Swap(module));
            let is_unheard = listeners == 0;
            if is_unheard {
                tracing::info!("no open page heard the swap");
                continue;
            }
            tracing::info!("swapped into the open page - nothing reloaded");
        }
    }
}
