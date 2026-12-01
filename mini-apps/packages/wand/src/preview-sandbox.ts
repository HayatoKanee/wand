export function servePreviewSandbox(
  request: Request,
  host: URL,
  title = "App view",
) {
  if (
    host.protocol !== "http:" ||
    host.hostname !== "127.0.0.1" ||
    host.href !== host.origin + "/"
  ) {
    return new Response("A loopback preview origin is required.", {
      status: 403,
    });
  }
  const sandbox = new URL(host);
  sandbox.hostname = "localhost";
  if (request.headers.get("host") !== sandbox.host) {
    return new Response("Use the separate sandbox origin.", { status: 404 });
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Wand view sandbox</title>
  <style>html,body,iframe{width:100%;height:100%;border:0;margin:0;display:block}</style>
</head>
<body>
<iframe sandbox="allow-scripts"></iframe>
<script>
  const host = ${JSON.stringify(host.origin)};
  const view = document.querySelector("iframe");
  view.title = ${JSON.stringify(title).replaceAll("<", "\\u003c")};
  const resourceReady = "ui/notifications/sandbox-resource-ready";
  let loaded = false;
  window.addEventListener("message", (event) => {
    const message = event.data;
    if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") return;
    if (event.source === parent && event.origin === host) {
      if (message.method === resourceReady) {
        if (loaded || typeof message.params?.html !== "string") return;
        loaded = true;
        view.srcdoc = message.params.html;
      } else if (loaded && !message.method?.startsWith?.("ui/notifications/sandbox-")) {
        view.contentWindow.postMessage(message, "*");
      }
    } else if (loaded && event.source === view.contentWindow && event.origin === "null") {
      if (!message.method?.startsWith?.("ui/notifications/sandbox-")) {
        parent.postMessage(message, host);
      }
    }
  });
  parent.postMessage({jsonrpc:"2.0",method:"ui/notifications/sandbox-proxy-ready",params:{}}, host);
</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; frame-ancestors ${host.origin}; form-action 'none'; base-uri 'none'`,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
