import path from "node:path";
import rehypeShiki from "@shikijs/rehype";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import rehypeSlug from "rehype-slug";
import remarkGfm from "remark-gfm";
import { trita } from "trita-js/vite";
import { defineConfig } from "vite";
import { mdxForEachBase } from "./mdx/mdx-for-each-base.ts";
import { rehypeExportHeadings } from "./mdx/rehype-export-headings.ts";
import { rehypeExportSearchSections } from "./mdx/rehype-export-search-sections.ts";
import { rehypeHeadingLinks } from "./mdx/rehype-heading-links.ts";
import { rehypeScrollableTables } from "./mdx/rehype-scrollable-tables.ts";
import { rehypeTableRowHeaders } from "./mdx/rehype-table-row-headers.ts";
import { remarkPackageManagerCommands } from "./mdx/remark-package-manager-commands.ts";

export default defineConfig({
  // The same as paths in tsconfig.json. Not resolve.tsconfigPaths: Vite applies that only to TypeScript, not to MDX.
  resolve: { alias: { "@": path.join(import.meta.dirname, "src") } },
  plugins: [
    ...mdxForEachBase({
      remarkPlugins: [remarkGfm, remarkPackageManagerCommands],
      rehypePlugins: [
        // In this order: rehypeSlug sets the ids, and rehypeHeadingLinks adds a # to the headings that the two before it read.
        rehypeSlug,
        rehypeExportHeadings,
        rehypeExportSearchSections,
        rehypeHeadingLinks,
        rehypeTableRowHeaders,
        rehypeScrollableTables,
        // The -default themes have enough contrast; the ones without it do not.
        [rehypeShiki, { themes: { light: "github-light-default", dark: "github-dark-default" } }],
      ],
    }),
    react(),
    tailwindcss(),
    trita({ appModule: "src/server.tsx", productionServerModule: "src/production-server.ts" }),
  ],
});
