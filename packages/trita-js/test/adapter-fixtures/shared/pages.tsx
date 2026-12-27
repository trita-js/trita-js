import {
  addCacheTags,
  addCspHashOfText,
  addCspSrc,
  createCache,
  cacheControlFromReport,
  formatCacheControl,
  type SetCacheHeaders,
  getRequestCookie,
  getRequestHeader,
  limitCacheLifetime,
  createMemoryStore,
  notFound,
  reportCacheNoStore,
  reportCachePrivate,
  redirect,
  type Csp,
  type ErrorReporter,
} from "trita-js/server";
import { getRequestUrl } from "trita-js/url";
import { Suspense, type ReactNode } from "react";
import Breaks from "../../fixture/app/Breaks.tsx";
import BreaksReact, { type BreakingPoint } from "./BreaksReact.tsx";
import Counter from "../../fixture/app/Counter.tsx";
import { Collection, CollectionItem } from "./Collection.tsx";
import FormWithClientAction from "./FormWithClientAction.tsx";
import RequestPath from "./RequestPath.tsx";
import ShowsBytes from "./ShowsBytes.tsx";
import ShowsUrls from "./ShowsUrls.tsx";
import { ServerLabel } from "../../fixture/app/ServerLabel.tsx";
import SignUpForm from "../../fixture/app/SignUpForm.tsx";
import { add, findNothing, goToThanks } from "../../fixture/app/functions.ts";
import { signUp } from "../../fixture/app/sign-up.ts";
import { chooseTheme, getTheme } from "./theme.ts";

/**
 * The pages of the adapter fixtures: every adapter (hono, fetch) puts the same routes on these
 * components. test/adapters.test.ts checks that they all respond the same.
 */

function Document({ title, children }: { title: string; children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
}

async function SlowPart() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return <p>The slow part</p>;
}

/** A client component, a slow <Suspense>, getRequestUrl() on both sides and useUrl(). */
export const HomePage = () => (
  <Document title="Home">
    <h1>Home</h1>
    <RequestPath from="a server component" />
    <ShowsUrls />
    <Counter start={3} />
    <Suspense fallback={<p>Loading…</p>}>
      <SlowPart />
    </Suspense>
  </Document>
);

function Missing(): ReactNode {
  notFound();
}
export const MissingPage = () => (
  <Document title="Gone">
    <Missing />
  </Document>
);

function MissingForThisVisitor(): ReactNode {
  getRequestCookie("theme");
  notFound();
}
export const MissingPersonalPage = () => (
  <Document title="Gone">
    <MissingForThisVisitor />
  </Document>
);

async function SlowLargePart() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return <p>{`${"y".repeat(100_000)} END-OF-PART`}</p>;
}
/** A shell that no socket buffer holds: a client that does not read makes the server wait. */
export const LargePage = () => (
  <Document title="Large">
    <p>{"x".repeat(16_000_000)}</p>
    <Suspense fallback={<p>Loading…</p>}>
      <SlowLargePart />
    </Suspense>
  </Document>
);

/** A <Suspense> part that is ready with the shell, and larger than what React writes in place by default. */
export const LargePartPage = () => (
  <Document title="Large part">
    <Suspense fallback={<p>Loading…</p>}>
      <p>{`${"z".repeat(20_000)} END-OF-LARGE-PART`}</p>
    </Suspense>
  </Document>
);

/** Bytes that are not valid UTF-8, as a prop of a client component. */
export const BinaryPropPage = () => (
  <Document title="Bytes">
    <ShowsBytes bytes={new Uint8Array([0xff, 0xfe, 0x80])} />
  </Document>
);

function Broken(): ReactNode {
  throw new Error("Broken in the shell");
}
export const BrokenPage = () => (
  <Document title="Broken">
    <Broken />
  </Document>
);

async function BrokenLater(): Promise<ReactNode> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  throw new Error("Broken inside Suspense");
}
export const BrokenPartPage = () => (
  <Document title="Broken part">
    <h1>The rest</h1>
    <Suspense fallback={<p>Loading…</p>}>
      <BrokenLater />
    </Suspense>
  </Document>
);

/** A client component that fails on the server. */
export const BrokenClientComponentPage = ({ where }: { where: "shell" | "suspense" }) => (
  <Document title="Broken client component">
    <Breaks where={where} />
  </Document>
);

async function LatePartThatBreaksReact({ at }: { at: BreakingPoint }) {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return <BreaksReact at={at} />;
}

const PageThatBreaksReact = ({ at }: { at: BreakingPoint }) => (
  <Document title="Breaks React">
    <h1>The shell</h1>
    <Suspense fallback={<p>One moment</p>}>
      <LatePartThatBreaksReact at={at} />
    </Suspense>
  </Document>
);

const MESSAGE_THAT_BREAKS_THE_ERROR_PAGE = "Broken, and the error page as well";
function BrokenTwice(): ReactNode {
  throw new Error(MESSAGE_THAT_BREAKS_THE_ERROR_PAGE);
}
export const PageWithBrokenErrorPage = () => (
  <Document title="Broken twice">
    <BrokenTwice />
  </Document>
);

/** On one line, so that the test can find it in the log. */
export const logReportedError: ErrorReporter = (error, { request, didRequestFail }) => {
  const { message, cause } = error as Error;
  console.log(`reported ${JSON.stringify({ message, cause: (cause as Error | undefined)?.message, path: new URL(request.url).pathname, didRequestFail })}`);
};

/** An answer of another server as the cause: it is not for the visitor. */
export function throwUpstreamError(): never {
  throw new Error("The CMS failed", { cause: new Response("secret of the CMS", { status: 401, headers: { "Set-Cookie": "cms=1" } }) });
}

export const TWO_COOKIES: [string, string][] = [["Set-Cookie", "a=1"], ["Set-Cookie", "b=2"]];

function RedirectsWithCookie(): ReactNode {
  redirect("/", 303, { headers: { "Set-Cookie": "from-redirect=yes; Path=/" } });
}
export const RedirectingPage = () => (
  <Document title="Away from here">
    <RedirectsWithCookie />
  </Document>
);

export const SignUpPage = () => (
  <Document title="Sign up">
    <SignUpForm action={signUp} />
  </Document>
);

export const Part = () => <ServerLabel text="fetched" />;

/**
 * The CSP of the fixtures: scripts and styles of the site itself, no frames, and what a page adds. style-src
 * allows 'unsafe-inline' for the style props of React: a hash that a page adds must not break those. On every
 * page except those under STREAMED_PATH_PREFIX: a page with a policy renders completely, and those pages must stream.
 */
export const csp: Csp = {
  "script-src": ["'self'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "frame-src": ["'none'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
};

/** The pages without a Content Security Policy, so that they stream. */
export const STREAMED_PATH_PREFIX = "/streamed/";

/** Per path, with and without streaming. */
export const pagesThatBreakReact = Object.fromEntries(
  (["digest", "then", "write"] as const).flatMap((at) =>
    ["/", STREAMED_PATH_PREFIX].map((prefix) => [`${prefix}breaks-react/${at}`, <PageThatBreaksReact key={at} at={at} />]),
  ),
);

function LogsWhenRendered(): ReactNode {
  console.log("fixture: the slow part rendered");
  return <p>Rendered</p>;
}
async function SlowThenLogs() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return <LogsWhenRendered />;
}
/** A page whose slow part writes to the log once it renders: after the visitor left, it must not. */
export const SlowLoggingPage = () => (
  <Document title="Slow">
    <Suspense fallback={<p>Loading…</p>}>
      <SlowThenLogs />
    </Suspense>
  </Document>
);

/** Nothing of this page arrives before its slow part. */
export const SlowShellPage = () => (
  <Document title="Slow shell">
    <SlowThenLogs />
  </Document>
);

/** Large enough that React writes it as several pieces. */
const LongCollection = () => (
  <Collection>
    {Array.from({ length: 60 }, (_, index) => (
      <CollectionItem key={index} text={`item ${index} ${"x".repeat(100)}`} />
    ))}
  </Collection>
);
async function LongCollectionAfter({ milliseconds }: { milliseconds: number }) {
  if (milliseconds > 0) await new Promise((resolve) => setTimeout(resolve, milliseconds));
  return <LongCollection />;
}
export const CollectionPage = ({ where }: { where: string | null }) => (
  <Document title="Collection">
    {where === "shell" ? (
      <LongCollection />
    ) : (
      <Suspense fallback={<p>Loading…</p>}>
        <LongCollectionAfter milliseconds={where === "late-part" ? 20 : 0} />
      </Suspense>
    )}
  </Document>
);

/** The cache of the fixtures. */
export const cache = createCache({ store: createMemoryStore(), version: "adapters" });

/** Vary: Origin and what the page read, for a page with its own Cache-Control. */
export const addOriginAndReportedVary: SetCacheHeaders = (report, { headers }) => {
  for (const name of ["Origin", ...report.vary]) headers.append("Vary", name);
};

/** Deliberately no Cache-Control: also the one of the handler goes. */
export const removeCacheControl: SetCacheHeaders = (_report, { headers }) => headers.delete("Cache-Control");

/** The cache headers of the fixtures: as the default, and the tags in the header xkey. */
export const setTaggedCacheHeaders: SetCacheHeaders = (report, { headers }) => {
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", formatCacheControl(cacheControlFromReport(report)));
  for (const name of report.vary) headers.append("Vary", name);
  if (report.isCacheable && report.tags.length) headers.set("xkey", [...report.tags].sort().join(" "));
};

const readArticle = cache.cacheResult(
  async (slug: string) => {
    addCacheTags([`article:${slug}`]);
    limitCacheLifetime({ maxAgeSeconds: 60 });
    return `Article ${slug}`;
  },
  { keyPrefix: "article" },
);

async function Article({ slug }: { slug: string }) {
  return <p>{await readArticle(slug)}</p>;
}
/**
 * A page with data from the cache: cacheable for an HTTP cache in front of the app. The article in a
 * <Suspense>: rendered completely, that becomes no script. The form gets React's fixed inline script.
 */
export const CachedPage = () => (
  <Document title="Cached">
    <Suspense fallback={<p>Loading…</p>}>
      <Article slug="first" />
    </Suspense>
    <Counter start={1} />
    <FormWithClientAction />
  </Document>
);

/**
 * Data for one visitor, read in the shell: the page is personal before anything is sent. browserMayKeep:
 * reportCachePrivate() instead of reportCacheNoStore().
 */
function PersonalGreeting({ browserMayKeep }: { browserMayKeep: boolean }) {
  if (browserMayKeep) reportCachePrivate();
  else reportCacheNoStore();
  return <p>Hello, visitor</p>;
}
/** Under httpCacheHeaders(): the shell makes it personal, so it streams (without a policy), not buffered. */
export const PersonalShellPage = ({ browserMayKeep = false }: { browserMayKeep?: boolean }) => (
  <Document title="Personal shell">
    <PersonalGreeting browserMayKeep={browserMayKeep} />
    <Suspense fallback={<p>Loading…</p>}>
      <SlowPart />
    </Suspense>
  </Document>
);

async function SlowPersonalPart() {
  await new Promise((resolve) => setTimeout(resolve, 300));
  reportCacheNoStore();
  return <p>The slow personal part</p>;
}
/** Under httpCacheHeaders(): only a part inside <Suspense> makes it personal, after the shell. Rendered completely. */
export const PersonalPartPage = () => (
  <Document title="Personal part">
    <Article slug="first" />
    <Suspense fallback={<p>Loading…</p>}>
      <SlowPersonalPart />
    </Suspense>
  </Document>
);

/** A page with a title from its route: the saved one on a GET, the one in the body on a QUERY. */
export const PreviewPage = ({ title }: { title: string }) => (
  <Document title="Preview">
    <h1>{title}</h1>
  </Document>
);

/** A page per language: it reads Accept-Language in the shell, so it gets Vary: Accept-Language. */
export const LanguagePage = () => (
  <Document title="Language">
    <Article slug="first" />
    <p>Language {getRequestHeader("accept-language") ?? "none"}</p>
  </Document>
);

/** A page per theme: it reads the cookie theme , so it gets Vary: Cookie. */
export const ThemePage = () => (
  <Document title="Theme">
    <Article slug="first" />
    <p>Theme {getRequestCookie("theme") ?? "none"}</p>
  </Document>
);

async function CurrentTheme() {
  const theme = await getTheme();
  if (theme === "breaks-the-page") throw new Error("Broken by the theme");
  if (theme === "redirects-the-page") redirect("/");
  return <p>{`Current theme: ${theme}`}</p>;
}
/** A form that sets a cookie, on a page that shows it. */
export const ChooseThemePage = () => (
  <Document title="Choose a theme">
    <CurrentTheme />
    <form action={chooseTheme as unknown as (formData: FormData) => Promise<void>}>
      <input name="theme" />
    </form>
  </Document>
);

/** A fetched part that reads Accept-Language: the payload gets Vary: Accept-Language. */
export const LanguagePart = () => <ServerLabel text={`language ${getRequestHeader("accept-language") ?? "none"}`} />;

export const NotFoundPage = () => {
  if (getRequestUrl().pathname === "/broken-not-found-page") throw new Error("The 404 page is broken");
  if (getRequestUrl().pathname === "/not-found-in-not-found-page") notFound();
  return (
    <Document title="Not found">
      <h1>Not found</h1>
    </Document>
  );
};
export const ErrorPage = ({ error }: { error: Error }) => {
  if (error.message === MESSAGE_THAT_BREAKS_THE_ERROR_PAGE) throw new Error("The error page is broken");
  return (
    <Document title="Error">
      <h1>Error</h1>
    </Document>
  );
};

/** The ids of the server functions, as the browser sends them. */
export const serverFunctionIds = () =>
  Object.fromEntries(
    Object.entries({ add, goToThanks, findNothing, chooseTheme }).map(([name, serverFunction]) => [
      name,
      (serverFunction as { $$id?: string }).$$id,
    ]),
  );

export { signUp };

/** What a CMS gives: a line ending of a text field (\r\n), a URL with a query, CSS, and an embed. */
const CONTENT_FROM_THE_CMS = {
  head: [{ text: "window.fromTheCms = 1;\r\nwindow.secondLine = 2;" }, { url: "https://scripts.example.com/widget.js?v=3" }],
  body: [{ text: "window.fromTheCmsInTheBody = true;" }],
  css: "h1 { color: rgb(102, 51, 153); }\r\n",
  videoUrl: "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0",
};

/** A script from the CMS, added to the CSP by the component that renders it. */
function ScriptFromTheCms({ script }: { script: { text?: string; url?: string } }) {
  if (script.url) {
    addCspSrc("script-src", script.url);
    return <script src={script.url} async />;
  }
  addCspHashOfText("script-src", script.text!);
  return <script dangerouslySetInnerHTML={{ __html: script.text! }} />;
}

async function BodyFromTheCms() {
  await new Promise((resolve) => setTimeout(resolve, 50));
  addCspSrc("frame-src", CONTENT_FROM_THE_CMS.videoUrl);
  return (
    <>
      {CONTENT_FROM_THE_CMS.body.map((script) => (
        <ScriptFromTheCms key={script.text} script={script} />
      ))}
      <iframe id="video" src={CONTENT_FROM_THE_CMS.videoUrl} title="Video" />
    </>
  );
}

function CssFromTheCms() {
  addCspHashOfText("style-src", CONTENT_FROM_THE_CMS.css);
  return <style dangerouslySetInnerHTML={{ __html: CONTENT_FROM_THE_CMS.css }} />;
}

/**
 * Content from the CMS: two scripts and CSS in the shell, a script and an embed in a part inside <Suspense> that
 * comes later. A style prop of React, which must keep working next to the hash of the CSS. And an iframe that
 * nothing added: the policy must block it.
 */
export const ContentFromTheCmsPage = () => (
  <Document title="Content from the CMS">
    {CONTENT_FROM_THE_CMS.head.map((script) => (
      <ScriptFromTheCms key={script.text ?? script.url} script={script} />
    ))}
    <CssFromTheCms />
    <h1>Content from the CMS</h1>
    <p id="styled-by-react" style={{ color: "rgb(0, 128, 0)" }}>
      Styled by a prop
    </p>
    <Suspense fallback={<p>Loading…</p>}>
      <BodyFromTheCms />
    </Suspense>
    <iframe id="not-added" src="https://not-added.example.com/" title="Not added" />
  </Document>
);

/** A fetched part that adds a script to the CSP: a mistake, the page keeps its own policy. */
export const ScriptFromTheCmsPart = () => <ScriptFromTheCms script={CONTENT_FROM_THE_CMS.body[0]!} />;
