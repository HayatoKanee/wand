import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import {
  starterFile as archive,
  cliFile,
  verifyAssets,
  version,
} from "./beta-assets.mjs";
import { renamePickupView } from "./rename-pickup-view.mjs";

const release = resolve(process.env.WAND_TEST_RELEASE_DIR ?? ".wand/release");
await verifyAssets(release);
const directory = await mkdtemp(join(tmpdir(), "wand-docker-"));
const name = "wand-test-" + randomUUID();
const token = randomBytes(32).toString("base64url");
const identities = [
  {
    id: "verification",
    token,
    permissions: [
      "cart:read",
      "cart:write",
      "pickup:read",
      "pickup:select",
      "pickup:reschedule",
    ],
  },
];
const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    env: { ...process.env, WAND_IDENTITIES: JSON.stringify(identities) },
  }).trim();
async function waitForProfile(origin) {
  let last;
  for (let i = 0; i < 60; i++) {
    try {
      const profile = await fetch(new URL("/api/profile", origin), {
        signal: AbortSignal.timeout(5000),
      });
      if (!profile.ok) throw new Error("Product server is starting.");
      return await profile.text();
    } catch (e) {
      last = e;
      await wait(1000);
    }
  }
  throw last;
}

async function connect(origin) {
  // Check the bytes served by the deployed app with the independent Rust reader.
  // A contract failure should fail immediately, outside the startup retry loop.
  const manifest = await waitForProfile(origin);
  execFileSync(
    "cargo",
    [
      "run",
      "--locked",
      "--quiet",
      "--manifest-path",
      "crates/wand-check/Cargo.toml",
      "--",
      "-",
    ],
    { input: manifest, stdio: ["pipe", "inherit", "inherit"] },
  );
  const client = new Client({
    name: "deployed-starter-check",
    version: "1.0.0",
  });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/api/mcp", origin), {
        requestInit: { headers: { authorization: "Bearer " + token } },
      }),
    );
    return client;
  } catch (error) {
    await client.close();
    throw error;
  }
}

const call = async (client, name, args = {}) => {
  const result = await client.callTool({ name, arguments: args });
  assert.ok(!result.isError, name);
  return result.structuredContent;
};
async function assertPickupView(client, title) {
  const { tools } = await client.listTools();
  const launch = tools.find((tool) => tool.name === "open_pickups");
  const uri = launch?._meta?.ui?.resourceUri;
  assert.equal(
    typeof uri,
    "string",
    "Expected an MCP Apps resource on open_pickups",
  );
  const { contents } = await client.readResource({ uri });
  assert.equal(contents[0]?.uri, uri);
  assert.equal(contents[0]?.mimeType, "text/html;profile=mcp-app");
  assert.ok(
    contents[0].text?.includes(`<title>${title}</title>`),
    `Expected the deployed ${title} view`,
  );
}

const images = [];
let volume = false,
  container = false;
function deploy(tag) {
  const image = `${name}:${tag}`;
  execFileSync("docker", ["build", "-t", image, directory], {
    stdio: "inherit",
  });
  images.push(image);
  assert.equal(
    docker("image", "inspect", "--format", "{{.Config.User}}", image),
    "10001:10001",
  );
  assert.equal(
    docker(
      "run",
      "--rm",
      "--network",
      "none",
      "--entrypoint",
      "/wand",
      image,
      "--version",
    ),
    `wand ${version}`,
  );
  docker(
    "run",
    "-d",
    "--name",
    name,
    "-p",
    "127.0.0.1::3000",
    "--env",
    "WAND_IDENTITIES",
    "--mount",
    `source=${name},target=/data`,
    image,
  );
  container = true;
  const paths = execFileSync("tar", ["-tf", "-"], {
    input: execFileSync("docker", ["export", name], {
      maxBuffer: 32 * 1024 * 1024,
    }),
    encoding: "utf8",
  })
    .split("\n")
    .map((p) => p.replace(/^\.\//, ""));
  assert.ok(paths.includes("wand") && paths.includes("app.wand"));
  assert.ok(
    !paths.some((p) =>
      /(^|\/)(?:node|node_modules|pnpm|vendor|src|test|\.env.*|sh|bash)(?:$|\/)/.test(
        p,
      ),
    ),
  );
}
try {
  execFileSync("tar", [
    "-xzf",
    join(release, archive),
    "-C",
    directory,
    "--strip-components=1",
  ]);
  const arch = docker("version", "--format", "{{.Server.Arch}}");
  const platform = { amd64: "linux-x64", arm64: "linux-arm64" }[arch];
  if (!platform) throw Error(`Unsupported Docker architecture ${arch}`);
  execFileSync("tar", [
    "-xzf",
    join(release, cliFile(platform)),
    "-C",
    join(directory, "vendor"),
    "wand",
  ]);
  docker("volume", "create", name);
  volume = true;

  const deployedClient = () => {
    const address = docker("port", name, "3000/tcp");
    assert.match(address, /^127\.0\.0\.1:\d+$/);
    return connect("http://" + address);
  };
  // Start with only the cart registered. Enable the second workflow in application code.
  const registration = join(directory, "src/server/app.ts");
  const source = await readFile(registration, "utf8");
  const cartOnly = source.replace(
    "features: [cart, pickups]",
    "features: [cart]",
  );
  assert.notEqual(cartOnly, source, "Expected the pickup registration");
  await writeFile(registration, cartOnly);
  deploy("cart");
  const cart = await deployedClient();
  let draft;
  try {
    const { tools } = await cart.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "open_cart",
      "read_cart",
      "update_cart",
    ]);
    const original = await call(cart, "open_cart");
    draft = await call(cart, "update_cart", {
      portions: 2,
      drink: false,
      revision: original.revision,
      operationId: randomUUID(),
    });
    assert.equal(draft.portions, 2);
  } finally {
    await cart.close();
  }
  docker("rm", "-f", name);
  container = false;
  await writeFile(registration, source);
  deploy("starter");
  const first = await deployedClient();
  let receipt, edit;
  try {
    assert.deepEqual(await call(first, "open_cart"), draft);
    await assertPickupView(first, "Lunch pickups");
    const starting = await call(first, "open_pickups");
    const reservationId = starting.reservations[1].id;
    const selected = await call(first, "select_pickup", {
      taskId: starting.taskId,
      reservationId,
      revision: starting.revision,
      operationId: randomUUID(),
    });
    edit = {
      taskId: starting.taskId,
      reservationId,
      revision: selected.revision,
      operationId: randomUUID(),
      time: "13:00",
    };
    receipt = await call(first, "reschedule_pickup", edit);
    assert.equal(receipt.reservations[0].time, starting.reservations[0].time);
    assert.equal(receipt.reservations[1].time, "13:00");
  } finally {
    await first.close();
  }
  console.log("The deployed server committed the selected pickup change.");
  docker("rm", "-f", name);
  container = false;
  await renamePickupView(directory);
  deploy("extended");
  const extended = await deployedClient();
  try {
    await assertPickupView(extended, "Collection desk");
    assert.deepEqual(
      await call(extended, "open_pickups", { taskId: receipt.taskId }),
      receipt,
    );
  } finally {
    await extended.close();
  }
  docker("restart", name);
  const resumed = await deployedClient();
  try {
    assert.deepEqual(await call(resumed, "open_cart"), draft);
    assert.deepEqual(await call(resumed, "reschedule_pickup", edit), receipt);
    assert.deepEqual(
      await call(resumed, "open_pickups", { taskId: receipt.taskId }),
      receipt,
    );
    assert.equal((await call(resumed, "open_pickups")).selectedId, null);
  } finally {
    await resumed.close();
  }
  console.log(
    "The starter served both versions of the pickup view over authenticated MCP and preserved the saved result through redeployment and restart.",
  );
} catch (error) {
  if (container)
    console.error(
      docker("logs", "--tail", "30", name).replaceAll(token, "[redacted]"),
    );
  throw error;
} finally {
  try {
    if (container) docker("rm", "-f", name);
  } finally {
    try {
      if (volume) docker("volume", "rm", name);
    } finally {
      try {
        if (images.length) docker("image", "rm", ...images);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    }
  }
}
