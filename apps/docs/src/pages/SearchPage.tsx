import DocsLayout from "@/components/DocsLayout";
import SearchResults from "@/components/SearchResults";
import type { Base } from "@/content/bases";
import type { Docs } from "@/content/navigation";
import { MAXIMUM_QUERY_LENGTH } from "@/lib/search-pages";
import { SITE_NAME } from "@/lib/site-name";

/** Where the search box goes without JavaScript, or with Enter. */
export default function SearchPage({ docs, query }: { docs: Docs; query: string }) {
  const shownQuery = query.slice(0, MAXIMUM_QUERY_LENGTH).trim();
  const pathInDocs = (base: Base) => `/${base}/search${shownQuery && `?q=${encodeURIComponent(shownQuery)}`}`;
  return (
    <DocsLayout
      docs={docs}
      pathsByBase={{ hono: pathInDocs("hono"), fetch: pathInDocs("fetch") }}
      title={shownQuery ? `Search: ${shownQuery} · ${SITE_NAME}` : `Search · ${SITE_NAME}`}
      description="Search the documentation of Trita.js."
      searchQuery={shownQuery}
      hideFromSearchEngines
    >
      <h1 className="mb-6 text-3xl font-bold">{shownQuery ? `Search: ${shownQuery}` : "Search"}</h1>
      <SearchResults docs={docs} query={query} />
    </DocsLayout>
  );
}
