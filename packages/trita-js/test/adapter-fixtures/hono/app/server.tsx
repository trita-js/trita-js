import { serveStatic } from "@hono/node-server/serve-static";
import { getServerFunctionResult, setErrorReporter } from "trita-js/server";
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
import { Hono, type Context } from "hono";
import { setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { csrf } from "hono/csrf";
import * as pages from "../../shared/pages.tsx";

/** The adapter fixture for trita-js/server/hono: the same routes as the other adapters. */
setErrorReporter(pages.logReportedError);

const app = new Hono();

// The client assets of the build (vite build puts them in dist/client/assets). Their names contain a hash
// of their content, so a browser may keep them for a year. Relative to the folder the server starts in.
app.use(
  "/assets/*",
  serveStatic({
    root: "./dist/client",
    onFound: (_path, c) => c.header("Cache-Control", "public, max-age=31536000, immutable"),
  }),
);
app.use(csrf());
app.use(requestScope());
// Not on the pages that must stream: a page with a policy renders completely.
app.use((c, next) => (c.req.path.startsWith(pages.STREAMED_PATH_PREFIX) ? next() : csp({ policy: pages.csp })(c, next)));
app.use(serverFunctions({ path: "/_functions" }));

app.get("/", (c) => renderHtmlResponse(c, <pages.HomePage />));
app.get("/missing", (c) => renderHtmlResponse(c, <pages.MissingPage />));
app.get("/broken", (c) => renderHtmlResponse(c, <pages.BrokenPage />));
app.get("/broken-part", (c) => renderHtmlResponse(c, <pages.BrokenPartPage />));
app.get("/broken-client-component", (c) => renderHtmlResponse(c, <pages.BrokenClientComponentPage where="shell" />));
app.get("/broken-client-component-part", (c) => renderHtmlResponse(c, <pages.BrokenClientComponentPage where="suspense" />));
for (const [pathname, page] of Object.entries(pages.pagesThatBreakReact)) app.get(pathname, (c) => renderHtmlResponse(c, page));
app.get("/broken-error-page", (c) => renderHtmlResponse(c, <pages.PageWithBrokenErrorPage />));
app.get("/redirect", (c) => renderHtmlResponse(c, <pages.RedirectingPage />));
app.get("/upstream-error", () => pages.throwUpstreamError());
app.get("/http-exception", () => {
  throw new HTTPException(503, { message: "Down" });
});
app.get("/part-with-cookies", (c) => {
  for (const [name, value] of pages.TWO_COOKIES) c.header(name, value, { append: true });
  return renderServerComponentResponse(c, <pages.Part />);
});
app.get("/part", (c) => renderServerComponentResponse(c, <pages.Part />));
app.get("/content-from-the-cms", (c) => renderHtmlResponse(c, <pages.ContentFromTheCmsPage />));
app.get("/script-from-the-cms-part", (c) => renderServerComponentResponse(c, <pages.ScriptFromTheCmsPart />));
app.get("/language-part", httpCacheHeaders({ setCacheHeaders: pages.addOriginAndReportedVary }), (c) => renderServerComponentResponse(c, <pages.LanguagePart />));
app.get("/theme", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) => renderHtmlResponse(c, <pages.ThemePage />));
// A public Cache-Control for the page: it stays after a POST too, because the app set it (the app decided).
const signUpPage = (c: Context) => {
  c.header("Cache-Control", "public, s-maxage=60");
  return renderHtmlResponse(c, <pages.SignUpPage />, getServerFunctionResult(pages.signUp)?.result.error ? 422 : 200);
};
app.get("/sign-up", signUpPage);
app.post("/sign-up", runServerFunctionFromForm(), signUpPage);
app.get("/choose-theme", (c) => renderHtmlResponse(c, <pages.ChooseThemePage />));
app.post("/choose-theme", runServerFunctionFromForm(), (c) => renderHtmlResponse(c, <pages.ChooseThemePage />));
app.get("/own-policy", (c) => {
  c.header("Content-Security-Policy", "default-src 'self'");
  return renderHtmlResponse(c, <pages.HomePage />);
});
app.get("/server-function-ids", (c) => c.json(pages.serverFunctionIds()));
app.get("/cached", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) => renderHtmlResponse(c, <pages.CachedPage />));
app.get("/personal-shell", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) => renderHtmlResponse(c, <pages.PersonalShellPage />));
app.get("/personal-shell-browser-may-keep", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) =>
  renderHtmlResponse(c, <pages.PersonalShellPage browserMayKeep />),
);
app.get("/personal-part", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) => renderHtmlResponse(c, <pages.PersonalPartPage />));
// Under httpCacheHeaders(), but private: the handler decided. With a policy it renders completely; without one it streams.
for (const path of ["/private", "/streamed/private"]) {
  app.get(path, httpCacheHeaders(), (c) => {
    c.header("Cache-Control", "private");
    return renderHtmlResponse(c, <pages.HomePage />);
  });
}
app.get("/streamed/", (c) => renderHtmlResponse(c, <pages.HomePage />));
app.get("/streamed/personal-shell", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) => renderHtmlResponse(c, <pages.PersonalShellPage />));
app.get("/streamed/personal-shell-browser-may-keep", httpCacheHeaders({ setCacheHeaders: pages.setTaggedCacheHeaders }), (c) =>
  renderHtmlResponse(c, <pages.PersonalShellPage browserMayKeep />),
);
app.get("/without-cache-control", httpCacheHeaders({ setCacheHeaders: pages.removeCacheControl }), (c) => {
  c.header("Cache-Control", "public, max-age=60");
  return renderHtmlResponse(c, <pages.HomePage />);
});
app.get("/cookie-then-redirect", (c) => {
  setCookie(c, "from-the-base", "yes", { path: "/" });
  return renderHtmlResponse(c, <pages.RedirectingPage />);
});
app.get("/headers-then-redirect", (c) => {
  c.header("Cache-Control", "public, s-maxage=3600");
  return renderHtmlResponse(c, <pages.RedirectingPage />);
});
// cors() makes Hono create c.res before the handler runs.
app.use("/cors/*", cors({ origin: "https://other.example.com" }), async (c, next) => {
  c.header("Cache-Control", "public, s-maxage=3600");
  setCookie(c, "from-the-base", "yes", { path: "/" });
  await next();
});
app.get("/cors/redirect", (c) => renderHtmlResponse(c, <pages.RedirectingPage />));
app.get("/cors/missing", (c) => renderHtmlResponse(c, <pages.MissingPersonalPage />));
app.get("/cors/broken", (c) => renderHtmlResponse(c, <pages.BrokenPage />));
app.get("/missing-personal", httpCacheHeaders(), (c) => renderHtmlResponse(c, <pages.MissingPersonalPage />));
app.get("/streamed/large", (c) => renderHtmlResponse(c, <pages.LargePage />));
app.get("/large-part", (c) => renderHtmlResponse(c, <pages.LargePartPage />));
for (const path of ["/binary-prop", "/streamed/binary-prop"]) app.get(path, (c) => renderHtmlResponse(c, <pages.BinaryPropPage />));
for (const path of ["/collection", "/streamed/collection"]) app.get(path, (c) => renderHtmlResponse(c, <pages.CollectionPage where={c.req.query("where") ?? null} />));
app.get("/streamed/slow-logging", (c) => renderHtmlResponse(c, <pages.SlowLoggingPage />));
app.get("/slow-shell", (c) => renderHtmlResponse(c, <pages.SlowShellPage />));
app.get("/headers-then-from-request", (c) => {
  c.header("Cache-Control", "public, s-maxage=3600");
  c.status(201);
  return renderHtmlResponse(c.req.raw, <pages.HomePage />, c.req.query("status") ? Number(c.req.query("status")) : undefined);
});
app.get("/headers-then-broken", (c) => {
  c.header("Cache-Control", "public, s-maxage=3600");
  c.header("Set-Cookie", "from-the-handler=yes; Path=/");
  return renderHtmlResponse(c, <pages.BrokenPage />);
});

app.get("/language", httpCacheHeaders({ setCacheHeaders: pages.addOriginAndReportedVary }), (c) => {
  c.header("Cache-Control", "public, max-age=60");
  return renderHtmlResponse(c, <pages.LanguagePage />);
});
app.get("/preview", (c) => renderHtmlResponse(c, <pages.PreviewPage title="The saved title" />));
app.query("/preview", async (c) => renderHtmlResponse(c, <pages.PreviewPage {...await c.req.json()} />));

app.notFound(notFoundHandler(() => <pages.NotFoundPage />));
app.onError(errorHandler({ notFound: () => <pages.NotFoundPage />, error: (error) => <pages.ErrorPage error={error} /> }));

export default app;
