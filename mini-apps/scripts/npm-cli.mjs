#!/usr/bin/env node
// npm installs just the optional package for this OS and CPU. Launch the
// actual executable so the Rust CLI can locate its sibling SDK and starter.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const { version, optionalDependencies } = require("./package.json");
const platform = process.platform + "-" + process.arch;
const name = "@wand/cli-" + platform;

function executable() {
  if (!Object.hasOwn(optionalDependencies, name))
    throw Error("This Wand release does not support " + platform);
  const manifest = require.resolve(name + "/package.json");
  const installed = require(manifest);
  if (installed.name !== name || installed.version !== version)
    throw Error("Expected " + name + "@" + version);
  return join(dirname(manifest), "wand");
}

function launch() {
  const args = process.argv.slice(2);
  if (
    args[0] === "init" &&
    !args.includes("--no-install") &&
    !args.includes("--pin-cli")
  )
    args.splice(1, 0, "--pin-cli");

  const child = spawn(executable(), args, { stdio: "inherit" });
  // A host may terminate the launcher instead of its process group.
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
  const forward = (signal) => child.kill(signal);
  for (const signal of signals) process.on(signal, forward);
  child.on("error", report);
  child.on("close", (code, signal) => {
    for (const sig of signals) process.off(sig, forward);
    if (signal) process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
}

function report(error) {
  const message =
    error.code === "MODULE_NOT_FOUND" || error.code === "ENOENT"
      ? "Missing " +
        name +
        "@" +
        version +
        ". Reinstall with optional dependencies enabled."
      : error.message;
  console.error("wand: " + message);
  process.exitCode = 1;
}

try {
  launch();
} catch (error) {
  report(error);
}
