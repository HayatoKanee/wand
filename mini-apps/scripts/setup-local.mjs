import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";

const base = process.argv[2] === "standalone" ? "" : "examples/lunch/";
const permissions = process.argv.slice(3);
const relativeFile = base + ".wand/identities.json";
const envFile = new URL("../" + relativeFile, import.meta.url);
await mkdir(new URL(".", envFile), { recursive: true, mode: 0o700 });
const identities = [
  {
    id: "developer",
    token: randomBytes(32).toString("base64url"),
    permissions: permissions.length
      ? permissions
      : [
          "cart:read",
          "cart:write",
          "pickup:read",
          "pickup:select",
          "pickup:reschedule",
        ],
  },
];

try {
  await writeFile(envFile, JSON.stringify(identities) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  console.log(
    `Created ${relativeFile}. Configure your MCP client with the local bearer token.`,
  );
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(`Use the token already configured in ${relativeFile}.`);
}
