import type { ReactElement } from "react";
import { appendResponseCookies } from "./response-cookies.ts";
import { renderToHtmlStream } from "./render-to-html.tsx";

/**
 * HTML as a Response, streamed. Usually a whole document: without <html> it has no doctype. Throws the original error
 * if the shell fails, for responseForThrownValue(). For an error page, pass only the status: the headers of the page
 * that failed could make it cacheable.
 */
export async function renderHtmlResponse(request: Request, element: ReactElement, init: ResponseInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const rendered = await renderToHtmlStream(element, { request, responseHeaders: headers });
  for (const [name, value] of rendered.headers) headers.set(name, value);
  appendResponseCookies(headers);
  if (!headers.has("content-type")) headers.set("content-type", "text/html; charset=utf-8");
  return new Response(rendered.htmlStream, { ...init, headers });
}
