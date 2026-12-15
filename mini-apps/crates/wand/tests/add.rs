use flate2::{Compression, write::GzEncoder};
use std::{
    fs,
    path::PathBuf,
    process::{Command, Output},
};
use uuid::Uuid;

struct Project(PathBuf);

impl Project {
    fn new(package: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("wand-add-{}", Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("package.json"), package).unwrap();
        Self(dir)
    }

    fn add(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_wand"))
            .arg("add")
            .arg("--dir")
            .arg(&self.0)
            .args(args)
            .env_remove("WAND_IDENTITIES")
            .output()
            .unwrap()
    }

    fn rejected(&self, args: &[&str], reason: &str) {
        let output = self.add(args);
        let error = String::from_utf8_lossy(&output.stderr);
        assert!(
            !output.status.success() && error.contains(reason),
            "{args:?} {error}"
        );
    }

    // An SDK-shaped manifest is enough to plan an install without running it.
    fn sdk(&self, version: &str) -> PathBuf {
        let path = self.0.join("sdk.tgz");
        let file = fs::File::create(&path).unwrap();
        let mut tar = tar::Builder::new(GzEncoder::new(file, Compression::fast()));
        let data = serde_json::to_vec(&serde_json::json!({
            "name": "@wand/sdk",
            "version": version,
            "exports": { "./summary": "./summary.js", "./mcp": "./mcp.js" }
        }))
        .unwrap();
        let mut header = tar::Header::new_gnu();
        header.set_size(data.len() as u64);
        header.set_mode(0o644);
        header.set_cksum();
        tar.append_data(&mut header, "package/package.json", data.as_slice())
            .unwrap();
        tar.into_inner().unwrap().finish().unwrap();
        path
    }
}

impl Drop for Project {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn dry_run_and_offline_generation_do_not_modify_the_product() {
    let manifest = r#"{"name":"shop","type":"module","scripts":{"start":"custom"}}"#;
    let project = Project::new(manifest);
    let root = &project.0;
    fs::create_dir(root.join("src")).unwrap();
    let plan = project.add(&["order-times", "--dry-run", "--no-install"]);
    assert!(plan.status.success());
    assert!(String::from_utf8_lossy(&plan.stdout).contains("src/wand/order-times.ts"));
    assert!(!root.join("src/wand").exists() && !root.join("test").exists());
    for name in ["order-times", "order_times"] {
        let result = project.add(&[name, "--no-install"]);
        assert!(result.status.success());
    }
    let source = fs::read_to_string(root.join("src/wand/order-times.ts")).unwrap();
    assert!(source.contains("createOrderTimesApp"));
    assert!(source.contains("order_times:read"));
    assert!(root.join("test/wand/order-times.test.mjs").is_file());
    assert_eq!(
        fs::read_to_string(root.join("package.json")).unwrap(),
        manifest
    );
    assert!(!root.join("pnpm-lock.yaml").exists());
}

#[test]
fn built_in_views_generate_a_service_boundary_and_never_replace_another_view() {
    let project = Project::new(r#"{"type":"module"}"#);
    let root = &project.0;
    for (name, view, factory) in [
        ("draft", "form", "defineForm"),
        ("lamp", "model", "defineModel"),
    ] {
        let args = [name, "--view", view, "--no-install"];
        for _ in 0..2 {
            let result = project.add(&args);
            assert!(result.status.success(), "{result:?}");
        }
        let path = root.join(format!("wand/{name}.ts"));
        let source = fs::read_to_string(&path).unwrap();
        assert!(source.contains(factory));
        assert!(!source.contains("{{"));
        assert!(root.join(format!("test/wand/{name}.test.mjs")).is_file());
        project.rejected(&[name, "--no-install"], "refusing to overwrite");
        assert_eq!(fs::read_to_string(path).unwrap(), source);
    }
    assert!(!root.join("widget").exists());
}

#[test]
fn missing_view_exports_fail_before_creating_files() {
    let project = Project::new(r#"{"dependencies":{"@wand/sdk":"workspace:*"}}"#);
    let existing = project.0.join("node_modules/@wand/sdk");
    fs::create_dir_all(&existing).unwrap();
    fs::write(
        existing.join("package.json"),
        r#"{"exports":{"./summary":"./summary.js"}}"#,
    )
    .unwrap();
    project.rejected(&["lamp", "--view", "model"], "./model");
    let archive = project.sdk(env!("CARGO_PKG_VERSION"));
    project.rejected(
        &[
            "draft",
            "--view",
            "form",
            "--sdk",
            archive.to_str().unwrap(),
        ],
        "./form",
    );
    for entry in ["wand", "test", "vendor"] {
        assert!(!project.0.join(entry).exists());
    }
}

#[test]
fn default_feature_is_esm_in_a_commonjs_package() {
    let project = Project::new(r#"{"type":"commonjs","dependencies":{"@wand/sdk":"workspace:*"}}"#);
    let result = project.add(&[]);
    assert!(result.status.success());
    assert!(project.0.join("wand/status.mts").is_file());
    let test = fs::read_to_string(project.0.join("test/wand/status.test.mjs")).unwrap();
    assert!(test.contains("../../wand/status.mts"));
}

#[test]
fn errors_leave_an_edited_or_conflicting_project_alone() {
    let project = Project::new("{}");
    let root = &project.0;
    fs::create_dir_all(root.join("test/wand")).unwrap();
    let test = root.join("test/wand/orders.test.mjs");
    fs::write(&test, "original test").unwrap();
    project.rejected(&["orders", "--no-install"], "refusing to overwrite");
    assert!(!root.join("wand").exists());
    assert_eq!(fs::read_to_string(&test).unwrap(), "original test");
    fs::remove_file(test).unwrap();
    assert!(project.add(&["orders", "--no-install"]).status.success());
    let app = root.join("wand/orders.mts");
    fs::write(&app, "edited").unwrap();
    project.rejected(&["orders", "--no-install"], "refusing to overwrite");
    assert_eq!(fs::read_to_string(app).unwrap(), "edited");
}

#[test]
fn invalid_inputs_never_create_a_feature() {
    let project = Project::new("{}");
    for name in [
        "../shop",
        "camelCase",
        "foo--bar",
        "3d",
        "a.b",
        "_bad",
        "foo/../bar",
        &"a".repeat(60),
    ] {
        project.rejected(&[name, "--no-install"], "lowercase");
    }
    project.rejected(
        &["orders", "--sdk", "missing-archive.tgz"],
        "open missing-archive.tgz",
    );
    fs::write(project.0.join("package.json"), "[]").unwrap();
    project.rejected(&["orders", "--no-install"], "must contain an object");
    fs::remove_file(project.0.join("package.json")).unwrap();
    project.rejected(&["orders", "--no-install"], "existing package");
    assert_eq!(fs::read_dir(&project.0).unwrap().count(), 0);
}

#[test]
fn plans_a_workspace_install_without_running_the_package_manager() {
    let project = Project::new(r#"{"type":"module"}"#);
    let root = &project.0;
    let archive = project.sdk(env!("CARGO_PKG_VERSION"));
    let member = root.join("apps/shop");
    fs::create_dir_all(&member).unwrap();
    fs::write(member.join("package.json"), r#"{"name":"shop"}"#).unwrap();
    fs::write(
        root.join("package.json"),
        r#"{"workspaces":["apps/*"],"packageManager":"npm@11.0.0"}"#,
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_wand"))
        .args(["add", "--dir"])
        .arg(&member)
        .args(["--dry-run", "--sdk"])
        .arg(archive)
        .output()
        .unwrap();
    assert!(output.status.success());
    let plan = String::from_utf8_lossy(&output.stdout);
    assert!(plan.contains("Would install  npm install --ignore-scripts"));
    assert_eq!(fs::read_dir(member).unwrap().count(), 1);
}

#[test]
fn checks_the_archive_and_manager_before_generating_files() {
    let project = Project::new("{}");
    let root = &project.0;
    let path = project.sdk("0.0.0");
    let args = ["orders", "--sdk", path.to_str().unwrap()];
    project.rejected(&args, "matching @wand/sdk");
    project.sdk(env!("CARGO_PKG_VERSION"));
    fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
    fs::write(root.join("yarn.lock"), "").unwrap();
    project.rejected(&args, "multiple package manager lockfiles");
    fs::remove_file(root.join("pnpm-lock.yaml")).unwrap();
    project.rejected(&args, "--no-install");
    assert!(!root.join("wand").exists() && !root.join("vendor").exists());
    let result = project.add(&[args[0], args[1], args[2], "--no-install"]);
    assert!(result.status.success());
    let vendor = root.join(format!("vendor/wand-sdk-{}.tgz", env!("CARGO_PKG_VERSION")));
    assert_eq!(fs::read(&vendor).unwrap(), fs::read(&path).unwrap());
    assert_eq!(fs::read_to_string(root.join("package.json")).unwrap(), "{}");
    fs::write(vendor, "different archive").unwrap();
    project.rejected(
        &["returns", args[1], args[2], "--no-install"],
        "refusing to overwrite",
    );
    assert!(!root.join("wand/returns.mts").exists());
}

#[test]
fn older_sdk_requires_an_explicit_upgrade_or_manual_install() {
    let project = Project::new(r#"{"dependencies":{"@wand/sdk":"0.0.0"}}"#);
    let sdk = project.0.join("node_modules/@wand/sdk");
    fs::create_dir_all(&sdk).unwrap();
    fs::write(sdk.join("package.json"), r#"{"exports":{}}"#).unwrap();
    project.rejected(&["orders"], "Use --sdk");
    fs::write(
        sdk.join("package.json"),
        r#"{"version":"0.1.0-beta.9","exports":{"./model":"./model.js"}}"#,
    )
    .unwrap();
    project.rejected(
        &["lamp", "--view", "model", "--mode", "edit"],
        "matching SDK",
    );
    assert!(!project.0.join("wand").exists());
    assert!(project.add(&["orders", "--no-install"]).status.success());
}

#[cfg(unix)]
#[test]
fn refuses_a_symlinked_output_directory() {
    let project = Project::new("{}");
    let other = Project::new("{}");
    std::os::unix::fs::symlink(&other.0, project.0.join("wand")).unwrap();
    project.rejected(&["orders", "--no-install"], "symlink");
    assert!(!other.0.join("orders.mts").exists());
    assert!(!project.0.join("test").exists());
}
#[test]
fn choice_creates_a_scoped_handoff_without_a_widget_or_model() {
    let project = Project::new(r#"{"type":"module"}"#);
    let args = ["lunch-menu", "--view", "choice", "--no-install"];
    let dry = project.add(&[
        "lunch-menu",
        "--view",
        "choice",
        "--dry-run",
        "--no-install",
    ]);
    assert!(dry.status.success(), "{dry:?}");
    assert!(!project.0.join("wand").exists());
    let result = project.add(&args);
    assert!(result.status.success(), "{result:?}");
    let output = String::from_utf8_lossy(&result.stdout);
    assert!(output.contains("read and select") && output.contains("lunch_menu:select"));
    assert!(output.contains("createLunchMenuApp(lunchMenuService)"));
    let source = fs::read_to_string(project.0.join("wand/lunch-menu.ts")).unwrap();
    assert!(source.contains("@wand/sdk/choice") && source.contains("lunchMenuFeature"));
    assert!(!source.contains("{{") && !project.0.join("widget").exists());
    assert!(project.0.join("test/wand/lunch-menu.test.mjs").is_file());
    assert!(project.add(&args).status.success());
    project.rejected(
        &["lunch-menu", "--view", "form", "--no-install"],
        "refusing to overwrite",
    );
}

#[test]
fn choice_checks_tool_length_and_sdk_support_before_writing() {
    let project = Project::new(r#"{"dependencies":{"@wand/sdk":"0.1.0-beta.10"}}"#);
    project.rejected(&[&"x".repeat(58), "--view", "choice", "--no-install"], "57");
    project.rejected(
        &[
            "meals",
            "--view",
            "choice",
            "--mode",
            "select",
            "--no-install",
        ],
        "--view model",
    );
    let sdk = project.0.join("node_modules/@wand/sdk");
    fs::create_dir_all(&sdk).unwrap();
    fs::write(
        sdk.join("package.json"),
        r#"{"exports":{"./form":"./form.js"}}"#,
    )
    .unwrap();
    project.rejected(&["meals", "--view", "choice"], "./choice");
    assert!(!project.0.join("wand").exists() && !project.0.join("test").exists());
    assert!(
        project
            .add(&[&"x".repeat(57), "--view", "choice", "--no-install"])
            .status
            .success()
    );
}

#[test]
fn model_modes_and_author_guidance_are_explicit_and_do_not_replace_user_files() {
    for (mode, select, edit) in [
        ("view", false, false),
        ("select", true, false),
        ("edit", true, true),
    ] {
        let project = Project::new(r#"{"type":"module"}"#);
        let args = [
            "sample-lamp",
            "--view",
            "model",
            "--mode",
            mode,
            "--no-install",
        ];
        let result = project.add(&args);
        assert!(result.status.success(), "{result:?}");
        let stdout = String::from_utf8_lossy(&result.stdout);
        assert!(stdout.contains("--skill") && stdout.contains("read") && stdout.contains("load"));
        let source = fs::read_to_string(project.0.join("wand/sample-lamp.ts")).unwrap();
        assert_eq!(source.contains("service.select("), select);
        assert_eq!(source.contains("service.save("), edit);
        assert_eq!(source.contains("visibility: \"app\""), edit);
        assert!(!source.contains("{{"));
        assert!(!project.0.join(".agents").exists());
        if mode == "view" {
            assert!(
                project
                    .add(&["sample-lamp", "--view", "model", "--no-install"])
                    .status
                    .success()
            );
        }
    }
    let project = Project::new("{}");
    let skill = project.0.join(".agents/skills/wand-app/SKILL.md");
    project.rejected(
        &["draft", "--view", "form", "--mode", "edit", "--no-install"],
        "--view model",
    );
    project.rejected(
        &[
            &"x".repeat(58),
            "--view",
            "model",
            "--mode",
            "select",
            "--no-install",
        ],
        "57",
    );
    assert!(!project.0.join("wand").exists());
    let args = ["guide", "--no-install", "--skill"];
    assert!(
        project
            .add(&["guide", "--skill", "--dry-run", "--no-install"])
            .status
            .success()
    );
    assert!(!skill.exists());
    assert!(project.add(&args).status.success());
    assert_eq!(
        fs::read_to_string(&skill).unwrap(),
        include_str!("../../../.agents/skills/wand-app/SKILL.md")
    );
    assert!(skill.with_file_name("agents").join("openai.yaml").is_file());
    fs::write(&skill, "Product instructions").unwrap();
    project.rejected(
        &["second", "--skill", "--no-install"],
        "refusing to overwrite",
    );
    assert_eq!(fs::read_to_string(&skill).unwrap(), "Product instructions");
    assert!(!project.0.join("wand/second.mts").exists());
}
