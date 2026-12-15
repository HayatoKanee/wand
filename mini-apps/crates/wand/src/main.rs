mod add;
mod auth;
mod contract;
mod engine;
mod mcp;
mod project;
mod storage;

use anyhow::{Context, Result, bail};
use clap::{Args, Parser, Subcommand};
use engine::{Bundle, Runner};
use std::{
    fs,
    net::{IpAddr, Ipv4Addr},
    path::{Path, PathBuf},
};
use tokio::net::TcpListener;

#[derive(Parser)]
#[command(version, about = "Build and run TypeScript MCP Apps")]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Create a project from the matching release archive.
    Init {
        directory: PathBuf,
        /// Start with the full handoff example or one authenticated read.
        #[arg(long, value_enum, default_value = "lunch")]
        template: project::Template,
        /// Explicit path to a trusted starter instead of the bundled archive.
        #[arg(long)]
        starter: Option<PathBuf>,
        /// Install the exact Wand CLI as a dev dependency with pnpm (default via npm).
        #[arg(long)]
        pin_cli: bool,
        /// Extract only, even when invoked through npx.
        #[arg(long, conflicts_with = "pin_cli")]
        no_install: bool,
    },
    /// Add a feature and its test to an existing TypeScript product or MCP server.
    Add(add::Options),
    /// Type-check, bundle and validate the app and its views.
    Build,
    /// Print JSON describing the compiled profile, MCP tools and resources.
    Inspect {
        #[arg(default_value=project::APP)]
        bundle: PathBuf,
        /// Print just the open mini app manifest.
        #[arg(long)]
        profile: bool,
    },
    /// Build once and serve on loopback with local development accounts.
    Dev(Options),
    /// Run a compiled app without Node or a JavaScript package manager.
    Serve {
        #[arg(default_value=project::APP)]
        bundle: PathBuf,
        #[arg(long, default_value = "127.0.0.1")]
        host: IpAddr,
        /// Allowed HTTP Host names. Defaults to loopback names.
        #[arg(long, value_name = "NAME")]
        allow_host: Vec<String>,
        #[command(flatten)]
        options: Options,
    },
}

#[derive(Args)]
struct Options {
    #[arg(long, env = "PORT", default_value_t = 3000)]
    port: u16,
    #[arg(long, env = "WAND_DB", default_value = ".wand/app.sqlite")]
    db: PathBuf,
    /// JSON account list. Alternatively set WAND_IDENTITIES in the environment.
    #[arg(long)]
    identities_file: Option<PathBuf>,
}

fn accounts(path: Option<PathBuf>, development: bool) -> Result<auth::Accounts> {
    let config = match (path, std::env::var("WAND_IDENTITIES")) {
        (Some(_), Ok(_)) => bail!("choose either --identities-file or WAND_IDENTITIES"),
        (None, Ok(json)) => json,
        (Some(p), _) => fs::read_to_string(p).context("read identities file")?,
        (None, Err(_)) if development => fs::read_to_string(".wand/identities.json")
            .context("run pnpm setup or configure WAND_IDENTITIES")?,
        _ => bail!("set WAND_IDENTITIES or supply --identities-file"),
    };
    auth::Accounts::parse(&config)
}

async fn serve(
    path: &Path,
    options: Options,
    host: IpAddr,
    allowed: Vec<String>,
    development: bool,
) -> Result<()> {
    let accounts = accounts(options.identities_file, development)?;
    let bundle = Bundle::load(path)?;
    let description = bundle.inspect()?;
    let raw = description.raw.clone();
    let catalog = mcp::Catalog::build(description)?;
    if let Some(parent) = options.db.parent() {
        fs::create_dir_all(parent)?;
    }
    let runner = Runner::start(bundle, raw, &options.db)?;
    let app = mcp::router(catalog, runner, accounts, allowed);
    let listener = TcpListener::bind((host, options.port)).await?;
    println!(
        "Wand listening at http://{}/api/mcp",
        listener.local_addr()?
    );
    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown())
        .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    if let Ok(mut terminate) =
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
    {
        tokio::select! {
            _ = terminate.recv() => (),
            _ = tokio::signal::ctrl_c() => (),
        }
        return;
    }
    let _ = tokio::signal::ctrl_c().await;
}

#[tokio::main]
async fn main() -> Result<()> {
    match Cli::parse().command {
        Command::Init {
            directory,
            template,
            starter,
            pin_cli,
            no_install,
        } => project::init(&directory, template, starter, pin_cli && !no_install),
        Command::Add(options) => add::run(options),
        Command::Build => project::build(),
        Command::Inspect { bundle, profile } => {
            let catalog = mcp::Catalog::build(Bundle::load(&bundle)?.inspect()?)?;
            let json = if profile {
                serde_json::to_string_pretty(&catalog.profile)?
            } else {
                serde_json::to_string_pretty(&catalog)?
            };
            println!("{json}");
            Ok(())
        }
        Command::Dev(options) => {
            project::build()?;
            serve(
                Path::new(project::APP),
                options,
                Ipv4Addr::LOCALHOST.into(),
                vec![],
                true,
            )
            .await
        }
        Command::Serve {
            bundle,
            host,
            allow_host,
            options,
        } => serve(&bundle, options, host, allow_host, false).await,
    }
}
