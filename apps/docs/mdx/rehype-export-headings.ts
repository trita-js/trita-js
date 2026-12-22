import { addExportConst, textOf, walk, type TreeNode } from "./hast.ts";

export interface Heading {
  depth: 1 | 2 | 3;
  text: string;
  id: string;
}

export function headingDepth({ tagName }: TreeNode): Heading["depth"] | undefined {
  return tagName === "h1" ? 1 : tagName === "h2" ? 2 : tagName === "h3" ? 3 : undefined;
}

export function headingId(node: TreeNode): string {
  const id = node.properties?.id;
  if (typeof id !== "string") {
    throw new Error(`[docs] heading without an id: "${textOf(node)}". Does rehype-slug run before this plugin?`);
  }
  return id;
}

/** Adds `export const headings` to a page, for the table of contents. After rehype-slug, which sets the ids. */
export function rehypeExportHeadings() {
  return (tree: TreeNode) => {
    const headings: Heading[] = [];
    walk(tree, (node) => {
      const depth = node.type === "element" && headingDepth(node);
      if (depth) headings.push({ depth, text: textOf(node), id: headingId(node) });
    });
    addExportConst(tree, "headings", headings);
  };
}
