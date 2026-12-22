import type { Context } from "hono";
import type { ReactElement } from "react";
import { renderHtmlResponse as renderHtmlResponseForRequest } from "../../render-html-response.ts";
import { renderToHtmlStream } from "../../render-to-html.tsx";
import {
  varyOfServerComponent,
  renderServerComponentPayload,
  serverComponentResponseHeaders,
} from "../../server-component.ts";

/**
 * Not from c.res: reading that makes Hono create the response now, and a later redirect() or error page would get the
 * headers of this page.
 */
const headersOfHandler = (c: Context): Headers => c.newResponse(null).headers;

/**
 * HTML as a streamed response, with the status and headers of c. With c.req.raw nothing of c is in it: for an error
 * page, which the headers of the page that failed could make cacheable. Usually a whole document: without <html> it has
 * no doctype. Throws if the shell fails, for errorHandler().
 *
 *   app.get("/", (c) => renderHtmlResponse(c, <HomePage />));
 */
export async function renderHtmlResponse(contextOrRequest: Context | Request, element: ReactElement, status?: number): Promise<Response> {
  // Not instanceof Request: a server may give an object of its own.
  if (!("req" in contextOrRequest)) return renderHtmlResponseForRequest(contextOrRequest, element, { status });
  const c = contextOrRequest;
  const { htmlStream, headers } = await renderToHtmlStream(element, { request: c.req.raw, responseHeaders: headersOfHandler(c) });
  for (const [name, value] of headers) c.header(name, value);
  if (!c.res.headers.has("content-type")) c.header("Content-Type", "text/html; charset=utf-8");
  return status === undefined ? c.body(htmlStream) : c.body(htmlStream, status as never);
}

/**
 * A server component as a response, for parseServerComponent() in trita-js/client. Give it a URL of its own, not that
 * of a page.
 *
 *   app.get("/offers/results", (c) => renderServerComponentResponse(c, <Results search={c.req.query("search")} />));
 */
export async function renderServerComponentResponse(c: Context, element: ReactElement, status?: number): Promise<Response> {
  const payload = await renderServerComponentPayload(c.req.raw, element);
  for (const [name, value] of Object.entries(serverComponentResponseHeaders())) c.header(name, value);
  const vary = await varyOfServerComponent(headersOfHandler(c));
  if (vary) c.header("Vary", vary);
  return status === undefined ? c.body(payload) : c.body(payload, status as never);
}
