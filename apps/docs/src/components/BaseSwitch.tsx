import { BASES, type Base } from "@/content/bases";

/** The choice between Hono and fetch: plain links to the same page of the other docs. */
export default function BaseSwitch({ current, pathsByBase }: { current: Base; pathsByBase: Record<Base, string> }) {
  return (
    <ul aria-label="Docs for" className="ml-2 flex w-32 rounded-md border border-zinc-500/40 p-0.5 lg:ml-0 lg:w-36">
      {BASES.map(({ base, name }) => (
        <li key={base} className="flex-1">
          <a
            href={pathsByBase[base]}
            aria-current={base === current ? "true" : undefined}
            className="relative block px-2 py-1 text-center text-zinc-600 hover:text-zinc-950 aria-[current=true]:font-medium aria-[current=true]:text-zinc-950 dark:text-zinc-400 dark:hover:text-white dark:aria-[current=true]:text-white"
          >
            {/* Its own name in the view transition: it slides to the other side, while the page fades. */}
            {base === current && (
              <span className="absolute inset-0 rounded bg-zinc-500/15 [view-transition-name:chosen-base]" />
            )}
            {name}
          </a>
        </li>
      ))}
    </ul>
  );
}
