import { isBase, type Base } from "../src/content/bases.ts";
import { addExportConst, walk, type TreeNode } from "./hast.ts";

interface MdxElement extends TreeNode {
  name?: string;
  attributes?: { name: string; value: unknown }[];
}

/** "/caching-data#tags" → "/hono/caching-data#tags", and "/" → "/hono". */
export const pathForBase = (base: Base, path: string) => `/${base}${path.replace(/^\/(?=#|$)/, "")}`;

/**
 * Makes the page for one base: removes each <ForBase> of another base, and puts the base in front of the links. Without a
 * base everything stays, because in dev Vite also asks for the file itself.
 */
export function remarkForBase({ base }: { base?: Base }) {
  return (tree: TreeNode) => {
    let differsPerBase = false;
    const keepOnlyThisBase = (nodes: TreeNode[]): TreeNode[] =>
      nodes.flatMap((node: MdxElement) => {
        const children = node.children && keepOnlyThisBase(node.children);
        if (children) node.children = children;
        if (node.name !== "ForBase") return [node];
        const wantedBase = node.attributes?.find(({ name }) => name === "base")?.value;
        if (!isBase(wantedBase)) throw new Error(`[docs] <ForBase base="…"> with an unknown base: ${JSON.stringify(wantedBase)}`);
        differsPerBase = true;
        return !base || wantedBase === base ? (children ?? []) : [];
      });
    tree.children = keepOnlyThisBase(tree.children ?? []);

    if (base) {
      walk(tree, (node: TreeNode & { url?: string }) => {
        if ((node.type === "link" || node.type === "definition") && node.url?.startsWith("/")) node.url = pathForBase(base, node.url);
      });
    }
    addExportConst(tree, "differsPerBase", differsPerBase);
  };
}
