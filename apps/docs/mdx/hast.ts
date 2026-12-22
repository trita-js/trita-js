import { valueToEstree } from "estree-util-value-to-estree";

/** Just enough of the types of hast and MDX for the plugins in this folder. */
export interface TreeNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeNode[];
  data?: unknown;
}

export function walk(node: TreeNode, visit: (node: TreeNode) => void) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function textOf(node: TreeNode): string {
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(textOf).join("");
}

/** Adds `export const <name> = <value>` to the module of the page. */
export function addExportConst(tree: TreeNode, name: string, value: unknown) {
  tree.children ??= [];
  tree.children.push({
    type: "mdxjsEsm",
    value: "",
    data: {
      estree: {
        type: "Program",
        sourceType: "module",
        body: [
          {
            type: "ExportNamedDeclaration",
            specifiers: [],
            declaration: {
              type: "VariableDeclaration",
              kind: "const",
              declarations: [
                { type: "VariableDeclarator", id: { type: "Identifier", name }, init: valueToEstree(value) },
              ],
            },
          },
        ],
      },
    },
  });
}
