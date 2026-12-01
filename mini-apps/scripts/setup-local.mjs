import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";

const products = process.argv[2] === "products";
const relativeFile =
  process.argv[2] === "standalone"
    ? ".env.local"
    : products
      ? "apps/products/.env.local"
      : "examples/lunch/.env.local";
const envFile = new URL("../" + relativeFile, import.meta.url);
const name = products ? "WAND_PRODUCT_IDENTITIES" : "WAND_LUNCH_IDENTITIES";
const identities = [
  {
    id: "developer",
    token: randomBytes(32).toString("base64url"),
    permissions: products
      ? ["jjskin:read", "jjskin:select"]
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
  await writeFile(envFile, `${name}='${JSON.stringify(identities)}'\n`, {
    flag: "wx",
    mode: 0o600,
  });
  console.log(`Created ${relativeFile}. Use its token in the local test host.`);
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(`Use the token already configured in ${relativeFile}.`);
}
