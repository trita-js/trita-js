import { PACKAGE_MANAGERS, type PackageManager } from "../src/content/package-managers.ts";
import type { TreeNode } from "./hast.ts";

const mdxElement = (name: string, attributes: Record<string, string>, children: TreeNode[]) =>
  ({
    type: "mdxJsxFlowElement",
    name,
    attributes: Object.entries(attributes).map(([name, value]) => ({ type: "mdxJsxAttribute", name, value })),
    children,
  }) as TreeNode;

/** "npm install --save-dev vite" → "yarn add --dev vite". */
export function commandFor(packageManager: PackageManager, npmCommand: string): string {
  if (packageManager === "npm") return npmCommand;

  const packages = /^npm install (?:--save-(dev|exact) )?([^-].*)$/.exec(npmCommand);
  if (packages) {
    const optionPrefix = packageManager === "pnpm" ? "--save-" : "--";
    return `${packageManager} add ${packages[1] ? `${optionPrefix}${packages[1]} ` : ""}${packages[2]}`;
  }

  const script = /^npm (?:run ([\w:-]+)|(start))$/.exec(npmCommand);
  // "bun build" is the bundler of Bun, not the script.
  if (script) return `${packageManager} ${packageManager === "bun" ? "run " : ""}${script[1] ?? script[2]}`;

  throw new Error(`[docs] no ${packageManager} version of this command: ${npmCommand}`);
}

function replaceCommandBlocks(parent: TreeNode) {
  if (!parent.children) return;
  parent.children = parent.children.map((node: TreeNode & { lang?: string }) => {
    if (node.type !== "code" || node.lang !== "bash" || !node.value?.startsWith("npm ")) {
      replaceCommandBlocks(node);
      return node;
    }
    const npmCommands = node.value.split("\n");
    return mdxElement(
      "PackageManagerCommands",
      {},
      PACKAGE_MANAGERS.map(({ packageManager }) =>
        mdxElement("PackageManagerCommand", { packageManager }, [
          { ...node, value: npmCommands.map((command) => commandFor(packageManager, command)).join("\n") } as TreeNode,
        ]),
      ),
    );
  });
}

/** Shows a bash block with npm commands for every package manager, with a choice above it. */
export function remarkPackageManagerCommands() {
  return (tree: TreeNode) => {
    replaceCommandBlocks(tree);
  };
}
