import type { ReactElement } from "react";
import { AsyncLocalStorage } from "node:async_hooks";
import { renderToReadableStream } from "@vitejs/plugin-rsc/rsc/server";
import { createRenderErrorDigest, type PageSettings, type RenderErrorMeaning } from "./client/shared-with-server.ts";
import { noteCspSource, cspHashOfText } from "./csp.ts";
import { reportServerError } from "./error-reporter.ts";
import { getCurrentRequestScope, isPageForSharedCache, type RequestScope } from "./request-scope.ts";
import { getRedirectLocation, NotFoundSignal, ResponseSignal } from "./thrown-responses.ts";
import { isPrivateOrNoStore, mayAnySharedCacheStore, parseCacheControl } from "./cache/cache-control.ts";
import { SERVER_FUNCTION_CACHE_CONTROL } from "./server-function-cache-control.ts";
import { checkedSnapshotOf, varyFromReport, snapshotOf } from "./cache/cache-headers.ts";
import { reportCacheHeaderContradictions, warnAboutCacheReportWithoutHeader } from "./cache/cache-header-contradictions.ts";

/** The ssr environment only gets a copy of an error, with its digest. This finds the original, with its class. */
const renderErrorsByDigest = new AsyncLocalStorage<Map<string, unknown>>();

export const collectRenderErrors = <Result,>(errorsByDigest: Map<string, unknown>, render: () => Result): Result =>
  renderErrorsByDigest.run(errorsByDigest, render);

/** For every render except the page itself: useId() counts from 0 per render, so the ids would clash. */
export const createIdentifierPrefixForRender = (): string => `${crypto.randomUUID().slice(0, 13)}-`;

function getDigest(error: unknown): string | undefined {
  const digest = (error as { digest?: unknown })?.digest;
  return typeof digest === "string" ? digest : undefined;
}

function describeRenderError(error: unknown): RenderErrorMeaning | undefined {
  if (error instanceof NotFoundSignal) return { kind: "not-found" };
  const location = error instanceof ResponseSignal ? getRedirectLocation(error.response) : undefined;
  if (location) return { kind: "redirect", location };
  return undefined;
}

export function registerRenderError(error: unknown): string | undefined {
  const errorsByDigest = renderErrorsByDigest.getStore();
  if (!errorsByDigest) return undefined;
  const knownDigest = getDigest(error);
  if (knownDigest && errorsByDigest.has(knownDigest)) return knownDigest; // already registered
  const digest = createRenderErrorDigest(errorsByDigest.size, describeRenderError(error));
  errorsByDigest.set(digest, error);
  return digest;
}

const isSignal = (error: unknown): boolean => error instanceof NotFoundSignal || error instanceof ResponseSignal;

/** Such a page is broken, and must not go into a cache. */
function reportErrorInsideSuspense(scope: RequestScope | undefined, request: Request, error: unknown) {
  if (scope) scope.cacheReport.isNoStore = true;
  if (!isSignal(error)) return reportServerError(error, { request, didRequestFail: false });
  const description = error instanceof ResponseSignal ? `A response (${error.response.status})` : "notFound()";
  console.warn(
    `[trita] ${description} inside <Suspense>: the status has already been sent and can no longer change. ` +
      `Fetch this data in the shell (outside <Suspense>) if it has to determine the status.`,
  );
}

export const loadSsrEnvironment = () => import.meta.viteRsc.loadModule<typeof import("./entry.ssr.tsx")>("ssr", "index");

export interface RenderedHtml {
  htmlStream: ReadableStream;
  headers: Headers;
}

/**
 * Renders a page: the server components to an RSC stream, and that to HTML (entry.ssr.tsx). Resolves once the shell
 * is ready, and throws the original error if the shell fails.
 */
export async function renderToHtmlStream(
  element: ReactElement,
  options: {
    request: Request;
    /** What the handler set before the render: with private or no-store the page may stream. */
    responseHeaders?: Headers;
  },
): Promise<RenderedHtml> {
  const errorsByDigest = new Map<string, unknown>();
  const errorsBeforeShell: unknown[] = [];
  let isShellReady = false;
  // Taken now: the callbacks come later, and partly from the ssr environment.
  const scope = getCurrentRequestScope();
  const noteRenderError = (error: unknown) => {
    // Nobody gets the page: React stops, and says so with an error.
    if (options.request.signal.aborted) return;
    if (isShellReady) reportErrorInsideSuspense(scope, options.request, error);
    else errorsBeforeShell.push(error); // only after the shell do we know whether this was the shell error
  };

  const rscStream = renderErrorsByDigest.run(errorsByDigest, () =>
    renderToReadableStream(
      element,
      {
        signal: options.request.signal,
        onError(error: unknown) {
          const digest = registerRenderError(error)!;
          noteRenderError(errorsByDigest.get(digest));
          return digest;
        },
      },
    ),
  );

  const [streamForHtml, streamForBrowser] = rscStream.tee();
  const settings: PageSettings = {
    url: options.request.url,
    serverFunctionsPath: scope?.serverFunctionsPath,
    formState: scope?.formState ? await new Response(renderToReadableStream(scope.formState)).text() : undefined,
  };

  const ssrEnvironment = await loadSsrEnvironment();
  // A page streams only if it is personal and has no Content Security Policy. Otherwise its headers need the whole
  // page: the complete report, or the hashes of its scripts.
  const isKeptPrivateByHandler =
    !!options.responseHeaders &&
    isPrivateOrNoStore(parseCacheControl(options.responseHeaders.get("cache-control"))) &&
    !mayAnySharedCacheStore(options.responseHeaders);
  const rendersCompletelyUnlessPersonal =
    !scope?.serverFunctionResult &&
    !isKeptPrivateByHandler &&
    !!scope &&
    isPageForSharedCache(scope);
  let htmlStream: ReadableStream;
  let rendersCompletely: boolean;
  try {
    ({ htmlStream, rendersCompletely } = await ssrEnvironment.renderHtml(streamForHtml, streamForBrowser, {
      signal: options.request.signal,
      settings,
      formState: scope?.formState,
      onClientComponentError(error) {
        // Now, and not once the shell is ready: it decides whether the page may be cached.
        if (scope) scope.cacheReport.isNoStore = true;
        noteRenderError(error);
      },
      canRenderCompletely: !!scope?.csp || rendersCompletelyUnlessPersonal,
      rendersCompletelyAtShell: () =>
        !!scope?.csp || (rendersCompletelyUnlessPersonal && !scope?.cacheReport.isNoStore && !scope?.cacheReport.isPrivate),
    }));
  } catch (error) {
    if (options.request.signal.aborted) throw options.request.signal.reason;
    const digest = getDigest(error);
    const shellError = (digest && errorsByDigest.get(digest)) || error;
    for (const otherError of new Set(errorsBeforeShell)) {
      if (otherError !== shellError && !isSignal(otherError)) reportServerError(otherError, { request: options.request, didRequestFail: true });
    }
    throw shellError;
  }
  if (scope?.csp) {
    for (const script of await ssrEnvironment.readReactInlineScriptsOfCompletePage()) noteCspSource(scope, "script-src", cspHashOfText(script));
  }
  isShellReady = true;
  // These did not break the shell, so they were inside <Suspense>.
  for (const error of new Set(errorsBeforeShell)) reportErrorInsideSuspense(scope, options.request, error);
  const headers = new Headers();
  const pageHeaders = new Headers(options.responseHeaders);
  if (!pageHeaders.has("cache-control") && scope?.serverFunctionResult) headers.set("cache-control", SERVER_FUNCTION_CACHE_CONTROL);
  // Also without a Cache-Control: a cache may store such a page for a default time. Under httpCacheHeaders() that one
  // sets Vary, and checks.
  if (scope && !scope.isUnderHttpCacheHeaders) {
    const vary = varyFromReport(snapshotOf(scope.cacheReport, { isComplete: rendersCompletely }), pageHeaders.get("vary"));
    if (vary) headers.set("vary", vary);
    // An error inside <Suspense> reports no-store too, and that is not a call of the app.
    if (!errorsBeforeShell.length) warnAboutCacheReportWithoutHeader(scope, pageHeaders);
  }
  if (scope && !scope.isUnderHttpCacheHeaders && mayAnySharedCacheStore(pageHeaders)) {
    for (const [name, value] of headers) pageHeaders.set(name, value);
    reportCacheHeaderContradictions(scope.cacheReport, await checkedSnapshotOf(scope.cacheReport, { isComplete: rendersCompletely }), pageHeaders);
  }
  if (scope && !rendersCompletely) scope.areStreamedPageHeadersSent = true;
  return { htmlStream, headers };
}
