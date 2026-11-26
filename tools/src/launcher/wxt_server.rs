//! `wxt`'s dev server. `wxt` shuts down when stdin closes, so it runs with a stdin pipe held open
//! for as long as the process lives, which also ends it should this one be killed.

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use dev_hot::orchestrator::served::DevServer;
use dev_hot::types::Port;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::process::{Child, ChildStdin, Command};
use tokio::time::timeout;

use crate::error::Result;
use crate::launcher::node::{NODE_COMMAND, OWNS_BROWSER_VARIABLE};
use crate::options::Options;

// The package's `exports` map does not expose `bin/`, so the CLI is located by path
const WXT_CLI: &str = "node_modules/wxt/bin/wxt.mjs";
/// `localhost`, not `127.0.0.1`: Vite binds `::1` only.
const SERVER_HOST: &str = "localhost";
const PROBE: &[u8] = b"GET /@vite/client HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n";
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

/// The `wxt` command line, run in the project.
pub(super) fn wxt_command(root: &Path) -> Command {
    let mut command = Command::new(NODE_COMMAND);
    command
        .arg(root.join(WXT_CLI))
        .current_dir(root)
        .env(OWNS_BROWSER_VARIABLE, "true")
        .kill_on_drop(true);
    command
}

pub(super) struct WxtServer {
    root: PathBuf,
    arguments: Vec<String>,
    port: Port,
    running: Running,
}

/// One server process. The pipe is taken off the child, because waiting on a child closes the stdin
/// it still holds.
struct Running {
    process: Child,
    _stdin: Option<ChildStdin>,
}

fn spawn_process(root: &Path, arguments: &[String]) -> Result<Running> {
    let mut process = wxt_command(root)
        .args(arguments)
        .stdin(Stdio::piped())
        .spawn()?;
    let stdin = process.stdin.take();
    Ok(Running {
        process,
        _stdin: stdin,
    })
}

async fn probe(port: Port) -> std::io::Result<bool> {
    let mut connection = TcpStream::connect((SERVER_HOST, port.get())).await?;
    connection.write_all(PROBE).await?;
    let mut first_byte = [0_u8; 1];
    Ok(connection.read(&mut first_byte).await? > 0)
}

impl WxtServer {
    /// Each browser has its own port: it is baked into the manifest's CSP and every entrypoint's
    /// HTML, and two sessions on one port would load each other's modules.
    pub(super) fn start(root: PathBuf, options: &Options, port: Port) -> Result<Self> {
        let named = [
            "-b".to_owned(),
            options.browser.name().to_owned(),
            "--port".to_owned(),
            port.get().to_string(),
        ];
        let arguments: Vec<String> = named
            .into_iter()
            .chain(options.wxt_arguments.iter().cloned())
            .collect();
        let running = spawn_process(&root, &arguments)?;
        Ok(Self {
            root,
            arguments,
            port,
            running,
        })
    }
}

impl DevServer for WxtServer {
    async fn exited(&mut self) -> dev_hot::Result<Option<i32>> {
        Ok(self.running.process.wait().await?.code())
    }

    async fn restart(&mut self) -> dev_hot::Result<()> {
        self.running.process.kill().await?;
        self.running = spawn_process(&self.root, &self.arguments)?;
        Ok(())
    }

    async fn is_answering(&mut self) -> bool {
        matches!(timeout(PROBE_TIMEOUT, probe(self.port)).await, Ok(Ok(true)))
    }
}
