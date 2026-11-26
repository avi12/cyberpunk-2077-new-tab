//! `WebDriver` `BiDi` over Firefox's Remote Agent. One short-lived session per operation, since the
//! Remote Agent allows a single session at a time - an outside driver is refused while one is held.
//!
//! `wxt build` empties the directory a temporary add-on is rooted at, and Firefox then closes the
//! add-on's tabs - and a window losing its last tab closes the browser. So the pages are parked on
//! `about:blank` before a build and pointed back afterwards.

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::net::TcpStream;
use tokio::time::sleep;
use tokio_tungstenite::tungstenite::{Error as WebSocketError, Message};
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

use crate::driver::net::{within, LOOPBACK};
use crate::error::{Error, Result};
use crate::orchestrator::rebuilt::Pages;
use crate::types::Port;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REPLY_TIMEOUT: Duration = Duration::from_secs(5);
const NAVIGATE_ATTEMPTS: u32 = 3;
const NAVIGATE_RETRY_DELAY: Duration = Duration::from_millis(400);
const EXTENSION_SCHEME: &str = "moz-extension://";
const PARKED_URL: &str = "about:blank";

#[derive(Debug, Clone, Copy, Serialize)]
enum Method {
    #[serde(rename = "session.new")]
    SessionNew,
    #[serde(rename = "session.end")]
    SessionEnd,
    #[serde(rename = "browsingContext.getTree")]
    GetTree,
    #[serde(rename = "browsingContext.create")]
    Create,
    #[serde(rename = "browsingContext.navigate")]
    Navigate,
}

#[derive(Debug, Serialize)]
struct Command {
    id: u64,
    method: Method,
    #[serde(rename = "params")]
    parameters: Value,
}

/// A reply (`id`) or an event (no `id`).
#[derive(Debug, Deserialize)]
struct Incoming {
    id: Option<u64>,
    result: Option<Value>,
    error: Option<String>,
    message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct Tree {
    contexts: Vec<Context>,
}

#[derive(Debug, Deserialize)]
struct Context {
    context: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct Created {
    context: String,
}

struct Session {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    next_id: u64,
}

impl Session {
    async fn start(port: Port) -> Result<Self> {
        let url = format!("ws://{LOOPBACK}:{}/session", port.get());
        let (socket, _response) = within(
            CONNECT_TIMEOUT,
            "the BiDi WebSocket handshake",
            connect_async(url),
        )
        .await?;
        let mut session = Self { socket, next_id: 1 };
        session
            .call(Method::SessionNew, json!({ "capabilities": {} }))
            .await?;
        Ok(session)
    }

    async fn end(mut self) {
        if let Err(error) = self.call(Method::SessionEnd, json!({})).await {
            tracing::warn!("BiDi session did not end cleanly: {error}");
        }
        self.socket.close(None).await.ok();
    }

    async fn call(&mut self, method: Method, parameters: Value) -> Result<Value> {
        let id = self.next_id;
        self.next_id += 1;
        let payload = serde_json::to_string(&Command {
            id,
            method,
            parameters,
        })?;
        within(
            REPLY_TIMEOUT,
            "sending a BiDi command",
            self.socket.send(Message::text(payload)),
        )
        .await?;
        within(REPLY_TIMEOUT, "a BiDi reply", self.reply_to(id)).await
    }

    async fn reply_to(&mut self, id: u64) -> Result<Value> {
        while let Some(frame) = self.socket.next().await {
            let Message::Text(text) = frame? else {
                continue;
            };
            let reply: Incoming = serde_json::from_str(text.as_str())?;
            let is_other_reply = reply.id != Some(id);
            if is_other_reply {
                continue;
            }
            if let Some(error) = reply.error {
                let message = reply.message.unwrap_or_default();
                return Err(Error::Protocol(format!("BiDi {error}: {message}")));
            }
            return Ok(reply.result.unwrap_or(Value::Null));
        }
        Err(WebSocketError::ConnectionClosed.into())
    }

    async fn tabs(&mut self) -> Result<Vec<Context>> {
        let tree = self.call(Method::GetTree, json!({ "maxDepth": 0 })).await?;
        Ok(serde_json::from_value::<Tree>(tree)?.contexts)
    }

    async fn park(&mut self) -> Result<Vec<String>> {
        let mut parked = Vec::new();
        for tab in self.tabs().await? {
            if !tab.url.starts_with(EXTENSION_SCHEME) {
                continue;
            }
            let parameters =
                json!({ "context": tab.context, "url": PARKED_URL, "wait": "complete" });
            match self.call(Method::Navigate, parameters).await {
                Ok(_) => parked.push(tab.url),
                Err(error) => tracing::warn!("a page was not parked: {error}"),
            }
        }
        Ok(parked)
    }

    /// Restored by address rather than by context id, since ids do not reliably survive a rebuild
    /// and chasing them opened a new tab on every save.
    async fn restore(&mut self, urls: &[String]) -> Result<usize> {
        let tabs = self.tabs().await?;
        let mut parked_contexts = tabs
            .iter()
            .filter(|tab| tab.url == PARKED_URL)
            .map(|tab| tab.context.clone());
        let mut restored = 0;
        for (i_url, url) in urls.iter().enumerate() {
            let is_repeated = urls.iter().take(i_url).any(|earlier| earlier == url);
            let is_already_shown = tabs.iter().any(|tab| &tab.url == url);
            let is_skipped = is_repeated || is_already_shown;
            if is_skipped {
                continue;
            }
            let context = match parked_contexts.next() {
                Some(context) => context,
                None => self.create_tab().await?,
            };
            if self.navigate_with_retry(&context, url).await {
                restored += 1;
            }
        }
        Ok(restored)
    }

    /// Created then navigated, because `browsingContext.create` silently ignores an address.
    async fn create_tab(&mut self) -> Result<String> {
        let created = self.call(Method::Create, json!({ "type": "tab" })).await?;
        Ok(serde_json::from_value::<Created>(created)?.context)
    }

    /// Not awaited to `complete`.
    async fn navigate_with_retry(&mut self, context: &str, url: &str) -> bool {
        let mut refusal = None;
        for _ in 0..NAVIGATE_ATTEMPTS {
            let parameters = json!({ "context": context, "url": url, "wait": "none" });
            match self.call(Method::Navigate, parameters).await {
                Ok(_) => return true,
                Err(error) => refusal = Some(error),
            }
            sleep(NAVIGATE_RETRY_DELAY).await;
        }
        if let Some(error) = refusal {
            tracing::warn!("a page was not put back: {error}");
        }
        false
    }
}

/// The extension's tabs of the Firefox listening on one port.
#[derive(Debug, Clone, Copy)]
pub struct BidiPages {
    port: Port,
}

impl BidiPages {
    /// The tabs of the Firefox on `port`.
    pub const fn new(port: Port) -> Self {
        Self { port }
    }
}

impl Pages for BidiPages {
    async fn park(&self) -> Result<Vec<String>> {
        let mut session = Session::start(self.port).await?;
        let outcome = session.park().await;
        session.end().await;
        outcome
    }

    async fn restore(&self, urls: &[String]) -> Result<usize> {
        let mut session = Session::start(self.port).await?;
        let outcome = session.restore(urls).await;
        session.end().await;
        outcome
    }
}
