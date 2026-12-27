import { getServerFunctionResult, notFound, setErrorReporter } from "trita-js/server";
import {
  isSameOriginRequest,
  renderHtmlResponse,
  renderServerComponentResponse,
  responseForThrownValue,
  runInRequestScope,
  runServerFunctionFromForm,
  serverFunctionsEndpoint,
  withCsp,
  withHttpCacheHeaders,
  type ErrorPages,
  type FetchServerApp,
} from "trita-js/server/fetch";
import { staticMiddleware } from "srvx/static";
import * as pages from "../../shared/pages.tsx";

setErrorReporter(pages.logReportedError);

const themePage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.ThemePage />), { setCacheHeaders: pages.setTaggedCacheHeaders });
const serverFunctions = serverFunctionsEndpoint({ path: "/_functions" });
const errorPages: ErrorPages = { notFound: () => <pages.NotFoundPage />, error: (error) => <pages.ErrorPage error={error} /> };
const privatePage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.HomePage />, { headers: { "Cache-Control": "private" } }));
const cachedPage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.CachedPage />), { setCacheHeaders: pages.setTaggedCacheHeaders });
const personalShellPage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.PersonalShellPage />), { setCacheHeaders: pages.setTaggedCacheHeaders });
const personalShellPageBrowserMayKeep = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.PersonalShellPage browserMayKeep />), {
  setCacheHeaders: pages.setTaggedCacheHeaders,
});
const personalPartPage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.PersonalPartPage />), { setCacheHeaders: pages.setTaggedCacheHeaders });
const pageWithoutCacheControl = withHttpCacheHeaders(
  (request) => renderHtmlResponse(request, <pages.HomePage />, { headers: { "Cache-Control": "public, max-age=60" } }),
  { setCacheHeaders: pages.removeCacheControl },
);
const languagePage = withHttpCacheHeaders(
  (request) => renderHtmlResponse(request, <pages.LanguagePage />, { headers: { "Cache-Control": "public, max-age=60" } }),
  { setCacheHeaders: pages.addOriginAndReportedVary },
);
const languagePart = withHttpCacheHeaders((request) => renderServerComponentResponse(request, <pages.LanguagePart />), {
  setCacheHeaders: pages.addOriginAndReportedVary,
});
const missingPersonalPage = withHttpCacheHeaders((request) => renderHtmlResponse(request, <pages.MissingPersonalPage />));
// The client assets of the build (dist/client/assets): hashed names, so a year in the cache. Relative to
// the folder the server starts in.
const clientAssets = staticMiddleware({ dir: "./dist/client", maxAge: 31_536_000, immutable: true });

async function route(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  // A HEAD gets the response of GET: srvx sends its headers without the body.
  const isGetOrHead = request.method === "GET" || request.method === "HEAD";
  if (request.method === "POST" && !isSameOriginRequest(request)) return new Response("Other site", { status: 403 });

  if (isGetOrHead && pathname === "/") return renderHtmlResponse(request, <pages.HomePage />);
  if (isGetOrHead && pathname === "/missing") return renderHtmlResponse(request, <pages.MissingPage />);
  if (isGetOrHead && pathname === "/broken") return renderHtmlResponse(request, <pages.BrokenPage />);
  if (isGetOrHead && pathname === "/broken-part") return renderHtmlResponse(request, <pages.BrokenPartPage />);
  if (isGetOrHead && pathname === "/broken-client-component") return renderHtmlResponse(request, <pages.BrokenClientComponentPage where="shell" />);
  if (isGetOrHead && pathname === "/broken-client-component-part") return renderHtmlResponse(request, <pages.BrokenClientComponentPage where="suspense" />);
  if (isGetOrHead && pathname in pages.pagesThatBreakReact) return renderHtmlResponse(request, pages.pagesThatBreakReact[pathname]!);
  if (isGetOrHead && pathname === "/broken-error-page") return renderHtmlResponse(request, <pages.PageWithBrokenErrorPage />);
  if (isGetOrHead && pathname === "/redirect") return renderHtmlResponse(request, <pages.RedirectingPage />);
  if (isGetOrHead && pathname === "/upstream-error") pages.throwUpstreamError();
  if (isGetOrHead && pathname === "/part-with-cookies") return renderServerComponentResponse(request, <pages.Part />, { headers: pages.TWO_COOKIES });
  if (isGetOrHead && pathname === "/part") return renderServerComponentResponse(request, <pages.Part />);
  if (isGetOrHead && pathname === "/content-from-the-cms") return renderHtmlResponse(request, <pages.ContentFromTheCmsPage />);
  if (isGetOrHead && pathname === "/script-from-the-cms-part") return renderServerComponentResponse(request, <pages.ScriptFromTheCmsPart />);
  // Under withHttpCacheHeaders(), but private: the handler decided. With a policy it renders completely; without one it streams.
  if (isGetOrHead && (pathname === "/private" || pathname === "/streamed/private")) return privatePage(request);
  if (isGetOrHead && pathname === "/streamed/") return renderHtmlResponse(request, <pages.HomePage />);
  if (isGetOrHead && pathname === "/streamed/personal-shell") return personalShellPage(request);
  if (isGetOrHead && pathname === "/streamed/personal-shell-browser-may-keep") return personalShellPageBrowserMayKeep(request);
  if (isGetOrHead && pathname === "/without-cache-control") return pageWithoutCacheControl(request);
  if (isGetOrHead && pathname === "/language-part") return languagePart(request);
  if (isGetOrHead && pathname === "/theme") return themePage(request);
  if (isGetOrHead && pathname === "/language") return languagePage(request);
  if (isGetOrHead && pathname === "/preview") return renderHtmlResponse(request, <pages.PreviewPage title="The saved title" />);
  if (request.method === "QUERY" && pathname === "/preview") return renderHtmlResponse(request, <pages.PreviewPage {...await request.json()} />);
  if (pathname === "/sign-up") {
    if (request.method === "POST") {
      const response = await runServerFunctionFromForm(await request.formData());
      if (response) return response;
    }
    const status = getServerFunctionResult(pages.signUp)?.result.error ? 422 : 200;
    // A public Cache-Control for the page: it stays after a POST too, because the app set it (the app decided).
    return renderHtmlResponse(request, <pages.SignUpPage />, { status, headers: { "Cache-Control": "public, s-maxage=60" } });
  }
  if (pathname === "/choose-theme") {
    const response = request.method === "POST" ? await runServerFunctionFromForm(await request.formData()) : undefined;
    return response ?? renderHtmlResponse(request, <pages.ChooseThemePage />);
  }
  if (isGetOrHead && pathname === "/own-policy") {
    return renderHtmlResponse(request, <pages.HomePage />, { headers: { "Content-Security-Policy": "default-src 'self'" } });
  }
  if (pathname === "/server-function-ids") return Response.json(pages.serverFunctionIds());
  if (isGetOrHead && pathname === "/cached") return cachedPage(request);
  if (isGetOrHead && pathname === "/personal-shell") return personalShellPage(request);
  if (isGetOrHead && pathname === "/personal-shell-browser-may-keep") return personalShellPageBrowserMayKeep(request);
  if (isGetOrHead && pathname === "/personal-part") return personalPartPage(request);
  if (isGetOrHead && pathname === "/missing-personal") return missingPersonalPage(request);
  if (isGetOrHead && pathname === "/streamed/large") return renderHtmlResponse(request, <pages.LargePage />);
  if (isGetOrHead && pathname === "/large-part") return renderHtmlResponse(request, <pages.LargePartPage />);
  if (isGetOrHead && (pathname === "/binary-prop" || pathname === "/streamed/binary-prop")) return renderHtmlResponse(request, <pages.BinaryPropPage />);
  if (isGetOrHead && (pathname === "/collection" || pathname === "/streamed/collection")) {
    return renderHtmlResponse(request, <pages.CollectionPage where={new URL(request.url).searchParams.get("where")} />);
  }
  if (pathname === "/streamed/slow-logging") return renderHtmlResponse(request, <pages.SlowLoggingPage />);
  if (isGetOrHead && pathname === "/slow-shell") return renderHtmlResponse(request, <pages.SlowShellPage />);
  if (pathname === "/headers-then-broken") {
    return renderHtmlResponse(request, <pages.BrokenPage />, {
      headers: { "Cache-Control": "public, s-maxage=3600", "Set-Cookie": "from-the-handler=yes; Path=/" },
    });
  }
  notFound();
}

async function respond(request: Request): Promise<Response> {
  try {
    const serverFunctionResponse = await serverFunctions.respondIfServerFunctionRequest(request);
    if (serverFunctionResponse) return serverFunctionResponse;
    return await route(request);
  } catch (error) {
    return responseForThrownValue(error, request, errorPages);
  }
}

const respondWithCsp = withCsp(respond, { policy: pages.csp });

/** Everything except the assets: the request scope, server functions and the routes. */
function handle(request: Request): Promise<Response> {
  // Not on the pages that must stream: a page with a policy renders completely.
  const isStreamed = new URL(request.url).pathname.startsWith(pages.STREAMED_PATH_PREFIX);
  return runInRequestScope(request, () => (isStreamed ? respond(request) : respondWithCsp(request)));
}

/** The adapter fixture for trita-js/server/fetch: the same routes as the other adapters. */
export default {
  async fetch(request) {
    // An asset that does not exist goes on to the routes, and so gets the 404 page of the app.
    if (new URL(request.url).pathname.startsWith("/assets/")) {
      return clientAssets(request, () => handle(request));
    }
    return handle(request);
  },
} satisfies FetchServerApp;
