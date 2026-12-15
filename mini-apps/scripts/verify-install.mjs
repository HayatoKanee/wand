// Run against packed release files. Keep npm scoped to a loopback fixture.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { withRegistry } from "../tests/fixtures/npm-registry.mjs";
import {
  builtPlatforms,
  cliFile,
  installer,
  npmFile,
  npmPlatform,
  sdkFile,
  starterFile,
  verifyAssets,
  version,
} from "./beta-assets.mjs";

const release = resolve(process.env.WAND_TEST_RELEASE_DIR ?? ".wand/release");
const script = join(release, installer);
const root = await mkdtemp(join(tmpdir(), "wand-install-"));
const run = promisify(execFile);

async function checkNative(platform) {
  const cwd = join(root, "native");
  await mkdir(cwd);
  const bin = join(cwd, "install bin");
  const binary = join(bin, "wand");
  const env = { PATH: "/usr/bin:/bin", HOME: cwd, WAND_INSTALL_DIR: bin };
  const install = (dir = release) =>
    run("sh", [script, "--from-dir", dir], { env, cwd });
  await install();
  const target = await readlink(binary);
  await install();
  assert.equal(await readlink(binary), target);
  assert.equal(
    (await run(binary, ["--version"], { env, cwd })).stdout.trim(),
    "wand " + version,
  );

  // A file in the caller's directory must not shadow the shipped starter.
  await writeFile(join(cwd, starterFile), "unrelated archive");
  await run(binary, ["init", "lunch"], { env, cwd });
  await run(binary, ["init", "project", "--template", "minimal"], { env, cwd });
  const sdk = await readFile(join(release, sdkFile));
  assert(sdk.equals(await readFile(join(cwd, "lunch", "vendor", sdkFile))));
  assert(sdk.equals(await readFile(join(cwd, "project", "vendor", sdkFile))));
  for (const app of ["lunch", "project"])
    assert(!(await readdir(join(cwd, app))).includes(".templates"));
  assert.deepEqual(await readdir(join(cwd, "project", "src")), ["server"]);
  assert(!(await readdir(join(cwd, "project"))).includes("widget"));
  const service = join(cwd, "service");
  await mkdir(service);
  await writeFile(
    join(service, "package.json"),
    '{"name":"shop","private":true}',
  );
  await run(binary, ["add", "orders", "--no-install"], {
    env,
    cwd: service,
  });
  assert(sdk.equals(await readFile(join(service, "vendor", sdkFile))));

  // An unsuccessful package install should leave a usable project and
  // tell the developer how to finish it without extracting it again.
  const pnpm = join(cwd, "pnpm");
  await writeFile(
    pnpm,
    '#!/bin/sh\n[ -n "$WAND_IDENTITIES" ] && exit 0\nexit 1\n',
    {
      mode: 0o755,
    },
  );
  await assert.rejects(
    run(binary, ["init", "repair", "--pin-cli"], {
      env: { ...env, PATH: cwd + ":" + env.PATH, WAND_IDENTITIES: "synthetic" },
      cwd,
    }),
    (error) =>
      error.stderr.includes(
        "run pnpm add --save-dev --save-exact --ignore-workspace --ignore-scripts @wand/cli@" +
          version,
      ),
  );
  assert(sdk.equals(await readFile(join(cwd, "repair", "vendor", sdkFile))));
  await assert.rejects(
    run(binary, ["init", "repair"], { env, cwd }),
    /new project directory/,
  );
  await assert.rejects(
    run(binary, ["init", "invalid", "--pin-cli", "--no-install"], { env, cwd }),
    /cannot be used with/,
  );
  assert(!(await readdir(cwd)).includes("invalid"));

  // Download via the pipe entry point using a local stand-in for curl.
  // The installer must select the two exact versioned HTTPS URLs.
  const stub = join(cwd, "curl");
  await writeFile(
    stub,
    `#!/bin/sh
set -eu
while [ "$1" != --output ]; do shift; done
case "$3" in
  "https://github.com/HayatoKanee/wand/releases/download/mini-apps-v${version}/${cliFile(platform)}"|"https://github.com/HayatoKanee/wand/releases/download/mini-apps-v${version}/${starterFile}") ;;
  *) exit 70 ;;
esac
cp "$RELEASE/\${3##*/}" "$2"
`,
  );
  await chmod(stub, 0o755);
  execFileSync("sh", [], {
    cwd,
    env: { ...env, PATH: cwd + ":" + env.PATH, RELEASE: release },
    input: await readFile(script),
  });

  const damaged = join(cwd, "damaged");
  await mkdir(damaged);
  await copyFile(
    join(release, cliFile(platform)),
    join(damaged, cliFile(platform)),
  );
  await assert.rejects(install(damaged));
  await writeFile(join(damaged, starterFile), "truncated");
  await assert.rejects(install(damaged), /SHA-256 mismatch/);
  await writeFile(join(damaged, cliFile(platform)), "truncated");
  await assert.rejects(install(damaged), /SHA-256 mismatch/);
  assert.equal(await readlink(binary), target);
  assert(
    !(await readdir(bin)).some((file) => file.startsWith(".wand-install.")),
  );
  await rm(binary);
  await writeFile(binary, "unrelated command");
  await assert.rejects(install(), /already exists/);
  assert.equal(await readFile(binary, "utf8"), "unrelated command");
  await rm(binary);
  await symlink("other-tool", binary);
  await assert.rejects(install(), /unrelated link/);
  assert.equal(await readlink(binary), "other-tool");
  console.log(
    "Native installer passed without Node, including retries and rejected updates.",
  );
}

async function checkNpm(platform, platforms) {
  const cwd = join(root, "npm");
  await mkdir(cwd);
  const cache = join(root, "cache");
  const config = join(root, "user.npmrc");
  const env = {
    ...process.env,
    npm_config_userconfig: config,
    npm_config_cache: cache,
    npm_config_audit: "false",
    npm_config_fund: "false",
    npm_config_update_notifier: "false",
  };
  delete env.WAND_IDENTITIES;
  const cli = (...args) =>
    run("npx", ["--yes", "--ignore-scripts", "@wand/cli@beta", ...args], {
      cwd,
      env,
      timeout: 120000,
    });
  const app = join(cwd, "lunch");
  const files = [npmFile(), ...platforms.map(npmFile)];
  await withRegistry(release, files, async (url, downloads) => {
    await writeFile(config, "@wand:registry=" + url + "\n");
    assert.equal((await cli("--version")).stdout.trim(), "wand " + version);
    assert.deepEqual(downloads, new Set([npmFile(), npmFile(platform)]));
    await cli("init", "lunch");
    const manifest = JSON.parse(await readFile(join(app, "package.json")));
    assert.equal(manifest.devDependencies["@wand/cli"], version);
    await cli("init", "offline", "--template", "minimal", "--no-install");
    const offline = join(cwd, "offline");
    assert.deepEqual(await readdir(join(offline, "src")), ["server"]);
    assert(!(await readdir(offline)).includes("node_modules"));
    assert.equal(
      JSON.parse(await readFile(join(offline, "package.json"))).devDependencies[
        "@wand/cli"
      ],
      undefined,
    );
    await writeFile(
      join(cwd, "package.json"),
      JSON.stringify({ name: "shop", type: "module", private: true }),
    );
    await cli("add", "orders");
    await run(process.execPath, ["--test", "test/wand/orders.test.mjs"], {
      cwd,
      env,
    });
    await rm(cache, { recursive: true, force: true });
    await rm(join(app, "node_modules"), { recursive: true, force: true });
    await run("pnpm", ["install", "--ignore-scripts", "--frozen-lockfile"], {
      cwd: app,
      env,
      timeout: 120000,
    });
  });
  // With no registry and no npx cache the pinned CLI must still work.
  const local = join(app, "node_modules/.bin/wand");
  assert.equal(
    (await run(local, ["--version"], { cwd: app, env })).stdout.trim(),
    "wand " + version,
  );
  const { stdout } = await run("pnpm", ["verify"], {
    cwd: app,
    env,
    timeout: 120000,
  });
  assert.match(stdout, /Verified 7 MCP tools and 2 entries/);
  console.log(
    "npx installed only the current platform. Project verification and wand add passed.",
  );
}

try {
  await verifyAssets(release);
  const platforms = await builtPlatforms(release);
  const platform = platforms.find(
    (p) => npmPlatform(p) === process.platform + "-" + process.arch,
  );
  assert(platform, "Pack this platform's CLI first with WAND_CLI_DIR");
  await checkNative(platform);
  await checkNpm(platform, platforms);
} finally {
  await rm(root, { recursive: true, force: true });
}
