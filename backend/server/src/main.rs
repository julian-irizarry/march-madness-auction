use std::env;
use std::error::Error;
use std::io::IsTerminal;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::process::ExitCode;

use mma_server::{App, Clock, Config, Limits, Store};
use mma_tournament::{ESPN_BASE, Espn, File};
use tokio::net::TcpListener;
use tracing::{error, info};
use tracing_subscriber::EnvFilter;

/// Settings beyond `Config`: `PORT` (8000), `STATE_DIR` for the database (.),
/// `FRONTEND_DIR` for the built site, and `MMA_SOURCE`: `espn` (the default), another
/// scoreboard URL, or the path of a JSON file of matches.
#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .with_ansi(std::io::stdout().is_terminal())
        .init();
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            error!("{e}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), Box<dyn Error>> {
    let config = Config::from_env()?;
    let port: u16 = match env::var("PORT") {
        Ok(p) => p.parse().map_err(|_| format!("PORT={p} isn't a port"))?,
        Err(_) => 8000,
    };
    let state_dir = PathBuf::from(env::var_os("STATE_DIR").unwrap_or_else(|| ".".into()));
    let frontend = env::var_os("FRONTEND_DIR").map(PathBuf::from);

    let store = Store::open(&state_dir.join("mma.sqlite3")).await?;
    let app = App::start(config, store, Clock::System, Limits::default()).await;
    match env::var("MMA_SOURCE").as_deref() {
        Err(_) | Ok("espn") => app.spawn_poller(Espn::new(ESPN_BASE)?),
        Ok(url) if url.starts_with("https://") || url.starts_with("http://") => {
            app.spawn_poller(Espn::new(url)?)
        }
        Ok(path) => app.spawn_poller(File(path.into())),
    };
    app.spawn_sweeper();

    let listener = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    info!(port, season = app.seasons.current_year(), "listening");
    let stopping = app.clone();
    axum::serve(
        listener,
        app.router(frontend.as_deref())
            .into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(async move {
        terminated().await;
        info!("stopping");
        stopping.stop().await;
    })
    .await?;
    Ok(())
}

async fn terminated() {
    use tokio::signal::unix::{SignalKind, signal};
    let mut term = signal(SignalKind::terminate()).expect("can listen for SIGTERM");
    tokio::select! {
        _ = term.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}
