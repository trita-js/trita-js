import type { Docs } from "@/content/navigation";
import { MAXIMUM_QUERY_LENGTH, searchPages, searchTerms } from "@/lib/search-pages";

/** On the search page, and as a response of its own for the search box. The text of the pages stays on the server. */
export default function SearchResults({ docs, query }: { docs: Docs; query: string }) {
  if (searchTerms(query).length === 0) {
    return <p className="text-zinc-600 dark:text-zinc-400">Type one or more words to search the docs.</p>;
  }

  const hits = searchPages(docs.pages, query);
  if (hits.length === 0) {
    return (
      <p className="text-zinc-600 dark:text-zinc-400">
        Nothing found for “{query.slice(0, MAXIMUM_QUERY_LENGTH)}”.
      </p>
    );
  }

  return (
    <ul className="space-y-1">
      {hits.map((hit) => (
        <li key={hit.href}>
          <a href={hit.href} className="block rounded-md px-3 py-2 hover:bg-zinc-500/10 focus:bg-zinc-500/10">
            <span className="block font-medium">
              {hit.pageTitle}
              {hit.heading && <span className="text-zinc-600 dark:text-zinc-400"> › {hit.heading}</span>}
            </span>
            <span className="mt-0.5 block text-sm text-zinc-600 dark:text-zinc-400">
              {hit.snippet.map((part, index) =>
                part.isMatch ? (
                  <mark key={index} className="rounded-sm bg-yellow-200 px-0.5 text-inherit dark:bg-yellow-500/20">
                    {part.text}
                  </mark>
                ) : (
                  part.text
                ),
              )}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
