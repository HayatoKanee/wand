import { cp, lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { sdkFile, version } from "./beta-assets.mjs";
import workspace from "../package.json" with { type: "json" };
import lunch from "../examples/lunch/package.json" with { type: "json" };

const root = fileURLToPath(new URL("..", import.meta.url));
const example = join(root, "examples/lunch");
const templates = join(root, "scripts/starter");

async function copySources(source, destination) {
  await cp(source, destination, {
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

function manifest(minimal) {
  const { scripts, dependencies, devDependencies } = lunch;
  const common = {
    name: "wand-mini-app",
    version,
    private: true,
    type: "module",
    packageManager: workspace.packageManager,
    engines: workspace.engines,
  };
  const sdk = "file:vendor/" + sdkFile;
  if (!minimal)
    return {
      ...common,
      scripts: { ...scripts, setup: "node scripts/setup-local.mjs standalone" },
      dependencies: { ...dependencies, "@wand/sdk": sdk },
      devDependencies,
    };
  return {
    ...common,
    scripts: {
      dev: scripts.dev,
      build: scripts.build,
      start: scripts.start,
      "build:app": scripts["build:app"],
      typecheck: scripts.typecheck,
      setup: "node scripts/setup-local.mjs standalone status:read",
      test: "wand build && node --test",
      verify: "pnpm test",
    },
    dependencies: { "@wand/sdk": sdk },
    devDependencies: {
      "@modelcontextprotocol/client":
        dependencies["@modelcontextprotocol/client"],
      "@types/node": devDependencies["@types/node"],
      rolldown: devDependencies.rolldown,
      typescript: devDependencies.typescript,
    },
  };
}

// Assemble two independently installable projects. Only one SDK tarball
// lives in the archive. The CLI selects a project before extracting it.
export async function packStarter({ starter, assets, pnpm, updateLock }) {
  const archive = join(assets, sdkFile);
  const digest = createHash("sha512")
    .update(await readFile(archive))
    .digest("base64");
  const minimalRoot = join(starter, ".templates/minimal");
  const locks = [];
  for (const dest of [starter, minimalRoot]) {
    const minimal = dest === minimalRoot;
    const source = minimal ? join(templates, "minimal") : example;
    await mkdir(join(dest, "vendor"), { recursive: true });
    await cp(archive, join(dest, "vendor", sdkFile));
    for (const name of [
      "src",
      "test",
      "Dockerfile",
      ".dockerignore",
      "README.md",
      "AGENTS.md",
    ])
      await copySources(join(source, name), join(dest, name));
    for (const name of ["CLAUDE.md", "tsconfig.json"])
      await cp(join(example, name), join(dest, name));
    if (minimal) {
      for (const name of ["catalog.ts", "server.ts"])
        await cp(join(example, "test", name), join(dest, "scripts", name));
    } else await copySources(join(example, "widget"), join(dest, "widget"));
    for (const name of [
      "LICENSE",
      ".gitignore",
      ".node-version",
      "scripts/setup-local.mjs",
      ".agents/skills/wand-app/SKILL.md",
      ".agents/skills/wand-app/agents/openai.yaml",
    ])
      await cp(join(root, name), join(dest, name));
    await writeFile(
      join(dest, "package.json"),
      JSON.stringify(manifest(minimal), null, 2) + "\n",
    );

    const lock = join(templates, minimal ? "minimal" : "", "pnpm-lock.yaml");
    const generated = join(dest, "pnpm-lock.yaml");
    if (updateLock) {
      pnpm(["install", "--lockfile-only", "--ignore-scripts"], dest);
      locks.push([generated, lock]);
    } else {
      await cp(lock, generated);
      // A file dependency can be cached even after its contents change.
      if (!(await readFile(generated, "utf8")).includes("sha512-" + digest))
        throw new Error(
          "The packed SDK changed. Run pnpm beta:lock and review both starter lockfiles.",
        );
      pnpm(
        [
          "install",
          "--lockfile-only",
          "--frozen-lockfile",
          "--prefer-offline",
          "--ignore-scripts",
        ],
        dest,
      );
    }
  }
  await rm(join(minimalRoot, "vendor"), { recursive: true });
  return locks;
}
