//! The two loops. [`served`] keeps WXT's dev server alive for Chromium, which applies edits itself.
//! [`rebuilt`] builds, then swaps or reloads, for Firefox. Both reload the extension through the
//! same host.

use std::future::Future;
use std::time::Duration;

use tokio::time::{sleep, Instant};

use crate::error::Result;

pub mod rebuilt;
pub mod served;

const BUILD_WAIT: Duration = Duration::from_secs(90);
const BUILD_POLL_INTERVAL: Duration = Duration::from_millis(200);

/// The extension in the running browser.
pub trait ExtensionHost: Send {
    /// Whether the output directory holds a manifest.
    fn is_build_written(&mut self) -> impl Future<Output = Result<bool>> + Send;
    /// Reloads the extension, leaving the browser open; `false` when it could not be reached.
    fn reload(&mut self) -> impl Future<Output = Result<bool>> + Send;
}

async fn wait_for_build(host: &mut impl ExtensionHost) -> Result<bool> {
    let deadline = Instant::now() + BUILD_WAIT;
    let has_time_left = || Instant::now() < deadline;
    while has_time_left() {
        if host.is_build_written().await? {
            return Ok(true);
        }
        sleep(BUILD_POLL_INTERVAL).await;
    }
    Ok(false)
}

/// Reloads the extension once there is a build to reload, logging the outcome.
async fn announce_reload(host: &mut impl ExtensionHost) -> Result<()> {
    if !wait_for_build(host).await? {
        tracing::info!("no build was written - leaving the extension as it is");
        return Ok(());
    }
    if host.reload().await? {
        tracing::info!("extension reloaded - the browser stayed open");
        return Ok(());
    }
    tracing::info!(
        "could not reach the extension to reload it; open a tab, or reload it from the extensions page"
    );
    Ok(())
}

#[cfg(test)]
mod tests;
