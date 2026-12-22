import { Fragment } from "react";
import type { Heading } from "../../mdx/rehype-export-headings";

/** The name of a function has no spaces: a long one may break before a capital, instead of being too wide. */
function HeadingText({ text }: { text: string }) {
  if (!text.endsWith("()")) return text;
  return text.split(/(?<=[a-z])(?=[A-Z])/).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** Stays in place while the page scrolls. The browser marks the heading you are at (:target-current), if it can. */
export default function TableOfContents({ headings }: { headings: Heading[] }) {
  return (
    <nav
      aria-label="On this page"
      className="hidden text-sm lg:sticky lg:top-22 lg:block lg:max-h-[calc(100dvh-7.5rem)] lg:self-start lg:overflow-y-auto"
    >
      <p className="mb-2 font-semibold">On this page</p>
      <ul className="text-zinc-600 [scroll-target-group:auto] dark:text-zinc-400">
        {headings.map(({ id, depth, text }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              className={`block border-l border-zinc-500/25 py-0.5 hover:text-zinc-950 dark:hover:text-white [&:target-current]:border-current [&:target-current]:text-zinc-950 dark:[&:target-current]:text-white ${depth === 3 ? "pl-6" : "pl-3"}`}
            >
              <HeadingText text={text} />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
