//! The hot loop of the extension dev server: watch the project and keep one browser current, either
//! by keeping WXT's dev server alive (Chromium) or by rebuilding and reloading (Firefox).

pub mod changes;
pub mod driver;
pub mod error;
pub mod orchestrator;
pub mod reload_channel;
pub mod types;

pub use error::{Error, Result};
