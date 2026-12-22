import { defineConfig } from "vitest/config";

/**
 * The tests of Trita.js. Run them in the dev container (Node 26), from the root:
 *
 *   pnpm --filter trita-js test
 *
 * The Trita.js Vite plugin normally sets __TRITA_BUILD_ID__; for unit tests (without that plugin) it is set here.
 */
export default defineConfig({
  define: { __TRITA_BUILD_ID__: JSON.stringify("test") },
  test: {
    include: ["test/**/*.test.{ts,tsx}"],
    // The integration test builds an app and starts servers: no parallel files that get in each other's way.
    fileParallelism: false,
  },
});
