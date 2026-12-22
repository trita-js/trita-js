import { textOf, walk, type TreeNode } from "./hast.ts";
import { headingDepth, headingId } from "./rehype-export-headings.ts";

/**
 * Puts a link to itself after every heading. After rehype-slug, and after the plugins that read the text of the headings:
 * otherwise they read the # too.
 */
export function rehypeHeadingLinks() {
  return (tree: TreeNode) => {
    walk(tree, (node) => {
      if (node.type !== "element" || !headingDepth(node)) return;
      const id = headingId(node);
      node.children ??= [];
      node.children.push(
        { type: "text", value: " " },
        {
          type: "element",
          tagName: "a",
          properties: { href: `#${id}`, className: ["heading-link"], ariaLabel: `Link to ${textOf(node)}` },
          children: [{ type: "text", value: "#" }],
        },
      );
    });
  };
}
