//! How the loop talks to the running Firefox itself: `WebDriver` `BiDi`, for the extension's own
//! tabs. Launching and reloading the extension stay with web-ext in the Node browser host.

pub mod bidi;
mod net;
