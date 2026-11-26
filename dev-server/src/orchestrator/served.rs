//! Keeps WXT's dev server alive: restarted when a build input changes, when it crashes and when it
//! stops answering. The browser is not touched; the extension is reloaded instead.

use std::future::Future;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio::time::{interval, sleep, Instant, MissedTickBehavior};

use crate::changes::watcher::ChangeBatch;
use crate::error::{Error, Result};
use crate::orchestrator::{announce_reload, ExtensionHost, BUILD_POLL_INTERVAL, BUILD_WAIT};

const HEARTBEAT_INTERVAL: Duration = Duration::from_secs(5);
const HEARTBEAT_MISSES_ALLOWED: u32 = 3;
/// Capped, so a config that can never start shows its error instead of looping.
const MAX_CRASH_RESTARTS: u32 = 5;
const CRASH_WINDOW: Duration = Duration::from_secs(60);

/// The dev server process.
pub trait DevServer: Send {
    /// Resolves when the process exits, with its exit code when it has one.
    fn exited(&mut self) -> impl Future<Output = Result<Option<i32>>> + Send;
    /// Stops the process, if it still runs, and starts a new one.
    fn restart(&mut self) -> impl Future<Output = Result<()>> + Send;
    /// Whether the server answers on its port.
    fn is_answering(&mut self) -> impl Future<Output = bool> + Send;
}

/// How many crashes are answered with a restart.
#[derive(Debug, Default)]
pub struct CrashBudget {
    first_crash: Option<Instant>,
    restarts: u32,
}

impl CrashBudget {
    /// Counts one crash; whether it still earns a restart.
    fn spend(&mut self) -> bool {
        let now = Instant::now();
        let is_same_spell = self
            .first_crash
            .is_some_and(|first| now - first < CRASH_WINDOW);
        if !is_same_spell {
            self.first_crash = Some(now);
            self.restarts = 0;
        }
        self.restarts += 1;
        self.restarts <= MAX_CRASH_RESTARTS
    }

    /// Restarts a server that exited, or says why the session is over.
    async fn answer_exit(&mut self, server: &mut impl DevServer, code: Option<i32>) -> Result<()> {
        let is_clean = code == Some(0);
        let exit = code.map_or_else(|| "no code".to_owned(), |code| code.to_string());
        let is_over = is_clean || !self.spend();
        if is_over {
            return Err(Error::DevServerGone(exit));
        }
        tracing::info!(
            "wxt exited with {exit} - restarting ({}/{MAX_CRASH_RESTARTS})",
            self.restarts
        );
        server.restart().await
    }
}

/// Waits for the server's first build, restarting it through any early crash.
pub async fn await_first_build(
    server: &mut impl DevServer,
    host: &mut impl ExtensionHost,
    budget: &mut CrashBudget,
) -> Result<()> {
    let mut deadline = Instant::now() + BUILD_WAIT;
    loop {
        let is_out_of_time = Instant::now() >= deadline;
        if is_out_of_time {
            return Err(Error::Timeout("the first build"));
        }
        let exit = tokio::select! {
            code = server.exited() => Some(code?),
            () = sleep(BUILD_POLL_INTERVAL) => None,
        };
        if let Some(code) = exit {
            budget.answer_exit(server, code).await?;
            deadline = Instant::now() + BUILD_WAIT;
            continue;
        }
        let is_ready = server.is_answering().await && host.is_build_written().await?;
        if is_ready {
            return Ok(());
        }
    }
}

/// The port is polled rather than the process: an `EBUSY` in Vite's watcher can kill the server
/// while the process keeps running, so it never exits.
#[derive(Debug, Default)]
struct Heartbeat {
    has_answered: bool,
    misses: u32,
}

impl Heartbeat {
    /// Records one probe; whether the server should be given up on.
    fn record(&mut self, is_answering: bool) -> bool {
        if is_answering {
            self.has_answered = true;
            self.misses = 0;
            return false;
        }
        // Still on its first build, which would otherwise read as dead and restart in a loop
        if !self.has_answered {
            return false;
        }
        self.misses += 1;
        let is_gone = self.misses >= HEARTBEAT_MISSES_ALLOWED;
        if is_gone {
            *self = Self::default();
        }
        is_gone
    }
}

enum Event {
    Changed(Option<ChangeBatch>),
    Exited(Option<i32>),
    Beat,
}

/// Runs until the watcher stops, or the server ends for good.
pub async fn run(
    mut batches: mpsc::Receiver<ChangeBatch>,
    mut server: impl DevServer,
    host: &mut impl ExtensionHost,
    mut budget: CrashBudget,
) -> Result<()> {
    let mut heartbeat = Heartbeat::default();
    let mut ticker = interval(HEARTBEAT_INTERVAL);
    ticker.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        let event = tokio::select! {
            batch = batches.recv() => Event::Changed(batch),
            code = server.exited() => Event::Exited(code?),
            _ = ticker.tick() => Event::Beat,
        };
        match event {
            Event::Changed(None) => return Ok(()),
            Event::Changed(Some(batch)) => {
                let changed = batch
                    .events
                    .iter()
                    .map(|change| change.path.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                tracing::info!(
                    "{changed} changed, and a build is the only thing that reads it - restarting the dev server; the browser stays open"
                );
                server.restart().await?;
            }
            Event::Exited(code) => budget.answer_exit(&mut server, code).await?,
            Event::Beat => {
                if !heartbeat.record(server.is_answering().await) {
                    continue;
                }
                tracing::info!(
                    "the dev server stopped answering - restarting it; the browser stays open"
                );
                server.restart().await?;
            }
        }
        // Every path that gets here has just started a fresh server
        heartbeat = Heartbeat::default();
        wait_until_answering(&mut server).await;
        announce_reload(host).await?;
    }
}

/// A fresh server is given its time before the extension is reloaded into it.
async fn wait_until_answering(server: &mut impl DevServer) {
    let deadline = Instant::now() + BUILD_WAIT;
    loop {
        let has_given_up = Instant::now() >= deadline;
        let is_done = has_given_up || server.is_answering().await;
        if is_done {
            return;
        }
        sleep(BUILD_POLL_INTERVAL).await;
    }
}
