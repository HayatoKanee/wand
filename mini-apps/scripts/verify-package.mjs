import { execFileSync, spawn } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  sdkFile as tarball,
  starterFile as starter,
  verifyAssets,
} from "./beta-assets.mjs";
import { renamePickupView } from "./rename-pickup-view.mjs";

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

try {
  const release = process.env.WAND_TEST_RELEASE_DIR ?? temporary;
  if (!process.env.WAND_TEST_RELEASE_DIR) await pnpm(["beta:pack", release]);
  await verifyAssets(release);
  if (!comparison) {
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
  const developerTokens = Object.fromEntries(
    ["alice", "bob"].map((id) => [
      id,
      "jjskin_" + randomBytes(32).toString("base64url"),
    ]),
  );
  const seen = new Set();
  const catalog = createHttpServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (
      req.method !== "GET" ||
      url.pathname !== "/api/v1/items" ||
      url.searchParams.get("availableOnly") !== "true" ||
      url.searchParams.get("limit") !== "12"
    ) {
      res.writeHead(400).end();
      return;
    }
    const account = Object.keys(developerTokens).find(
      (id) => req.headers.authorization === "Bearer " + developerTokens[id],
    );
    if (!account) {
      res.writeHead(401).end();
      return;
    }
    seen.add(account);
    const items = [
      {
        id: "item-1",
        marketHashName: "AK-47 | Asiimov (Field-Tested)",
        activeListingCount: 3,
        displayPrice: 24.9,
      },
      {
        id: "item-2",
        marketHashName: "Glock-18 | Fade (Factory New)",
        activeListingCount: 1,
        displayPrice: null,
      },
    ]
      .filter((item) =>
        item.marketHashName
          .toLowerCase()
          .includes((url.searchParams.get("search") ?? "").toLowerCase()),
      )
      .map((item) => ({
        ...item,
        name: item.marketHashName,
        baseName: item.marketHashName.split(" (")[0],
        weaponType: item.marketHashName.split(" |")[0],
        category: "Weapon",
        collection: null,
        rarity: null,
        exterior: item.marketHashName.split("(")[1].slice(0, -1),
        statTrak: false,
        souvenir: false,
        imageUrl: null,
        minFloat: null,
        itemType: "skin",
      }));
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        success: true,
        data: items,
        nextCursor: null,
        pagination: {
          page: 1,
          limit: 12,
          totalCount: items.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }),
    );
  });
  await new Promise((resolve, reject) =>
    catalog.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  try {
    const suites = comparison
      ? [
          ["wand", "examples/lunch"],
          ["mcp-use", "examples/lunch"],
        ]
      : [
          ["lunch", "examples/lunch"],
          ["products", "apps/products"],
        ];
    for (const [suite, source] of suites) {
      const isLunch = suite !== "products";
      const started = performance.now();
      const consumer = join(temporary, suite);
      if (isLunch) {
        await mkdir(consumer);
        execFileSync("tar", [
          "-xzf",
          join(release, starter),
          "-C",
          consumer,
          "--strip-components=1",
        ]);
        await pnpm(
          [
            "install",
            "--frozen-lockfile",
            "--ignore-scripts",
            "--prefer-offline",
          ],
          consumer,
        );
        await pnpm(["setup"], consumer);
        if (suite === "lunch") {
          await pnpm(["typecheck"], consumer);
          await pnpm(["test"], consumer);
        }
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
        manifest.packageManager = JSON.parse(
          await readFile(join(root, "package.json"), "utf8"),
        ).packageManager;
        manifest.dependencies["@wand/sdk"] = `file:${join(release, tarball)}`;
        await writeFile(packagePath, JSON.stringify(manifest, null, 2));
        await pnpm(
          ["install", "--ignore-scripts", "--prefer-offline"],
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
        : ["development", "production"]) {
        if (suite === "lunch" && mode === "production")
          await renamePickupView(consumer);
        seen.clear();
        const port = await freePort();
        const token = () => randomBytes(32).toString("base64url");
        const permissions = isLunch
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
        const reader = {
          id: "alice",
          token: token(),
          permissions: isLunch
            ? ["cart:read", "pickup:read"]
            : [permissions[0]],
        };
        console.log(
          `Testing the packed SDK with ${suite} in Next.js ${mode} mode.`,
        );
        await pnpm(
          [
            "exec",
            "playwright",
            "test",
            ...(comparison
              ? [
                  "--grep",
                  "the second authenticated workflow",
                  "--timeout",
                  "120000",
                ]
              : []),
          ],
          root,
          {
            ...process.env,
            WAND_TEST_APP: consumer,
            WAND_TEST_SUITE: isLunch ? "lunch" : "products",
            WAND_TEST_MODE: mode,
            WAND_TEST_PORT: String(port),
            WAND_TEST_TOKEN: alice.token,
            WAND_TEST_OTHER_TOKEN: bob.token,
            WAND_TEST_READER_TOKEN: reader.token,
            WAND_LUNCH_PREVIEW_ORIGIN: `http://127.0.0.1:${port}`,
            WAND_LUNCH_IDENTITIES: JSON.stringify([alice, bob, reader]),
            WAND_LUNCH_DB: join(temporary, `${suite}-${mode}.sqlite`),
            WAND_PRODUCT_IDENTITIES: JSON.stringify([alice, bob, reader]),
            WAND_JJSKIN_TOKENS: JSON.stringify(developerTokens),
            WAND_JJSKIN_ORIGIN: `http://127.0.0.1:${catalog.address().port}`,
            WAND_PRODUCT_DB: join(temporary, `products-${mode}.sqlite`),
            WAND_PRODUCT_PREVIEW_ORIGIN: `http://127.0.0.1:${port}`,
            NEXT_TELEMETRY_DISABLED: "1",
          },
        );
        if (comparison)
          console.log(
            `Fresh install to passing pickup test: ${suite} ${((performance.now() - started) / 1000).toFixed(1)}s`,
          );
        if (suite === "products" && seen.size !== 2)
          throw new Error(
            "Expected the catalog to use each account's own developer credential.",
          );
      }
    }
  } finally {
    await new Promise((resolve) => catalog.close(resolve));
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
