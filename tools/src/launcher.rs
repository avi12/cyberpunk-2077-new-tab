//! One session: claim the browser's lock, bring up its build, open it and keep it current until the
//! dev server ends for good or Ctrl+C.

mod browser_host;
mod builder;
mod lock;
mod log;
mod node;
mod wxt_server;

use std::path::{Path, PathBuf};
use std::time::Duration;

use dev_hot::changes::inputs::{is_root_input, SOURCE_DIRECTORY};
use dev_hot::changes::watcher::{self, ChangeBatch, WatchConfig};
use dev_hot::driver::bidi::BidiPages;
use dev_hot::orchestrator::rebuilt::Rebuilder;
use dev_hot::orchestrator::served::{self, CrashBudget};
use dev_hot::reload_channel::ReloadChannel;
use dev_hot::types::{Port, RelPath};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use self::browser_host::BrowserHost;
use self::builder::WxtBuilder;
use self::lock::SessionLock;
use self::log::{install_log_layer, log_event};
use self::wxt_server::WxtServer;
use crate::error::Result;
use crate::options::Options;

/// The Firefox pages listen here; the number reaches them through the planted reload client.
const RELOAD_PORT: u16 = 9225;
const WATCH_POLL_INTERVAL: Duration = Duration::from_millis(500);
const SETTLE_DELAY: Duration = Duration::from_millis(500);

/// A served browser reads the source through Vite, so only the root's build inputs are watched.
fn watch(
    root: &Path,
    options: &Options,
    shutdown: CancellationToken,
) -> Result<mpsc::Receiver<ChangeBatch>> {
    let trees = if options.browser.is_served() {
        Vec::new()
    } else {
        vec![RelPath::new(SOURCE_DIRECTORY)]
    };
    let config = WatchConfig {
        root: root.to_path_buf(),
        trees,
        is_root_file: is_root_input,
        poll_interval: WATCH_POLL_INTERVAL,
        debounce: SETTLE_DELAY,
    };
    Ok(watcher::spawn(config, shutdown)?)
}

fn announce_open(options: &Options, debug_port: u16) {
    let address = if options.browser.is_served() {
        format!("the devtools protocol at http://127.0.0.1:{debug_port}")
    } else {
        format!("WebDriver BiDi at ws://127.0.0.1:{debug_port}/session")
    };
    log_event(&format!("{} is open on {address}", options.browser.name()));
    log_event("it stays open across restarts; the extension is reloaded instead");
}

async fn serve_chromium(root: PathBuf, options: Options, host: &mut BrowserHost) -> Result<()> {
    let session = host.describe().await?;
    let port = Port::new(options.port.unwrap_or(session.dev_server_port))?;
    let mut server = WxtServer::start(root.clone(), &options, port)?;
    let mut budget = CrashBudget::default();
    served::await_first_build(&mut server, host, &mut budget).await?;
    host.launch().await?;
    announce_open(&options, session.debug_port);
    let batches = watch(&root, &options, CancellationToken::new())?;
    served::run(batches, server, host, budget).await?;
    Ok(())
}

async fn rebuild_firefox(root: PathBuf, options: Options, host: &mut BrowserHost) -> Result<()> {
    log_event(&format!(
        "{} cannot be served, so every save is a build",
        options.browser.name()
    ));
    let session = host.describe().await?;
    // Watching starts before the build, so a save made while the browser starts is not lost
    let batches = watch(&root, &options, CancellationToken::new())?;
    let channel = ReloadChannel::start(Port::new(RELOAD_PORT)?).await;
    let pages = BidiPages::new(Port::new(session.debug_port)?);
    let builder = WxtBuilder::new(root, &options, RELOAD_PORT);
    let output_directory = async { Ok(host.output_directory().await?) };
    let rebuilder = Rebuilder::start(builder, pages, channel, output_directory).await?;
    host.launch().await?;
    announce_open(&options, session.debug_port);
    rebuilder.run(batches, host).await;
    Ok(())
}

/// Ctrl+C, or the termination signal where there is one.
async fn stop_requested() -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut terminated = signal(SignalKind::terminate())?;
        tokio::select! {
            outcome = tokio::signal::ctrl_c() => outcome,
            _ = terminated.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}

pub(crate) async fn run(options: Options) -> Result<()> {
    install_log_layer()?;
    let root = std::env::current_dir()?;
    let _lock = SessionLock::claim(&root, options.browser)?;
    let mut host = BrowserHost::spawn(&root, &options)?;
    let session = async {
        if options.browser.is_served() {
            Box::pin(serve_chromium(root, options, &mut host)).await
        } else {
            Box::pin(rebuild_firefox(root, options, &mut host)).await
        }
    };
    let outcome = tokio::select! {
        biased;
        stopped = stop_requested() => stopped.map_err(Into::into),
        outcome = session => outcome,
    };
    host.close().await;
    outcome
}
