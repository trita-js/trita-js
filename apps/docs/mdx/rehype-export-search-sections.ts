import { addExportConst, textOf, type TreeNode } from "./hast.ts";
import { headingId } from "./rehype-export-headings.ts";

/** The text under an h2 or h3, up to the next one. The introduction of a page has no id and no heading. */
export interface SearchSection {
  id: string;
  heading: string;
  text: string;
}

function toSection({ id, heading, parts }: { id: string; heading: string; parts: string[] }): SearchSection {
  return { id, heading, text: parts.join(" ").replace(/\s+/g, " ").trim() };
}

/** Adds `export const searchSections` to a page, for the search. After rehype-slug, which sets the ids. */
export function rehypeExportSearchSections() {
  return (tree: TreeNode) => {
    const sections: SearchSection[] = [];
    let current: { id: string; heading: string; parts: string[] } = { id: "", heading: "", parts: [] };

    for (const node of tree.children ?? []) {
      if (node.type === "element" && (node.tagName === "h2" || node.tagName === "h3")) {
        sections.push(toSection(current));
        current = { id: headingId(node), heading: textOf(node), parts: [] };
        continue;
      }
      if (node.type === "element" || node.type === "mdxJsxFlowElement") current.parts.push(textOf(node));
    }
    sections.push(toSection(current));

    addExportConst(
      tree,
      "searchSections",
      sections.filter((section) => section.heading || section.text),
    );
  };
}
