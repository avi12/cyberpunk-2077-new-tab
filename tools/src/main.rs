//! Developer tooling of the extension: `devtool dev [-b chrome|edge|firefox]`.

mod error;
mod launcher;
mod options;

#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run().await {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            std::process::ExitCode::FAILURE
        }
    }
}

async fn run() -> error::Result<()> {
    let options = options::Options::parse(std::env::args().skip(1))?;
    Box::pin(launcher::run(options)).await
}
