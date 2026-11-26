//! The loopback address of a debug port, and a bounded wait that turns an elapsed deadline into
//! [`Error::Timeout`].

use std::future::Future;
use std::net::Ipv4Addr;
use std::time::Duration;

use tokio::time::timeout;

use crate::error::{Error, Result};

/// The host every debug port listens on.
pub(super) const LOOPBACK: Ipv4Addr = Ipv4Addr::LOCALHOST;

/// Runs `operation` for at most `limit`; an elapsed limit is [`Error::Timeout`] naming `what`.
pub(super) async fn within<T, E>(
    limit: Duration,
    what: &'static str,
    operation: impl Future<Output = std::result::Result<T, E>>,
) -> Result<T>
where
    Error: From<E>,
{
    let outcome = timeout(limit, operation)
        .await
        .map_err(|_elapsed| Error::Timeout(what))?;
    outcome.map_err(Error::from)
}
