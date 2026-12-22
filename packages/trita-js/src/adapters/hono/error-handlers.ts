import type { Context, ErrorHandler, NotFoundHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ReactElement } from "react";
import { isAbortOfRequest, reportServerError } from "../../error-reporter.ts";
import { NotFoundSignal, ResponseSignal } from "../../thrown-responses.ts";
import { asReplacementOfPage, withContextCookies } from "./context-headers.ts";
import { renderHtmlResponse } from "./rendering.ts";

export interface ErrorPages {
  notFound: (c: Context) => ReactElement;
  error: (error: Error, c: Context) => ReactElement;
}

/**
 * The 404 page, for app.notFound().
 *
 *   app.notFound(notFoundHandler((c) => <NotFoundPage path={c.req.path} />));
 */
export function notFoundHandler(page: (c: Context) => ReactElement): NotFoundHandler {
  return async (c) => asReplacementOfPage(c, await renderHtmlResponse(c.req.raw, page(c), 404));
}

async function responseForError(error: Error, c: Context, pages: ErrorPages): Promise<Response> {
  if (error instanceof ResponseSignal) return withContextCookies(c, error.response);
  if (error instanceof NotFoundSignal) {
    try {
      return await renderHtmlResponse(c.req.raw, pages.notFound(c), 404);
    } catch (notFoundPageError) {
      // A notFound() in the 404 page itself would never end.
      if (notFoundPageError instanceof NotFoundSignal) return responseForError(new Error("[trita] The 404 page called notFound()"), c, pages);
      return responseForError(notFoundPageError instanceof Error ? notFoundPageError : new Error(String(notFoundPageError)), c, pages);
    }
  }
  if (error instanceof HTTPException) {
    if (error.status >= 500) reportServerError(error, { request: c.req.raw, didRequestFail: true });
    return withContextCookies(c, error.getResponse());
  }

  if (isAbortOfRequest(error, c.req.raw)) return new Response(null, { status: 500 });
  reportServerError(error, { request: c.req.raw, didRequestFail: true });
  try {
    return await renderHtmlResponse(c.req.raw, pages.error(error, c), 500);
  } catch (errorPageError) {
    reportServerError(new Error("[trita] The error page failed as well", { cause: errorPageError }), { request: c.req.raw, didRequestFail: true });
    return new Response("Internal Server Error", { status: 500 });
  }
}

/**
 * For app.onError(): sends the response of a ResponseSignal, and renders your page for notFound() and for an error, which
 * goes to the error reporter.
 *
 *   app.onError(errorHandler({
 *     notFound: (c) => <NotFoundPage path={c.req.path} />,
 *     error: (error, c) => <ErrorPage error={error} />,
 *   }));
 */
export function errorHandler(pages: ErrorPages): ErrorHandler {
  return async (error, c) => asReplacementOfPage(c, await responseForError(error, c, pages));
}
