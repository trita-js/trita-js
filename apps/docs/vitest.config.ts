import { defineConfig } from "vitest/config";

/** test/site.test.ts builds the site and starts its production server; the other tests are unit tests. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
