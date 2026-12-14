import { execFileSync } from "node:child_process";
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

export function cliFile(platform) {
  if (!platforms.includes(platform))
    throw new Error("Unsupported Wand platform.");
  return `wand-${platform}-${version}.tgz`;
}

export async function cliFiles(dir) {
  const files = await readdir(dir);
  return platforms.map(cliFile).filter((name) => files.includes(name));
}

export async function checksums(dir) {
  const lines = [];
  for (const file of [sdkFile, starterFile, ...(await cliFiles(dir))]) {
    const digest = createHash("sha256")
      .update(await readFile(join(dir, file)))
      .digest("hex");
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
  for (const name of await cliFiles(dir)) {
    if (files(name).join("\n") !== ["wand", "LICENSE", sdkFile].join("\n"))
      throw new Error(`Unexpected CLI contents: ${name}`);
    if (!execFileSync("tar", ["-xOf", join(dir, name), sdkFile]).equals(sdk))
      throw new Error(`The CLI archive ${name} includes a different SDK.`);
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
