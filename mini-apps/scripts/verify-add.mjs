import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";
import { connect, createHost } from "../tests/host.ts";
import workspace from "../package.json" with { type: "json" };
import sdk from "../packages/wand/package.json" with { type: "json" };
import { sdkFile, starterFile } from "./beta-assets.mjs";

// Give the packed consumer only its declared dependencies and a real loopback
// transport. The product owns authentication and chooses the route to serve.
async function exercise(browser, product, mode) {
  const actor = (id, permissions) => ({
    id,
    permissions,
    token: randomBytes(32).toString("base64url"),
  });
  const alex = actor("alex", ["orders:read", "returns:read"]);
  const casey = actor("casey", ["orders:read"]);
  const accounts = [alex, casey];
  const routes = product.connectProduct((request) => {
    const account = accounts.find(
      (user) => request.headers.get("authorization") === "Bearer " + user.token,
    );
    return account
      ? { id: account.id, permissions: account.permissions }
      : null;
  });
  const server = createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/api/profile") {
        res
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify(routes.profile));
        return;
      }
      if (req.url !== "/api/mcp") {
        res.writeHead(404).end();
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const reply = await routes[mode](
        new Request(endpoint, {
          method: req.method,
          headers: req.headers,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        }),
      );
      res
        .writeHead(reply.status, Object.fromEntries(reply.headers))
        .end(Buffer.from(await reply.arrayBuffer()));
    } catch {
      res.writeHead(500).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = new URL(`http://127.0.0.1:${server.address().port}/api/mcp`);
  const clients = [];
  async function client(user, interactive = false) {
    const session = await connect(endpoint, user.token, interactive);
    clients.push(session);
    return session;
  }
  const call = (user, name) => user.callTool({ name, arguments: {} });
  try {
    const owner = await client(alex);
    const other = await client(casey);
    const widget = await client(alex, true);
    if (mode === "existing") {
      assert.equal(owner.getInstructions(), "Keep product IDs.");
      assert.equal(
        (await call(owner, "catalog_version")).content[0].text,
        "catalog 1",
      );
    }
    assert.equal((await call(other, "read_returns")).isError, true);
    assert.equal(
      (await call(other, "read_orders")).structuredContent.summary,
      "Delivered",
    );
    assert.equal(
      (await call(owner, "read_returns")).structuredContent.summary,
      "Refund pending",
    );
    product.orders.set("alex", "Packing");
    const current = await call(owner, "read_orders");
    assert.equal(current.content[0].text, "Packing\n<b>Plain text</b>");
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const calls = [];
    const host = await createHost(page, endpoint, (name) => calls.push(name));
    const initial = await host.open(widget, "orders");
    assert.deepEqual(initial.structuredContent, current.structuredContent);
    const heading = host.frame.getByRole("heading");
    await expect(heading).toHaveText("Packing");
    await expect(host.frame.locator("p")).toHaveText("<b>Plain text</b>");
    await expect(host.frame.locator("b")).toHaveCount(0);
    product.orders.set("alex", "Shipped");
    const refresh = host.frame.getByRole("button", { name: "Refresh" });
    await refresh.click();
    await expect(heading).toHaveText("Shipped");
    assert.deepEqual(calls, ["read_orders"]);
    assert.equal(
      (await call(owner, "read_orders")).structuredContent.summary,
      "Shipped",
    );
    assert.equal(
      (await call(other, "read_orders")).structuredContent.summary,
      "Delivered",
    );
    alex.permissions = [];
    await refresh.click();
    await expect(heading).toHaveText("Summary unavailable");
    await expect(host.frame.locator("p")).toBeEmpty();
    assert.equal((await call(owner, "read_orders")).isError, true);
    await page.close();
  } finally {
    await Promise.all(clients.map((c) => c.close()));
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

export async function verifyAdd(release, binary, dir, pnpm) {
  const project = join(dir, "existing");
  const tool = join(dir, "bin", "wand");
  await mkdir(join(project, "src"), { recursive: true });
  await cp(binary, tool);
  await cp(join(release, sdkFile), join(dir, "bin", sdkFile));
  const manifest = {
    name: "existing-product",
    type: "module",
    private: true,
    packageManager: workspace.packageManager,
    scripts: { postinstall: "exit 78" },
    dependencies: {
      "@modelcontextprotocol/server":
        sdk.dependencies["@modelcontextprotocol/server"],
    },
  };
  const pkg = join(project, "package.json");
  await writeFile(pkg, JSON.stringify(manifest));
  const source = join(project, "src/product.ts");
  await writeFile(source, "export const version = 1;\n");
  const add = (...args) =>
    execFileSync(tool, ["add", ...args], {
      cwd: project,
      encoding: "utf8",
      stdio: "pipe",
    });
  assert.match(add("orders", "--dry-run"), /Would create/);
  assert.throws(
    () => add("orders", "--sdk", join(release, starterFile)),
    /@wand\/sdk/,
  );
  assert.deepEqual((await readdir(project)).sort(), ["package.json", "src"]);
  assert.deepEqual(await readdir(join(project, "src")), ["product.ts"]);
  assert.match(add("orders"), /registerWandApp/);
  const saved = await readFile(pkg, "utf8");
  const updated = JSON.parse(saved);
  assert.ok(updated.dependencies["@wand/sdk"].includes(sdkFile));
  delete updated.dependencies["@wand/sdk"];
  assert.deepEqual(updated, manifest);
  const lock = await readFile(join(project, "pnpm-lock.yaml"));
  assert.match(add("orders"), /Keep/);
  add("returns");
  assert.match(
    add("design", "--view", "model"),
    /createDesignApp\(designService\)/,
  );
  assert.match(
    add("picker", "--view", "model", "--mode", "select"),
    /read, load and select \(3 methods\)/,
  );
  assert(!(await readdir(project)).includes(".agents"));
  assert.match(
    add("editor", "--view", "model", "--mode", "edit", "--skill"),
    /read, load, select and save \(4 methods\)/,
  );
  for (const file of ["SKILL.md", "agents/openai.yaml"]) {
    const path = ".agents/skills/wand-app/" + file;
    assert.equal(
      await readFile(join(project, path), "utf8"),
      await readFile(new URL("../" + path, import.meta.url), "utf8"),
    );
  }
  assert.match(add("form", "--view", "form"), /createFormApp\(formService\)/);
  assert.match(
    add("meals", "--view", "choice"),
    /createMealsApp\(mealsService\)/,
  );
  assert.equal(await readFile(pkg, "utf8"), saved);
  assert.deepEqual(await readFile(join(project, "pnpm-lock.yaml")), lock);
  assert.equal(await readFile(source, "utf8"), "export const version = 1;\n");
  execFileSync(
    process.execPath,
    [
      "--test",
      ...[
        "orders",
        "returns",
        "design",
        "picker",
        "editor",
        "form",
        "meals",
      ].map((name) => `test/wand/${name}.test.mjs`),
    ],
    { cwd: project, stdio: "inherit" },
  );
  const entry = join(project, "src/connect.ts");
  await cp(
    new URL("../tests/fixtures/add-consumer.ts", import.meta.url),
    entry,
  );
  await pnpm([
    "exec",
    "tsc",
    "--strict",
    "--noEmit",
    "--target",
    "ES2023",
    "--module",
    "NodeNext",
    "--allowImportingTsExtensions",
    join(project, "src/wand/design.ts"),
    join(project, "src/wand/picker.ts"),
    join(project, "src/wand/editor.ts"),
    join(project, "src/wand/form.ts"),
    join(project, "src/wand/meals.ts"),
    entry,
  ]);
  const product = await import(pathToFileURL(entry).href);
  const browser = await chromium.launch();
  try {
    for (const mode of ["web", "existing"])
      await exercise(browser, product, mode);
  } finally {
    await browser.close();
  }
  console.log(
    "Two generated features passed on an existing HTTP route and a caller-owned MCP server.",
  );
}
