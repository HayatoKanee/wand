import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cp,
  mkdir,
  readFile,
  readdir,
  realpath,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import workspace from "../package.json" with { type: "json" };
import sdk from "../packages/wand/package.json" with { type: "json" };
import { sdkFile } from "./beta-assets.mjs";

export async function verifySdk(release, consumer, pnpm) {
  await mkdir(consumer);
  await cp(join(release, sdkFile), join(consumer, sdkFile));
  const entry = join(consumer, "index.ts");
  await cp(
    new URL("../tests/fixtures/sdk-consumer.ts", import.meta.url),
    entry,
  );
  const manifest = {
    name: "wand-sdk-consumer",
    private: true,
    type: "module",
    packageManager: workspace.packageManager,
    dependencies: { "@wand/sdk": "file:" + sdkFile, zod: sdk.dependencies.zod },
  };
  await writeFile(join(consumer, "package.json"), JSON.stringify(manifest));
  await pnpm(["install", "--ignore-scripts", "--prefer-offline"], consumer);
  const packageRoot = await realpath(join(consumer, "node_modules/@wand/sdk"));
  const installed = createRequire(join(packageRoot, "package.json"));
  const source = new URL("../packages/wand/", import.meta.url);
  const fixtureNames = async (dir) =>
    (await readdir(dir)).filter((name) => name.endsWith(".json")).sort();
  const fixtures = await fixtureNames(new URL("fixtures/", source));
  assert.deepEqual(
    await fixtureNames(join(packageRoot, "fixtures")),
    fixtures,
    "The installed SDK must carry the same profile fixtures.",
  );
  for (const file of [
    "profile.schema.json",
    ...fixtures.map((name) => `fixtures/${name}`),
  ]) {
    assert.deepEqual(
      await readFile(join(packageRoot, file)),
      await readFile(new URL(file, source)),
      `The installed SDK must include the original ${file}.`,
    );
  }
  for (const peer of [
    "react",
    "react-dom",
    "next",
    "three",
    "vite",
    "vite-plugin-singlefile",
  ]) {
    assert.throws(
      () => installed.resolve(peer),
      { code: "MODULE_NOT_FOUND" },
      `Unexpected runtime requirement: ${peer}`,
    );
  }
  await pnpm([
    "exec",
    "tsc",
    "--strict",
    "--noEmit",
    "--target",
    "ES2023",
    "--module",
    "NodeNext",
    "--resolveJsonModule",
    entry,
  ]);
  execFileSync(process.execPath, [entry], { cwd: consumer, stdio: "inherit" });
  console.log(
    "The SDK passed in a clean TypeScript project without React, Next.js, Three.js or Vite.",
  );
}
