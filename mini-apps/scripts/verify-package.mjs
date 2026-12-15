import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cp, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { startCatalog } from "../tests/fixtures/catalog.mjs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  sdkFile as tarball,
  starterFile as starter,
  verifyAssets,
} from "./beta-assets.mjs";
import { verifyAdd } from "./verify-add.mjs";
import { verifySdk } from "./verify-sdk.mjs";
import { testModel } from "../tests/fixtures/model.mjs";
import { renamePickupView } from "./rename-pickup-view.mjs";
import products from "../tests/fixtures/products/package.json" with { type: "json" };
import workspace from "../package.json" with { type: "json" };

const root = fileURLToPath(new URL("..", import.meta.url));
const comparison = process.argv.includes("--compare-pickups");
const temporary = await mkdtemp(join(tmpdir(), "wand-consumer-"));

function pnpm(args, cwd = root, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn("pnpm", args, { cwd, env, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0
        ? resolve()
        : reject(
            new Error(`pnpm ${args.join(" ")} exited with ${code ?? signal}`),
          ),
    );
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const { port } = socket.address();
      socket.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function verifyBuildFailure(binary, cwd) {
  const source = join(cwd, "src/server/app.ts");
  const output = join(cwd, ".wand/app.wand");
  const original = await readFile(source, "utf8");
  const bundle = await readFile(output);
  try {
    await writeFile(source, 'import "node:fs";\n' + original);
    assert.throws(
      () => execFileSync(binary, ["build"], { cwd, stdio: "pipe" }),
      (error) =>
        /node:fs is unavailable in Wand/.test(error.stdout + error.stderr),
      "Portable app code should reject Node-only imports.",
    );
    assert.ok(
      bundle.equals(await readFile(output)),
      "A failed build replaced the last working app.",
    );
  } finally {
    await writeFile(source, original);
  }
}

try {
  const release = process.env.WAND_TEST_RELEASE_DIR ?? temporary;
  if (!process.env.WAND_TEST_RELEASE_DIR) await pnpm(["beta:pack", release]);
  await verifyAssets(release);
  const binary = process.env.WAND_BINARY ?? join(root, "target/debug/wand");
  if (!process.env.WAND_BINARY)
    execFileSync("cargo", ["build", "--locked", "-p", "wand"], {
      cwd: root,
      stdio: "inherit",
    });
  const nativeEnv = {
    ...process.env,
    PATH: dirname(binary) + delimiter + process.env.PATH,
  };
  if (!comparison) {
    await verifySdk(release, join(temporary, "sdk-only"), pnpm);
    await verifyAdd(release, binary, join(temporary, "add"), pnpm);
    const repeat = join(temporary, "repacked");
    await pnpm(["beta:pack", repeat]);
    // verifyAssets checks the downloaded bytes. Different zlib builds can encode
    // the same tar stream differently, so compare every byte inside the gzip layer.
    for (const file of [tarball, starter]) {
      const unpack = async (dir) => gunzipSync(await readFile(join(dir, file)));
      const expected = await unpack(release);
      assert.ok(
        expected.equals(await unpack(repeat)),
        `Repacking changed the contents of ${file}.`,
      );
    }
  }
  const generated = new Set([
    ".next",
    ".wand",
    "node_modules",
    "next-env.d.ts",
    "tsconfig.tsbuildinfo",
  ]);
  const catalog = comparison ? undefined : await startCatalog();
  try {
    const suites = comparison
      ? [
          ["wand", "examples/lunch"],
          ["mcp-use", "examples/lunch"],
        ]
      : [
          ["interactions", "examples/lunch"],
          ["lunch", "examples/lunch"],
          ["next", "examples/lunch"],
          ["products", "tests/fixtures/products"],
        ];
    for (const [suite, source] of suites) {
      const starterApp = suite !== "products";
      const native = suite === "lunch" || suite === "interactions";
      const started = performance.now();
      const consumer = join(temporary, suite);
      if (starterApp) {
        execFileSync(
          binary,
          [
            "init",
            consumer,
            "--starter",
            join(release, starter),
            ...(suite === "interactions" ? ["--template", "minimal"] : []),
          ],
          { stdio: "inherit" },
        );
        const skill = ".agents/skills/wand-app/SKILL.md";
        assert.equal(
          await readFile(join(consumer, skill), "utf8"),
          await readFile(join(root, skill), "utf8"),
        );
        assert.equal(
          await readFile(join(consumer, ".node-version"), "utf8"),
          await readFile(join(root, ".node-version"), "utf8"),
        );
        const starterPackage = JSON.parse(
          await readFile(join(consumer, "package.json"), "utf8"),
        );
        assert.equal(starterPackage.dependencies.next, undefined);
        assert.deepEqual(starterPackage.engines, workspace.engines);
        assert.equal(starterPackage.packageManager, workspace.packageManager);
        await pnpm(
          [
            "install",
            "--frozen-lockfile",
            "--ignore-scripts",
            "--prefer-offline",
          ],
          consumer,
        );
        if (suite === "interactions") {
          for (const file of [
            "widget",
            "node_modules/react",
            "node_modules/vite",
            "src/pickup",
          ])
            await assert.rejects(stat(join(consumer, file)), {
              code: "ENOENT",
            });
          await pnpm(["verify"], consumer, nativeEnv);
          const profile = () =>
            JSON.parse(
              execFileSync(binary, ["inspect", "--profile"], {
                cwd: consumer,
                encoding: "utf8",
              }),
            );
          assert.deepEqual(Object.keys(profile().actions).sort(), [
            "open_status",
            "read_status",
          ]);
          // Replace all sample code. The same tests must still discover every view.
          execFileSync(binary, ["add", "parts", "--view", "choice"], {
            cwd: consumer,
            stdio: "inherit",
          });
          const app = await readFile(
            join(root, "tests/fixtures/interactions.ts"),
            "utf8",
          );
          await writeFile(
            join(consumer, "src/server/app.ts"),
            app.replace("__WAND_TEST_MODEL__", testModel()),
          );
          await pnpm(["verify"], consumer, nativeEnv);
          assert.deepEqual(Object.keys(profile().entries).sort(), [
            "draft",
            "parts",
            "shape",
          ]);
        }
        if (suite === "lunch") {
          assert.throws(
            () =>
              execFileSync(
                binary,
                ["init", consumer, "--starter", join(release, starter)],
                { stdio: "pipe" },
              ),
            /choose a new project directory/,
          );
          await pnpm(["verify"], consumer, nativeEnv);
          await verifyBuildFailure(binary, consumer);
          const inspect = (...args) =>
            JSON.parse(
              execFileSync(binary, ["inspect", ...args], {
                cwd: consumer,
                encoding: "utf8",
              }),
            );
          const catalog = inspect();
          assert.deepEqual(inspect("--profile"), catalog.profile);
          assert.equal(catalog.tools.length, 7);
          assert.equal(catalog.resources.length, 2);
          for (const path of [
            ".env.local",
            ".wand/identities.json",
            ".wand/lunch.sqlite",
            ".wand/app.sqlite",
          ])
            await assert.rejects(stat(join(consumer, path)), {
              code: "ENOENT",
            });
        }
        await pnpm(["setup"], consumer);
        if (suite === "interactions") {
          const identities = JSON.parse(
            await readFile(join(consumer, ".wand/identities.json"), "utf8"),
          );
          assert.deepEqual(identities[0].permissions, ["status:read"]);
        }
        assert.equal(
          (await stat(join(consumer, ".wand/identities.json"))).mode & 0o777,
          0o600,
        );
        const git = (...args) =>
          execFileSync("git", args, { cwd: consumer, encoding: "utf8" }).trim();
        git("init", "--quiet");
        assert.equal(
          git(
            "check-ignore",
            "--no-index",
            ".env.local",
            ".wand/lunch.sqlite",
            "custom.sqlite-wal",
          ),
          ".env.local\n.wand/lunch.sqlite\ncustom.sqlite-wal",
        );
        assert.equal(
          git(
            "ls-files",
            "--others",
            "--exclude-standard",
            "--",
            "AGENTS.md",
            "CLAUDE.md",
            "vendor",
          ),
          `AGENTS.md\nCLAUDE.md\nvendor/${tarball}`,
        );
        assert.equal(
          (await readFile(join(consumer, "CLAUDE.md"), "utf8")).trim(),
          "@AGENTS.md",
        );
      } else {
        await cp(join(root, source), consumer, {
          recursive: true,
          filter: (source) =>
            !generated.has(basename(source)) &&
            !basename(source).startsWith(".env"),
        });
        const packagePath = join(consumer, "package.json");
        const manifest = JSON.parse(await readFile(packagePath, "utf8"));
        manifest.packageManager = workspace.packageManager;
        manifest.dependencies["@wand/sdk"] = `file:${join(release, tarball)}`;
        await writeFile(packagePath, JSON.stringify(manifest, null, 2));
        await pnpm(
          ["install", "--ignore-scripts", "--prefer-offline"],
          consumer,
        );
      }

      if (starterApp && !native) {
        // Install the optional Node adapter only in the compatibility consumer.
        await cp(join(root, "tests/fixtures/next-lunch"), consumer, {
          recursive: true,
        });
        await pnpm(
          [
            "add",
            "--save-exact",
            "next@" + products.dependencies.next,
            "--ignore-scripts",
            "--prefer-offline",
          ],
          consumer,
        );
      }
      if (suite === "mcp-use") {
        await cp(
          join(root, "benchmarks/mcp-use/build-view.mjs"),
          join(consumer, "build-view.mjs"),
        );
        const packagePath = join(consumer, "package.json");
        const manifest = JSON.parse(await readFile(packagePath, "utf8"));
        manifest.scripts["build:widget"] = "node build-view.mjs";
        await writeFile(packagePath, JSON.stringify(manifest, null, 2));
        await cp(
          join(root, "benchmarks/mcp-use/next.config.ts.template"),
          join(consumer, "next.config.ts"),
        );
        await cp(
          join(root, "benchmarks/mcp-use/route.ts.template"),
          join(consumer, "app/api/mcp/route.ts"),
        );
        await pnpm(
          [
            "add",
            "--save-exact",
            "mcp-use@2.12.10",
            "--ignore-scripts",
            "--prefer-offline",
          ],
          consumer,
        );
      }
      for (const mode of comparison
        ? ["development"]
        : native
          ? ["native-dev", "native"]
          : ["development", "production"]) {
        if (
          starterApp &&
          suite !== "interactions" &&
          (mode === "native" || mode === "production")
        )
          await renamePickupView(consumer);
        if (mode === "native")
          execFileSync(binary, ["build"], { cwd: consumer, stdio: "inherit" });
        const port = await freePort();
        const token = () => randomBytes(32).toString("base64url");
        const permissions =
          suite === "interactions"
            ? ["studio:read", "studio:edit", "parts:read", "parts:select"]
            : starterApp
              ? [
                  "cart:read",
                  "cart:write",
                  "pickup:read",
                  "pickup:select",
                  "pickup:reschedule",
                ]
              : ["jjskin:read", "jjskin:select"];
        const alice = {
          id: "alice",
          token: token(),
          permissions,
        };
        const bob = {
          id: "bob",
          token: token(),
          permissions,
        };
        const recovery = { id: "recovery", token: token(), permissions };
        const reader = {
          id: "alice",
          token: token(),
          permissions:
            suite === "interactions"
              ? ["studio:read", "parts:read"]
              : starterApp
                ? ["cart:read", "pickup:read"]
                : [permissions[0]],
        };
        console.log(`Testing the packed SDK with ${suite} in ${mode} mode.`);
        await pnpm(
          [
            "exec",
            "playwright",
            "test",
            ...(comparison
              ? [
                  "--grep",
                  "the second authenticated workflow|the person can hand back one saved answer",
                  "--timeout",
                  "120000",
                ]
              : []),
          ],
          root,
          {
            ...nativeEnv,
            WAND_BINARY: binary,
            WAND_TEST_APP: consumer,
            WAND_TEST_SUITE:
              suite === "interactions"
                ? suite
                : starterApp
                  ? "lunch"
                  : "products",
            WAND_TEST_MODE: mode,
            WAND_TEST_PORT: String(port),
            WAND_TEST_TOKEN: alice.token,
            WAND_TEST_OTHER_TOKEN: bob.token,
            WAND_TEST_READER_TOKEN: reader.token,
            ...(starterApp
              ? {
                  WAND_TEST_RECOVERY_TOKEN: recovery.token,
                  WAND_IDENTITIES: JSON.stringify([
                    alice,
                    bob,
                    reader,
                    recovery,
                  ]),
                  WAND_DB: join(temporary, `${suite}-${mode}.sqlite`),
                  WAND_LUNCH_IDENTITIES: JSON.stringify([
                    alice,
                    bob,
                    reader,
                    recovery,
                  ]),
                  WAND_LUNCH_DB: join(temporary, `${suite}-${mode}.sqlite`),
                }
              : {
                  ...catalog.env,
                  WAND_PRODUCT_IDENTITIES: JSON.stringify([alice, bob, reader]),
                  WAND_PRODUCT_DB: join(temporary, `products-${mode}.sqlite`),
                }),
            NEXT_TELEMETRY_DISABLED: "1",
          },
        );
        if (comparison)
          console.log(
            `Fresh install to passing pickup test: ${suite} ${((performance.now() - started) / 1000).toFixed(1)}s`,
          );
        if (suite === "products") catalog.verify();
      }
    }
  } finally {
    await catalog?.close();
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
