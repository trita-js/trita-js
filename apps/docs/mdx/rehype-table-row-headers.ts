import { walk, type TreeNode } from "./hast.ts";

function rowsOf(table: TreeNode): TreeNode[] {
  const rows: TreeNode[] = [];
  walk(table, (node) => {
    if (node.type === "element" && node.tagName === "tr") rows.push(node);
  });
  return rows;
}

function cellsOf(row: TreeNode | undefined): TreeNode[] {
  return (row?.children ?? []).filter((child) => child.type === "element" && (child.tagName === "th" || child.tagName === "td"));
}

function isEmpty(node: TreeNode): boolean {
  return (node.children ?? []).every((child) => child.type === "text" && !child.value?.trim());
}

/**
 * If the first header cell is empty, the first cell of every row becomes a row header, which Markdown does not have. A
 * screen reader then reads it with the other cells of the row.
 */
export function rehypeTableRowHeaders() {
  return (tree: TreeNode) => {
    walk(tree, (node) => {
      if (node.type !== "element" || node.tagName !== "table") return;
      const rows = rowsOf(node);
      const firstHeaderCell = cellsOf(rows[0])[0];
      if (!firstHeaderCell || firstHeaderCell.tagName !== "th" || !isEmpty(firstHeaderCell)) return;
      for (const row of rows.slice(1)) {
        const firstCell = cellsOf(row)[0];
        if (firstCell?.tagName !== "td") continue;
        firstCell.tagName = "th";
        firstCell.properties = { ...firstCell.properties, scope: "row" };
      }
    });
  };
}
