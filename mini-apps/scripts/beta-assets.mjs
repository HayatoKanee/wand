import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { list } from "tar";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import sdk from "../packages/wand/package.json" with { type: "json" };

if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(sdk.version))
  throw new Error("A beta version is required.");

export const version = sdk.version;
export const sdkFile = `wand-sdk-${version}.tgz`;
export const starterFile = `wand-mini-app-starter-${version}.tgz`;

export const platforms = ["linux-x64", "linux-arm64", "macos-arm64"];
export const installer = "install.sh";

export function npmPlatform(platform) {
  if (!platforms.includes(platform)) throw Error("Unsupported CLI platform.");
  return platform.replace("macos-", "darwin-");
}

export function npmFile(platform) {
  const suffix = platform ? "-" + npmPlatform(platform) : "";
  return `wand-cli${suffix}-${version}.tgz`;
}

export function cliFile(platform) {
  if (!platforms.includes(platform))
    throw new Error("Unsupported Wand platform.");
  return `wand-${platform}-${version}.tgz`;
}

export async function builtPlatforms(dir) {
  const files = await readdir(dir);
  return platforms.filter((platform) => files.includes(cliFile(platform)));
}

export async function cliFiles(dir) {
  return (await builtPlatforms(dir)).map(cliFile);
}

export async function releaseFiles(dir) {
  const native = await builtPlatforms(dir);
  const names = [sdkFile, starterFile, ...native.map(cliFile)];
  if (native.length) names.push(installer, ...native.map(npmFile), npmFile());
  return names;
}

export async function sha256(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

export async function checksums(dir) {
  const lines = [];
  for (const file of await releaseFiles(dir)) {
    const digest = await sha256(join(dir, file));
    lines.push(digest + "  " + file);
  }
  return lines.join("\n") + "\n";
}

export async function verifyAssets(dir) {
  const expected = await readFile(join(dir, "SHA256SUMS"), "utf8");
  if (expected !== (await checksums(dir)))
    throw new Error(`Unexpected checksums for Wand ${version}.`);
  const files = (file) =>
    execFileSync("tar", ["-tzf", join(dir, file)], { encoding: "utf8" })
      .trim()
      .split("\n");
  const sdk = await readFile(join(dir, sdkFile));
  const native = await builtPlatforms(dir);
  const optional = {};
  for (const platform of native) {
    const name = cliFile(platform);
    if (files(name).join("\n") !== ["wand", "LICENSE", sdkFile].join("\n"))
      throw new Error(`Unexpected CLI contents: ${name}`);
    if (!execFileSync("tar", ["-xOf", join(dir, name), sdkFile]).equals(sdk))
      throw new Error(`The CLI archive ${name} includes a different SDK.`);
    const [os, cpu] = npmPlatform(platform).split("-");
    const pkg = await verifyPackage(join(dir, npmFile(platform)), "wand", [
      sdkFile,
      starterFile,
    ]);
    assert.equal(pkg.name, "@wand/cli-" + npmPlatform(platform));
    assert.deepEqual(pkg.os, [os]);
    assert.deepEqual(pkg.cpu, [cpu]);
    optional[pkg.name] = version;
    for (const file of ["wand", sdkFile, starterFile]) {
      const bytes =
        file === "wand"
          ? member(join(dir, name), file)
          : await readFile(join(dir, file));
      assert(
        bytes.equals(member(join(dir, npmFile(platform)), "package/" + file)),
        "Different " + file + " in " + pkg.name,
      );
    }
  }
  if (native.length) {
    const pkg = await verifyPackage(join(dir, npmFile()), "cli.mjs", []);
    assert.equal(pkg.name, "@wand/cli");
    assert.deepEqual(pkg.bin, { wand: "cli.mjs" });
    assert.deepEqual(pkg.optionalDependencies, optional);
  }
  for (const path of files(sdkFile)) {
    if (
      /^package\/(?:dist\/preview|app\/|examples\/|tests?\/|widget\/)/.test(
        path,
      )
    )
      throw new Error(`Unexpected SDK module: ${path}`);
  }
  for (const path of files(starterFile)) {
    if (
      /^wand-mini-app\/(?:app\/|next\.config|\.env|\.wand\/|node_modules\/)/.test(
        path,
      )
    )
      throw new Error(`Unexpected starter file: ${path}`);
  }
  const embedded = execFileSync("tar", [
    "-xOf",
    join(dir, starterFile),
    "wand-mini-app/vendor/" + sdkFile,
  ]);
  if (!embedded.equals(sdk))
    throw new Error("The starter includes a different SDK.");
}

function member(archive, file) {
  return execFileSync("tar", ["-xOf", archive, file], {
    maxBuffer: 128 * 1024 * 1024,
  });
}

async function verifyPackage(file, executable, data) {
  const files = [];
  await list({
    file,
    strict: true,
    onEntry(entry) {
      assert.equal(entry.type, "File");
      assert.equal(
        entry.mode & 0o777,
        entry.path === "package/" + executable ? 0o755 : 0o644,
      );
      files.push(entry.path);
    },
  });
  assert.deepEqual(
    files.sort(),
    ["LICENSE", "package.json", executable, ...data]
      .map((name) => "package/" + name)
      .sort(),
  );
  const pkg = JSON.parse(member(file, "package/package.json"));
  assert.equal(pkg.version, version);
  assert.equal(pkg.scripts, undefined);
  return pkg;
}
