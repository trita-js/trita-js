import { limitCacheLifetime } from "trita-js/server";
import CodeBlock from "@/components/CodeBlock";
import DocsLayout from "@/components/DocsLayout";
import Icon from "@/components/Icon";
import { PackageManagerCommand, PackageManagerCommands } from "@/components/PackageManagerCommands";
import { BASES } from "@/content/bases";
import { canonicalPathOf, type Docs, type DocsPage } from "@/content/navigation";
import { SITE_NAME } from "@/lib/site-name";
import { PAGE_LIFETIME_SECONDS } from "@/server-settings";

const PAGE_LINK_CLASS_NAME = "rounded-md border border-zinc-500/40 px-4 py-3 hover:bg-zinc-500/15";

/** A page from content/, with links to the previous and the next one. */
export default function ContentPage({ docs, current }: { docs: Docs; current: DocsPage }) {
  limitCacheLifetime({ maxAgeSeconds: PAGE_LIFETIME_SECONDS });
  const { default: Content, title, description, headings } = current.page;
  const index = docs.pages.indexOf(current);
  const previous = docs.pages[index - 1];
  const next = docs.pages[index + 1];
  // A search engine shows both versions, so their titles say which one it is.
  const baseName = current.isIndexedPerBase && BASES.find(({ base }) => base === docs.base)!.name;

  return (
    <DocsLayout
      docs={docs}
      title={`${title}${baseName ? ` (${baseName})` : ""} · ${SITE_NAME}`}
      description={description}
      currentPath={current.path}
      canonicalPath={canonicalPathOf(current)}
      pathsByBase={current.pathsByBase}
      headings={headings}
    >
      {/* prose-code:before/after: otherwise the typography plugin puts backticks around inline code. */}
      <article className="prose prose-zinc max-w-none dark:prose-invert prose-pre:border prose-pre:border-zinc-500/25 prose-code:before:content-none prose-code:after:content-none">
        <Content components={{ pre: CodeBlock, PackageManagerCommands, PackageManagerCommand }} />
      </article>
      <nav aria-label="Previous and next" className="mt-12 grid gap-4 sm:grid-cols-2">
        {previous && (
          <a href={previous.path} className={PAGE_LINK_CLASS_NAME}>
            <span className="flex items-center gap-1 text-sm text-zinc-600 dark:text-zinc-400">
              <Icon>
                <path d="M19 12H5M11 6l-6 6 6 6" />
              </Icon>
              Previous
            </span>
            <span className="font-semibold">{previous.page.title}</span>
          </a>
        )}
        {next && (
          <a href={next.path} className={`text-right sm:col-start-2 ${PAGE_LINK_CLASS_NAME}`}>
            <span className="flex items-center justify-end gap-1 text-sm text-zinc-600 dark:text-zinc-400">
              Next
              <Icon>
                <path d="M5 12h14M13 6l6 6-6 6" />
              </Icon>
            </span>
            <span className="font-semibold">{next.page.title}</span>
          </a>
        )}
      </nav>
    </DocsLayout>
  );
}
