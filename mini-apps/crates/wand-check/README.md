# wand-check

This Rust CLI validates a Wand profile 0.1 manifest. The build embeds the [published JSON Schema](../../packages/wand/profile.schema.json). The binary reads the manifest locally and needs no Node installation or server connection.

From the mini-app workspace, use Rust 1.92 or later.

```sh
cargo build --locked --manifest-path crates/wand-check/Cargo.toml
target/debug/wand-check packages/wand/fixtures/valid.json
cargo test --locked --manifest-path crates/wand-check/Cargo.toml
```

To see a semantic error, run `target/debug/wand-check packages/wand/fixtures/invalid-write-resume.json`. The command exits with status 1 and explains that a task must resume through a read.

To check a running lunch app, pipe its manifest to the CLI with `curl -fsS http://127.0.0.1:3000/api/profile | target/debug/wand-check -`. The [deployment test](../../scripts/test-container.mjs) feeds this CLI the manifest after each deployment and restart. An invalid profile stops the test before any tool call. Pass a file path or `-` for stdin. A valid manifest exits with status 0. Invalid JSON, an invalid manifest or an unreadable input exits with status 1 and a diagnostic on stderr.

The first pass checks structure. The second checks that each entry references an existing view, has its own launch action, lists only known actions including its launch, and resumes through an allowed read that requires no approval. The CLI treats tool schemas as data. It never calls tools or evaluates whether a product server enforces its permissions. [Profile and fixtures](../../docs/mini-app-profile.md)
