import { limitCacheLifetime } from "trita-js/server";
import { getRequestUrl } from "trita-js/url";
import CodeBlock from "@/components/CodeBlock";
import Document from "@/components/Document";
import Logo from "@/components/Logo";
import ProjectLinks from "@/components/ProjectLinks";
import SearchBox from "@/components/SearchBox";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import ThemeToggle from "@/components/ThemeToggle";
import { BASES } from "@/content/bases";
import HomeExample from "@/content/home-example.mdx";
import { publicOrigin, websiteStructuredData } from "@/lib/search-engines";
import { SITE_NAME } from "@/lib/site-name";
import { PAGE_LIFETIME_SECONDS } from "@/server-settings";

const FEATURES = [
  {
    title: "Your server, your routes",
    text: "A route is a handler that returns a Response, in an ordinary Hono app or a fetch handler. No routing from folders.",
  },
  {
    title: "Data where you use it",
    text: "Server components fetch their own data. Only what is interactive goes to the browser as JavaScript.",
  },
  {
    title: "Pages, not a router",
    text: "Every link loads a real page. The browser does the navigation, with prerendering and view transitions if you want them.",
  },
  {
    title: "Caching by the standard",
    text: "Data says how long it may be kept and with which tags. The cache headers of the page follow from that.",
  },
];

function StartLinks() {
  return (
    <div className="flex flex-wrap gap-3">
      {BASES.map(({ base, name }) => (
        <a
          key={base}
          href={`/${base}`}
          className="rounded-md border border-zinc-950 px-5 py-2.5 font-medium first:bg-zinc-950 first:text-white hover:bg-zinc-500/15 first:hover:bg-zinc-800 dark:border-zinc-50 dark:first:bg-zinc-50 dark:first:text-zinc-950 dark:first:hover:bg-zinc-300"
        >
          Start with {name}
        </a>
      ))}
    </div>
  );
}

/** The start page, without the sidebar: its links differ per base, and here nobody has chosen one yet. */
export default function HomePage() {
  limitCacheLifetime({ maxAgeSeconds: PAGE_LIFETIME_SECONDS });
  return (
    <Document
      title={`${SITE_NAME}: a React framework that stays close to the platform`}
      description="Trita.js is a fullstack React framework for Node, with server components, on your own Hono app or fetch handler."
      canonicalPath="/"
    >
      <script type="application/ld+json">{websiteStructuredData(publicOrigin(getRequestUrl().href))}</script>
      <SiteHeader>
        {/* No base is chosen here: it searches the docs for the one we advise below. */}
        <SearchBox searchPath="/hono/search" className="mx-2 min-w-0 flex-1 lg:mr-0 lg:ml-auto lg:w-80 lg:flex-none" />
        <div className="flex items-center gap-1">
          <ProjectLinks />
          <ThemeToggle className="-mr-2" />
        </div>
      </SiteHeader>
      <main id="content" className="mx-auto max-w-4xl px-4 pt-16">
        <h1 className="flex items-center gap-4 text-5xl font-bold tracking-tight">
          <Logo className="size-14" />
          {SITE_NAME}
        </h1>
        <p className="mt-4 text-balance text-xl text-zinc-600 dark:text-zinc-400">
          A fullstack React framework for Node that stays close to the platform. Server components, on a server that is yours.
        </p>

        <div className="mt-8">
          <StartLinks />
        </div>
        <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-400">
          Hono gives you routing and middleware. With fetch you write the handler yourself. Not sure? Take Hono.
        </p>

        <div className="prose prose-zinc mt-12 max-w-none dark:prose-invert prose-pre:border prose-pre:border-zinc-500/25">
          <HomeExample components={{ pre: CodeBlock }} />
        </div>

        <ul className="mt-12 grid gap-8 sm:grid-cols-2">
          {FEATURES.map(({ title, text }) => (
            <li key={title}>
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-1 text-zinc-600 dark:text-zinc-400">{text}</p>
            </li>
          ))}
        </ul>

        <div className="mt-12">
          <StartLinks />
        </div>
      </main>
      <div className="mx-auto max-w-4xl px-4 pb-8">
        <SiteFooter />
      </div>
    </Document>
  );
}
