# React UI packages

These packages let an assistant control widgets on an existing web page. For a view that runs inside an MCP Apps host, use the [MCP App framework](../mini-apps/README.md) instead.

The examples use the package names declared in this repository's root workspace. Follow the [workspace setup](../CONTRIBUTING.md#react-ui-workspace) and see the [example app](../examples/basic) for the local dependencies.

## Connect a page

Pass your AI adapter to `WandProvider` and register the actions a component accepts. In this example, the assistant can highlight the order status and reset the highlight. The [basic example](../examples/basic/src/main.tsx) uses a [mock adapter](../examples/basic/src/mock-adapter.ts) to run locally.

```tsx
import { useState } from "react"
import type { AIPort } from "@anthropic-ai/wand-core"
import { useWand, WandFeed, WandProvider } from "@anthropic-ai/wand-react"

function Status() {
  const [active, setActive] = useState(false)
  useWand("order-status", {
    highlight: () => setActive(true),
    reset: () => setActive(false),
  })
  return <p style={{ fontWeight: active ? 700 : 400 }}>Packing</p>
}

export function Page({ adapter }: { adapter: AIPort }) {
  return (
    <WandProvider adapter={adapter}>
      <Status />
      <WandFeed placeholder="Ask about my order" />
    </WandProvider>
  )
}
```

## Packages

| Package                                                                 | Description                             |
| ----------------------------------------------------------------------- | --------------------------------------- |
| [`@anthropic-ai/wand-core`](../packages/core)                           | Domain types, ports, and orchestration  |
| [`@anthropic-ai/wand-react`](../packages/react)                         | React hooks, components, and primitives |
| [`@anthropic-ai/wand-adapter-anthropic`](../packages/adapter-anthropic) | Adapter for Anthropic Claude            |
| [`@anthropic-ai/wand-adapter-openai`](../packages/adapter-openai)       | Adapter for OpenAI                      |
| [`@anthropic-ai/wand-devtools`](../packages/devtools)                   | Inspector, logger, and scene replay     |

## Built-in Primitives

The renderer supports these primitives for inline visuals.

| Primitive    | Description                           |
| ------------ | ------------------------------------- |
| `arrow`      | Directional arrow with label          |
| `flow`       | Step-by-step chain                    |
| `compare`    | Side-by-side before/after             |
| `box`        | Container with border and background  |
| `badge`      | Colored tag or chip                   |
| `bar`        | Progress/percentage bar               |
| `table`      | Simple data table                     |
| `text`       | Plain text with preserved line breaks |
| `list`       | Bulleted/numbered list                |
| `divider`    | Visual separator                      |
| `highlight`  | Glow/pulse overlay                    |
| `annotation` | Callout with pointer                  |
| `compass`    | Cardinal directions                   |
| `grid`       | Auto-layout grid                      |

See the [primitive types](../packages/core/src/domain/primitives.ts) and [React renderer](../packages/react/src/components/primitives/index.tsx) for the supported fields.

## Architecture

See [DESIGN.md](../DESIGN.md) for the full architecture document, including the scene schema, provider integration, and implementation phases.

## Contributing

See [CONTRIBUTING.md](../CONTRIBUTING.md) for development setup, project structure, and PR guidelines.

## License

[MIT](../LICENSE)
