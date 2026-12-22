import type { MiddlewareHandler } from "hono";
import { getCurrentRequestScope, runInRequestScope } from "../../request-scope.ts";

/**
 * Middleware around every request: memoizePerRequest(), getRequestUrl(), the cache and server functions need it.
 *
 *   app.use(requestScope());
 */
export function requestScope(): MiddlewareHandler {
  return function requestScope(c, next) {
    return runInRequestScope(c.req.raw, next);
  };
}

export function requireRequestScope(middlewareName: string): void {
  if (!getCurrentRequestScope()) {
    throw new Error(`[trita] ${middlewareName} only works after requestScope(): put app.use(requestScope()) before it.`);
  }
}
