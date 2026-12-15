import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { create, extract } from "tar";
import workspace from "../package.json" with { type: "json" };
import {
  cliFile,
  installer,
  npmFile,
  npmPlatform,
  platforms,
  sha256,
  starterFile,
  version,
} from "./beta-assets.mjs";

async function pack(dir, file, manifest, executable) {
  const pkg = {
    ...manifest,
    version,
    license: "MIT",
    repository: {
      type: "git",
      url: "git+https://github.com/HayatoKanee/wand.git",
      directory: "mini-apps",
    },
    publishConfig: { access: "public", tag: "beta" },
  };
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify(pkg, null, 2) + "\n",
  );
  await create(
    {
      cwd: dir,
      file,
      prefix: "package",
      gzip: { level: 9 },
      portable: true,
      mtime: new Date("2000-01-01T00:00:00Z"),
      onWriteEntry(entry) {
        entry.mode = entry.path === executable ? 0o755 : 0o644;
      },
    },
    (await readdir(dir)).sort(),
  );
}

export async function packInstallers(assets, temp) {
  const files = await readdir(assets);
  const starter = join(assets, starterFile);
  // Pin the downloaded bytes in the versioned script. The client never
  // needs to parse a release API response or trust a second checksum URL.
  let script = (
    await readFile(new URL("./install.sh.in", import.meta.url), "utf8")
  )
    .replace("@VERSION@", version)
    .replace("@STARTER@", await sha256(starter));
  const optionalDependencies = {};
  for (const platform of platforms) {
    const file = join(assets, cliFile(platform));
    const present = files.includes(cliFile(platform));
    script = script.replace(
      "@" + platform + "@",
      present ? await sha256(file) : "",
    );
    if (!present) continue;

    const [os, cpu] = npmPlatform(platform).split("-");
    const name = "@wand/cli-" + npmPlatform(platform);
    const dir = join(temp, platform);
    await mkdir(dir);
    await extract({ file, cwd: dir, strict: true });
    await cp(starter, join(dir, starterFile));
    await pack(
      dir,
      join(assets, npmFile(platform)),
      {
        name,
        os: [os],
        cpu: [cpu],
        description: "Native Wand CLI for " + platform,
      },
      "wand",
    );
    optionalDependencies[name] = version;
  }

  const launcher = join(temp, "launcher");
  await mkdir(launcher);
  await cp(
    new URL("./npm-cli.mjs", import.meta.url),
    join(launcher, "cli.mjs"),
  );
  await cp(new URL("../LICENSE", import.meta.url), join(launcher, "LICENSE"));
  await pack(
    launcher,
    join(assets, npmFile()),
    {
      name: "@wand/cli",
      description: "Build and run TypeScript MCP Apps with Wand",
      engines: workspace.engines,
      bin: { wand: "cli.mjs" },
      optionalDependencies,
    },
    "cli.mjs",
  );
  await writeFile(join(assets, installer), script, { mode: 0o755 });
}
