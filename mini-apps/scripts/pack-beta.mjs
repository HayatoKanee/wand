import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dest = resolve(process.argv[2] ?? join(root, ".wand/release"));
const sdk = JSON.parse(
  await readFile(join(root, "packages/wand/package.json"), "utf8"),
);
if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(sdk.version))
  throw new Error("A beta version is required.");
const sdkFile = `wand-sdk-${sdk.version}.tgz`;
const starterFile = `wand-mini-app-starter-${sdk.version}.tgz`;
await mkdir(dest, { recursive: true });
const temp = await mkdtemp(join(tmpdir(), "wand-package-"));
const starter = join(temp, "wand-mini-app");
const assets = await mkdtemp(join(dest, ".pack-"));
function pnpm(args, cwd = root) {
  execFileSync("pnpm", args, { cwd, stdio: "inherit" });
}
try {
  pnpm(["--filter", "@wand/sdk", "build"]);
  pnpm([
    "--filter",
    "@wand/sdk",
    "exec",
    "node",
    "scripts/schema.mjs",
    "--check",
  ]);
  pnpm(["--filter", "@wand/sdk", "pack", "--pack-destination", assets]);
  await mkdir(join(starter, "vendor"), { recursive: true });
  await cp(join(assets, sdkFile), join(starter, "vendor", sdkFile));
  const lunch = join(root, "examples/lunch");
  for (const name of [
    "app",
    "src",
    "test",
    "widget",
    "tsconfig.json",
    "next.config.ts",
    "vite.config.ts",
    "Dockerfile",
    ".dockerignore",
    "README.md",
    "AGENTS.md",
    "CLAUDE.md",
  ]) {
    await cp(join(lunch, name), join(starter, name), { recursive: true });
  }
  await cp(join(root, "LICENSE"), join(starter, "LICENSE"));
  await cp(join(root, ".gitignore"), join(starter, ".gitignore"));
  await mkdir(join(starter, "scripts"));
  await cp(
    join(root, "scripts/setup-local.mjs"),
    join(starter, "scripts/setup-local.mjs"),
  );
  const app = JSON.parse(await readFile(join(lunch, "package.json"), "utf8"));
  app.name = "wand-mini-app";
  app.version = sdk.version;
  app.packageManager = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  ).packageManager;
  app.dependencies["@wand/sdk"] = "file:vendor/" + sdkFile;
  app.scripts.setup = "node scripts/setup-local.mjs standalone";
  await writeFile(
    join(starter, "package.json"),
    JSON.stringify(app, null, 2) + "\n",
  );
  pnpm(
    ["install", "--lockfile-only", "--ignore-scripts", "--prefer-offline"],
    starter,
  );
  execFileSync("tar", [
    "-czf",
    join(assets, starterFile),
    "-C",
    temp,
    "wand-mini-app",
  ]);
  const sums = [];
  for (const name of [sdkFile, starterFile]) {
    const hash = createHash("sha256")
      .update(await readFile(join(assets, name)))
      .digest("hex");
    sums.push(hash + "  " + name);
  }
  await writeFile(join(assets, "SHA256SUMS"), sums.join("\n") + "\n");
  for (const name of [sdkFile, starterFile, "SHA256SUMS"])
    await rename(join(assets, name), join(dest, name));
  console.log(`Beta assets written to ${dest}`);
} finally {
  await rm(temp, { recursive: true, force: true });
  await rm(assets, { recursive: true, force: true });
}
