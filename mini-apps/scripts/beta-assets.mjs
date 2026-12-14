import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sdk from "../packages/wand/package.json" with { type: "json" };

if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(sdk.version))
  throw new Error("A beta version is required.");

export const version = sdk.version;
export const sdkFile = `wand-sdk-${version}.tgz`;
export const starterFile = `wand-mini-app-starter-${version}.tgz`;

export async function checksums(dir) {
  const lines = [];
  for (const file of [sdkFile, starterFile]) {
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
    throw new Error(`Expected both checksums for Wand ${version}.`);
  const files = (file) =>
    execFileSync("tar", ["-tzf", join(dir, file)], { encoding: "utf8" })
      .trim()
      .split("\n");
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
      path.startsWith("wand-mini-app/app/") &&
      !path.endsWith("/") &&
      !/^wand-mini-app\/app\/api\/(mcp|profile)\/route\.ts$/.test(path)
    )
      throw new Error(`Unexpected starter route: ${path}`);
  }
  const embedded = execFileSync("tar", [
    "-xOf",
    join(dir, starterFile),
    "wand-mini-app/vendor/" + sdkFile,
  ]);
  if (!embedded.equals(await readFile(join(dir, sdkFile))))
    throw new Error("The starter includes a different SDK.");
}
