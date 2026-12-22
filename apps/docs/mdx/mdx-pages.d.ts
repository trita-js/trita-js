/** What a page exports: title and description from the file itself, and the rest from the plugins in this folder. */
declare module "*.mdx" {
  const MDXContent: import("mdx/types").MDXContent;
  export default MDXContent;
  export const title: string;
  export const description: string;
  export const headings: import("./rehype-export-headings.ts").Heading[];
  export const searchSections: import("./rehype-export-search-sections.ts").SearchSection[];
  export const differsPerBase: boolean;
}
