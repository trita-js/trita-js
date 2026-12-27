import type { ReactElement } from "react";
import { startHttpCacheHeaders, type HttpCacheHeadersOptions } from "../../cache/http-cache-headers.ts";
import { startCsp, type CspOptions } from "../../csp.ts";
import { renderHtmlResponse } from "../../render-html-response.ts";
import { isAbortOfRequest, reportServerError } from "../../error-reporter.ts";
import {
  createServerFunctionsEndpoint,
  runServerFunctionFromForm as runServerFunctionFromFormData,
  type ServerFunctionsOptions,
} from "../../server-functions.ts";
import { appendResponseCookies } from "../../response-cookies.ts";
import { NotFoundSignal, ResponseSignal } from "../../thrown-responses.ts";

/**
 * trita-js/server/fetch: Trita.js on a plain fetch handler. It has no CSRF protection for a form without JavaScript:
 * check that yourself, for example with isSameOriginRequest().
 */

export type { FetchServerApp } from "../../server-entry.ts";
export type { ServerFunctionsOptions };

export { runInRequestScope } from "../../request-scope.ts";

export { renderHtmlResponse };
export { renderServerComponentResponse } from "../../server-component.ts";

export interface FetchServerFunctionsEndpoint {
  readonly path: string;
  /**
   * Call it in every request, inside the request scope and before your routing. Undefined: the request is not for the
   * endpoint. Rethrows an error of the function, for responseForThrownValue().
   */
  respondIfServerFunctionRequest(request: Request): Promise<Response | undefined>;
}

/**
 * The endpoint that client components call server functions on. Create it once, at startup. Every "use server" export
 * is public: check input and permissions in the function itself.
 *
 *   const serverFunctions = serverFunctionsEndpoint({ path: "/_functions" });
 */
export function serverFunctionsEndpoint(options: ServerFunctionsOptions): FetchServerFunctionsEndpoint {
  const endpoint = createServerFunctionsEndpoint(options);
  return {
    path: endpoint.path,
    async respondIfServerFunctionRequest(request) {
      endpoint.announceInCurrentRequest();
      if (new URL(request.url).pathname !== endpoint.path) return undefined;
      return endpoint.respond(request);
    },
  };
}

export interface ErrorPages {
  notFound: (request: Request) => ReactElement;
  error: (error: Error, request: Request) => ReactElement;
}

/**
 * The response for a value that your handler threw: the response of a ResponseSignal, the 404 page for notFound(), and
 * otherwise the error page. That error goes to the error reporter.
 */
export async function responseForThrownValue(error: unknown, request: Request, errorPages: ErrorPages): Promise<Response> {
  if (error instanceof ResponseSignal) {
    // A page can throw it after the server function of a form set cookies.
    const { body, status, statusText, headers } = error.response;
    const response = new Response(body, { status, statusText, headers });
    appendResponseCookies(response.headers);
    return response;
  }
  if (error instanceof NotFoundSignal) {
    try {
      return await renderHtmlResponse(request, errorPages.notFound(request), { status: 404 });
    } catch (notFoundPageError) {
      // A notFound() in the 404 page itself would never end.
      return responseForThrownValue(
        notFoundPageError instanceof NotFoundSignal ? new Error("[trita] The 404 page called notFound()") : notFoundPageError,
        request,
        errorPages,
      );
    }
  }

  if (isAbortOfRequest(error, request)) return new Response(null, { status: 500 });
  reportServerError(error, { request, didRequestFail: true });
  const normalizedError = error instanceof Error ? error : new Error(String(error));
  try {
    return await renderHtmlResponse(request, errorPages.error(normalizedError, request), { status: 500 });
  } catch (errorPageError) {
    if (isAbortOfRequest(errorPageError, request)) return new Response(null, { status: 500 });
    reportServerError(new Error("[trita] The error page failed as well", { cause: errorPageError }), { request, didRequestFail: true });
    return new Response("Internal Server Error", { status: 500 });
  }
}

/**
 * Runs the server function of a form that was submitted without JavaScript. Returns the response to send, or
 * undefined: then render the page.
 *
 *   if (request.method === "POST") {
 *     const response = await runServerFunctionFromForm(await request.formData());
 *     if (response) return response;
 *   }
 */
export async function runServerFunctionFromForm(formData: FormData): Promise<Response | undefined> {
  const outcome = await runServerFunctionFromFormData(formData);
  return outcome.kind === "response" ? outcome.response : undefined;
}

/**
 * The cache headers of a GET or HEAD, from what its data reported. By default a Cache-Control of the handler stays.
 *
 *   const pages = withHttpCacheHeaders((request) => renderHtmlResponse(request, <Page />));
 */
export function withHttpCacheHeaders<Details extends unknown[]>(
  handle: (request: Request, ...details: Details) => Response | Promise<Response>,
  options: HttpCacheHeadersOptions = {},
): (request: Request, ...details: Details) => Promise<Response> {
  return async (request, ...details) => {
    if (request.method !== "GET" && request.method !== "HEAD") return handle(request, ...details);
    const inProgress = await startHttpCacheHeaders(options);
    let response: Response;
    try {
      response = await handle(request, ...details);
    } catch (error) {
      inProgress.abandon();
      throw error;
    }
    return inProgress.complete(response);
  };
}

/**
 * A Content-Security-Policy on the HTML of this handler. Its pages render completely instead of streaming. By
 * default it adds the directives that a policy from the handler does not have. Handle errors inside it, for the policy on the error page.
 *
 *   const handle = withCsp((request) => renderHtmlResponse(request, <Page />), { policy: { "script-src": ["'self'"] } });
 */
export function withCsp<Details extends unknown[]>(
  handle: (request: Request, ...details: Details) => Response | Promise<Response>,
  options: CspOptions,
): (request: Request, ...details: Details) => Promise<Response> {
  return async (request, ...details) => {
    const inProgress = startCsp(options);
    return inProgress.complete(await handle(request, ...details));
  };
}

/**
 * For the CSRF protection of a form without JavaScript: whether Origin is that of the URL, or without Origin whether
 * Sec-Fetch-Site is "same-origin".
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}
