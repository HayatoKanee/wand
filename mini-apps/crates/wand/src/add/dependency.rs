use super::{ModelMode, Options, declared, files::Plan};
use anyhow::{Context, Result, bail, ensure};
use flate2::read::GzDecoder;
use serde_json::Value;
use std::{fs, io::Read, path::Path, process::Command};

const VERSION: &str = env!("CARGO_PKG_VERSION");
const ARCHIVE: &str = concat!("wand-sdk-", env!("CARGO_PKG_VERSION"), ".tgz");
const VENDOR: &str = concat!("vendor/wand-sdk-", env!("CARGO_PKG_VERSION"), ".tgz");

pub(super) enum Dependency {
    Existing,
    Manual { staged: bool },
    Install(&'static str),
}

fn detect_manager(package: &Value, root: &Path) -> Result<Option<&'static str>> {
    let name = if let Some(spec) = package["packageManager"].as_str() {
        spec.split('@').next()
    } else {
        let mut locks = [
            ("pnpm", "pnpm-lock.yaml"),
            ("npm", "package-lock.json"),
            ("npm", "npm-shrinkwrap.json"),
            ("yarn", "yarn.lock"),
            ("bun", "bun.lock"),
            ("bun", "bun.lockb"),
        ]
        .into_iter()
        .filter(|(_, path)| root.join(path).is_file())
        .map(|(name, _)| name);
        let first = locks.next();
        ensure!(
            locks.all(|other| Some(other) == first),
            "multiple package manager lockfiles. Set packageManager or use --no-install"
        );
        first
    };
    match name {
        Some("pnpm") => Ok(Some("pnpm")),
        Some("npm") => Ok(Some("npm")),
        Some(_) => bail!(
            "automatic installation supports pnpm and npm. Use --no-install with your package manager"
        ),
        None => Ok(None),
    }
}

fn manager(package: &Value, root: &Path) -> Result<&'static str> {
    if let Some(local) = detect_manager(package, root)? {
        return Ok(local);
    }
    // A workspace usually declares its package manager above the selected app.
    // Ignore unrelated ancestor lockfiles and stop at the repository boundary.
    for dir in root.ancestors() {
        let path = dir.join("package.json");
        if dir.join("pnpm-workspace.yaml").is_file() {
            return Ok("pnpm");
        }
        if dir != root && path.is_file() && !path.is_symlink() {
            let parent: Value = serde_json::from_slice(&fs::read(&path)?)
                .with_context(|| format!("read {}", path.display()))?;
            if parent.get("workspaces").is_some() {
                return Ok(detect_manager(&parent, dir)?.unwrap_or("npm"));
            }
        }
        if dir.join(".git").exists() {
            break;
        }
    }
    Ok(if package.get("workspaces").is_some() {
        "npm"
    } else {
        "pnpm"
    })
}

// Check the identity of the local artifact without unpacking it into the product.
// Trust comes from the verified release or from the operator-supplied path.
fn archive(path: &Path, export: &str) -> Result<Vec<u8>> {
    ensure!(
        path.is_file(),
        "cannot open {} as an SDK archive",
        path.display()
    );
    let input = fs::File::open(path).with_context(|| format!("open {}", path.display()))?;
    let mut bytes = Vec::new();
    input.take(8 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
    ensure!(bytes.len() <= 8 * 1024 * 1024, "SDK archive too large");
    let mut tar = tar::Archive::new(GzDecoder::new(&bytes[..]).take(32 * 1024 * 1024));
    let mut found = false;
    for item in tar.entries()? {
        let entry = item?;
        if entry.path()?.as_ref() == Path::new("package/package.json") {
            ensure!(
                !found && entry.header().entry_type().is_file() && entry.size() <= 128 * 1024,
                "invalid SDK manifest"
            );
            let sdk: Value = serde_json::from_reader(entry)?;
            ensure!(
                sdk["name"] == "@wand/sdk"
                    && sdk["version"] == VERSION
                    && !sdk["exports"][export].is_null()
                    && !sdk["exports"]["./mcp"].is_null(),
                "supply the matching @wand/sdk {VERSION} archive with {export}"
            );
            found = true;
        }
    }
    ensure!(found, "missing @wand/sdk package manifest in archive");
    Ok(bytes)
}

fn installed_sdk(root: &Path) -> Result<Option<Value>> {
    // npm may hoist the dependency to the workspace root.
    for dir in root.ancestors() {
        let path = dir.join("node_modules/@wand/sdk/package.json");
        if path.is_file() {
            return Ok(Some(serde_json::from_slice(&fs::read(path)?)?));
        }
        if dir.join(".git").exists() {
            break;
        }
    }
    Ok(None)
}

pub(super) fn prepare(
    options: &Options,
    root: &Path,
    package: &Value,
    plan: &mut Plan<'_>,
) -> Result<Dependency> {
    let export = options.view.export();
    if declared(package, "@wand/sdk") && options.sdk.is_none() {
        if let Some(sdk) = installed_sdk(root)? {
            if !options.no_install && options.mode.unwrap_or_default() != ModelMode::View {
                ensure!(
                    sdk["version"] == VERSION,
                    "selectable models need the matching SDK. Use --sdk <path-to-{ARCHIVE}> to upgrade"
                );
            }
            if options.no_install && sdk["exports"][export].is_null() {
                return Ok(Dependency::Manual { staged: false });
            }
            ensure!(
                !sdk["exports"][export].is_null(),
                "the installed SDK lacks {export}. Use --sdk <path-to-{ARCHIVE}> to upgrade"
            );
        }
        return Ok(Dependency::Existing);
    }
    let path = match &options.sdk {
        Some(path) => path.clone(),
        None => crate::project::beside_cli(ARCHIVE)?,
    };
    if options.sdk.is_none() && !path.is_file() {
        if options.no_install || options.dry_run {
            return Ok(Dependency::Manual { staged: false });
        }
        bail!("missing {ARCHIVE} beside wand. Pass --sdk <archive> or use --no-install");
    }
    plan.add(VENDOR, archive(&path, export)?)?;
    if package["dependencies"]["@wand/sdk"] == format!("file:{VENDOR}")
        && installed_sdk(root)?
            .is_some_and(|sdk| sdk["version"] == VERSION && !sdk["exports"][export].is_null())
    {
        return Ok(Dependency::Existing);
    }
    if options.no_install {
        return Ok(Dependency::Manual { staged: true });
    }
    Ok(Dependency::Install(manager(package, root)?))
}

impl Dependency {
    pub fn install(self, options: &Options, root: &Path) -> Result<()> {
        match self {
            Self::Existing => println!("Keep    existing @wand/sdk dependency"),
            Self::Manual { staged: false } => println!(
                "Pass --sdk <path-to-{ARCHIVE}> to include the SDK or install @wand/sdk {VERSION} separately."
            ),
            Self::Manual { staged: true } => {
                println!("Install file:{VENDOR} with your package manager before running the test.")
            }
            Self::Install(program) => {
                let verb = if program == "pnpm" { "add" } else { "install" };
                let package = format!("file:{VENDOR}");
                let label = if options.dry_run {
                    "Would install"
                } else {
                    "Install"
                };
                println!("{label}  {program} {verb} --ignore-scripts --prefer-offline {package}");
                if !options.dry_run {
                    let status = Command::new(program)
                        .args([verb, "--ignore-scripts", "--prefer-offline", &package])
                        .current_dir(root)
                        .env_remove("WAND_IDENTITIES")
                        .status()
                        .with_context(|| {
                            format!("start {program}. Install {package} manually to continue")
                        })?;
                    ensure!(
                        status.success(),
                        "{program} failed. The generated files were kept. Install {package} manually to continue"
                    );
                }
            }
        }
        Ok(())
    }
}
