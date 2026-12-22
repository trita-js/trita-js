import type { MiddlewareHandler } from "hono";
import { replaceResponse } from "./context-headers.ts";
import { requireRequestScope } from "./request-scope.ts";
import { startHttpCacheHeaders, type HttpCacheHeadersOptions } from "../../cache/http-cache-headers.ts";

/**
 * Middleware: the cache headers of a GET or HEAD, from what its data reported. By default a Cache-Control that the app
 * set stays. After requestScope().
 *
 *   pages.use(httpCacheHeaders());
 */
export function httpCacheHeaders(options: HttpCacheHeadersOptions = {}): MiddlewareHandler {
  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") return next();
    requireRequestScope("httpCacheHeaders()");
    const inProgress = await startHttpCacheHeaders(options);
    await next();
    replaceResponse(c, await inProgress.complete(c.res));
  };
}
