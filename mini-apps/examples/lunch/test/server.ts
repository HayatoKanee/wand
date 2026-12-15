import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";

/** Run a trusted lunch build with a fresh account and database, never the developer's setup. */
export async function withTestServer(
  permissions: string[],
  run: (endpoint: URL, token: string) => Promise<void>,
  build?: { binary: string; bundle: string },
) {
  const token = randomBytes(32).toString("base64url");
  const accounts = [{ id: "installation-check", token, permissions }];
  const child = spawn(
    build?.binary ?? "wand",
    [
      "serve",
      build?.bundle ?? ".wand/app.wand",
      "--port",
      "0",
      "--db",
      ":memory:",
    ],
    {
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        PATH: build ? "/no-executables" : process.env.PATH,
        WAND_IDENTITIES: JSON.stringify(accounts),
      },
    },
  );
  const lines = createInterface({ input: child.stdout });
  const closed = once(child, "close");
  try {
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(15_000) }),
      closed.then(() => {
        throw Error("Wand stopped during startup.");
      }),
    ]);
    const address =
      /^Wand listening at (http:\/\/127\.0\.0\.1:\d+\/api\/mcp)$/.exec(
        line,
      )?.[1];
    assert.ok(address, "Expected a local Wand endpoint.");
    await run(new URL(address), token);
  } finally {
    lines.close();
    child.kill();
    await closed;
  }
}
