import type { MiddlewareHandler } from "hono";
import {
  createServerFunctionsEndpoint,
  runServerFunctionFromForm as runServerFunctionFromFormData,
  SERVER_FUNCTION_CACHE_CONTROL,
  type ServerFunctionsOptions,
} from "../../server-functions.ts";
import { getCurrentRequestScope } from "../../request-scope.ts";
import { withContextHeaders } from "./context-headers.ts";
import { requireRequestScope } from "./request-scope.ts";

/**
 * Middleware: the endpoint that client components call server functions on. After requestScope(). Every "use server"
 * export is public: check input and permissions in the function itself.
 *
 *   app.use(serverFunctions({ path: "/_functions" }));
 */
export function serverFunctions(options: ServerFunctionsOptions): MiddlewareHandler {
  const endpoint = createServerFunctionsEndpoint(options);
  return async function serverFunctions(c, next) {
    requireRequestScope("serverFunctions()");
    endpoint.announceInCurrentRequest();
    if (c.req.path !== endpoint.path) return next();
    return withContextHeaders(c, await endpoint.respond(c.req.raw));
  };
}

/**
 * Middleware for a POST: runs the server function of a form that was submitted without JavaScript, and then the page
 * renders. Put csrf() in front of it.
 *
 *   cars.post("/offers/:slug", runServerFunctionFromForm(), carPage);
 */
export function runServerFunctionFromForm(): MiddlewareHandler {
  return async function runServerFunctionFromForm(c, next) {
    requireRequestScope("runServerFunctionFromForm()");
    const contentType = c.req.header("content-type") ?? "";
    const formData = contentType.startsWith("multipart/form-data") ? await c.req.formData() : undefined;
    const outcome = await runServerFunctionFromFormData(formData);
    if (outcome.kind === "response") return withContextHeaders(c, outcome.response);
    c.header("Cache-Control", SERVER_FUNCTION_CACHE_CONTROL);
    for (const { header } of getCurrentRequestScope()?.responseCookies?.values() ?? []) c.header("Set-Cookie", header, { append: true });
    await next();
  };
}
