import type { MiddlewareHandler } from "hono";
import { startCsp, type CspOptions } from "../../csp.ts";
import { replaceResponse } from "./context-headers.ts";
import { requireRequestScope } from "./request-scope.ts";

/**
 * Middleware: a Content-Security-Policy on the HTML after it. Those pages render completely instead of streaming.
 * By default it adds the directives that a policy from a route or a package does not have.
 * After requestScope().
 *
 *   app.use(csp({ policy: { "script-src": ["'self'"], "object-src": ["'none'"], "base-uri": ["'none'"] } }));
 */
export function csp(options: CspOptions): MiddlewareHandler {
  return async (c, next) => {
    requireRequestScope("csp()");
    const inProgress = startCsp(options);
    await next();
    const response = await inProgress.complete(c.res);
    if (response !== c.res) replaceResponse(c, response);
  };
}
