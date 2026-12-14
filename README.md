# Wand

Build MCP Apps that people and AI assistants can use together. A person selects a lunch reservation in a view. An assistant changes its time through the same product service. Each conversation keeps its own selection.

## Build a mini app

Start in [mini-apps](mini-apps/README.md) with Node 24 and pnpm 12.8.1. The starter includes a Next.js server, a React cart and a pickup view written in plain TypeScript.

```sh
cd mini-apps
pnpm install --frozen-lockfile --ignore-scripts
pnpm setup
pnpm dev
```

[Try the local preview](mini-apps/README.md#try-it-locally) · [Define a task](mini-apps/docs/tasks.md) · [Read the open profile](mini-apps/docs/mini-app-profile.md) · [Contribute](mini-apps/README.md#join-the-project) · [MIT license](LICENSE)

## React UI packages

The root workspace contains the React packages for controlling and composing widgets inside a web page. Follow the [root workspace guide](AGENTS.md) for its separate setup.

### 1. Wrap your app with WandProvider

```tsx
import { WandProvider } from "@anthropic-ai/wand-react"

export default function Layout({ children }) {
  return (
    <WandProvider
      provider="anthropic"
      systemPrompt="You are a helpful assistant..."
    >
      {children}
    </WandProvider>
  )
}
```

### 2. Make components controllable

```tsx
import { useWand } from "@anthropic-ai/wand-react"

function MyChart({ data }) {
  const [highlights, setHighlights] = useState({})

  useWand("my-chart", {
    highlight: (positions, color) => setHighlights(/*...*/),
    dim: (positions) => {/* ... */},
    reset: () => setHighlights({}),
  })

  return <Chart data={data} highlights={highlights} />
}
```

### 3. Render the feed

```tsx
import { WandFeed } from "@anthropic-ai/wand-react"

export default function Page() {
  return <WandFeed placeholder="Ask me anything..." />
}
```

The AI can now highlight, dim, and annotate your chart while explaining things to the user — no extra code needed.

## Packages

| Package | Description |
|---------|-------------|
| [`@anthropic-ai/wand-core`](packages/core) | Domain types, ports, and orchestration |
| [`@anthropic-ai/wand-react`](packages/react) | React hooks, components, and primitives |
| [`@anthropic-ai/wand-adapter-anthropic`](packages/adapter-anthropic) | Adapter for Anthropic Claude |
| [`@anthropic-ai/wand-adapter-openai`](packages/adapter-openai) | Adapter for OpenAI |
| [`@anthropic-ai/wand-devtools`](packages/devtools) | Inspector, logger, and scene replay |

## Built-in Primitives

AI can compose these to create inline visuals — no code generation or sandboxing required:

| Primitive | Description |
|-----------|-------------|
| `arrow` | Directional arrow with label |
| `flow` | Step-by-step chain |
| `compare` | Side-by-side before/after |
| `box` | Container with border and background |
| `badge` | Colored tag or chip |
| `bar` | Progress/percentage bar |
| `table` | Simple data table |
| `text` | Styled text block (markdown) |
| `list` | Bulleted/numbered list |
| `divider` | Visual separator |
| `highlight` | Glow/pulse overlay |
| `annotation` | Callout with pointer |
| `compare` | Side-by-side comparison |
| `grid` | Auto-layout grid |

## Streaming

Wand streams AI responses progressively:

1. **Actions** execute immediately (highlights appear as AI "thinks")
2. **Primitives** render as they arrive
3. **Text** streams word-by-word
4. **Widgets** render when their data is complete
5. **Suggestions** appear at the end

This gives the feeling of AI "presenting" — first it focuses the relevant parts of the screen, then builds the explanation, then offers next steps.

## Architecture

See [DESIGN.md](DESIGN.md) for the full architecture document, including the scene schema, provider integration, and implementation phases.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, project structure, and PR guidelines.

## License

[MIT](LICENSE)
