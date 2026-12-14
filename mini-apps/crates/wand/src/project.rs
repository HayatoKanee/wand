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

fn starter_path() -> Result<PathBuf> {
    let file = concat!("wand-mini-app-starter-", env!("CARGO_PKG_VERSION"), ".tgz");
    let local = PathBuf::from(file);
    if local.is_file() {
        return Ok(local);
    }
    Ok(std::env::current_exe()?.with_file_name(file))
}

pub fn init(directory: &Path, starter: Option<PathBuf>) -> Result<()> {
    let path = match starter {
        Some(p) => p,
        None => starter_path()?,
    };
    let input = File::open(&path)
        .with_context(|| format!("open {} or specify --starter <archive>", path.display()))?;
    fs::create_dir(directory).context("choose a new project directory")?;
    if let Err(error) = extract(input, directory) {
        let _ = fs::remove_dir_all(directory);
        return Err(error);
    }
    println!(
        "Created {}. Run pnpm install --frozen-lockfile --ignore-scripts and pnpm verify there. Then run pnpm setup and wand dev.",
        directory.display()
    );
    Ok(())
}

fn extract(input: File, directory: &Path) -> Result<()> {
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
    let package: serde_json::Value =
        serde_json::from_reader(File::open(directory.join("package.json"))?)?;
    ensure!(
        package["name"] == "wand-mini-app" && package["version"] == env!("CARGO_PKG_VERSION"),
        "use the starter matching this Wand version"
    );
    Ok(())
}
