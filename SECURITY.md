# Wand security

The MCP App release candidate pairs Wand CLI and SDK 0.1.0-beta.11 with open profile 0.1. Node 26 and 24 are supported for building and testing. The compiled server runs in Rust. The optional Node compatibility fixture uses Next.js 16 and React 19.

## Report a problem

[Report a vulnerability privately on GitHub](https://github.com/HayatoKanee/wand/security/advisories/new). Include the affected version, boundary and impact. Use synthetic data. Omit credentials, private app bundles, production traces and customer details.

## Installation

The versioned installer pins the SHA-256 of the platform archive and the starter. Verify the source of the script itself before running it. To inspect it, download it first and use `sh install.sh --from-dir .` with the verified assets from one release. The CLI uses the archives beside its real executable. Supply `--starter` and `--sdk` only for other trusted archives. Treat the npm launcher and its optional native package as executable code. Run initialization only inside a trusted parent directory.

## Operator responsibilities

- Run `wand add` only in a trusted project with a verified CLI and SDK archive. A matching package name and version cannot establish the archive's provenance. Review `--dry-run` first. Use `--no-install` to handle installation separately.
- When using `registerWandApp`, the embedding server protects the transport, initialization, discovery and its own tools. Resolve the active account for every Wand call and view read. Never reuse one person's identity across connections.

- Build and run only bundles you trust. `wand inspect` executes the app factory. The embedded JS runtime has limited host capabilities and fresh globals per call. Use process and storage isolation between deployments. Use `wand-check` for a data-only manifest.
- Keep the default loopback binding for development. For remote access, terminate TLS at a trusted proxy, configure allowed Host values and isolate the upstream. The Rust endpoint rejects requests with an Origin header. The Node adapter accepts browser origins only when explicitly configured.
- The local bearer accounts are for development and controlled tests. Keep the identities file private, rotate credentials and restart to revoke them. A public deployment needs an identity provider and expiry, audience and revocation checks. Use a trusted gateway that maps verified users to isolated upstream identities, or implement `authenticate` in the Node adapter. [MCP authorization](https://modelcontextprotocol.io/docs/tutorials/security/authorization)
- Keep tokens, databases and receipts outside source control and browser bundles. Protect the database directory, sidecar files and backups. The profile is public. Publish only descriptions and schemas that can be public.

## App and host responsibilities

Authenticate every request. The server checks the action permission. The product service must verify ownership, revision and the target of a change. A task ID only locates state. Treat tool arguments, view messages and assistant output as untrusted. Check the saved selection even if a model was told to ask first.

Tool visibility guides discovery. Neither a tool name nor an argument proves who clicked. The current SDK and Rust server block actions marked `approval: "required"`. Keep consequential transactions blocked until a service verifies the person's approval of that exact transaction.

A host isolates each view and mediates its tool calls. Profile 0.1 shares structured action results with the host and view. Limit both text and structured results to fields both may receive. Keep private projections on the product server. Send only the task reference through model context updates and read current state from the server before making changes.
