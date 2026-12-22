import type { ReactNode } from "react";
import type { Heading } from "../../mdx/rehype-export-headings";
import BaseSwitch from "@/components/BaseSwitch";
import DocsMenu from "@/components/DocsMenu";
import Document from "@/components/Document";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import TableOfContents from "@/components/TableOfContents";
import ThemeToggle from "@/components/ThemeToggle";
import type { Base } from "@/content/bases";
import type { Docs } from "@/content/navigation";

/** The frame of every page of the docs: the bar, all pages on the left, and the headings of this page on the right. */
export default function DocsLayout({
  docs,
  title,
  description,
  currentPath,
  canonicalPath,
  pathsByBase,
  headings = [],
  searchQuery,
  hideFromSearchEngines,
  children,
}: {
  docs: Docs;
  /** Complete, with the name of the site. */
  title: string;
  description: string;
  /** The page to mark in the menu. */
  currentPath?: string;
  canonicalPath?: string;
  /** This page in the docs for each base. */
  pathsByBase: Record<Base, string>;
  headings?: Heading[];
  searchQuery?: string;
  hideFromSearchEngines?: boolean;
  children: ReactNode;
}) {
  return (
    <Document
      title={title}
      description={description}
      canonicalPath={canonicalPath}
      hideFromSearchEngines={hideFromSearchEngines}
    >
      <SiteHeader>
        <BaseSwitch current={docs.base} pathsByBase={pathsByBase} />
        <DocsMenu docs={docs} currentPath={currentPath} searchQuery={searchQuery} />
        <ThemeToggle className="-mr-2 -ml-1 lg:-ml-5" />
      </SiteHeader>

      {/* The space on the left is for the pages of DocsMenu. */}
      <div className="mx-auto max-w-7xl px-4 py-8 lg:grid lg:grid-cols-[minmax(0,1fr)_12rem] lg:gap-10 lg:pl-[17.5rem]">
        <div className="min-w-0">
          <main id="content">{children}</main>
          <SiteFooter />
        </div>
        {headings.length > 0 && <TableOfContents headings={headings} />}
      </div>
    </Document>
  );
}
