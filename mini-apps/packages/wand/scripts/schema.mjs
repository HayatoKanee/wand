import { readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { profileSchema } from "../dist/index.js";

const path = new URL("../profile.schema.json", import.meta.url);
const schema = {
  ...z.toJSONSchema(profileSchema),
  $id: "urn:wand:mini-app-profile:0.1",
  title: "Wand Mini App Profile 0.1",
};
const json = JSON.stringify(schema, null, 2) + "\n";

if (process.argv.includes("--check")) {
  if ((await readFile(path, "utf8")) !== json) {
    throw new Error("The profile schema is out of date. Run pnpm schema.");
  }
} else {
  await writeFile(path, json);
}
