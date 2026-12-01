# Pickup workflow comparison

Run `pnpm beta:pack` and then `WAND_TEST_RELEASE_DIR="$PWD/.wand/release" node scripts/verify-package.mjs --compare-pickups` from the mini-app workspace. Both runs start with a clean copy of the same standalone starter. They share its SQLite pickup service, authentication, widget, browser host, and Playwright acceptance test. Each gets separate owner and reader credentials and a fresh database.

The second run substitutes mcp-use 2.12.10 for Wand's MCP route. It registers the same prebuilt view as an MCP Apps resource. Its Next.js config loads the server library as an external Node package. The Wand profile supplies the test host's entry selector in both runs. This comparison covers the cost of connecting an existing view and service. mcp-use also provides its own native view build and inspector. [mcp-use TypeScript documentation](https://docs.mcp-use.com/v2/typescript/getting-started/welcome)

The timer runs from clean consumer setup through the first passing browser test in Next.js development mode. It includes dependency installation, view builds, server startup and test execution. The same machine and package cache serve both runs. Human development time and production-host latency require separate measurement.
