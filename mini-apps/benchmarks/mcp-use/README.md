# Pickup workflow comparison

Run `pnpm beta:pack` and then `WAND_TEST_RELEASE_DIR="$PWD/.wand/release" node scripts/verify-package.mjs --compare-pickups` from the mini-app workspace. Both runs start with a clean copy of the same standalone starter. They share its SQLite pickup service, authentication, widget, browser host, and Playwright acceptance test. Each gets separate owner and reader credentials and a fresh database.

The second run substitutes mcp-use 2.12.10 for Wand's MCP route. Vite builds the same DOM task source into an inline mcp-use view, and `registerViews` binds it to the launch tool. The Next.js config loads the server library as an external Node package. The Wand profile supplies the test host's entry selector in both runs. This comparison covers the cost of connecting an existing view and service. mcp-use also provides its own view builder and inspector. [mcp-use TypeScript documentation](https://docs.mcp-use.com/v2/typescript/getting-started/welcome)

The timer runs from clean consumer setup through the first passing browser test in Next.js development mode. It includes dependency installation, view builds, server startup and test execution. The same machine and package cache serve both runs. Human development time and production-host latency require separate measurement.

The current tests open two tasks on the same account, change the selection in each, reject a stale edit and resume by task ID. They also send a saved choice to chat, reject a stale handoff and recover a task reference when the host declines a message. Both routes use the same Wand renderer and test host. This isolates the server adapter. The historical timings and line counts below predate `handoff.ask` and the second test.

## Two-task run with the DOM view

On December 14, 2026, both routes passed the two-window test using the 0.1.0-beta.6 starter with the optional Next.js backend. Wand took 5.3 seconds from installation to a passing test. The mcp-use route took 5.1 seconds. The Rust server runs in the release suite and is outside this adapter comparison. Wand ran first and both used a warm local store. This single run cannot establish a speed advantage.

Wand added a [46-line pickup binding](../../examples/lunch/src/pickup/feature.ts) and reused the existing [10-line HTTP route](../../tests/fixtures/next-lunch/app/api/mcp/route.ts) and view builder. The comparison uses a [115-line pickup route](route.ts.template), a [21-line view build](build-view.mjs) and a [5-line Next.js config](next.config.ts.template). These counts include imports and exclude blank lines. Both runs use Wand’s task description, renderer and manifest. The counts describe the integration work in this fixture.

## Recorded run with the original React pickup view

On December 1, 2026, both adapters passed the same selection, rescheduling, reopening and authorization checks. Wand ran first on the same Mac with a warm pnpm store. The timings and line counts below describe that revision. [Measured source](https://github.com/HayatoKanee/wand/tree/9f7c6b7505b95bbd8d957955b0176fa6d9f93477/mini-apps/benchmarks/mcp-use)

| Integration     | Clean install to passing test | Product and host integration code in this example                                                       |
| --------------- | ----------------------------: | ------------------------------------------------------------------------------------------------------- |
| Wand            |                        53.5 s | 75 nonblank lines declare the pickup feature. The existing 11-line MCP route handles it with no edits.  |
| mcp-use 2.12.10 |                        62.1 s | 108 nonblank lines in the pickup route, 14 in the equivalent Vite view build, and 5 in the Next config. |

The counts include imports and formatting, and exclude the shared domain service, React UI and test. Today Wand discovers views by directory. The mcp-use comparison builds both cart and pickup views in its 21-line build script. Its own standard scaffold could change the amount of glue required. [Wand feature](../../examples/lunch/src/pickup/feature.ts) · [mcp-use route](route.ts.template) · [View build](build-view.mjs) · [Shared test](../../tests/lunch.spec.ts)
