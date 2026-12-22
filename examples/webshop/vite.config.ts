import react from "@vitejs/plugin-react";
import { trita } from "trita-js/vite";
import { defineConfig } from "vite";

export default defineConfig({
  // Reads the alias @/ from tsconfig.json.
  resolve: { tsconfigPaths: true },
  plugins: [
    trita({
      appModule: "src/server.tsx",
      productionServerModule: "src/production-server.ts",
    }),
    react(),
  ],
});
