# Mini-app security

The mini-app release candidate uses SDK 0.1.0-beta.5, open profile 0.1, Node 26 LTS (also tested on Node 24), Next.js 16 and React 19. The server validates action inputs, resolves the actor, enforces permissions and checks ownership. The MCP Apps host is responsible for isolating the view and mediating tool calls. The adapter denies requests with an Origin header unless the origin is explicitly allowed.

The starter issues local test bearer credentials through `pnpm setup`. These credentials stay valid until the server configuration changes and the process restarts. A deployment serving external accounts needs its own identity provider, token expiry and audience validation. Use the adapter's `authenticate` callback and keep upstream API credentials on the product server. Public, read-only knowledge can be served anonymously. [MCP authorization](https://modelcontextprotocol.io/docs/tutorials/security/authorization)

A task reference identifies a saved task. Authenticate every request and check ownership when resuming, selecting or applying a change. Treat host context as a hint. Recheck the task and the requested resource on the server.

In profile 0.1, `structuredContent` is shared with both the host's assistant and the view. Restrict each output schema to fields both may receive. A privileged backstage field needs a separate server-side projection. The SDK rejects actions marked as requiring transaction approval before calling the product service.

Send security reports privately to the repository maintainers through GitHub. Include the affected package version, the boundary involved and the impact. Remove credentials and personal data from supporting material. [Private vulnerability report](https://github.com/HayatoKanee/wand/security/advisories/new)
