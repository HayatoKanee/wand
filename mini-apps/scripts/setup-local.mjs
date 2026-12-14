import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const relativeFile =
  process.argv[2] === "standalone" ? ".env.local" : "examples/lunch/.env.local";
const envFile = new URL("../" + relativeFile, import.meta.url);
const identities = [
  {
    id: "developer",
    token: randomBytes(32).toString("base64url"),
    permissions: [
      "cart:read",
      "cart:write",
      "pickup:read",
      "pickup:select",
      "pickup:reschedule",
    ],
  },
];

try {
  await writeFile(
    envFile,
    `WAND_LUNCH_IDENTITIES='${JSON.stringify(identities)}'\n`,
    {
      flag: "wx",
      mode: 0o600,
    },
  );
  console.log(
    `Created ${relativeFile}. Configure your MCP client with the local bearer token.`,
  );
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(`Use the token already configured in ${relativeFile}.`);
}
