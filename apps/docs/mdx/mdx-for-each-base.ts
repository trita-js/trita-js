import mdx, { type Options } from "@mdx-js/rollup";
import type { Plugin } from "vite";
import { BASES } from "../src/content/bases.ts";
import { remarkForBase } from "./remark-for-base.ts";

/** "caching-data.mdx?base=hono" is that page for Hono (see remark-for-base.ts). */
export function mdxForEachBase(options: Options): Plugin[] {
  return [undefined, ...BASES.map(({ base }) => base)].map((base) => {
    const plugin = mdx({ ...options, remarkPlugins: [...(options.remarkPlugins ?? []), [remarkForBase, { base }]] });
    return {
      name: `docs:mdx${base ? `-for-${base}` : ""}`,
      // Before the other plugins, so that they see plain JavaScript.
      enforce: "pre",
      config: plugin.config,
      transform(code, id) {
        if ((new URLSearchParams(id.split("?")[1]).get("base") ?? undefined) !== base) return undefined;
        return plugin.transform.call(this, code, id);
      },
    } as Plugin;
  });
}
