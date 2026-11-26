//! The Node process that owns the browser window through web-ext, for as long as the session lives.

use std::path::{Path, PathBuf};

use dev_hot::orchestrator::ExtensionHost;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::launcher::node::NodeWorker;
use crate::options::Options;

const SCRIPT: &str = "browser-host.mjs";
const MANIFEST_FILE: &str = "manifest.json";

#[derive(Serialize)]
#[serde(tag = "command", rename_all = "camelCase")]
enum Request {
    Describe,
    Launch,
    Reload,
}

/// What `scripts/browser.mjs` knows about this browser.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Description {
    pub(super) debug_port: u16,
    pub(super) dev_server_port: u16,
    /// Absent until a build has written one.
    output_directory: Option<PathBuf>,
}

pub(super) struct BrowserHost(NodeWorker);

impl BrowserHost {
    pub(super) fn spawn(root: &Path, options: &Options) -> Result<Self> {
        let arguments = std::iter::once(options.browser.name().to_owned())
            .chain(options.profile_directory.clone());
        Ok(Self(NodeWorker::spawn(root, SCRIPT, arguments)?))
    }

    pub(super) async fn describe(&mut self) -> Result<Description> {
        self.0.request(&Request::Describe).await
    }

    pub(super) async fn output_directory(&mut self) -> Result<PathBuf> {
        self.describe()
            .await?
            .output_directory
            .ok_or_else(|| Error::Node("there is no build to open".to_owned()))
    }

    pub(super) async fn launch(&mut self) -> Result<()> {
        self.0.request(&Request::Launch).await
    }

    /// Closes the browser it opened.
    pub(super) async fn close(self) {
        self.0.close().await;
    }
}

impl ExtensionHost for BrowserHost {
    async fn is_build_written(&mut self) -> dev_hot::Result<bool> {
        let output_directory = self.describe().await?.output_directory;
        Ok(output_directory.is_some_and(|directory| directory.join(MANIFEST_FILE).is_file()))
    }

    async fn reload(&mut self) -> dev_hot::Result<bool> {
        Ok(self.0.request(&Request::Reload).await?)
    }
}
