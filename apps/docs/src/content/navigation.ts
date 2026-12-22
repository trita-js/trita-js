/// <reference path="../../mdx/mdx-pages.d.ts" />
import type { MDXContent } from "mdx/types";
import type { Heading } from "../../mdx/rehype-export-headings";
import type { SearchSection } from "../../mdx/rehype-export-search-sections";
import { pathForBase } from "../../mdx/remark-for-base";
import { BASES, type Base } from "@/content/bases";

/** What an MDX file exports. */
export interface MdxPage {
  default: MDXContent;
  title: string;
  description: string;
  headings: Heading[];
  searchSections: SearchSection[];
  /** Whether the text is not the same for every base. */
  differsPerBase: boolean;
}

export interface DocsPage {
  /** With the base: /hono/caching-data. */
  path: string;
  /** The same page in the docs for each base. */
  pathsByBase: Record<Base, string>;
  /** Whether search engines get this page once for each base, or only the one for the first base. */
  isIndexedPerBase: boolean;
  page: MdxPage;
}

export interface DocsSection {
  title: string;
  pages: DocsPage[];
}

/** The docs for one base. The links in them stay within that base. */
export interface Docs {
  base: Base;
  /** The first page: /hono. */
  path: string;
  sections: DocsSection[];
  /** The pages of all sections. */
  pages: DocsPage[];
}

interface OutlinePage {
  path: string;
  file: string;
  /** For a page with only a few words in <ForBase>: search engines take two of those for copies. */
  isNearlySamePerBase?: boolean;
}

/** The pages, in the order of the menu. An MDX file that is not here is not a page. */
const OUTLINE: { title: string; pages: OutlinePage[] }[] = [
  {
    title: "Getting started",
    pages: [
      { path: "/", file: "getting-started/introduction", isNearlySamePerBase: true },
      { path: "/installation", file: "getting-started/installation" },
      { path: "/first-app", file: "getting-started/first-app" },
    ],
  },
  {
    title: "Guides",
    pages: [
      { path: "/routes", file: "guides/routes" },
      { path: "/document", file: "guides/document", isNearlySamePerBase: true },
      { path: "/fetching-data", file: "guides/fetching-data" },
      { path: "/client-components", file: "guides/client-components" },
      { path: "/reading-the-url", file: "guides/reading-the-url" },
      { path: "/forms", file: "guides/forms" },
      { path: "/errors", file: "guides/errors" },
      { path: "/caching-data", file: "guides/caching-data", isNearlySamePerBase: true },
      { path: "/shared-cache-store", file: "guides/shared-cache-store" },
      { path: "/caching-pages", file: "guides/caching-pages" },
      { path: "/content-security-policy", file: "guides/content-security-policy", isNearlySamePerBase: true },
      { path: "/fetching-server-components", file: "guides/fetching-server-components", isNearlySamePerBase: true },
      { path: "/faster-navigation", file: "guides/faster-navigation" },
      { path: "/production", file: "guides/production" },
    ],
  },
  {
    title: "Explanation",
    pages: [
      { path: "/how-it-works", file: "explanation/how-it-works", isNearlySamePerBase: true },
    ],
  },
  {
    title: "Reference",
    pages: [
      { path: "/api", file: "reference/api" },
      { path: "/limitations", file: "reference/limitations", isNearlySamePerBase: true },
    ],
  },
];

/** Written out per base, because Vite only accepts a glob with a fixed query. */
const FILES_BY_BASE: Record<Base, Record<string, MdxPage>> = {
  hono: import.meta.glob<MdxPage>("./*/*.mdx", { query: "?base=hono", eager: true }),
  fetch: import.meta.glob<MdxPage>("./*/*.mdx", { query: "?base=fetch", eager: true }),
};

function docsForBase(base: Base): Docs {
  const sections = OUTLINE.map(({ title, pages }) => ({
    title,
    pages: pages.map(({ path, file, isNearlySamePerBase = false }): DocsPage => {
      const page = FILES_BY_BASE[base][`./${file}.mdx`];
      if (!page) throw new Error(`content/navigation.ts: there is no content/${file}.mdx`);
      return {
        path: pathForBase(base, path),
        pathsByBase: { hono: pathForBase("hono", path), fetch: pathForBase("fetch", path) },
        isIndexedPerBase: page.differsPerBase && !isNearlySamePerBase,
        page,
      };
    }),
  }));
  return { base, path: `/${base}`, sections, pages: sections.flatMap((section) => section.pages) };
}

export const allDocs: Docs[] = BASES.map(({ base }) => docsForBase(base));

export const canonicalPathOf = ({ path, pathsByBase, isIndexedPerBase }: DocsPage) =>
  isIndexedPerBase ? path : pathsByBase[BASES[0].base];
