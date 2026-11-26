//! Firefox's extension CSP refuses a remote script but not a connection, so the page opens an
//! `EventSource` to this loopback server and is told to reload or to swap one module. Server-sent
//! events, because `EventSource` reconnects by itself.

use std::io;
use std::net::Ipv4Addr;

use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::broadcast;

use crate::types::{Port, RelPath};

const MESSAGE_CAPACITY: usize = 32;
const RESPONSE_HEAD: &str = "HTTP/1.1 200 OK\r\n\
access-control-allow-origin: *\r\n\
cache-control: no-store\r\n\
content-type: text/event-stream\r\n\
connection: close\r\n\r\n";

/// What the open pages are told. The event names are the reload client's contract.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PageEvent {
    /// Reload the page.
    Reload,
    /// Re-import one changed module in place.
    Swap(RelPath),
}

impl PageEvent {
    fn frame(&self) -> String {
        match self {
            Self::Reload => "event: reload\ndata: reload\n\n".to_owned(),
            Self::Swap(module) => format!("event: swap\ndata: {}\n\n", module.as_str()),
        }
    }
}

/// Every open page's stream.
#[derive(Debug, Clone)]
pub struct ReloadChannel {
    messages: broadcast::Sender<String>,
}

async fn stream_to_page(
    connection: TcpStream,
    mut messages: broadcast::Receiver<String>,
) -> io::Result<()> {
    let mut reader = BufReader::new(connection);
    let mut line = String::new();
    // The request is read to its blank line; nothing in it changes the answer
    loop {
        let read = reader.read_line(&mut line).await?;
        let is_head_over = read == 0 || line == "\r\n";
        if is_head_over {
            break;
        }
        line.clear();
    }
    reader.write_all(RESPONSE_HEAD.as_bytes()).await?;
    let mut ignored = [0_u8; 1];
    loop {
        tokio::select! {
            received = messages.recv() => {
                let Ok(frame) = received else { return Ok(()) };
                reader.write_all(frame.as_bytes()).await?;
            }
            // The page never sends more, so this resolves when it closes
            _ = reader.read(&mut ignored) => return Ok(()),
        }
    }
}

async fn accept_pages(listener: TcpListener, messages: broadcast::Sender<String>) {
    loop {
        match listener.accept().await {
            Ok((connection, _address)) => {
                let stream = stream_to_page(connection, messages.subscribe());
                tokio::spawn(async move {
                    if let Err(error) = stream.await {
                        tracing::debug!("a page left the reload channel: {error}");
                    }
                });
            }
            Err(error) => tracing::warn!("the reload channel refused a page: {error}"),
        }
    }
}

impl ReloadChannel {
    /// Listens on `port`. A taken port is logged rather than returned: the rebuild loop is worth
    /// more than the reload.
    pub async fn start(port: Port) -> Self {
        let (messages, _) = broadcast::channel(MESSAGE_CAPACITY);
        match TcpListener::bind((Ipv4Addr::LOCALHOST, port.get())).await {
            Ok(listener) => {
                tokio::spawn(accept_pages(listener, messages.clone()));
            }
            Err(error) => tracing::warn!(
                "the reload channel could not listen on {}: {error}",
                port.get()
            ),
        }
        Self { messages }
    }

    /// Tells every open page; returns how many heard it.
    pub fn notify(&self, event: &PageEvent) -> usize {
        self.messages.send(event.frame()).unwrap_or_default()
    }
}
