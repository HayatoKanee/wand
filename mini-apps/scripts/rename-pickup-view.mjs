import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function renamePickupView(app) {
  const registration = join(app, "src/server/app.ts");
  const source = await readFile(registration, "utf8");
  const updated = source.replace(
    'runtime.readView("pickups")',
    'runtime.readView("collection-desk")',
  );
  assert.notEqual(
    updated,
    source,
    "Expected the starter's pickup view registration",
  );

  const directory = join(app, "widget/collection-desk");
  await rename(join(app, "widget/pickups"), directory);
  const entry = join(directory, "index.html");
  const html = await readFile(entry, "utf8");
  const titled = html.replace(
    "<title>Lunch pickups</title>",
    "<title>Collection desk</title>",
  );
  assert.notEqual(titled, html, "Expected the starter's pickup view title");
  await writeFile(entry, titled);
  await writeFile(registration, updated);
}
