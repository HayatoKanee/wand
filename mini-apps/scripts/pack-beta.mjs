import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { create } from "tar";
import {
  checksums,
  cliFile,
  cliFiles,
  platforms,
  releaseFiles,
  sdkFile,
  starterFile,
  version,
  verifyAssets,
} from "./beta-assets.mjs";
import { packInstallers } from "./pack-installers.mjs";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const updateLock = process.argv[2] === "--update-lock";
const lock = join(root, "scripts/starter/pnpm-lock.yaml");
const dest = resolve(
  (updateLock ? process.argv[3] : process.argv[2]) ??
    join(root, ".wand/release"),
);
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
    "src",
    "test",
    "widget",
    "tsconfig.json",
    "Dockerfile",
    ".dockerignore",
    "README.md",
    "AGENTS.md",
    "CLAUDE.md",
  ]) {
    const source = join(lunch, name);
    await cp(source, join(starter, name), {
      recursive: true,
      async filter(file) {
        const stat = await lstat(file);
        if (stat.isSymbolicLink())
          throw new Error("Unexpected symlink in the starter.");
        if (file === source) return true;
        if (basename(file).startsWith(".")) return false;
        return (
          stat.isDirectory() ||
          [".ts", ".tsx", ".html", ".css"].includes(extname(file))
        );
      },
    });
  }
  for (const file of ["SKILL.md", "agents/openai.yaml"]) {
    const skill = ".agents/skills/wand-app";
    await cp(join(root, skill, file), join(starter, skill, file));
  }
  await cp(join(root, "LICENSE"), join(starter, "LICENSE"));
  await cp(join(root, ".gitignore"), join(starter, ".gitignore"));
  await cp(join(root, ".node-version"), join(starter, ".node-version"));
  await mkdir(join(starter, "scripts"));
  await cp(
    join(root, "scripts/setup-local.mjs"),
    join(starter, "scripts/setup-local.mjs"),
  );
  const app = JSON.parse(await readFile(join(lunch, "package.json"), "utf8"));
  app.name = "wand-mini-app";
  app.version = version;
  const workspace = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  app.packageManager = workspace.packageManager;
  app.engines = workspace.engines;
  app.dependencies["@wand/sdk"] = "file:vendor/" + sdkFile;
  app.scripts.setup = "node scripts/setup-local.mjs standalone";
  await writeFile(
    join(starter, "package.json"),
    JSON.stringify(app, null, 2) + "\n",
  );
  const starterLock = join(starter, "pnpm-lock.yaml");
  if (updateLock) {
    pnpm(["install", "--lockfile-only", "--ignore-scripts"], starter);
  } else {
    await cp(lock, starterLock);
    const digest = createHash("sha512")
      .update(await readFile(join(assets, sdkFile)))
      .digest("base64");
    // A frozen install alone can reuse a cached file dependency after a local SDK edit.
    if (!(await readFile(starterLock, "utf8")).includes("sha512-" + digest))
      throw new Error(
        "The packed SDK changed. Run pnpm beta:lock and review the starter lockfile.",
      );
    pnpm(
      [
        "install",
        "--lockfile-only",
        "--frozen-lockfile",
        "--prefer-offline",
        "--ignore-scripts",
      ],
      starter,
    );
  }
  await create(
    {
      cwd: temp,
      file: join(assets, starterFile),
      gzip: { level: 9 },
      portable: true,
      mtime: new Date("2000-01-01T00:00:00Z"),
      onWriteEntry(entry) {
        entry.mode = entry.type === "Directory" ? 0o755 : 0o644;
      },
    },
    ["wand-mini-app"],
  );
  const binaries = process.env.WAND_CLI_DIR;
  if (!updateLock && binaries) {
    await cp(join(assets, sdkFile), join(temp, sdkFile));
    const dirs = await readdir(binaries);
    for (const platform of platforms) {
      const dir = "wand-cli-" + platform;
      if (!dirs.includes(dir)) {
        if (process.env.CI) throw Error(`Missing ${dir} in the release.`);
        continue;
      }
      const source = join(binaries, dir, "wand");
      if (!(await lstat(source)).isFile())
        throw Error("Expected a CLI executable.");
      await cp(source, join(temp, "wand"));
      await cp(join(root, "LICENSE"), join(temp, "LICENSE"));
      await create(
        {
          cwd: temp,
          file: join(assets, cliFile(platform)),
          gzip: { level: 9 },
          portable: true,
          mtime: new Date("2000-01-01T00:00:00Z"),
          onWriteEntry(entry) {
            entry.mode = entry.path === "wand" ? 0o755 : 0o644;
          },
        },
        ["wand", "LICENSE", sdkFile],
      );
    }
  }
  const native = await cliFiles(assets);
  for (const file of await cliFiles(dest))
    if (!native.includes(file))
      throw Error(
        "Use a clean release directory for a different set of CLI platforms.",
      );
  if (native.length) await packInstallers(assets, temp);
  await writeFile(join(assets, "SHA256SUMS"), await checksums(assets));
  await verifyAssets(assets);
  if (updateLock) await cp(starterLock, lock);
  for (const name of [...(await releaseFiles(assets)), "SHA256SUMS"])
    await rename(join(assets, name), join(dest, name));
  console.log(`Beta assets written to ${dest}`);
} finally {
  await rm(temp, { recursive: true, force: true });
  await rm(assets, { recursive: true, force: true });
}
