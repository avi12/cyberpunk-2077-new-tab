//! The command line. Parsed by hand, because every flag it does not know belongs to `wxt` and goes
//! through untouched, wherever it stands.

use crate::error::{Error, Result};

const BROWSER_FLAGS: [&str; 2] = ["-b", "--browser"];
const PORT_FLAG: &str = "--port";
const PROFILE_FLAG: &str = "--profile-dir";

/// The browsers the extension targets. Opera blocks `chrome_url_overrides`, so it is not one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub(crate) enum Browser {
    #[default]
    Chrome,
    Edge,
    Firefox,
}

impl Browser {
    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::Chrome => "chrome",
            Self::Edge => "edge",
            Self::Firefox => "firefox",
        }
    }

    /// Firefox drops the manifest's CSP naming the dev server and applies `script-src 'self'`, so
    /// a served page paints nothing. It is rebuilt instead.
    pub(crate) const fn is_served(self) -> bool {
        !matches!(self, Self::Firefox)
    }

    fn from_name(name: &str) -> Result<Self> {
        [Self::Chrome, Self::Edge, Self::Firefox]
            .into_iter()
            .find(|browser| browser.name() == name)
            .ok_or_else(|| Error::Usage(format!("unknown browser \"{name}\"")))
    }
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Options {
    pub(crate) browser: Browser,
    /// The dev server's port, when not the browser's usual one.
    pub(crate) port: Option<u16>,
    /// A browser profile to use instead of the kept dev one.
    pub(crate) profile_directory: Option<String>,
    pub(crate) wxt_arguments: Vec<String>,
}

impl Options {
    pub(crate) fn parse(arguments: impl IntoIterator<Item = String>) -> Result<Self> {
        let mut options = Self::default();
        let mut arguments = arguments.into_iter();
        while let Some(argument) = arguments.next() {
            let mut value = || {
                arguments
                    .next()
                    .ok_or_else(|| Error::Usage(format!("{argument} needs a value")))
            };
            let is_port_flag = argument == PORT_FLAG;
            let is_profile_flag = argument == PROFILE_FLAG;
            if BROWSER_FLAGS.contains(&argument.as_str()) {
                options.browser = Browser::from_name(&value()?)?;
            } else if is_port_flag {
                let port = value()?;
                options.port = Some(
                    port.parse()
                        .map_err(|_invalid| Error::Usage(format!("\"{port}\" is not a port")))?,
                );
            } else if is_profile_flag {
                options.profile_directory = Some(value()?);
            } else {
                options.wxt_arguments.push(argument);
            }
        }
        Ok(options)
    }
}

#[cfg(test)]
mod tests {
    use crate::options::*;

    const NAMED_PORT: u16 = 3100;

    fn parse(arguments: &[&str]) -> Result<Options> {
        Options::parse(arguments.iter().map(|argument| (*argument).to_owned()))
    }

    #[test]
    fn chrome_is_the_default() -> Result<()> {
        assert_eq!(parse(&[])?, Options::default());
        Ok(())
    }

    #[test]
    fn wxt_flags_pass_through_around_ours() -> Result<()> {
        let options = parse(&["--debug", "-b", "edge", "--port", "3100"])?;
        assert_eq!(options.browser, Browser::Edge);
        assert_eq!(options.port, Some(NAMED_PORT));
        assert_eq!(options.wxt_arguments, ["--debug"]);
        Ok(())
    }

    #[test]
    fn an_unknown_browser_and_a_missing_value_are_refused() {
        assert!(parse(&["-b", "opera"]).is_err());
        assert!(parse(&["--browser"]).is_err());
    }
}
