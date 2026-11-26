//! A long-lived Node process answering one JSON request per stdin line with one reply line, so the
//! JavaScript it loads (WXT, Vite, web-ext) stays warm.

use std::ffi::OsStr;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::time::timeout;

use crate::error::{Error, Result};

pub(super) const NODE_COMMAND: &str = "node";
/// Read by `wxt.config.ts`: the browser is opened here, so `wxt` must not open one of its own.
pub(super) const OWNS_BROWSER_VARIABLE: &str = "WXT_DEV_OWNS_BROWSER";
const WORKER_DIRECTORY: &str = "tools/assets";
/// Time to close what the worker holds, such as the browser, once its stdin ends.
const CLOSE_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Reply {
    Done {
        #[serde(default)]
        result: serde_json::Value,
    },
    Failed {
        message: String,
    },
}

pub(super) struct NodeWorker {
    process: Child,
    stdin: ChildStdin,
    stdout_lines: Lines<BufReader<ChildStdout>>,
}

impl NodeWorker {
    pub(super) fn spawn(
        root: &Path,
        script: &str,
        arguments: impl IntoIterator<Item = impl AsRef<OsStr>>,
    ) -> Result<Self> {
        let mut process = Command::new(NODE_COMMAND)
            .arg(root.join(WORKER_DIRECTORY).join(script))
            .args(arguments)
            .current_dir(root)
            .env(OWNS_BROWSER_VARIABLE, "true")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .kill_on_drop(true)
            .spawn()?;
        let (Some(stdin), Some(stdout)) = (process.stdin.take(), process.stdout.take()) else {
            return Err(Error::Node(format!("{script} has no stdio")));
        };
        Ok(Self {
            process,
            stdin,
            stdout_lines: BufReader::new(stdout).lines(),
        })
    }

    pub(super) fn is_alive(&mut self) -> bool {
        matches!(self.process.try_wait(), Ok(None))
    }

    pub(super) async fn request<T: DeserializeOwned>(
        &mut self,
        request: &(impl Serialize + Sync),
    ) -> Result<T> {
        let line = serde_json::to_string(request)?;
        self.stdin.write_all(line.as_bytes()).await?;
        self.stdin.write_all(b"\n").await?;
        self.stdin.flush().await?;
        let Some(reply) = self.stdout_lines.next_line().await? else {
            return Err(Error::Node("a Node worker exited mid-request".to_owned()));
        };
        match serde_json::from_str(&reply)? {
            Reply::Done { result } => Ok(serde_json::from_value(result)?),
            Reply::Failed { message } => Err(Error::Node(message)),
        }
    }

    /// Ends the worker's stdin, which is its cue to clean up, and stops it if it will not.
    pub(super) async fn close(mut self) {
        drop(self.stdin);
        if timeout(CLOSE_TIMEOUT, self.process.wait()).await.is_err() {
            self.process.kill().await.ok();
        }
    }
}
