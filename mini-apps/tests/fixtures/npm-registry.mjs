// Serve only the CLI tarballs being tested. No real registry account or
// publish step is necessary to check npx, OS selection and a clean reinstall.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

export async function withRegistry(dir, files, run) {
  const bodies = new Map();
  const downloads = new Set();
  const server = createServer((request, response) => {
    const path = decodeURIComponent(request.url).slice(1);
    const body = bodies.get(path);
    if (request.method !== "GET" || !body) {
      response.writeHead(404).end();
      return;
    }
    if (Buffer.isBuffer(body)) downloads.add(path);
    response.setHeader(
      "content-type",
      Buffer.isBuffer(body) ? "application/octet-stream" : "application/json",
    );
    response.end(body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = "http://127.0.0.1:" + server.address().port + "/";
    for (const file of files) {
      const path = join(dir, file);
      const manifest = JSON.parse(
        execFileSync("tar", ["-xOf", path, "package/package.json"], {
          encoding: "utf8",
        }),
      );
      const { name, version } = manifest;
      const bytes = await readFile(path);
      bodies.set(file, bytes);
      bodies.set(
        name,
        JSON.stringify({
          name,
          "dist-tags": { beta: version },
          versions: {
            [version]: {
              ...manifest,
              dist: {
                tarball: url + file,
                integrity:
                  "sha512-" +
                  createHash("sha512").update(bytes).digest("base64"),
              },
            },
          },
        }),
      );
    }
    await run(url, downloads);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
