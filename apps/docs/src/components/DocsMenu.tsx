import DocsMenuEffects from "@/components/DocsMenuEffects";
import ProjectLinks from "@/components/ProjectLinks";
import SearchBox from "@/components/SearchBox";
import type { Docs } from "@/content/navigation";

const MENU_ID = "docs-menu"; // also in styles.css

/**
 * The search box, all pages and the links to the project. On a small screen a popover, so it opens without JavaScript.
 * On a large screen it has no box of its own (contents): the parts are in the bar, and the pages below it as a sidebar.
 */
export default function DocsMenu({
  docs,
  currentPath,
  searchQuery,
}: {
  docs: Docs;
  currentPath?: string;
  searchQuery?: string;
}) {
  return (
    <>
      <button
        type="button"
        popoverTarget={MENU_ID}
        className="ml-auto rounded-md border border-zinc-500/40 px-3 py-1.5 hover:bg-zinc-500/15 lg:hidden"
      >
        Menu
      </button>
      <div
        id={MENU_ID}
        popover="auto"
        className="fixed inset-x-0 top-14 bottom-0 h-auto w-full overflow-y-auto bg-white p-4 text-inherit lg:contents dark:bg-zinc-950"
      >
        <SearchBox searchPath={`${docs.path}/search`} initialQuery={searchQuery} className="mb-6 lg:mb-0 lg:ml-auto lg:w-80" />
        <nav
          aria-label="Docs"
          className="lg:absolute lg:top-full lg:left-4 lg:h-[calc(100dvh-3.5rem)] lg:w-56 lg:overflow-y-auto lg:py-8"
        >
          {docs.sections.map((section) => (
            <div key={section.title} className="mb-6">
              <p className="mb-2 font-semibold">{section.title}</p>
              <ul>
                {section.pages.map(({ path, page }) => (
                  <li key={path}>
                    <a
                      href={path}
                      aria-current={path === currentPath ? "page" : undefined}
                      className="sidebar-link block border-l border-zinc-500/25 py-0.5 pl-3 text-zinc-600 hover:text-zinc-950 aria-[current=page]:border-current aria-[current=page]:font-medium aria-[current=page]:text-zinc-950 dark:text-zinc-400 dark:hover:text-white dark:aria-[current=page]:text-white"
                    >
                      {page.title}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-zinc-500/25 pt-2 lg:border-0 lg:pt-0">
          <ProjectLinks />
        </div>
      </div>
      <DocsMenuEffects menuId={MENU_ID} />
    </>
  );
}
