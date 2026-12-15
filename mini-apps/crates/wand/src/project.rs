use crate::{engine::Bundle, mcp::Catalog};
use anyhow::{Context, Result, ensure};
use flate2::read::GzDecoder;
use std::{
    fs::{self, File},
    io::{self, Read},
    path::{Component, Path, PathBuf},
    process::Command,
};

pub const APP: &str = ".wand/app.wand";

#[derive(Clone, Copy, clap::ValueEnum)]
pub enum Template {
    Lunch,
    Minimal,
}

impl Template {
    // Both projects use the same SDK bytes. Keep the root archive usable as
    // the original lunch starter when extracted directly by a build system.
    fn destination(self, path: &Path) -> Option<&Path> {
        match self {
            Self::Lunch => (!path.starts_with(".templates")).then_some(path),
            Self::Minimal if path.starts_with("vendor") => Some(path),
            Self::Minimal => path.strip_prefix(".templates/minimal").ok(),
        }
    }
}

pub fn build() -> Result<()> {
    ensure!(
        Path::new("src/server/app.ts").is_file(),
        "run in an app containing src/server/app.ts"
    );
    fs::create_dir_all(".wand")?;
    let staged = PathBuf::from(format!(".wand/{}.tmp", uuid::Uuid::new_v4()));
    let result = compile(&staged);
    if result.is_err() {
        let _ = fs::remove_file(&staged);
    }
    result
}

fn compile(staged: &Path) -> Result<()> {
    let status = Command::new("pnpm")
        .args(["run", "build:app"])
        .env_remove("WAND_IDENTITIES")
        .env("WAND_BUILD_OUTPUT", staged)
        .status()
        .context("building TypeScript requires pnpm and Node")?;
    ensure!(status.success(), "TypeScript or view build failed");
    let catalog = Catalog::build(Bundle::load(staged)?.inspect()?)?;
    fs::rename(staged, APP)?;
    println!("Built {} at {APP}", catalog.profile["id"]);
    Ok(())
}

// A user-facing symlink can live in a different directory from the release.
pub(crate) fn beside_cli(name: &str) -> Result<PathBuf> {
    Ok(std::env::current_exe()?
        .canonicalize()?
        .with_file_name(name))
}

pub fn init(
    directory: &Path,
    template: Template,
    starter: Option<PathBuf>,
    pin_cli: bool,
) -> Result<()> {
    const STARTER: &str = concat!("wand-mini-app-starter-", env!("CARGO_PKG_VERSION"), ".tgz");
    let path = match starter {
        Some(p) => p,
        None => beside_cli(STARTER)?,
    };
    let input = File::open(&path)
        .with_context(|| format!("open {} or specify --starter <archive>", path.display()))?;
    fs::create_dir(directory).context("choose a new project directory")?;
    if let Err(error) = extract(input, directory, template) {
        let _ = fs::remove_dir_all(directory);
        return Err(error);
    }
    println!("Created {}.", directory.display());
    if pin_cli {
        install_cli(directory)?;
        println!("Run pnpm verify in the new app. Then run pnpm setup and pnpm dev.");
    } else {
        println!(
            "Run pnpm install --frozen-lockfile --ignore-scripts and pnpm verify in the new app with wand on PATH."
        );
    }
    Ok(())
}

// Keep the package out of its own starter lockfile. After unpacking, pin
// exactly this version so later project scripts work outside the npx cache.
fn install_cli(directory: &Path) -> Result<()> {
    let args = [
        "add",
        "--save-dev",
        "--save-exact",
        "--ignore-workspace",
        "--ignore-scripts",
        concat!("@wand/cli@", env!("CARGO_PKG_VERSION")),
    ];
    let retry = format!(
        "the app is in {}. To finish, run pnpm {} there",
        directory.display(),
        args.join(" ")
    );
    let status = Command::new("pnpm")
        .args(args)
        .current_dir(directory)
        .env_remove("WAND_IDENTITIES")
        .status()
        .with_context(|| format!("starting pnpm failed, {retry}"))?;
    ensure!(status.success(), "pnpm failed, {retry}");
    Ok(())
}

fn extract(input: File, directory: &Path, template: Template) -> Result<()> {
    let mut archive = tar::Archive::new(GzDecoder::new(input).take(32 * 1024 * 1024));
    for (index, entry) in archive.entries()?.enumerate() {
        ensure!(index < 2048, "too many starter files");
        let mut entry = entry?;
        let name = entry.path()?;
        let rel = name.strip_prefix("wand-mini-app")?;
        ensure!(
            rel.components()
                .all(|c| matches!(c,Component::Normal(n) if n != ".git")),
            "invalid starter path"
        );
        let Some(rel) = template.destination(rel) else {
            continue;
        };
        let target = directory.join(rel);
        if entry.header().entry_type().is_dir() {
            fs::create_dir_all(target)?;
        } else {
            ensure!(
                entry.header().entry_type().is_file(),
                "starter must contain only files and directories"
            );
            ensure!(entry.size() <= 8 * 1024 * 1024, "starter file too large");
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut file = File::create_new(target)?;
            io::copy(&mut entry, &mut file)?;
        }
    }
    let package: serde_json::Value = serde_json::from_reader(
        File::open(directory.join("package.json"))
            .context("starter lacks this template. Use the matching Wand release archive")?,
    )?;
    ensure!(
        package["name"] == "wand-mini-app" && package["version"] == env!("CARGO_PKG_VERSION"),
        "use the starter matching this Wand version"
    );
    Ok(())
}
