import { textOf, walk, type TreeNode } from "./hast.ts";

function isTableScrollBox(node: TreeNode): boolean {
  const className = node.properties?.className;
  return Array.isArray(className) && className.includes("table-scroll");
}

/** The name of the box: the column headers. */
function labelOf(table: TreeNode): string {
  const headers: string[] = [];
  walk(table, (node) => {
    if (node.type === "element" && node.tagName === "th" && !node.properties?.scope) {
      const text = textOf(node).trim();
      if (text) headers.push(text);
    }
  });
  return headers.length ? `Table: ${headers.join(", ")}` : "Table";
}

/**
 * Puts every table in a box that scrolls sideways, also with the keyboard (tabindex). Not the table itself: with
 * display: block, some screen readers no longer read it as a table.
 */
export function rehypeScrollableTables() {
  return (tree: TreeNode) => {
    walk(tree, (node) => {
      // walk() also visits the box that was just made.
      if (isTableScrollBox(node)) return;
      for (const [index, child] of (node.children ?? []).entries()) {
        if (child.type !== "element" || child.tagName !== "table") continue;
        node.children![index] = {
          type: "element",
          tagName: "div",
          properties: { className: ["table-scroll"], role: "region", tabIndex: 0, ariaLabel: labelOf(child) },
          children: [child],
        };
      }
    });
  };
}
