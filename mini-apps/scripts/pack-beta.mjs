import { execFileSync } from "node:child_process";
import { packStarter } from "./pack-starter.mjs";
import { create } from "tar";
import {
  checksums,
  cliFile,
  cliFiles,
  platforms,
  releaseFiles,
  sdkFile,
  starterFile,
  verifyAssets,
} from "./beta-assets.mjs";
import { packInstallers } from "./pack-installers.mjs";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const updateLock = process.argv[2] === "--update-lock";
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
  const locks = await packStarter({ starter, assets, pnpm, updateLock });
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
  for (const [generated, file] of locks) await cp(generated, file);
  for (const name of [...(await releaseFiles(assets)), "SHA256SUMS"])
    await rename(join(assets, name), join(dest, name));
  console.log(`Beta assets written to ${dest}`);
} finally {
  await rm(temp, { recursive: true, force: true });
  await rm(assets, { recursive: true, force: true });
}
