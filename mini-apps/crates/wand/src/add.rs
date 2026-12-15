mod dependency;
mod files;

use anyhow::{Context, Result, ensure};
use clap::{Args, ValueEnum};
use serde_json::Value;
use std::{fs, path::PathBuf};

#[derive(Args)]
pub struct Options {
    /// Feature name, for example orders or pickup-times.
    #[arg(default_value = "status")]
    name: String,
    /// Generate a built-in view and matching service contract.
    #[arg(long, value_enum, default_value = "summary")]
    view: View,
    /// With --view model, generate a viewer (default), a part picker or an editor.
    #[arg(long, value_enum)]
    mode: Option<ModelMode>,
    /// Include the optional wand-app authoring skill without replacing local instructions.
    #[arg(long)]
    skill: bool,
    /// Existing package containing package.json.
    #[arg(long, default_value = ".")]
    dir: PathBuf,
    /// Use this trusted SDK archive instead of the copy next to the CLI.
    #[arg(long)]
    sdk: Option<PathBuf>,
    /// Show the plan without creating directories, writing files or running an installer.
    #[arg(long)]
    dry_run: bool,
    /// Leave dependency installation to the project.
    #[arg(long)]
    no_install: bool,
}

#[derive(Clone, Copy, ValueEnum)]
enum View {
    Summary,
    Choice,
    Form,
    Model,
}

#[derive(Clone, Copy, Default, ValueEnum, PartialEq)]
enum ModelMode {
    #[default]
    View,
    Select,
    Edit,
}

impl View {
    fn export(self) -> &'static str {
        match self {
            Self::Summary => "./summary",
            Self::Choice => "./choice",
            Self::Form => "./form",
            Self::Model => "./model",
        }
    }

    fn templates(self, mode: ModelMode) -> (&'static str, &'static str) {
        match self {
            Self::Summary => (
                include_str!("../templates/feature.ts.in"),
                include_str!("../templates/feature.test.mjs.in"),
            ),
            Self::Choice => (
                include_str!("../templates/choice.ts.in"),
                include_str!("../templates/choice.test.mjs.in"),
            ),
            Self::Form => (
                include_str!("../templates/form.ts.in"),
                include_str!("../templates/form.test.mjs.in"),
            ),
            Self::Model => match mode {
                ModelMode::View => (
                    include_str!("../templates/model.ts.in"),
                    include_str!("../templates/model.test.mjs.in"),
                ),
                ModelMode::Select => (
                    include_str!("../templates/model-select.ts.in"),
                    include_str!("../templates/model-select.test.mjs.in"),
                ),
                ModelMode::Edit => (
                    include_str!("../templates/model-edit.ts.in"),
                    include_str!("../templates/model-edit.test.mjs.in"),
                ),
            },
        }
    }
}

struct Feature {
    key: String,
    slug: String,
    title: String,
    pascal: String,
}

impl Feature {
    fn parse(name: &str) -> Result<Self> {
        ensure!(
            name.len() <= 59
                && name.starts_with(|c: char| c.is_ascii_lowercase())
                && name.split(['-', '_']).all(|part| !part.is_empty()
                    && part
                        .bytes()
                        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())),
            "use 1 to 59 lowercase letters, digits and single separators (- or _), starting with a letter"
        );
        let slug = name.replace('_', "-");
        let mut title = slug.replace('-', " ");
        title[..1].make_ascii_uppercase();
        let mut pascal = String::new();
        for word in slug.split('-') {
            pascal.push_str(&word[..1].to_ascii_uppercase());
            pascal.push_str(&word[1..]);
        }
        Ok(Self {
            key: slug.replace('-', "_"),
            slug,
            title,
            pascal,
        })
    }

    fn camel(&self) -> String {
        let mut camel = self.pascal.clone();
        camel[..1].make_ascii_lowercase();
        camel
    }

    fn render(&self, template: &str, module: &str) -> Vec<u8> {
        template
            .replace("{{slug}}", &self.slug)
            .replace("{{key}}", &self.key)
            .replace("{{title}}", &self.title)
            .replace("{{pascal}}", &self.pascal)
            .replace("{{camel}}", &self.camel())
            .replace("{{module}}", module)
            .into_bytes()
    }
}

fn declared(package: &Value, name: &str) -> bool {
    [
        "dependencies",
        "devDependencies",
        "peerDependencies",
        "optionalDependencies",
    ]
    .iter()
    .any(|section| package[section].get(name).is_some())
}

pub fn run(options: Options) -> Result<()> {
    let feature = Feature::parse(&options.name)?;
    ensure!(
        options.mode.is_none() || matches!(options.view, View::Model),
        "--mode is only available with --view model"
    );
    let mode = options.mode.unwrap_or_default();
    let selectable = matches!(options.view, View::Choice) || mode != ModelMode::View;
    ensure!(
        !selectable || feature.key.len() <= 57,
        "use at most 57 characters for a choice or selectable model"
    );
    let root = options
        .dir
        .canonicalize()
        .context("choose an existing project directory")?;
    let path = root.join("package.json");
    ensure!(
        path.is_file() && !path.is_symlink(),
        "run wand add in an existing package with a regular package.json, or use --dir"
    );
    let package: Value = serde_json::from_slice(&fs::read(path)?).context("read package.json")?;
    ensure!(package.is_object(), "package.json must contain an object");
    let prefix = if root.join("src").is_dir() {
        "src/"
    } else {
        ""
    };
    let ext = if package["type"] == "module" {
        "ts"
    } else {
        "mts"
    };
    let module = format!("{prefix}wand/{}.{ext}", feature.slug);
    let test = format!("test/wand/{}.test.mjs", feature.slug);
    let mut plan = files::Plan::new(&root);
    let (source, checks) = options.view.templates(mode);
    plan.add(&module, feature.render(source, &module))?;
    plan.add(&test, feature.render(checks, &module))?;
    if options.skill {
        plan.add(
            ".agents/skills/wand-app/SKILL.md",
            include_bytes!("../../../.agents/skills/wand-app/SKILL.md").to_vec(),
        )?;
        plan.add(
            ".agents/skills/wand-app/agents/openai.yaml",
            include_bytes!("../../../.agents/skills/wand-app/agents/openai.yaml").to_vec(),
        )?;
    }
    let dependency = dependency::prepare(&options, &root, &package, &mut plan)?;
    plan.apply(options.dry_run)?;
    dependency.install(&options, &root)?;

    let name = &feature.pascal;
    println!("\nCheck with node --test {test}");
    let argument = match options.view {
        View::Summary => {
            println!("Use your product's read{name}(actor) to return {{ summary, details? }}.");
            format!("read{name}")
        }
        View::Choice => {
            println!(
                "Supply read and select (2 methods). Require {}:select, check the offered value and revision, and store an operation receipt.",
                feature.key
            );
            format!("{}Service", feature.camel())
        }
        View::Model => {
            match mode {
                ModelMode::View => println!(
                    "View only. Supply read and load (2 methods). Use --mode select or --mode edit for a new interactive model."
                ),
                ModelMode::Select => println!(
                    "Pick a part. Supply read, load and select (3 methods). Return selectedPart in each task result."
                ),
                ModelMode::Edit => println!(
                    "Edit a part. Supply read, load, select and save (4 methods). Replace the sample field. Only the view submits by default."
                ),
            }
            println!("Load a self-contained base64 GLB for the exact task revision.");
            if mode != ModelMode::View {
                println!(
                    "Require {}:edit on writes. Check the revision and store a receipt for each operation.",
                    feature.key
                );
            }
            format!("{}Service", feature.camel())
        }
        View::Form => {
            println!(
                "Edit the fields and supply read and save. Require {}:edit and store an operation receipt.",
                feature.key
            );
            format!("{}Service", feature.camel())
        }
    };
    println!(
        "Require {}:read and check ownership in the service.",
        feature.key
    );
    println!("\n  import {{ create{name}App }} from \"./{module}\";");
    if declared(&package, "@modelcontextprotocol/server") {
        println!("  import {{ registerWandApp }} from \"@wand/sdk/mcp\";");
        println!("\n  registerWandApp(server, create{name}App({argument}), resolveActor);");
        println!("\nCall before server.connect(). Resolve the current actor on every request.");
        println!("Include app.instructions alongside the existing server instructions.");
    } else {
        println!("  import {{ createMcpHandlerForApp }} from \"@wand/sdk/mcp\";");
        println!(
            "\n  const handler = createMcpHandlerForApp(create{name}App({argument}), {{ authenticate }});"
        );
        println!("\nMount the handler on your own authenticated HTTP route.");
    }
    println!(
        "For an existing Wand app, append {}Feature({argument}) to features.",
        feature.camel()
    );
    if options.skill {
        println!("Authoring guide at .agents/skills/wand-app/SKILL.md");
    } else {
        println!("Include --skill with wand add to install the optional coding agent guide.");
    }
    Ok(())
}
