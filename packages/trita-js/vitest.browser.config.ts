import { defineConfig } from "vitest/config";

/** Apart from vitest.config.ts: these tests need a browser (see "The tests" in CONTRIBUTING.md). */
export default defineConfig({
  test: {
    include: ["test/**/*.browser-test.ts"],
    // Longer than one step in the browser may take (5 seconds), so that the error names that step.
    testTimeout: 20_000,
  },
});
