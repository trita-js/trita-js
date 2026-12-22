import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { compress } from "hono/compress";
import { csrf } from "hono/csrf";
import { etag } from "hono/etag";
import { trimTrailingSlash } from "hono/trailing-slash";
import { getServerFunctionResult, limitCacheLifetime } from "trita-js/server";
import {
  csp,
  errorHandler,
  httpCacheHeaders,
  notFoundHandler,
  renderHtmlResponse,
  renderServerComponentResponse,
  requestScope,
  runServerFunctionFromForm,
  serverFunctions,
} from "trita-js/server/hono";
import { makeSlug } from "@/components/examples/make-slug.functions";
import SearchResults from "@/components/SearchResults";
import { allDocs } from "@/content/navigation";
import { publicOrigin, robotsTxt, sitemapXml } from "@/lib/search-engines";
import { trustForwardedProtocol } from "@/middleware/trust-forwarded-protocol";
import ContentPage from "@/pages/ContentPage";
import ErrorPage from "@/pages/ErrorPage";
import HomePage from "@/pages/HomePage";
import NotFoundPage from "@/pages/NotFoundPage";
import SearchPage from "@/pages/SearchPage";
import {
  CSP,
  MAXIMUM_REQUEST_BODY_BYTES,
  PAGE_LIFETIME_SECONDS,
  SERVER_FUNCTIONS_PATH,
  TRUST_PROXY,
} from "@/server-settings";

const clientFiles = (cacheControl: string) =>
  serveStatic({
    root: "./dist/client",
    onFound: (_path, c) => c.header("Cache-Control", cacheControl),
  });
const smallBody = bodyLimit({ maxSize: MAXIMUM_REQUEST_BODY_BYTES });

const app = new Hono();

if (TRUST_PROXY) app.use(trustForwardedProtocol); // first: the rest reads the URL
app.use(trimTrailingSlash({ alwaysRedirect: true }));
app.use(compress());
app.use("/assets/*", clientFiles("public, max-age=31536000, immutable")); // with a hash in their names
// The browser asks for a page again every time. Weak, because compress() changes the bytes.
app.use(etag({ weak: true }));
app.use(clientFiles("public, max-age=300")); // the files from public/, without a hash
app.use(csrf());
app.use(requestScope());
app.use(csp({ policy: CSP }));
app.use(httpCacheHeaders());
app.use(SERVER_FUNCTIONS_PATH, smallBody);
app.use(serverFunctions({ path: SERVER_FUNCTIONS_PATH }));

app.get("/", (c) => renderHtmlResponse(c, <HomePage />));

for (const docs of allDocs) {
  for (const page of docs.pages) {
    app.get(page.path, (c) => renderHtmlResponse(c, <ContentPage docs={docs} current={page} />));
  }

  // Without JavaScript, the form of the example on this page is a POST to the page itself.
  const formsPage = docs.pages.find((page) => page.path === `${docs.path}/forms`);
  if (!formsPage) throw new Error("content/navigation.ts no longer has a page /forms");
  app.post(formsPage.path, smallBody, runServerFunctionFromForm(), (c) => {
    const status = getServerFunctionResult(makeSlug)?.result.error ? 422 : 200;
    return renderHtmlResponse(c, <ContentPage docs={docs} current={formsPage} />, status);
  });

  app.get(`${docs.path}/search`, (c) =>
    renderHtmlResponse(c, <SearchPage docs={docs} query={c.req.query("q") ?? ""} />),
  );
  app.get(`${docs.path}/search/results`, (c) =>
    renderServerComponentResponse(c, <SearchResults docs={docs} query={c.req.query("q") ?? ""} />),
  );
}

app.get("/robots.txt", (c) => {
  limitCacheLifetime({ maxAgeSeconds: PAGE_LIFETIME_SECONDS });
  return c.text(robotsTxt(publicOrigin(c.req.url)));
});
app.get("/sitemap.xml", (c) => {
  limitCacheLifetime({ maxAgeSeconds: PAGE_LIFETIME_SECONDS });
  return c.body(sitemapXml(publicOrigin(c.req.url)), 200, { "Content-Type": "application/xml; charset=utf-8" });
});

app.notFound(notFoundHandler((c) => <NotFoundPage path={c.req.path} />));
app.onError(
  errorHandler({
    notFound: (c) => <NotFoundPage path={c.req.path} />,
    error: () => <ErrorPage />,
  }),
);

export default app;
