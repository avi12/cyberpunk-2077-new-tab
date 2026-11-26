//! The Firefox build: a warm worker, replaced when the project around the source changes. Flags
//! meant for `wxt` need its command line, so with any of them each build runs the CLI instead.

use std::path::{Path, PathBuf};
use std::time::Duration;

use dev_hot::orchestrator::rebuilt::Builder;
use serde::Serialize;
use tokio::time::sleep;

use crate::error::{Error, Result};
use crate::launcher::node::NodeWorker;
use crate::launcher::wxt_server::wxt_command;
use crate::options::{Browser, Options};

const SCRIPT: &str = "build-worker.mjs";
const BUILD_COMMAND: &str = "build";
/// Windows briefly locks files another process (a scanner, the browser) has just touched.
const TRANSIENT_LOCK_MARKERS: [&str; 2] = ["EPERM", "EBUSY"];
const MAX_BUILD_ATTEMPTS: u32 = 3;
const BUILD_RETRY_DELAY: Duration = Duration::from_millis(300);

#[derive(Serialize)]
#[serde(
    tag = "command",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum Request<'request> {
    Build,
    PrepareOutput {
        output_directory: &'request Path,
        reload_port: u16,
    },
    RefreshHotGraph {
        output_directory: &'request Path,
    },
}

pub(super) struct WxtBuilder {
    root: PathBuf,
    browser: Browser,
    wxt_arguments: Vec<String>,
    reload_port: u16,
    worker: Option<NodeWorker>,
}

fn is_retryable(error: &Error, attempt: u32) -> bool {
    let text = error.to_string();
    attempt < MAX_BUILD_ATTEMPTS
        && TRANSIENT_LOCK_MARKERS
            .iter()
            .any(|marker| text.contains(marker))
}

impl WxtBuilder {
    pub(super) fn new(root: PathBuf, options: &Options, reload_port: u16) -> Self {
        Self {
            root,
            browser: options.browser,
            wxt_arguments: options.wxt_arguments.clone(),
            reload_port,
            worker: None,
        }
    }

    /// The warm worker, spawned anew when there is none or the last one died.
    fn worker(&mut self) -> Result<&mut NodeWorker> {
        let warm = self
            .worker
            .take()
            .and_then(|mut worker| worker.is_alive().then_some(worker));
        let worker = match warm {
            Some(worker) => worker,
            None => NodeWorker::spawn(&self.root, SCRIPT, [self.browser.name()])?,
        };
        Ok(self.worker.insert(worker))
    }

    async fn build_cold(&self) -> Result<()> {
        let status = wxt_command(&self.root)
            .arg(BUILD_COMMAND)
            .args(["-b", self.browser.name()])
            .args(&self.wxt_arguments)
            .status()
            .await?;
        if status.success() {
            return Ok(());
        }
        Err(Error::Node(format!("the build failed ({status})")))
    }

    async fn build_once(&mut self) -> Result<()> {
        if !self.wxt_arguments.is_empty() {
            return self.build_cold().await;
        }
        self.worker()?.request(&Request::Build).await
    }

    async fn build_with_lock_retry(&mut self) -> Result<()> {
        let mut attempt = 1;
        loop {
            match self.build_once().await {
                Err(error) if is_retryable(&error, attempt) => sleep(BUILD_RETRY_DELAY).await,
                outcome => return outcome,
            }
            attempt += 1;
        }
    }
}

impl Builder for WxtBuilder {
    async fn build(&mut self, is_project_change: bool) -> dev_hot::Result<()> {
        if is_project_change {
            self.worker = None;
        }
        Ok(self.build_with_lock_retry().await?)
    }

    async fn prepare_output(&mut self, output_directory: &Path) -> dev_hot::Result<bool> {
        let reload_port = self.reload_port;
        let request = Request::PrepareOutput {
            output_directory,
            reload_port,
        };
        Ok(self.worker()?.request(&request).await?)
    }

    async fn refresh_hot_graph(&mut self, output_directory: &Path) -> dev_hot::Result<()> {
        let request = Request::RefreshHotGraph { output_directory };
        Ok(self.worker()?.request(&request).await?)
    }
}
